#!/usr/bin/env python3
"""Read-only HTTP/WS health checks. Never prints response bodies or credentials."""
import base64
import hashlib
import http.client
import json
from pathlib import Path
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    from release import secure_file
    secure_file(sys.argv[1], private=True)
    config = json.loads(Path(sys.argv[1]).read_text())
    opener = urllib.request.build_opener(NoRedirect())
    count = 0
    for host, base in config['smoke_hosts'].items():
        require_host = 'wallet.coinrex.xyz' if host == 'wallet' else 'coinrex.xyz'
        parsed = urllib.parse.urlsplit(base)
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise RuntimeError('Invalid smoke target')
        if parsed.scheme != 'https' and not (parsed.scheme == 'http' and parsed.hostname in ('127.0.0.1', 'localhost', '::1')):
            raise RuntimeError('HTTP smoke targets must be loopback')
        checks = [('/', 200), ('/robots.txt', 200), ('/sitemap.xml', 200),
                  ('/__release_missing_route__', 404), ('/.env', (403, 404)),
                  ('/apk/__release_probe__.apk', (403, 404)), ('/public/presale.php', (403, 404))]
        if host == 'main':
            checks += [('/rexlink-node/api/v1/health', 200), ('/api/rex-signer/api/v1/health', 200)]
        for route, expected in checks:
            request = urllib.request.Request(base.rstrip('/') + route, headers={'Host': require_host, 'User-Agent': 'CoinRex-release-readiness'})
            try:
                response = opener.open(request, timeout=15)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                body = response.read(2 * 1024 * 1024)
                if response.status not in (expected if isinstance(expected, tuple) else (expected,)):
                    raise RuntimeError('Smoke status check failed')
                if route == '/' and ('https://' + require_host + '/').encode() not in body:
                    raise RuntimeError('Canonical identity check failed')
                if route == '/robots.txt' and b'Sitemap:' not in body:
                    raise RuntimeError('Robots response check failed')
                if route == '/sitemap.xml' and b'<urlset' not in body:
                    raise RuntimeError('Sitemap response check failed')
            count += 1
        # WebSocket handshake only; no authentication/session messages are sent.
        if host == 'main':
            connection_type = http.client.HTTPSConnection if parsed.scheme == 'https' else http.client.HTTPConnection
            connection = connection_type(parsed.hostname, parsed.port, timeout=15)
            nonce = base64.b64encode(secrets.token_bytes(16)).decode()
            connection.request('GET', '/realtime-ws', headers={'Host': require_host,
                               'Upgrade': 'websocket', 'Connection': 'Upgrade',
                               'Sec-WebSocket-Key': nonce, 'Sec-WebSocket-Version': '13'})
            response = connection.getresponse()
            expected = base64.b64encode(hashlib.sha1((nonce + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
            if response.status != 101 or response.getheader('Sec-WebSocket-Accept') != expected:
                raise RuntimeError('WebSocket readiness failed')
            connection.close()
            count += 1
    print(json.dumps({'status': 'PASS', 'checks': count, 'release': str(Path(config['live_link']).resolve())}))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('HTTP/WebSocket readiness failed; response details withheld.', file=sys.stderr)
        sys.exit(1)
