"""Opt-in HTTPS listener on a single local interface. The CA key is never stored."""
import ipaddress
import json
import os
import secrets
import socket
import subprocess
import tempfile
import threading
import time
from datetime import timedelta
from pathlib import Path

import segno
import uvicorn
from cryptography import x509
from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import SecretStr, StrictBool
from sqlalchemy import select

from app.auth.devices import require_local, db_scope, write, reauth, revoke
from app.auth.models import AccountAudit, Device
from app.auth.router import account_manager
from app.auth.schemas import StrictModel
from app.auth.service import now, digest

router = APIRouter(prefix='/api/connections')
SHARE_SECONDS = 300
NETWORK_SCAN_SECONDS = 20
ranges = [ipaddress.ip_network(s) for s in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')]


def private(host):
    return any(ipaddress.ip_address(host) in net for net in ranges)


def interfaces(profiles=None, *, propagate_errors=False):
    if os.name == 'nt':
        # Adapter names are localizable and editable. Use Windows hardware flags and IANA types.
        script = """
        $ErrorActionPreference = 'Stop'
        $cards = @{}
        foreach ($card in Get-NetAdapter -Physical) {
            if ($card.Status -eq 'Up' -and !$card.Virtual -and $card.InterfaceType -in 6,71) {
                $cards[[int]$card.ifIndex] = $card.InterfaceType
            }
        }
        $profiles = @{}
        foreach ($p in Get-NetConnectionProfile -ErrorAction SilentlyContinue) {
            $profiles[[int]$p.InterfaceIndex] = [string]$p.NetworkCategory
        }
        foreach ($a in Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred) {
            $kind = $cards[[int]$a.InterfaceIndex]
            if ($kind -and !$a.SkipAsSource) { "$kind $($a.IPAddress) $($profiles[[int]$a.InterfaceIndex])" }
        }
        """
        try:
            output = subprocess.check_output([
                Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe',
                '-NoProfile', '-NonInteractive', '-Command', script],
                creationflags=subprocess.CREATE_NO_WINDOW, timeout=NETWORK_SCAN_SECONDS, stderr=subprocess.DEVNULL)
            return physical_addresses(output.decode('ascii'), profiles)
        except (OSError, subprocess.SubprocessError, ValueError):
            if propagate_errors:
                raise
            return {}
    try:
        return {ip: 'lan' for ip in sorted(socket.gethostbyname_ex(socket.gethostname())[2]) if private(ip)}
    except OSError:
        if propagate_errors:
            raise
        return {}


def physical_addresses(output, profiles=None):
    cards = {}
    for row in output.splitlines():
        kind, _, address = row.partition(' ')
        ip, _, profile = address.partition(' ')
        if kind in ('71', '6') and private(ip):
            cards[ip] = 'wifi' if kind == '71' else 'ethernet'
            if profiles is not None and profile:
                profiles[ip] = profile
    return dict(sorted(cards.items(), key=lambda item: (item[1] != 'wifi', item[0])))


def address_available(ip):
    # Lightweight local check for the dashboard. No listener or network traffic.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.bind((ip, 0))
        return True
    except OSError:
        return False


CERT_FILES = ('address', 'server.pem', 'server.key', 'store.cer')
SERVER_USE = x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH])
SIGNING = x509.KeyUsage(True, False, False, False, False, False, False, False, False)
CA_USE = x509.KeyUsage(False, False, False, False, False, True, True, False, False)


def site_limits(ip):
    # For validators enforcing root constraints, allow only one IP. Permit and
    # exclude the same reserved DNS subtree so no DNS name can pass both tests.
    reserved = x509.DNSName('invalid')
    return x509.NameConstraints([x509.IPAddress(ipaddress.ip_network(ip)), reserved], [reserved])


def secure_key(path):
    if path.is_symlink() or path.stat().st_nlink != 1:
        raise OSError('Unsafe server key path')
    if os.name != 'nt':
        path.chmod(0o600)
        return
    script = """
    $ErrorActionPreference = 'Stop'
    $acl = New-Object System.Security.AccessControl.FileSecurity
    $acl.SetAccessRuleProtection($true, $false)
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    foreach ($id in @($user,'S-1-5-18','S-1-5-32-544')) {
        $sid = [Security.Principal.SecurityIdentifier]::new($id)
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))
    }
    [IO.File]::SetAccessControl($env:STORE_KEY_PATH, $acl)
    $actual = [IO.File]::GetAccessControl($env:STORE_KEY_PATH)
    $rules = $actual.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if (!$actual.AreAccessRulesProtected -or !$rules.Count) { exit 1 }
    foreach ($rule in $rules) {
        if ($rule.IdentityReference.Value -notin $user,'S-1-5-18','S-1-5-32-544') { exit 1 }
    }
    """
    subprocess.run([Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe',
                    '-NoProfile', '-NonInteractive', '-Command', script],
                   env={**os.environ, 'STORE_KEY_PATH': str(path.resolve())}, check=True, timeout=10,
                   creationflags=subprocess.CREATE_NO_WINDOW, stderr=subprocess.DEVNULL)


