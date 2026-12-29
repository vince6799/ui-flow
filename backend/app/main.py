"""FastAPI 应用工厂（M13.1）：本地服务，token + CSRF + 同源校验；项目与设置 API。"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import secrets
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import __version__
from .db import connect, ensure_data_dir, init_db
from .errors import AppError
from .profiles import add_profile, check_profile, get_settings, list_profiles, update_settings
from .projects import check_project, create_project, get_project, list_projects
from .tasks import create_task, get_task, list_task_runs, list_tasks, run_task
from . import build as bd
from . import full_dev as fd


class ProjectIn(BaseModel):
    name: Optional[str] = None
    local_dir: str
    remote_url: Optional[str] = None
    llm_profile_id: Optional[str] = None


class ProfileIn(BaseModel):
    name: str
    base_url: str
    model: str
    api_key: Optional[str] = ""
    supports_tools: bool = True
    is_default: bool = False


class SettingsIn(BaseModel):
    max_concurrency: Optional[int] = None
    default_llm_profile_id: Optional[str] = None


class TaskIn(BaseModel):
    title: str
    prompt: Optional[str] = None
    files: Optional[list[str]] = None
    depends_on: Optional[list[str]] = None
    allowed_commands: Optional[list[str]] = None


class TaskRunIn(BaseModel):
    max_steps: int = 8


class RequirementIn(BaseModel):
    title: str
    content: str = ""
    auto_research: bool = True


class GrillAnswersIn(BaseModel):
    round: int
    answers: list[dict]


class GrillFinishIn(BaseModel):
    skip: bool = False


class AdrAcceptIn(BaseModel):
    by: str
    confirm: Optional[str] = None


class NextDecisionIn(BaseModel):
    decision: str
    by: str
    confirm: Optional[str] = None


class SpecHumanReviewIn(BaseModel):
    comment: str


class SpecReviewConfirmIn(BaseModel):
    round: int
    by: str
    confirm: Optional[str] = None
    classification: Optional[str] = None


class HumanActionIn(BaseModel):
    by: str
    confirm: Optional[str] = None
    waive_unresolved: bool = False
    note: Optional[str] = None


def create_app(data_dir: str | None = None, token: str | None = None) -> FastAPI:
    """创建 FastAPI app。data_dir 为平台运行状态目录（默认 ~/.code-agent-studio）；token 缺省取 CODE_AGENT_TOKEN 或随机生成。"""
    resolved_dir = str(ensure_data_dir(data_dir))
    init_db(resolved_dir)
    session_token = token or os.environ.get("CODE_AGENT_TOKEN") or secrets.token_hex(24)
    csrf = hashlib.sha256(f"code-agent-csrf:{session_token}".encode()).hexdigest()[:24]

    app = FastAPI(title="Code Agent Platform", version=__version__)
    app.state.data_dir = resolved_dir
    app.state.token = session_token
    app.state.csrf = csrf

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError):
        return JSONResponse(status_code=exc.status, content={"ok": False, "code": exc.code, "error": exc.message})

    @app.exception_handler(RequestValidationError)
    async def handle_validation(_request: Request, exc: RequestValidationError):
        return JSONResponse(status_code=422, content={"ok": False, "code": "VALIDATION_ERROR", "error": "请求体校验失败", "details": exc.errors()})

    async def require_auth(request: Request):
        supplied = request.headers.get("x-platform-token")
        auth = request.headers.get("authorization") or ""
        if not supplied and auth.startswith("Bearer "):
            supplied = auth[7:]
        if not supplied or not hmac.compare_digest(str(supplied), session_token):
            raise AppError(401, "UNAUTHORIZED", "缺少或错误的会话 token")
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            host = request.headers.get("host")
            if origin and host and origin not in (f"http://{host}", f"https://{host}"):
                raise AppError(403, "BAD_ORIGIN", "Origin 不同源，拒绝写操作")
            if request.headers.get("x-csrf-token") != csrf:
                raise AppError(403, "CSRF_REQUIRED", "缺少或错误的 X-CSRF-Token（先在 /api/session 获取）")

    @app.get("/api/health")
    def health():
        return {"ok": True, "name": "code-agent-platform", "version": __version__}

    router = APIRouter(prefix="/api", dependencies=[Depends(require_auth)])

    @router.get("/session")
    def session():
        return {"ok": True, "csrf": csrf, "platform_version": __version__, "data_dir": resolved_dir}

    @router.get("/projects")
    def projects_list():
        return {"ok": True, "projects": list_projects(resolved_dir)}

    @router.post("/projects", status_code=201)
    def projects_create(body: ProjectIn):
        p = create_project(resolved_dir, body.model_dump())
        return {"ok": True, "project": p}

    @router.get("/projects/{project_id}")
    def projects_show(project_id: str):
        return {"ok": True, "project": get_project(resolved_dir, project_id)}

    @router.post("/projects/{project_id}/check")
    def projects_check(project_id: str):
        res = check_project(resolved_dir, project_id)
        return {"ok": bool(res["ok"]), "project_id": res["project_id"], "local_dir": res["local_dir"], "checks": res["checks"]}

    @router.get("/settings")
    def settings_get():
        return {"ok": True, "settings": get_settings(resolved_dir)}

    @router.post("/settings")
    def settings_update(body: SettingsIn):
        s = update_settings(resolved_dir, body.model_dump(exclude_none=True))
        return {"ok": True, "settings": s}

    @router.get("/projects/{project_id}/tasks")
    def project_tasks(project_id: str):
        return {"ok": True, "project_id": project_id, "tasks": list_tasks(resolved_dir, project_id)}

    @router.post("/projects/{project_id}/tasks", status_code=201)
    def project_tasks_create(project_id: str, body: TaskIn):
        task = create_task(resolved_dir, project_id, body.model_dump(exclude_none=True))
        return {"ok": True, "task": task}

    @router.get("/tasks/{task_id}")
    def task_show(task_id: str):
        task = get_task(resolved_dir, task_id)
        return {"ok": True, "task": task, "runs": list_task_runs(resolved_dir, task_id)}

    @router.post("/tasks/{task_id}/run")
    def task_run(task_id: str, body: TaskRunIn | None = None):
        task = get_task(resolved_dir, task_id)
        max_steps = body.max_steps if body is not None else 8
        res = run_task(resolved_dir, task["project_id"], task_id, max_steps=max_steps)
        return {"ok": True, "result": res}

    # ---- full-dev S0–S3（M14.1）----
    @router.post("/projects/{project_id}/requirements", status_code=201)
    def requirements_create(project_id: str, body: RequirementIn):
        res = fd.create_requirement(resolved_dir, project_id, body.model_dump())
        return {"ok": True, **res}

    @router.get("/projects/{project_id}/requirements")
    def requirements_list(project_id: str):
        return {"ok": True, "project_id": project_id, "requirements": fd.list_requirements(resolved_dir, project_id)}

    @router.get("/requirements/{requirement_id}")
    def requirement_show(requirement_id: str):
        return {"ok": True, "requirement": fd.get_requirement(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/research")
    def requirement_research(requirement_id: str):
        return {"ok": True, **fd.research_requirement(resolved_dir, requirement_id)}

    @router.get("/requirements/{requirement_id}/grill")
    def grill_show(requirement_id: str):
        return {"ok": True, **fd.get_grill(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/grill/questions")
    def grill_questions(requirement_id: str):
        return {"ok": True, **fd.next_grill_questions(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/grill/answers")
    def grill_answers(requirement_id: str, body: GrillAnswersIn):
        return {"ok": True, **fd.answer_grill(resolved_dir, requirement_id, body.model_dump())}

    @router.post("/requirements/{requirement_id}/grill/finish")
    def grill_finish(requirement_id: str, body: GrillFinishIn | None = None):
        return {"ok": True, **fd.finish_grill(resolved_dir, requirement_id, body.model_dump() if body else {"skip": False})}

    @router.post("/requirements/{requirement_id}/adr/draft")
    def adr_draft(requirement_id: str):
        return {"ok": True, **fd.draft_adrs(resolved_dir, requirement_id)}

    @router.get("/requirements/{requirement_id}/adrs")
    def adr_list(requirement_id: str):
        return {"ok": True, **fd.list_adrs(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/adrs/{adr_id}/accept")
    def adr_accept(requirement_id: str, adr_id: str, body: AdrAcceptIn):
        return {"ok": True, **fd.accept_adr(resolved_dir, requirement_id, adr_id, body.model_dump())}

    # ---- full-dev S4–S7（M14.2）：下一步决定 / Spec / 自动 Review ↔ 修复 / 人工 Review 归类 / 人工 Approve ----
    @router.get("/requirements/{requirement_id}/spec")
    def spec_show(requirement_id: str):
        return {"ok": True, **fd.get_spec(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/spec/next-decision")
    def spec_next_decision(requirement_id: str, body: NextDecisionIn):
        return {"ok": True, **fd.confirm_next_decision(resolved_dir, requirement_id, body.model_dump())}

    @router.post("/requirements/{requirement_id}/spec/generate")
    def spec_generate(requirement_id: str):
        return {"ok": True, **fd.generate_spec(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/spec/auto-review")
    def spec_auto_review(requirement_id: str):
        return {"ok": True, **fd.auto_review_spec(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/spec/fix")
    def spec_fix(requirement_id: str):
        return {"ok": True, **fd.fix_spec(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/spec/human-review")
    def spec_human_review(requirement_id: str, body: SpecHumanReviewIn):
        return {"ok": True, **fd.request_human_spec_review(resolved_dir, requirement_id, body.model_dump())}

    @router.post("/requirements/{requirement_id}/spec/human-review/confirm")
    def spec_human_review_confirm(requirement_id: str, body: SpecReviewConfirmIn):
        return {"ok": True, **fd.confirm_human_spec_review(resolved_dir, requirement_id, body.model_dump())}

    @router.post("/requirements/{requirement_id}/spec/approve")
    def spec_approve(requirement_id: str, body: HumanActionIn):
        return {"ok": True, **fd.approve_spec(resolved_dir, requirement_id, body.model_dump())}

    @router.post("/requirements/{requirement_id}/build/plan")
    def build_plan(requirement_id: str):
        return {"ok": True, **bd.generate_coding_plan(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/build/start")
    def build_start(requirement_id: str):
        return {"ok": True, **bd.start_build(resolved_dir, requirement_id)}

    @router.get("/requirements/{requirement_id}/build")
    def build_get(requirement_id: str):
        return {"ok": True, **bd.get_build(resolved_dir, requirement_id)}

    @router.get("/requirements/{requirement_id}/code-review")
    def code_review_get(requirement_id: str):
        return {"ok": True, **bd.get_code_reviews(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/code-review")
    def code_review_run(requirement_id: str):
        return {"ok": True, **bd.code_review(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/code-review/fix")
    def code_review_fix(requirement_id: str):
        return {"ok": True, **bd.fix_code_review(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/report")
    def report_generate(requirement_id: str):
        return {"ok": True, **bd.generate_report(resolved_dir, requirement_id)}

    @router.post("/requirements/{requirement_id}/accept")
    def requirement_accept(requirement_id: str, body: HumanActionIn):
        return {"ok": True, **bd.accept_requirement(resolved_dir, requirement_id, body.model_dump())}

    def _events_rows(project_id: str, since: int = 0, limit: int = 200, requirement_id: str | None = None) -> list[dict]:
        get_project(resolved_dir, project_id)
        conn = connect(resolved_dir)
        try:
            req_task_ids: set[str] = set()
            if requirement_id:
                rows = conn.execute("SELECT * FROM events WHERE project_id = ? AND id > ? ORDER BY id", (project_id, int(since))).fetchall()
                req_task_ids = {r["id"] for r in conn.execute("SELECT id FROM tasks WHERE requirement_id = ?", (requirement_id,)).fetchall()}
            else:
                rows = conn.execute("SELECT * FROM events WHERE project_id = ? AND id > ? ORDER BY id LIMIT ?", (project_id, int(since), int(limit))).fetchall()
        finally:
            conn.close()
        out = []
        for r in rows:
            d = dict(r)
            try:
                d["payload"] = json.loads(d.get("payload") or "{}")
            except Exception:
                d["payload"] = {}
            if requirement_id:
                payload_req = d["payload"].get("requirement_id") == requirement_id
                payload_task = d["payload"].get("task_id") in req_task_ids if req_task_ids else False
                if not payload_req and not payload_task:
                    continue
            out.append(d)
        return out[: int(limit)]

    @router.get("/projects/{project_id}/events")
    def events_list(project_id: str, since: int = 0, limit: int = 200, requirement_id: Optional[str] = None):
        return {"ok": True, "project_id": project_id, "events": _events_rows(project_id, since, limit, requirement_id)}

    @router.get("/projects/{project_id}/events/stream")
    async def events_stream(project_id: str, since: int = 0, follow: int = 1):
        get_project(resolved_dir, project_id)

        async def gen():
            cursor = int(since)
            idle = 0
            while True:
                evs = await asyncio.to_thread(_events_rows, project_id, cursor, 500, None)
                for ev in evs:
                    cursor = ev["id"]
                    yield f"event: platform\ndata: {json.dumps(ev, ensure_ascii=False)}\n\n"
                if not follow:
                    break
                if evs:
                    idle = 0
                    continue
                idle += 1
                if idle % 20 == 0:
                    yield ": ping\n\n"
                await asyncio.sleep(0.5)

        return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    @router.get("/requirements/{requirement_id}/artifacts")
    def requirement_artifacts(requirement_id: str):
        req = fd.get_requirement(resolved_dir, requirement_id)
        project = get_project(resolved_dir, req["project_id"])
        local = Path(project["local_dir"]).resolve()
        items: list[tuple[str, str]] = []

        def add(kind: str, rel: str | None):
            if rel and (kind, rel) not in items:
                items.append((kind, rel))

        add("research", req.get("research_path") or f"docs/research/{requirement_id}.md")
        add("grill", f"docs/grill/{requirement_id}.md")
        for a in fd._adr_rows(resolved_dir, requirement_id):
            add("adr", a["path"])
        add("spec", req.get("spec_path") or f"docs/spec/{requirement_id}.md")
        add("coding_plan", bd._plan_path(requirement_id))
        for r in fd._round_rows(resolved_dir, requirement_id, ["spec_auto_review", "human_spec_review", "spec_fix", "report"]):
            rel = r.get("findings_path")
            kind = "report" if r["stage"] == "report" else ("human_review" if r["stage"] == "human_spec_review" else ("spec_fix" if r["stage"] == "spec_fix" else "spec_review"))
            add(kind, rel)
        for r in bd._json_rounds(resolved_dir, requirement_id, ["code_review"]):
            add("code_review", r.get("findings_path"))
        add("report", f"docs/reports/{requirement_id}.md")
        out = []
        for kind, rel in items:
            p = (local / rel.lstrip("/")).resolve()
            exists = p.is_file() and p.is_relative_to(local)
            content = None
            if exists:
                try:
                    content = p.read_text(encoding="utf-8", errors="replace")[:20000]
                except Exception:
                    content = None
            out.append({"kind": kind, "path": rel, "exists": bool(exists), "content": content})
        return {"ok": True, "requirement_id": requirement_id, "stage": req["stage"], "artifacts": out}

    @router.get("/settings/llm-profiles")
    def profiles_list():
        return {"ok": True, "llm_profiles": list_profiles(resolved_dir)}

    @router.post("/settings/llm-profiles", status_code=201)
    def profiles_create(body: ProfileIn):
        prof = add_profile(resolved_dir, body.model_dump())
        return {"ok": True, "profile": prof}

    @router.post("/settings/llm-profiles/{profile_id}/check")
    def profiles_check(profile_id: str):
        res = check_profile(resolved_dir, profile_id)
        return {"ok": bool(res["ok"]), "check": res}

    app.include_router(router)

    # M15.1：托管 React+Vite 前端构建产物（frontend/dist）；未构建时返回提示
    dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if dist.is_dir() and (dist / "index.html").is_file():
        assets = dist / "assets"
        if assets.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

        @app.get("/")
        def web_index():
            return FileResponse(str(dist / "index.html"))

        @app.get("/{full_path:path}")
        def web_spa(full_path: str):
            if full_path.startswith("api/"):
                raise AppError(404, "NOT_FOUND", "接口不存在")
            target = (dist / full_path).resolve()
            if target.is_file() and target.is_relative_to(dist.resolve()):
                return FileResponse(str(target))
            return FileResponse(str(dist / "index.html"))
    else:
        @app.get("/")
        def root_info():
            return JSONResponse({"ok": True, "name": "code-agent-platform", "version": __version__, "message": "frontend 尚未构建：cd frontend && npm install && npm run build"})
    return app


def serve(data_dir: str | None = None, host: str = "127.0.0.1", port: int = 8000, token: str | None = None):
    """启动本地服务（默认仅 127.0.0.1）。返回实际 token 供 CLI 打印。"""
    import uvicorn

    session_token = token or os.environ.get("CODE_AGENT_TOKEN") or secrets.token_hex(24)
    app = create_app(data_dir=data_dir, token=session_token)
    if host not in ("127.0.0.1", "localhost", "::1"):
        print(f"! 警告：正在监听 {host}（非本机回环地址），请仅在受信网络临时使用")
    print(f"code-agent serve 已启动：http://{host if host != '0.0.0.0' else '127.0.0.1'}:{port}")
    print(f"数据目录：{app.state.data_dir}")
    print(f"会话 token（一次性，请勿提供给 Agent）：{session_token}")
    uvicorn.run(app, host=host, port=port, log_level="warning")
    return session_token
