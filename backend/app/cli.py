"""code-agent CLI 骨架（M13.1）：project create/list/show/check；settings llm add/list/check；serve。

CLI 直接访问本地 SQLite（不依赖服务运行）；也可 `code-agent serve` 启动 Web API。
用法（未安装包时）：PYTHONPATH=backend python3 -m app.cli <command>
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from . import __version__
from .db import DEFAULT_DATA_DIR, init_db
from .errors import AppError
from .main import serve as run_serve
from .profiles import add_profile, check_profile, list_profiles
from .projects import check_project, create_project, get_project, list_projects
from .tasks import create_task, get_task, list_task_runs, list_tasks, run_task


def _data_dir(args) -> str:
    d = getattr(args, "data_dir", None) or os.environ.get("CODE_AGENT_DATA_DIR") or str(DEFAULT_DATA_DIR)
    init_db(d)
    return str(Path(d).expanduser().resolve())


def _print(obj, as_json: bool) -> None:
    if as_json:
        print(json.dumps(obj, ensure_ascii=False, indent=2))
        return
    if "project" in obj:
        p = obj["project"]
        print(f"项目 {p['id']}  {p['name']}")
        print(f"  本地目录: {p['local_dir']}")
        print(f"  Git 分支: {p.get('git_branch')}  远端: {p.get('remote_url') or '（无）'}")
        print(f"  LLM: {p.get('llm_profile_name') or p.get('llm_profile_id')}")
        if p.get("git"):
            print(f"  git 状态: branch={p['git'].get('branch')} remote={p['git'].get('remote_origin')} dirty={p['git'].get('dirty')}")
    elif "projects" in obj:
        for p in obj["projects"]:
            print(f"{p['id']}  {p['name']}  {p['local_dir']}  branch={p.get('git_branch')} remote={p.get('remote_url') or '-'}")
        if not obj["projects"]:
            print("（暂无项目）")
    elif "checks" in obj:
        print(f"项目检查：{'通过' if obj['ok'] else '未通过'}  {obj['local_dir']}")
        for k, v in obj["checks"].items():
            print(f"  {'✓' if v.get('ok') else '✗'} {k}" + (f" — {v.get('detail') or v.get('error') or ''}" if (v.get('detail') or v.get('error')) else ""))
    elif "tasks" in obj:
        for tsk in obj["tasks"]:
            print(f"{tsk['id']}  {tsk['status']}  {tsk['title']}  branch={tsk.get('branch') or '-'}  files={','.join(tsk.get('files') or [])}")
        if not obj["tasks"]:
            print("（暂无任务）")
    elif "task" in obj:
        tsk = obj["task"]
        print(f"任务 {tsk['id']}  [{tsk['status']}]  {tsk['title']}")
        print(f"  分支: {tsk.get('branch') or '-'}  worktree: {tsk.get('worktree_path') or '-'}")
        print(f"  files: {', '.join(tsk.get('files') or []) or '（无）'}  depends_on: {', '.join(tsk.get('depends_on') or []) or '（无）'}")
        for run in obj.get("runs") or []:
            print(f"  run#{run['round']} {run['status']} commit={run.get('commit_sha') or '-'} {run.get('started_at') or ''}")
    elif "result" in obj:
        r = obj["result"]
        print(f"任务运行结果: {r['task_id']}  {r['status']}  round={r.get('round')}  commit={r.get('commit') or '-'}")
        print(f"  branch={r.get('branch')}  worktree={r.get('worktree')}")
        if r.get("violations"):
            print(f"  沙箱违规: {len(r['violations'])}（{', '.join(v['code'] for v in r['violations'])}）")
        if r.get("output"):
            print(f"  output: {str(r['output'])[:300]}")
    elif "profile" in obj:
        pr = obj["profile"]
        print(f"LLM profile {pr['id']}  {pr['name']}  model={pr['model']}  base_url={pr['base_url']}  key={'已保存' if pr.get('has_key') else '未设置'}  default={pr.get('is_default')}")
    elif "llm_profiles" in obj:
        for pr in obj["llm_profiles"]:
            print(f"{pr['id']}  {pr['name']}  model={pr['model']}  base_url={pr['base_url']}  key={'***' if pr.get('has_key') else '-'}  default={pr.get('is_default')}")
        if not obj["llm_profiles"]:
            print("（暂无 LLM profile）")
    else:
        print(json.dumps(obj, ensure_ascii=False, indent=2))


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="code-agent", description="Code Agent Platform CLI（M13.1 骨架）")
    parser.add_argument("--version", action="version", version=f"code-agent {__version__}")
    sub = parser.add_subparsers(dest="cmd")

    p_serve = sub.add_parser("serve", help="启动本地 Web API 服务（默认 127.0.0.1:8000）")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=8000)
    p_serve.add_argument("--token", default=None)
    p_serve.add_argument("--data-dir", default=None)

    p_proj = sub.add_parser("project", help="项目管理")
    psub = p_proj.add_subparsers(dest="action")
    pc = psub.add_parser("create", help="新建项目（local_dir 必填；GitHub 地址可选）")
    pc.add_argument("--dir", dest="local_dir", required=True)
    pc.add_argument("--remote", dest="remote_url", default=None)
    pc.add_argument("--name", default=None)
    pc.add_argument("--llm-profile", dest="llm_profile_id", default=None)
    pc.add_argument("--data-dir", default=None)
    pc.add_argument("--json", action="store_true")
    for act, hlp in [("list", "列出项目"), ("show", "查看项目"), ("check", "校验项目目录/git/远端/LLM")]:
        pp = psub.add_parser(act, help=hlp)
        if act in ("show", "check"):
            pp.add_argument("project_id")
        pp.add_argument("--data-dir", default=None)
        pp.add_argument("--json", action="store_true")

    p_task = sub.add_parser("task", help="任务管理（创建/运行/查看）")
    ptsub = p_task.add_subparsers(dest="action")
    tl = ptsub.add_parser("list", help="列出项目的任务")
    tl.add_argument("--project", required=True)
    tl.add_argument("--data-dir", default=None)
    tl.add_argument("--json", action="store_true")
    tc_ = ptsub.add_parser("create", help="创建任务（queued）")
    tc_.add_argument("--project", required=True)
    tc_.add_argument("--title", required=True)
    tc_.add_argument("--prompt", default=None)
    tc_.add_argument("--file", dest="files", action="append", default=[])
    tc_.add_argument("--depends-on", dest="depends_on", action="append", default=[])
    tc_.add_argument("--allowed-command", dest="allowed_commands", action="append", default=[])
    tc_.add_argument("--data-dir", default=None)
    tc_.add_argument("--json", action="store_true")
    ts_ = ptsub.add_parser("show", help="查看任务与 runs")
    ts_.add_argument("task_id")
    ts_.add_argument("--data-dir", default=None)
    ts_.add_argument("--json", action="store_true")
    tr_ = ptsub.add_parser("run", help="执行任务（同步，使用项目默认 LLM profile）")
    tr_.add_argument("task_id")
    tr_.add_argument("--max-steps", dest="max_steps", type=int, default=8)
    tr_.add_argument("--data-dir", default=None)
    tr_.add_argument("--json", action="store_true")

    p_set = sub.add_parser("settings", help="平台设置")
    pss = p_set.add_subparsers(dest="action")
    pll = pss.add_parser("llm", help="LLM profile（OpenAI 兼容）")
    pllsub = pll.add_subparsers(dest="llm_action")
    pa = pllsub.add_parser("add", help="新增 LLM profile")
    pa.add_argument("--name", required=True)
    pa.add_argument("--base-url", dest="base_url", required=True)
    pa.add_argument("--model", required=True)
    pa.add_argument("--api-key", dest="api_key", default="")
    pa.add_argument("--no-tools", dest="supports_tools", action="store_false", default=True)
    pa.add_argument("--default", dest="is_default", action="store_true")
    pa.add_argument("--data-dir", default=None)
    pa.add_argument("--json", action="store_true")
    pl = pllsub.add_parser("list", help="列出 LLM profile")
    pl.add_argument("--data-dir", default=None)
    pl.add_argument("--json", action="store_true")
    pck = pllsub.add_parser("check", help="检查 LLM 连通性")
    pck.add_argument("profile_id")
    pck.add_argument("--data-dir", default=None)
    pck.add_argument("--json", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.cmd is None:
        parser.print_help()
        return 2
    try:
        if args.cmd == "serve":
            run_serve(data_dir=args.data_dir, host=args.host, port=args.port, token=args.token)
            return 0
        if args.cmd == "project":
            if args.action is None:
                parser.parse_args(["project", "--help"])
                return 2
            dd = _data_dir(args)
            as_json = bool(getattr(args, "json", False))
            if args.action == "create":
                res = {"ok": True, "project": create_project(dd, {"name": args.name, "local_dir": args.local_dir, "remote_url": args.remote_url, "llm_profile_id": args.llm_profile_id})}
                _print(res, as_json)
                return 0
            if args.action == "list":
                res = {"ok": True, "projects": list_projects(dd)}
                _print(res, as_json)
                return 0
            if args.action == "show":
                res = {"ok": True, "project": get_project(dd, getattr(args, "project_id"))}
                _print(res, as_json)
                return 0
            if args.action == "check":
                res = check_project(dd, getattr(args, "project_id"))
                _print(res, as_json)
                return 0 if res["ok"] else 1
        if args.cmd == "task":
            if args.action is None:
                parser.parse_args(["task", "--help"])
                return 2
            dd = _data_dir(args)
            as_json = bool(getattr(args, "json", False))
            if args.action == "list":
                _print({"ok": True, "tasks": list_tasks(dd, args.project)}, as_json)
                return 0
            if args.action == "create":
                spec = {"title": args.title, "prompt": args.prompt, "files": args.files or [], "depends_on": args.depends_on or []}
                if args.allowed_commands:
                    spec["allowed_commands"] = args.allowed_commands
                task = create_task(dd, args.project, spec)
                _print({"ok": True, "task": task}, as_json)
                return 0
            if args.action == "show":
                task = get_task(dd, args.task_id)
                _print({"ok": True, "task": task, "runs": list_task_runs(dd, args.task_id)}, as_json)
                return 0
            if args.action == "run":
                task = get_task(dd, args.task_id)
                res = run_task(dd, task["project_id"], args.task_id, max_steps=args.max_steps)
                _print({"ok": True, "result": res}, as_json)
                return 0 if res["status"] == "succeeded" else 1
        if args.cmd == "settings" and getattr(args, "action", None) == "llm":
            dd = _data_dir(args)
            as_json = bool(getattr(args, "json", False))
            if getattr(args, "llm_action", None) == "add":
                prof = add_profile(dd, {"name": args.name, "base_url": args.base_url, "model": args.model, "api_key": args.api_key, "supports_tools": args.supports_tools, "is_default": args.is_default})
                _print({"ok": True, "profile": prof}, as_json)
                return 0
            if getattr(args, "llm_action", None) == "list":
                _print({"ok": True, "llm_profiles": list_profiles(dd)}, as_json)
                return 0
            if getattr(args, "llm_action", None) == "check":
                res = check_profile(dd, args.profile_id)
                _print({"ok": bool(res["ok"]), "check": res}, as_json)
                return 0 if res["ok"] else 1
        parser.print_help()
        return 2
    except AppError as e:
        print(f"✗ [{e.code}] {e.message}", file=sys.stderr)
        return 1
    except Exception as e:  # pragma: no cover - 兜底
        print(f"✗ 未处理错误：{type(e).__name__}: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
