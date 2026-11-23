"""Serve the built campus game locally, choosing the first available port."""
import argparse
import errno
import functools
import http.server
from pathlib import Path
import subprocess
import sys

HOST = '127.0.0.1'
DEFAULT_PORT = 3027
ROOT = Path(__file__).resolve().parent.parent / 'dist'


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


def bind_available_port(first_port):
    handler = functools.partial(Handler, directory=str(ROOT))
    for port in range(first_port, min(first_port + 100, 65536)):
        try:
            return http.server.ThreadingHTTPServer((HOST, port), handler)
        except OSError as error:
            if error.errno != errno.EADDRINUSE:
                raise
    raise OSError(errno.EADDRINUSE, '候选端口均被占用，请用 --port 指定另一个起始端口。')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=DEFAULT_PORT)
    parser.add_argument('--open', action='store_true')
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error('--port 必须为 0–65535。')
    if not (ROOT / 'index.html').is_file():
        print('缺少 dist 构建。请在工程目录执行 npm ci 和 npm run build 后重试。', file=sys.stderr)
        return 1
    try:
        server = bind_available_port(args.port)
    except OSError as error:
        print(f'无法启动本地试玩：{error}', file=sys.stderr)
        return 1
    with server:
        port = server.server_address[1]
        url = f'http://{HOST}:{port}/'
        if args.port and port != args.port:
            print(f'端口 {args.port} 已被占用，改用 {port}。', flush=True)
        print(f'封锁区：{url}', flush=True)
        print('保持此窗口打开；按 Ctrl+C 停止。', flush=True)
        if args.open:
            try:
                subprocess.run(['/usr/bin/open', url], check=True)
            except (OSError, subprocess.CalledProcessError):
                print(f'请手动打开 {url}', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print('\n试玩服务已停止。', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
