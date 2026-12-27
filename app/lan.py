"""Opt-in HTTPS listener on a single local interface. The CA key is never stored."""
import ipaddress
import json
import socket
import threading
import time
from datetime import timedelta
from pathlib import Path

import segno
import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import SecretStr, StrictBool

from app.auth.devices import require_local, db_scope, write, reauth
from app.auth.router import account_manager
from app.auth.schemas import StrictModel
from app.auth.service import now, digest

router = APIRouter(prefix='/api/connections')
ranges = [ipaddress.ip_network(s) for s in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')]


def private(host):
    return any(ipaddress.ip_address(host) in net for net in ranges)


def interfaces():
    try:
        return sorted({ip for ip in socket.gethostbyname_ex(socket.gethostname())[2] if private(ip)})
    except OSError:
        return []


def issue(folder, ip):
    ca_key = ec.generate_private_key(ec.SECP256R1())
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, 'Store LAN ' + ip)])
    base = (x509.CertificateBuilder().issuer_name(name).not_valid_before(now()-timedelta(minutes=5))
            .not_valid_after(now()+timedelta(days=365)))
    ca = (base.subject_name(name).serial_number(x509.random_serial_number()).public_key(ca_key.public_key())
          .add_extension(x509.BasicConstraints(ca=True, path_length=0), True)
          .add_extension(x509.KeyUsage(False, False, False, False, False, True, True, False, False), True)
          .sign(ca_key, hashes.SHA256()))
    cert = (base.subject_name(x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, ip)]))
            .serial_number(x509.random_serial_number()).public_key(key.public_key())
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), True)
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(ip))]), False)
            .add_extension(x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]), False)
            .sign(ca_key, hashes.SHA256()))
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    pem = serialization.Encoding.PEM
    (folder/'server.key').write_bytes(key.private_bytes(pem, serialization.PrivateFormat.PKCS8,
                                                       serialization.NoEncryption()))
    (folder/'server.pem').write_bytes(cert.public_bytes(pem))
    (folder/'store.cer').write_bytes(ca.public_bytes(serialization.Encoding.DER))


class Listener:
    def __init__(self, app):
        self.app = app
        self.root = Path(app.state.settings.source_files_dir).resolve()/'.connections'
        self.config = self.root/'enabled'
        self.server = None
        self.ip = ''
        self.peers = {}
        self.active_writes = 0
        self.guard = threading.Lock()

    async def __call__(self, scope, receive, send):
        origin = f'https://{self.ip}:8443'
        if (scope['type'] != 'http' or scope['scheme'] != 'https' or not scope['client']
                or not private(scope['client'][0]) or not self.server or self.server.should_exit
                or dict(scope['headers']).get(b'host') != origin[8:].encode()):
            return await Response(status_code=403)(scope, receive, send)
        scope['store_lan'] = origin
        await self.app(scope, receive, send)

    def stop(self):
        if self.server:
            self.server.should_exit = True
            self.thread.join(timeout=4)
            self.server = None

    def start(self):
        try:
            if not self.config.exists():
                return
            self.ip = self.config.read_text('ascii')
            if self.ip not in interfaces():
                return
            config = uvicorn.Config(self, host=self.ip, port=8443, lifespan='off', ws='none',
                access_log=False, log_config=None, proxy_headers=False, ssl_keyfile=str(self.root/'server.key'),
                ssl_certfile=str(self.root/'server.pem'), timeout_graceful_shutdown=3)
            config.load()
            self.server = uvicorn.Server(config)
            self.thread = threading.Thread(target=self.server.run, daemon=True)
            self.thread.start()
            for _ in range(60):
                if self.server.started or not self.thread.is_alive():
                    break
                time.sleep(.05)
        except (OSError, ValueError):
            self.server = None

    def status(self):
        online = bool(self.server and self.server.started and self.thread.is_alive())
        url = f'https://{self.ip}:8443' if online else None
        info = dict(writes=self.active_writes, interfaces=interfaces(), configured=self.config.exists(), ip=self.ip, url=url)
        if online:
            ca = x509.load_der_x509_certificate((self.root/'store.cer').read_bytes())
            info.update(qr=segno.make(url, micro=False).svg_data_uri(),
                        fingerprint=ca.fingerprint(hashes.SHA256()).hex(), expires=ca.not_valid_after_utc)
        try:
            info['backup'] = json.loads((self.root.parent.parent/'backup-status.json').read_text('utf8'))
        except (OSError, ValueError):
            info['backup'] = None
        return info


class Control(StrictModel):
    password: SecretStr
    confirmed: StrictBool = False
    ip: str = ''
    renew: StrictBool = False


@router.get('')
def status(request: Request, actor=Depends(account_manager)):
    require_local(request)
    return request.app.state.lan.status()


@router.get('/certificate')
def certificate(request: Request, actor=Depends(account_manager)):
    require_local(request)
    lan = request.app.state.lan
    if not lan.status()['url']:
        raise HTTPException(409)
    return FileResponse(lan.root/'store.cer', filename='store.cer', media_type='application/pkix-cert')


@router.post('', dependencies=[write])
def configure(data: Control, request: Request, actor=Depends(account_manager), db=db_scope):
    require_local(request)
    if not data.confirmed or (data.ip and data.ip not in interfaces()):
        raise HTTPException(422)
    if error := reauth(request, db, actor, data.password):
        return error
    lan = request.app.state.lan
    lan.stop()
    lan.config.unlink(missing_ok=True)
    if data.ip:
        if (data.renew or not all((lan.root/name).is_file() for name in
                              ['address', 'server.pem', 'server.key', 'store.cer'])
                or (lan.root/'address').read_text() != data.ip):
            issue(lan.root, data.ip)
            (lan.root/'address').write_text(data.ip)
        lan.config.write_text(data.ip, encoding='ascii')
        lan.start()
    return lan.status()


class Maintenance(StrictModel):
    password: SecretStr
    confirmed: StrictBool
    enabled: StrictBool


@router.post('/maintenance', dependencies=[write])
def maintenance(data: Maintenance, request: Request, actor=Depends(account_manager), db=db_scope):
    require_local(request)
    if not data.confirmed:
        raise HTTPException(422)
    if error := reauth(request, db, actor, data.password):
        return error
    state = request.app.state
    if not data.enabled:
        state.maintenance = None
    elif state.maintenance is None:
        others = any(key != digest(request.cookies['store_session']) and seen > time.time()-60
                     for key, seen in list(state.lan.peers.items()))
        state.maintenance = time.time() + (180 if others else 0)
    return {'maintenance': state.maintenance}
