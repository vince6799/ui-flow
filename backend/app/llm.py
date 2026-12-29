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
