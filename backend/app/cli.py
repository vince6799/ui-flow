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
from .profiles import add_profile, check_profile, get_settings, list_profiles, update_settings
from .projects import check_project, create_project, get_project, list_projects
from .tasks import create_task, get_task, list_task_runs, list_tasks, run_task
from . import build as bd
from . import full_dev as fd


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
    psw = pss.add_parser("show", help="查看平台设置")
    psw.add_argument("--data-dir", default=None)
    psw.add_argument("--json", action="store_true")
    psu = pss.add_parser("update", help="更新平台设置（并发/默认 LLM profile）")
    psu.add_argument("--max-concurrency", dest="max_concurrency", type=int, default=None)
    psu.add_argument("--default-llm-profile", dest="default_llm_profile_id", default=None)
    psu.add_argument("--data-dir", default=None)
    psu.add_argument("--json", action="store_true")

    # ---- M15.2 full-dev CLI 对等 ----
    def add_common(sp, positional=None, name="requirement_id"):
        if positional:
            sp.add_argument(positional, metavar=name)
        sp.add_argument("--data-dir", default=None)
        sp.add_argument("--json", action="store_true")

    def add_human(sp):
        sp.add_argument("--by", required=True, help="人工姓名（禁止 Agent 名）")
        sp.add_argument("--confirm", required=True, help='必须为 "human-reviewed"')

    p_req = sub.add_parser("requirement", help="需求（full-dev）")
    rsub = p_req.add_subparsers(dest="action")
    rc = rsub.add_parser("create", help="创建需求（默认自动调研）")
    rc.add_argument("--project", required=True)
    rc.add_argument("--title", required=True)
    rc.add_argument("--content", default="")
    rc.add_argument("--no-research", dest="no_research", action="store_true")
    rc.add_argument("--data-dir", default=None)
    rc.add_argument("--json", action="store_true")
    rl = rsub.add_parser("list", help="列出项目需求")
    rl.add_argument("--project", required=True)
    rl.add_argument("--data-dir", default=None)
    rl.add_argument("--json", action="store_true")
    rs = rsub.add_parser("show", help="查看需求")
    add_common(rs, "requirement_id")
    ra = rsub.add_parser("artifacts", help="查看需求产物文档")
    add_common(ra, "requirement_id")
    racc = rsub.add_parser("accept", help="人工最终验收（需 confirm）")
    add_common(racc, "requirement_id")
    add_human(racc)
    racc.add_argument("--waive-unresolved", dest="waive_unresolved", action="store_true")
    racc.add_argument("--note", default=None)

    p_gr = sub.add_parser("grill", help="GrillMe 7 维度拷问")
    gsub = p_gr.add_subparsers(dest="action")
    gq = gsub.add_parser("questions", help="获取下一轮问题")
    add_common(gq, "requirement_id")
    ga = gsub.add_parser("answer", help="提交一轮回答（--answers JSON）")
    add_common(ga, "requirement_id")
    ga.add_argument("--round", type=int, required=True)
    ga.add_argument("--answers", required=True, help='JSON 数组 [{"dimension","question","answer"}] 或对象 {"dimension":"answer"}')
    gf = gsub.add_parser("finish", help="完成/跳过 Grill")
    add_common(gf, "requirement_id")
    gf.add_argument("--skip", action="store_true")
    gs = gsub.add_parser("show", help="查看 Grill 状态")
    add_common(gs, "requirement_id")

    p_adr = sub.add_parser("adr", help="ADR 分域草拟与人工 Accept")
    asub = p_adr.add_subparsers(dest="action")
    ad = asub.add_parser("draft", help="生成 fe-ui / be-ui / api 三域 Proposed ADR")
    add_common(ad, "requirement_id")
    al = asub.add_parser("list", help="列出需求 ADR")
    add_common(al, "requirement_id")
    aa = asub.add_parser("accept", help="人工 Accept ADR（需 confirm）")
    add_common(aa, "requirement_id")
    aa.add_argument("--adr", dest="adr_id", required=True)
    add_human(aa)

    p_sp = sub.add_parser("spec", help="Spec、自动 Review↔修复、人工 Review 归类、人工 Approve")
    ssub = p_sp.add_subparsers(dest="action")
    sp_show = ssub.add_parser("show", help="查看 Spec/Review 状态")
    add_common(sp_show, "requirement_id")
    sp_next = ssub.add_parser("next", help="人工确认下一步决定（需 confirm）")
    add_common(sp_next, "requirement_id")
    sp_next.add_argument("--decision", required=True)
    add_human(sp_next)
    sp_gen = ssub.add_parser("generate", help="生成 Spec（PRD/HLD/LLD）")
    add_common(sp_gen, "requirement_id")
    sp_ar = ssub.add_parser("auto-review", help="自动 Review Spec")
    add_common(sp_ar, "requirement_id")
    sp_fx = ssub.add_parser("fix", help="根据 blocker findings 修复 Spec")
    add_common(sp_fx, "requirement_id")
    sp_hr = ssub.add_parser("human-review", help="提交人工 Review 意见（生成归类建议）")
    add_common(sp_hr, "requirement_id")
    sp_hr.add_argument("--comment", required=True)
    sp_cl = ssub.add_parser("classify", help="人工确认归类（需 confirm）")
    add_common(sp_cl, "requirement_id")
    sp_cl.add_argument("--round", type=int, required=True)
    sp_cl.add_argument("--classification", required=True, choices=["spec-only", "adr-impacting"])
    add_human(sp_cl)
    sp_ap = ssub.add_parser("approve", help="人工 Approve Spec（需 confirm）")
    add_common(sp_ap, "requirement_id")
    add_human(sp_ap)

    p_pl = sub.add_parser("plan", help="Coding Plan 与 TDD Build")
    psub2 = p_pl.add_subparsers(dest="action")
    plg = psub2.add_parser("generate", help="生成 Coding Plan（YAML 依赖图）")
    add_common(plg, "requirement_id")
    pls = psub2.add_parser("start", help="启动 TDD Build（依赖图调度）")
    add_common(pls, "requirement_id")
    plsh = psub2.add_parser("show", help="查看 Build 任务与 TDD 证据")
    add_common(plsh, "requirement_id")

    p_rv = sub.add_parser("review", help="Code Review↔修复 与 开发报告")
    vsub = p_rv.add_subparsers(dest="action")
    vr = vsub.add_parser("run", help="执行 Code Review（全新 Sub-Agent）")
    add_common(vr, "requirement_id")
    vf = vsub.add_parser("fix", help="修复 Code Review blocker（重跑测试）")
    add_common(vf, "requirement_id")
    vl = vsub.add_parser("list", help="查看 Code Review 轮次")
    add_common(vl, "requirement_id")

    p_rp = sub.add_parser("report", help="开发报告与人工验收")
    psub3 = p_rp.add_subparsers(dest="action")
    rpg = psub3.add_parser("generate", help="生成开发报告（含 Unresolved Issues）")
    add_common(rpg, "requirement_id")
    rps = psub3.add_parser("show", help="查看开发报告内容")
    add_common(rps, "requirement_id")
    rpa = psub3.add_parser("accept", help="人工最终验收（需 confirm）")
    add_common(rpa, "requirement_id")
    add_human(rpa)
    rpa.add_argument("--waive-unresolved", dest="waive_unresolved", action="store_true")
    rpa.add_argument("--note", default=None)

    p_run = sub.add_parser("run", help="运行单个 Task（同 task run）")
    p_run.add_argument("--task", dest="task_id", required=True)
    p_run.add_argument("--max-steps", dest="max_steps", type=int, default=8)
    p_run.add_argument("--data-dir", default=None)
    p_run.add_argument("--json", action="store_true")

    p_status = sub.add_parser("status", help="项目/需求总览")
    p_status.add_argument("--project", default=None)
    p_status.add_argument("--requirement", dest="requirement_id", default=None)
    p_status.add_argument("--data-dir", default=None)
    p_status.add_argument("--json", action="store_true")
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
        dd = _data_dir(args)
        as_json = bool(getattr(args, "json", False))

        def out(res, code=0):
            _print(res, as_json)
            return code

        if args.cmd == "requirement":
            if args.action == "create":
                res = fd.create_requirement(dd, args.project, {"title": args.title, "content": args.content, "auto_research": not args.no_research})
                return out({"ok": True, **res})
            if args.action == "list":
                return out({"ok": True, "project_id": args.project, "requirements": fd.list_requirements(dd, args.project)})
            if args.action == "show":
                return out({"ok": True, "requirement": fd.get_requirement(dd, args.requirement_id)})
            if args.action == "artifacts":
                req = fd.get_requirement(dd, args.requirement_id)
                proj = get_project(dd, req["project_id"])
                from pathlib import Path
                local = Path(proj["local_dir"]).resolve()
                paths = {"research": req.get("research_path") or f"docs/research/{args.requirement_id}.md", "grill": f"docs/grill/{args.requirement_id}.md", "spec": req.get("spec_path") or f"docs/spec/{args.requirement_id}.md", "coding_plan": bd._plan_path(args.requirement_id), "report": f"docs/reports/{args.requirement_id}.md"}
                arts = []
                for kind, rel in paths.items():
                    p = (local / rel).resolve()
                    ok = p.is_file() and p.is_relative_to(local)
                    arts.append({"kind": kind, "path": rel, "exists": bool(ok), "content": p.read_text(encoding="utf-8", errors="replace")[:20000] if ok else None})
                for a in fd._adr_rows(dd, args.requirement_id):
                    p = (local / a["path"]).resolve()
                    ok = p.is_file() and p.is_relative_to(local)
                    arts.append({"kind": "adr", "path": a["path"], "exists": bool(ok), "content": p.read_text(encoding="utf-8", errors="replace")[:20000] if ok else None})
                return out({"ok": True, "requirement_id": args.requirement_id, "stage": req["stage"], "artifacts": arts})
            if args.action == "accept":
                return out({"ok": True, **bd.accept_requirement(dd, args.requirement_id, {"by": args.by, "confirm": args.confirm, "waive_unresolved": args.waive_unresolved, "note": args.note})})
        if args.cmd == "grill":
            if args.action == "questions":
                return out({"ok": True, **fd.next_grill_questions(dd, args.requirement_id)})
            if args.action == "answer":
                raw = json.loads(args.answers)
                if isinstance(raw, dict):
                    existing = fd.get_grill(dd, args.requirement_id)
                    qs = (existing.get("questions") or [])
                    qmap = {q["dimension"]: q.get("question", "") for q in qs}
                    answers = [{"dimension": k, "question": qmap.get(k, k), "answer": str(v)} for k, v in raw.items()]
                else:
                    answers = raw
                return out({"ok": True, **fd.answer_grill(dd, args.requirement_id, {"round": args.round, "answers": answers})})
            if args.action == "finish":
                return out({"ok": True, **fd.finish_grill(dd, args.requirement_id, {"skip": bool(args.skip)})})
            if args.action == "show":
                return out({"ok": True, **fd.get_grill(dd, args.requirement_id)})
        if args.cmd == "adr":
            if args.action == "draft":
                return out({"ok": True, **fd.draft_adrs(dd, args.requirement_id)})
            if args.action == "list":
                return out({"ok": True, **fd.list_adrs(dd, args.requirement_id)})
            if args.action == "accept":
                return out({"ok": True, **fd.accept_adr(dd, args.requirement_id, args.adr_id, {"by": args.by, "confirm": args.confirm})})
        if args.cmd == "spec":
            if args.action == "show":
                return out({"ok": True, **fd.get_spec(dd, args.requirement_id)})
            if args.action == "next":
                return out({"ok": True, **fd.confirm_next_decision(dd, args.requirement_id, {"decision": args.decision, "by": args.by, "confirm": args.confirm})})
            if args.action == "generate":
                return out({"ok": True, **fd.generate_spec(dd, args.requirement_id)})
            if args.action == "auto-review":
                return out({"ok": True, **fd.auto_review_spec(dd, args.requirement_id)})
            if args.action == "fix":
                return out({"ok": True, **fd.fix_spec(dd, args.requirement_id)})
            if args.action == "human-review":
                return out({"ok": True, **fd.request_human_spec_review(dd, args.requirement_id, {"comment": args.comment})})
            if args.action == "classify":
                return out({"ok": True, **fd.confirm_human_spec_review(dd, args.requirement_id, {"round": args.round, "classification": args.classification, "by": args.by, "confirm": args.confirm})})
            if args.action == "approve":
                return out({"ok": True, **fd.approve_spec(dd, args.requirement_id, {"by": args.by, "confirm": args.confirm})})
        if args.cmd == "plan":
            if args.action == "generate":
                return out({"ok": True, **bd.generate_coding_plan(dd, args.requirement_id)})
            if args.action == "start":
                res = bd.start_build(dd, args.requirement_id)
                return out({"ok": True, **res}, 0 if res.get("stage") == "code_review" else 1)
            if args.action == "show":
                return out({"ok": True, **bd.get_build(dd, args.requirement_id)})
        if args.cmd == "review":
            if args.action == "run":
                return out({"ok": True, **bd.code_review(dd, args.requirement_id)})
            if args.action == "fix":
                return out({"ok": True, **bd.fix_code_review(dd, args.requirement_id)})
            if args.action == "list":
                return out({"ok": True, **bd.get_code_reviews(dd, args.requirement_id)})
        if args.cmd == "report":
            if args.action == "generate":
                return out({"ok": True, **bd.generate_report(dd, args.requirement_id)})
            if args.action == "show":
                req = fd.get_requirement(dd, args.requirement_id)
                proj = get_project(dd, req["project_id"])
                from pathlib import Path
                rel = f"docs/reports/{args.requirement_id}.md"
                p = Path(proj["local_dir"]).resolve() / rel
                content = p.read_text(encoding="utf-8", errors="replace") if p.is_file() else None
                return out({"ok": True, "requirement_id": args.requirement_id, "path": rel, "exists": content is not None, "content": content}, 0 if content is not None else 1)
            if args.action == "accept":
                return out({"ok": True, **bd.accept_requirement(dd, args.requirement_id, {"by": args.by, "confirm": args.confirm, "waive_unresolved": args.waive_unresolved, "note": args.note})})
        if args.cmd == "run":
            task = get_task(dd, args.task_id)
            res = run_task(dd, task["project_id"], args.task_id, max_steps=args.max_steps)
            return out({"ok": True, "result": res}, 0 if res["status"] == "succeeded" else 1)
        if args.cmd == "status":
            res = {"ok": True}
            if args.project:
                proj = get_project(dd, args.project)
                res["project"] = proj
                res["tasks"] = list_tasks(dd, args.project)
                res["requirements"] = fd.list_requirements(dd, args.project)
            if args.requirement_id:
                req = fd.get_requirement(dd, args.requirement_id)
                res["requirement"] = req
                res["adrs"] = fd.list_adrs(dd, args.requirement_id)["adrs"]
                res["spec"] = fd.get_spec(dd, args.requirement_id)
                res["code_review"] = bd.get_code_reviews(dd, args.requirement_id)
            return out(res)
        if args.cmd == "settings" and getattr(args, "action", None) in ("show", "update"):
            if args.action == "show":
                return out({"ok": True, "settings": get_settings(dd)})
            body = {}
            if args.max_concurrency is not None:
                body["max_concurrency"] = args.max_concurrency
            if args.default_llm_profile_id is not None:
                body["default_llm_profile_id"] = args.default_llm_profile_id
            return out({"ok": True, "settings": update_settings(dd, body)})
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
