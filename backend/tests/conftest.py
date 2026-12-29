import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))


class MockLLMHandler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        self.server.requests.append({"path": self.path, "auth": self.headers.get("Authorization")})
        if self.path.rstrip("/").endswith("/models"):
            body = json.dumps({"object": "list", "data": [{"id": "mock-model"}]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *args):  # 静默
        return


@pytest.fixture()
def mock_llm():
    server = ThreadingHTTPServer(("127.0.0.1", 0), MockLLMHandler)
    server.requests = []
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address
    try:
        yield {"base_url": f"http://{host}:{port}/v1", "requests": server.requests}
    finally:
        server.shutdown()
        server.server_close()


@pytest.fixture()
def data_dir(tmp_path):
    from app.db import init_db

    d = tmp_path / "platform-data"
    d.mkdir()
    init_db(str(d))
    return str(d)


@pytest.fixture()
def api(data_dir):
    from fastapi.testclient import TestClient
    from app.main import create_app

    app = create_app(data_dir=data_dir, token="test-session-token")
    client = TestClient(app)
    client.headers.update({"X-Platform-Token": "test-session-token", "X-CSRF-Token": app.state.csrf})
    client.app_state = app
    client.data_dir = data_dir
    return client
