#!/usr/bin/env bash

set -euo pipefail

PORT=18443

if [[ -n "$(ss -H -ltn "sport = :$PORT")" ]]; then
    echo "Test port already in use"
    exit 1
fi

DIR=$(mktemp -d)
PID=""

cleanup() {
    if [[ -n "$PID" ]]; then
        kill "$PID" 2>/dev/null || true
        wait "$PID" 2>/dev/null || true
    fi

    rm -rf -- "$DIR"
}

trap cleanup EXIT

echo "Generating temporary certificate..."

openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout "$DIR/key.pem" \
    -out "$DIR/cert.pem" \
    -days 1 -subj "/CN=localhost" \
    > /dev/null 2>&1

echo "Starting HTTPS test server..."

python3 - "$DIR" "$PORT" > "$DIR/server.log" 2>&1 <<'PY' &
import sys
import ssl
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

directory = Path(sys.argv[1])
port = int(sys.argv[2])

class Handler(BaseHTTPRequestHandler):

    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"NOC HTTPS Test")

server = HTTPServer(("127.0.0.1", port), Handler)

context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)

context.load_cert_chain(
    str(directory / "cert.pem"),
    str(directory / "key.pem")
)

server.socket = context.wrap_socket(
    server.socket,
    server_side=True
)

server.serve_forever()
PY

PID=$!

sleep 2

kill -0 "$PID"

echo "Testing HTTPS monitoring..."

sudo -u nagios timeout 10s \
/usr/local/nagios/libexec/check_http \
-I 127.0.0.1 -S -p "$PORT" -t 5

echo "HTTPS MONITORING TEST PASSED"
