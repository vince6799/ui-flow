"""Agent Loop（M13.2）：自实现 OpenAI 兼容 tools/tool_calls 循环（重试/超时由 llm.chat_completion 提供；取消/步数上限/工具分发）。"""

from __future__ import annotations

import json

from .sandbox import Sandbox, SandboxViolation

TOOL_DEFS = [
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "读取沙箱内文件（相对路径）",
            "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"], "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "写入文件（仅限 Task files 白名单；自动创建父目录）",
            "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}}, "required": ["path", "content"], "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_file",
            "description": "在文件中替换文本（仅限 Task files 白名单）",
            "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "old_text": {"type": "string"}, "new_text": {"type": "string"}}, "required": ["path", "old_text", "new_text"], "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "glob",
            "description": "按 glob 模式列出沙箱内文件（相对路径）",
            "parameters": {"type": "object", "properties": {"pattern": {"type": "string"}}, "required": ["pattern"], "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "grep",
            "description": "按正则搜索文件内容",
            "parameters": {"type": "object", "properties": {"pattern": {"type": "string"}, "path": {"type": "string"}}, "required": ["pattern"], "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_shell",
            "description": "执行白名单 shell 命令（测试/构建/lint；禁止元字符与未授权命令）",
            "parameters": {"type": "object", "properties": {"command": {"type": "string"}}, "required": ["command"], "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "blocking_question",
            "description": "需要人工裁决的 Blocking Question；若能从已确认 PRD 推断则同时提供 inferred_answer 与 inferred_from（将写入 resolved_decisions）",
            "parameters": {
                "type": "object",
                "properties": {
                    "question": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}},
                    "inferred_answer": {"type": "string"},
                    "inferred_from": {"type": "string"},
                },
                "required": ["question"],
                "additionalProperties": False,
            },
        },
    },
]


def dispatch_tool(sandbox: Sandbox, name: str, args: dict) -> dict:
    if name == "read_file":
        return sandbox.read_file(args.get("path"))
    if name == "write_file":
        return sandbox.write_file(args.get("path"), args.get("content"))
    if name == "edit_file":
        return sandbox.edit_file(args.get("path"), args.get("old_text"), args.get("new_text"))
    if name == "glob":
        return sandbox.glob(args.get("pattern"))
    if name == "grep":
        return sandbox.grep(args.get("pattern"), args.get("path"))
    if name == "run_shell":
        return sandbox.run_shell(args.get("command"))
    return {"ok": False, "error": f"未知工具：{name}"}


def run_agent_loop(
    chat,
    sandbox: Sandbox,
    messages: list[dict],
    tools: list[dict] | None = None,
    max_steps: int = 8,
    cancel_event=None,
    handle_blocking=None,
) -> dict:
    """运行 Agent 工具循环。

    chat(messages, tools) -> {ok, content, tool_calls, error?}
    handle_blocking(args) -> {resolved: bool, answer?}（无则一律视为未解决）
    返回 {status: done|blocked|failed|cancelled, content?, question?, error?, messages, steps}
    """
    msgs = [dict(m) for m in messages]
    steps = 0
    last_content = ""
    while steps < max_steps:
        if cancel_event is not None and cancel_event.is_set():
            return {"status": "cancelled", "messages": msgs, "steps": steps, "content": last_content}
        res = chat(msgs, tools)
        if not res.get("ok"):
            return {"status": "failed", "error": res.get("error") or "LLM 调用失败", "messages": msgs, "steps": steps}
        content = res.get("content") or ""
        last_content = content
        tool_calls = res.get("tool_calls") or []
        if not tool_calls:
            msgs.append({"role": "assistant", "content": content})
            return {"status": "done", "content": content, "messages": msgs, "steps": steps + 1}

        msgs.append({"role": "assistant", "content": content or None, "tool_calls": tool_calls})
        for idx, tc in enumerate(tool_calls):
            fn = tc.get("function") or {}
            name = fn.get("name") or ""
            tc_id = tc.get("id") or f"call_{steps}_{idx}"
            raw_args = fn.get("arguments") or "{}"
            try:
                args = json.loads(raw_args) if isinstance(raw_args, str) else (raw_args or {})
                if not isinstance(args, dict):
                    raise ValueError("arguments 必须是 JSON 对象")
            except Exception as e:  # noqa: BLE001
                args = None
                msgs.append({"role": "tool", "tool_call_id": tc_id, "content": json.dumps({"ok": False, "error": f"工具参数不是合法 JSON：{e}"}, ensure_ascii=False)})
                continue

            if name == "blocking_question":
                q = str(args.get("question") or "")
                resp = handle_blocking(args) if handle_blocking else {"resolved": False}
                if resp.get("resolved"):
                    msgs.append({"role": "tool", "tool_call_id": tc_id, "content": json.dumps({"ok": True, "resolved": True, "answer": resp.get("answer", "")}, ensure_ascii=False)})
                    continue
                msgs.append({"role": "tool", "tool_call_id": tc_id, "content": json.dumps({"ok": True, "resolved": False, "needs_human": True}, ensure_ascii=False)})
                return {"status": "blocked", "question": q, "options": args.get("options") or [], "messages": msgs, "steps": steps + 1, "content": last_content}
            try:
                result = dispatch_tool(sandbox, name, args)
            except SandboxViolation as e:
                result = {"ok": False, "error": e.message, "code": e.code}
            except Exception as e:  # noqa: BLE001
                result = {"ok": False, "error": f"{type(e).__name__}: {e}"}
            msgs.append({"role": "tool", "tool_call_id": tc_id, "content": json.dumps(result, ensure_ascii=False)})
        steps += 1
    return {"status": "failed", "error": f"超过最大步数 max_steps={max_steps}", "messages": msgs, "steps": steps, "content": last_content}
