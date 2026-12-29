"""OpenAI 兼容 LLM 接口连通性检查（不引入 SDK，使用 urllib；不做 Anthropic 适配）。"""

from __future__ import annotations

import json
import urllib.error
import urllib.request


def mask_secret(value: str | None) -> str:
    if not value:
        return ""
    return "***"


def sanitize_error(message: str, secrets: list[str] | None = None) -> str:
    text = str(message)
    for s in secrets or []:
        if s and len(s) >= 4:
            text = text.replace(s, "***")
    return text[:300]


def check_llm_connectivity(base_url: str, api_key: str | None = None, timeout: float = 5.0) -> dict:
    """GET {base_url}/models（OpenAI 兼容）校验连通性；不发送对话请求、不消耗 token。

    返回 {ok, status?, error?}；错误信息已脱敏，不含 api_key。
    """
    url = str(base_url).rstrip("/") + "/models"
    headers = {"Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read(4096).decode("utf-8", errors="replace")
            if 200 <= status < 300:
                try:
                    json.loads(body)
                except ValueError:
                    # 非 JSON 响应也算不可用（通常打到错误页面）
                    return {"ok": False, "status": status, "error": "响应不是合法 JSON（期望 OpenAI 兼容 /models）"}
                return {"ok": True, "status": status}
            return {"ok": False, "status": status, "error": f"HTTP {status}"}
    except urllib.error.HTTPError as e:
        return {"ok": False, "status": e.code, "error": f"HTTP {e.code}"}
    except Exception as e:  # noqa: BLE001 - 网络/超时/URL 错误统一归一
        return {"ok": False, "error": sanitize_error(f"{type(e).__name__}: {e}", [api_key or ""])}


def _read_sse(resp, on_delta=None) -> dict:
    """解析 OpenAI 兼容 SSE 流，聚合 content 与 tool_calls deltas。"""
    content_parts: list[str] = []
    tool_calls: dict[int, dict] = {}
    finish_reason = None
    usage = None
    for raw in resp:
        line = raw.decode("utf-8", errors="replace").strip()
        if not line or not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            break
        try:
            chunk = json.loads(data)
        except ValueError:
            continue
        if chunk.get("usage"):
            usage = chunk["usage"]
        for choice in chunk.get("choices", []):
            if choice.get("finish_reason"):
                finish_reason = choice["finish_reason"]
            delta = choice.get("delta") or {}
            if delta.get("content"):
                content_parts.append(delta["content"])
                if on_delta:
                    try:
                        on_delta(delta["content"])
                    except Exception:  # noqa: BLE001 - 回调异常不影响流
                        pass
            for tc in delta.get("tool_calls") or []:
                idx = tc.get("index", 0)
                slot = tool_calls.setdefault(idx, {"id": "", "type": "function", "function": {"name": "", "arguments": ""}})
                if tc.get("id"):
                    slot["id"] = tc["id"]
                fn = tc.get("function") or {}
                if fn.get("name"):
                    slot["function"]["name"] += fn["name"]
                if fn.get("arguments"):
                    slot["function"]["arguments"] += fn["arguments"]
    return {
        "ok": True,
        "content": "".join(content_parts),
        "tool_calls": [tool_calls[k] for k in sorted(tool_calls)],
        "finish_reason": finish_reason,
        "usage": usage,
    }


def chat_completion(
    base_url: str,
    api_key: str | None,
    model: str,
    messages: list[dict],
    tools: list[dict] | None = None,
    temperature: float = 0,
    timeout: float = 60.0,
    stream: bool = False,
    max_retries: int = 2,
    on_delta=None,
) -> dict:
    """OpenAI 兼容 Chat Completions（tools/tool_calls、stream、重试、超时）。不打印/不返回 api_key。

    返回 {ok, content, tool_calls, finish_reason, usage?, error?, status?}；失败不抛异常。
    """
    url = str(base_url).rstrip("/") + "/chat/completions"
    payload: dict = {"model": model, "messages": messages, "temperature": temperature}
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    if stream:
        payload["stream"] = True
    data = json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept": "text/event-stream" if stream else "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    last_err: dict | None = None
    for attempt in range(max_retries + 1):
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if stream:
                    res = _read_sse(resp, on_delta=on_delta)
                    return res
                body = resp.read().decode("utf-8", errors="replace")
                try:
                    js = json.loads(body)
                except ValueError:
                    return {"ok": False, "status": getattr(resp, "status", 200), "error": "响应不是合法 JSON"}
                if "error" in js and not js.get("choices"):
                    msg = js.get("error")
                    if isinstance(msg, dict):
                        msg = msg.get("message") or json.dumps(msg, ensure_ascii=False)
                    return {"ok": False, "status": getattr(resp, "status", 200), "error": sanitize_error(str(msg), [api_key or ""])}
                choices = js.get("choices") or []
                if not choices:
                    return {"ok": False, "status": getattr(resp, "status", 200), "error": "响应缺少 choices"}
                message = choices[0].get("message") or {}
                return {
                    "ok": True,
                    "content": message.get("content") or "",
                    "tool_calls": message.get("tool_calls") or [],
                    "finish_reason": choices[0].get("finish_reason"),
                    "usage": js.get("usage"),
                }
        except urllib.error.HTTPError as e:
            err_body = ""
            try:
                err_body = e.read(2000).decode("utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass
            last_err = {"ok": False, "status": e.code, "error": sanitize_error(f"HTTP {e.code}: {err_body}", [api_key or ""])}
            if e.code in (408, 409, 429, 500, 502, 503, 504) and attempt < max_retries:
                import time as _t

                _t.sleep(0.1 * (attempt + 1))
                continue
            return last_err
        except Exception as e:  # noqa: BLE001 - 网络/超时
            last_err = {"ok": False, "error": sanitize_error(f"{type(e).__name__}: {e}", [api_key or ""])}
            if attempt < max_retries:
                import time as _t

                _t.sleep(0.1 * (attempt + 1))
                continue
            return last_err
    return last_err or {"ok": False, "error": "unknown error"}
