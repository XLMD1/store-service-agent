"""Local source checkout only. Run from an elevated terminal with python -m scripts.recover_owner."""
from pathlib import Path

from app.config import Settings
from deploy.offline.manage import recover_password


if __name__ == '__main__':
    settings = Settings.load(Path(__file__).resolve().parents[1] / '.local/m106-live.json')
    if settings.origin != 'http://127.0.0.1:8002':
        raise SystemExit('请核对本机开发环境。')
    try:
        recover_password(settings)
    except PermissionError:
        raise SystemExit('请使用 Windows 管理员权限。') from None
    except ValueError as error:
        raise SystemExit(str(error)) from None
