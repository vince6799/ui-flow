import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))


class MockLLMHandler(BaseHTTPRequestHandler):
    def _send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        with self.server.lock:
            self.server.requests.append({"method": "GET", "path": self.path, "auth": self.headers.get("Authorization")})
        if self.path.rstrip("/").endswith("/models"):
            self._send_json(200, {"object": "list", "data": [{"id": "mock-model"}]})
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length).decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except ValueError:
            body = {"_raw": raw}
        srv = self.server
        with srv.lock:
            srv.active += 1
            srv.max_active = max(srv.max_active, srv.active)
            srv.requests.append({
                "method": "POST",
                "path": self.path,
                "auth": self.headers.get("Authorization"),
                "body": body,
            })
            fail = srv.fail_first > 0
            if fail:
                srv.fail_first -= 1
        try:
            if fail:
                self._send_json(500, {"error": {"message": "mock transient error"}})
                return
            if srv.delay:
                time.sleep(srv.delay)
            if srv.responder is not None:
                message = srv.responder(body)
            else:
                with srv.lock:
                    message = srv.completions.pop(0) if srv.completions else {"role": "assistant", "content": "done"}
            if body.get("stream"):
                self._send_sse(message)
                return
            self._send_json(
                200,
                {
                    "id": "chatcmpl-mock",
                    "object": "chat.completion",
                    "model": body.get("model", "mock-model"),
                    "choices": [{"index": 0, "message": {"role": "assistant", **message}, "finish_reason": "stop"}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                },
            )
        finally:
            with srv.lock:
                srv.active -= 1

    def _send_sse(self, message):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        content = message.get("content") or ""

        def chunk(delta, finish=None):
            obj = {"id": "chatcmpl-mock", "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
            self.wfile.write(f"data: {json.dumps(obj, ensure_ascii=False)}\n\n".encode())
            self.wfile.flush()

        for i in range(0, len(content), 3):
            chunk({"content": content[i : i + 3]})
        tool_calls = message.get("tool_calls") or []
        for idx, tc in enumerate(tool_calls):
            fn = tc.get("function") or {}
            args = fn.get("arguments") or "{}"
            half = len(args) // 2
            chunk({"tool_calls": [{"index": idx, "id": tc.get("id"), "type": "function", "function": {"name": fn.get("name") or "", "arguments": args[:half]}}]})
            chunk({"tool_calls": [{"index": idx, "function": {"arguments": args[half:]}}]})
        chunk({}, finish="stop")
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()

    def log_message(self, *args):
        return


class MockLLMServer(ThreadingHTTPServer):
    lock = threading.Lock()
    requests = None
    completions = None
    responder = None
    delay = 0.0
    active = 0
    max_active = 0
    fail_first = 0

    def reset(self):
        with self.lock:
            self.requests.clear()
            self.completions.clear()
            self.responder = None
            self.delay = 0.0
            self.active = 0
            self.max_active = 0
            self.fail_first = 0

    @property
    def base_url(self):
        host, port = self.server_address
        return f"http://{host}:{port}/v1"


@pytest.fixture()
def mock_llm():
    server = MockLLMServer(("127.0.0.1", 0), MockLLMHandler)
    server.requests = []
    server.completions = []
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    info = {
        "base_url": server.base_url,
        "requests": server.requests,
        "server": server,
        "reset": server.reset,
    }
    try:
        yield info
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
