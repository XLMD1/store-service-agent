import asyncio
import time
from app.auth import devices
from app import lan
from contextlib import asynccontextmanager, suppress
from sqlalchemy.exc import SQLAlchemyError
from fastapi import FastAPI, Request
from app.inventory.reports import alert_summary
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pathlib import Path
from app.updates import router as version_router
from app.activity import router as activity_router
from app.business_report import router as business_report_router
from app.business_analysis import router as business_analysis_router

from app.auth.router import router
from app.config import Settings
from app.db import create_database
from app.catalog.router import router as catalog_router
from app.inventory.router import router as inventory_router
from app.operations.router import router as operations_router
from app.agent.router import router as agent_router
from app.sources.router import router as sources_router
from app.service_records.router import router as service_records_router
from app.service_records.archive import router as service_archive_router
from app.service_records.agent import router as service_agent_router
from app.work_fees.router import router as work_fees_router
from app.billing import router as billing_router
from app.sales import router as sales_router
from app.service_records.tickets import router as tickets_router
from app.knowledge.router import router as knowledge_router
from app.knowledge.lookup import router as knowledge_lookup_router
from app.knowledge.batch import router as knowledge_batch_router
from app.knowledge.repair import router as repair_router
from app.knowledge.cases import router as repair_cases_router


@asynccontextmanager
async def inventory_monitor(app):
    def refresh():
        with app.state.sessions() as db:
            return alert_summary(db)

    async def monitor():
        while True:
            try:
                app.state.stock_alerts = await asyncio.to_thread(refresh)
            except SQLAlchemyError:
                app.state.stock_alerts = None
            await asyncio.sleep(300)

    await asyncio.to_thread(app.state.lan.start)
    task = asyncio.create_task(monitor())
    try:
        yield
    finally:
        await asyncio.to_thread(app.state.lan.stop)
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def create_app(settings: Settings | None = None):
    settings = settings or Settings.load()
    app = FastAPI(lifespan=inventory_monitor, title='门店助手 API', docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.engine, app.state.sessions = create_database(settings)

    @app.middleware('http')
    async def private_responses(request: Request, call_next):
        if (not request.scope.get('store_lan') and request.url.path == '/api/devices/profiles'
                and request.headers.get('host') not in (app.state.settings.origin.split('://')[1], 'testserver')):
            return JSONResponse({'detail': 'Invalid host'}, status_code=403)
        writing = (request.method not in ('GET', 'HEAD', 'OPTIONS')
                   and request.url.path not in ('/api/auth/login', '/api/auth/logout',
                                                '/api/connections/maintenance'))
        listener = app.state.lan
        if writing:
            with listener.guard:
                if app.state.maintenance and time.time() >= app.state.maintenance:
                    return JSONResponse({'detail': 'Maintenance'}, status_code=503)
                listener.active_writes += 1
        try:
            response = await call_next(request)
        finally:
            if writing:
                with listener.guard:
                    listener.active_writes -= 1
        # Revalidate shipped assets on every reload. Never store API data or HTML.
        asset = (request.url.path.startswith('/web/') and request.method in ('GET', 'HEAD')
                 and request.url.path.endswith(('.js', '.css', '.svg', '.png'))
                 and response.status_code in (200, 304))
        response.headers['Cache-Control'] = 'private, no-cache' if asset else 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request, error):
        # Pydantic errors otherwise echo raw input, including submitted passwords.
        return JSONResponse(status_code=422, content={'detail': [
            {'loc': list(item['loc']), 'type': item['type'], 'msg': 'Invalid input'}
            for item in error.errors()]})

    app.state.maintenance = None
    app.state.lan = lan.Listener(app)
    app.include_router(devices.router)
    app.include_router(lan.router)
    app.include_router(router)
    app.include_router(version_router)
    app.include_router(business_report_router)
    app.include_router(activity_router)
    app.include_router(business_analysis_router)
    app.include_router(catalog_router)
    app.include_router(inventory_router)
    app.include_router(operations_router)
    app.include_router(agent_router)
    app.include_router(sources_router)
    app.include_router(service_records_router)
    app.include_router(service_archive_router)
    app.include_router(service_agent_router)
    app.include_router(work_fees_router)
    app.include_router(billing_router)
    app.include_router(sales_router)
    app.include_router(tickets_router)
    app.include_router(knowledge_router)
    app.include_router(knowledge_lookup_router)
    app.include_router(knowledge_batch_router)
    app.include_router(repair_router)
    app.include_router(repair_cases_router)
    web = Path(__file__).parent / 'web'
    app.mount('/web', StaticFiles(directory=web), name='web')

    @app.get('/', include_in_schema=False)
    def home():
        return FileResponse(web / 'index.html')
    return app