def issue(folder, ip):
    ca_key = ec.generate_private_key(ec.SECP256R1())
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, f'门店助手 {ip} · {secrets.token_hex(3).upper()}')])
    base = (x509.CertificateBuilder().issuer_name(name).not_valid_before(now()-timedelta(minutes=5))
            .not_valid_after(now()+timedelta(days=365)))
    ca = (base.subject_name(name).serial_number(x509.random_serial_number()).public_key(ca_key.public_key())
          .add_extension(x509.BasicConstraints(ca=True, path_length=0), True)
          .add_extension(CA_USE, True)
          .add_extension(site_limits(ip), True)
          .add_extension(SERVER_USE, False)
          .sign(ca_key, hashes.SHA256()))
    cert = (base.subject_name(x509.Name([x509.NameAttribute(x509.NameOID.ORGANIZATION_NAME, 'Store Assistant')]))
            .serial_number(x509.random_serial_number()).public_key(key.public_key())
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), True)
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(ip))]), False)
            .add_extension(SERVER_USE, False)
            .add_extension(SIGNING, True)
            .sign(ca_key, hashes.SHA256()))
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    pem = serialization.Encoding.PEM
    private_file = folder/'server.key'
    private_file.touch(mode=0o600, exist_ok=False)
    secure_key(private_file)
    private_file.write_bytes(key.private_bytes(pem, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    (folder/'server.pem').write_bytes(cert.public_bytes(pem))
    (folder/'store.cer').write_bytes(ca.public_bytes(serialization.Encoding.DER))


def install_certificate(folder, ip):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder) as directory:
        stage = Path(directory)
        issue(stage, ip)
        info = certificate_info(stage, ip)
        if info['state'] != 'valid' or not info['restricted']:
            raise OSError('Certificate check failed')
        (stage/'address').write_text(ip, encoding='ascii')
        replaced = []
        try:
            for name in ('server.key', 'server.pem', 'store.cer', 'address'):
                target = folder/name
                backup = stage/(name+'.old')
                if target.exists():
                    target.replace(backup)
                replaced.append((target, backup))
                (stage/name).replace(target)
        except OSError:
            for target, backup in reversed(replaced):
                if backup.exists():
                    backup.replace(target)
                else:
                    target.unlink(missing_ok=True)
            raise


def certificate_info(folder, ip):
    invalid = {'state': 'invalid'}
    try:
        ca = x509.load_der_x509_certificate((folder/'store.cer').read_bytes())
        server = x509.load_pem_x509_certificate((folder/'server.pem').read_bytes())
        key = serialization.load_pem_private_key((folder/'server.key').read_bytes(), password=None)
        ca.verify_directly_issued_by(ca)
        server.verify_directly_issued_by(ca)
        names = server.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        today = now()
        root = ca.extensions.get_extension_for_class
        leaf = server.extensions.get_extension_for_class
        restricted = x509.ExtensionOID.NAME_CONSTRAINTS in {ext.oid for ext in ca.extensions}
        if restricted:
            limits = root(x509.NameConstraints)
            if (not limits.critical or limits.value != site_limits(ip)
                    or root(x509.ExtendedKeyUsage).value != SERVER_USE or leaf(x509.KeyUsage).value != SIGNING
                    or not leaf(x509.KeyUsage).critical or len(server.extensions) != 4 or len(ca.extensions) != 4):
                return invalid
        elif len(ca.extensions) != 2 or len(server.extensions) != 3:
            return invalid
        if (not root(x509.BasicConstraints).critical or not root(x509.KeyUsage).critical
                or not leaf(x509.BasicConstraints).critical or root(x509.BasicConstraints).value != x509.BasicConstraints(True, 0)
                or root(x509.KeyUsage).value != CA_USE
                or leaf(x509.BasicConstraints).value.ca or leaf(x509.ExtendedKeyUsage).value != SERVER_USE
                or list(names) != [x509.IPAddress(ipaddress.ip_address(ip))]
                or key.public_key() != server.public_key()
                or today < max(ca.not_valid_before_utc, server.not_valid_before_utc)):
            return invalid
        expires = min(ca.not_valid_after_utc, server.not_valid_after_utc)
        state = 'expired' if expires <= today else 'expiring' if expires <= today + timedelta(days=30) else 'valid'
        return dict(state=state, restricted=restricted, address=ip, name=ca.subject.get_attributes_for_oid(x509.NameOID.COMMON_NAME)[0].value,
                    expires=expires, fingerprint=ca.fingerprint(hashes.SHA256()).hex())
    except (OSError, ValueError, TypeError, InvalidSignature, UnsupportedAlgorithm, x509.ExtensionNotFound,
            x509.DuplicateExtension, IndexError):
        return invalid


class Listener:
    def __init__(self, app):
        self.app = app
        self.root = Path(app.state.settings.source_files_dir).resolve()/'.connections'
        self.config = self.root/'enabled'
        self.server = None
        self.download = None
        self.ip = ''
        self.peers = {}
        self.key_error = False
        self.active_writes = 0
        self.guard = threading.Lock()
        self.scan_lock = threading.Lock()
        self.scan = None
        self.network_snapshot = None

    def scan_network(self):
        profiles = {}
        cards = {}
        error = None
        try:
            cards = interfaces(profiles, propagate_errors=True)
        except subprocess.TimeoutExpired:
            error = 'timeout'
        except (OSError, subprocess.SubprocessError, ValueError):
            error = 'failed'
        with self.scan_lock:
            self.network_snapshot = (time.monotonic(), cards, profiles, error)

    def preview(self, refresh=False):
        # Never hold the account transaction open while waiting for PowerShell.
        with self.scan_lock:
            snapshot = self.network_snapshot
            if refresh or not snapshot or time.monotonic() - snapshot[0] >= 30:
                snapshot = self.network_snapshot = None
                if not self.scan or not self.scan.is_alive():
                    self.scan = threading.Thread(target=self.scan_network, daemon=True)
                    self.scan.start()
        if snapshot is None:
            return {**self.status(quick=True), 'checking': True}
        _, cards, profiles, error = snapshot
        return {**self.status(cards, profiles), 'network_error': error}

    async def __call__(self, scope, receive, send):
        origin = f'https://{self.ip}:8443'
        if (scope['type'] != 'http' or scope['scheme'] != 'https' or not scope['client']
                or not private(scope['client'][0]) or not self.server or self.server.should_exit
                or dict(scope['headers']).get(b'host') != origin[8:].encode()):
            return await Response(status_code=403)(scope, receive, send)
        scope['store_lan'] = origin
        await self.app(scope, receive, send)

    def stop_download(self):
        if self.download:
            self.download_timer.cancel()
            self.download.should_exit = True
            self.download_thread.join(timeout=4)
            self.download = None

    def share_certificate(self):
        self.stop_download()
        if not self.status(quick=True)['url']:
            raise HTTPException(409, 'Phone access is off')
        host = f'{self.ip}:8442'
        path = f'/{secrets.token_urlsafe(24)}/store.cer'
        cert = (self.root/'store.cer').read_bytes()
        deadline = time.monotonic() + SHARE_SECONDS

        # A separate, short-lived ASGI app. Never forward HTTP to the store API.
        async def download(scope, receive, send):
            if (scope['type'] != 'http' or scope['method'] not in ('GET', 'HEAD')
                    or not scope['client'] or not private(scope['client'][0])
                    or dict(scope['headers']).get(b'host') != host.encode()
                    or scope['path'] != path or server.should_exit or time.monotonic() >= deadline):
                return await Response(status_code=403)(scope, receive, send)
            response = Response(cert, media_type='application/pkix-cert', headers={
                'Content-Disposition': 'attachment; filename="store.cer"',
                'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})
            await response(scope, receive, send)

        server = uvicorn.Server(uvicorn.Config(download, host=self.ip, port=8442, lifespan='off',
            access_log=False, log_config=None, proxy_headers=False, ws='none', timeout_graceful_shutdown=1))
        self.download = server
        self.download_timer = threading.Timer(SHARE_SECONDS, setattr, (server, 'should_exit', True))
        self.download_timer.daemon = True
        self.download_timer.start()
        self.download_thread = threading.Thread(target=server.run, daemon=True)
        self.download_thread.start()
        for _ in range(60):
            if server.started or not self.download_thread.is_alive():
                break
            time.sleep(.05)
        if not server.started:
            self.stop_download()
            raise HTTPException(503, 'Certificate download unavailable')
        url = 'http://' + host + path
        return dict(url=url, qr=segno.make(url, micro=False).svg_data_uri(), seconds=SHARE_SECONDS)

    def stop(self):
        self.stop_download()
        if self.server:
            self.server.should_exit = True
            self.thread.join(timeout=4)
            self.server = None

    def start(self, cards=None):
        try:
            key = self.root/'server.key'
            if key.exists():
                try:
                    secure_key(key)
                    self.key_error = False
                except (OSError, subprocess.SubprocessError):
                    self.key_error = True
                    return
            if not self.config.exists():
                return
            self.ip = self.config.read_text('ascii')
            if self.ip not in (interfaces() if cards is None else cards):
                return
            if certificate_info(self.root, self.ip)['state'] not in ('valid', 'expiring'):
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

    def status(self, cards=None, profiles=None, *, quick=False):
        profiles = {} if profiles is None else profiles
        configured = self.config.exists()
        if cards is None:
            cards = {} if quick else interfaces(profiles)
        cert = None
        if configured or any((self.root/name).exists() for name in CERT_FILES):
            try:
                address = self.ip if configured else (self.root/'address').read_text('ascii')
                cert = certificate_info(self.root, address)
            except (OSError, ValueError):
                cert = {'state': 'invalid'}
        if self.key_error:
            cert = {**(cert or {}), 'state': 'key_error'}
        online = bool(configured and cert['state'] in ('valid', 'expiring')
                      and (address_available(self.ip) if quick else self.ip in cards)
                      and self.server and self.server.started and self.thread.is_alive())
        url = f'https://{self.ip}:8443' if online else None
        info = dict(writes=self.active_writes, interfaces=list(cards), networks=cards, profiles=profiles,
                    configured=configured, ip=self.ip, url=url, certificate=cert)
        if online and not quick:
            info.update(qr=segno.make(url, micro=False).svg_data_uri(),
                        fingerprint=cert['fingerprint'], expires=cert['expires'])
        try:
            info['backup'] = json.loads((self.root.parent.parent/'backup-status.json').read_text('utf8'))
        except (OSError, ValueError):
            info['backup'] = None
        return info


class Share(StrictModel):
    enabled: StrictBool
    confirmed: StrictBool


@router.post('/share', dependencies=[write])
def share(data: Share, request: Request, actor=Depends(account_manager)):
    require_local(request)
    if not data.confirmed:
        raise HTTPException(422)
    lan = request.app.state.lan
    if data.enabled:
        return lan.share_certificate()
    lan.stop_download()
    return {'enabled': False}


class Control(StrictModel):
    password: SecretStr
    confirmed: StrictBool = False
    ip: str = ''
    renew: StrictBool = False
    revoke_devices: StrictBool = False


@router.get('')
def status(request: Request, backup_only: bool = False, preview: bool = False,
           refresh: bool = False, actor=Depends(account_manager)):
    require_local(request)
    if preview and not backup_only:
        return request.app.state.lan.preview(refresh)
    return request.app.state.lan.status(quick=backup_only)


@router.get('/certificate')
def certificate(request: Request, actor=Depends(account_manager)):
    require_local(request)
    lan = request.app.state.lan
    if not lan.status(quick=True)['url']:
        raise HTTPException(409)
    return FileResponse(lan.root/'store.cer', filename='store.cer', media_type='application/pkix-cert')


@router.post('', dependencies=[write])
def configure(data: Control, request: Request, actor=Depends(account_manager), db=db_scope):
    require_local(request)
    if not data.confirmed or (data.renew and not data.ip) or (data.revoke_devices and data.ip):
        raise HTTPException(422)
    profiles, cards = {}, {}
    if data.ip:
        try:
            cards = interfaces(profiles, propagate_errors=True)
        except subprocess.TimeoutExpired:
            raise HTTPException(408, 'Network detection timed out') from None
        except (OSError, subprocess.SubprocessError, ValueError):
            raise HTTPException(502, 'Network detection failed') from None
        if data.ip not in cards:
            raise HTTPException(422)
    if error := reauth(request, db, actor, data.password):
        return error
    lan = request.app.state.lan
    if data.ip:
        existing = any((lan.root/name).exists() for name in CERT_FILES)
        if existing and not data.renew:
            if not (lan.root/'address').is_file() or (lan.root/'address').read_bytes() != data.ip.encode('ascii'):
                raise HTTPException(409, 'Confirm certificate replacement')
        else:
            try:
                install_certificate(lan.root, data.ip)
            except (OSError, subprocess.SubprocessError):
                raise HTTPException(503, 'Certificate preparation failed') from None
    lan.stop()
    lan.config.unlink(missing_ok=True)
    if data.revoke_devices:
        for device in db.scalars(select(Device).where(Device.state != 'revoked')):
            revoke(db, device)
            db.add(AccountAudit(actor_id=actor.id, target_id=device.user_id, action='device',
                                changes={'device': device.id, 'state': device.state}))
    if data.ip:
        lan.config.write_text(data.ip, encoding='ascii')
        lan.start(cards)
        with lan.scan_lock:
            lan.network_snapshot = (time.monotonic(), cards, profiles, None)
    return lan.status(cards, profiles)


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
