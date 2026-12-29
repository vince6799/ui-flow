---
adr: "portal-0002"
title: "Server Web 门户完整操作台：受控动作 API + Job 执行器 + 人工/Agent 动作隔离"
status: accepted
date: 2026-12-29
deciders: [vince6799]
related: [M12, "评估报告 P0-1"]
---

# ADR-portal-0002：Server Web 门户完整操作台

> 补记说明：M12 后端实现（`scripts/lib/jobs.mjs`、`scripts/lib/portal-data.mjs`、`scripts/server.mjs` 新端点）先于本 ADR 入库（提交 `8d65fcf`），评估报告列为 P0-1 治理欠账；本 ADR 回填记录其架构决策并在人工评审后补 Accepted。

## 背景与问题

M10 门户只支持浏览与 approve/reject。要让 Server Web UI 执行 ui-flow 完整操作（创建 feature、编辑/校验文档、运行 Skill、上传截图、ADR accept、integrate），需要把“文件与命令能力”暴露为受控 API，同时严格保持人工审批属性（Agent 不得自助 approve/accept）与门禁不变量。

## 约束

- 零新增运行时依赖（Node 内置模块）；仅监听 `127.0.0.1`；沿用 token + CSRF + 同源 Origin 校验；
- 人工动作（approve/reject/reintegrate/ADR accept）与 Agent 动作（Job 执行 Skill/确定性命令）严格分离；Job 子进程必须不继承会话 token；
- 所有写操作复用既有 `state-machine` / `contracts` / `approve` / `adr` 逻辑，结果字段与 CLI 一致；
- 禁止任意 shell；仅 allowlist action 与枚举 skill；路径/上传必须白名单。

## 候选方案

### 方案 A：确定性动作 API + 受控 Job 执行器 + 人工/Agent 动作隔离（已采纳）

- 说明：`scripts/lib/jobs.mjs`（action allowlist：`skill` 仅 6 个枚举 skill + `ready`/`previews-check`/`capture-run`/`adr-sync-index`/`integrate`；每 feature 串行队列、超时/取消、SSE 订阅、Agent adapter（配置 `agentRunner` 或探测 claude/codex/pi）、env 白名单、`runs/<node>/<jobId>.json` 持久化与深拷贝脱敏）；`scripts/lib/portal-data.mjs` 聚合 flow/history/conversations；`server.mjs` 新增创建 feature、docs 写入（lint/契约返回）、previews PNG 上传（base64 魔数/大小/路径校验）、`adr/accept`（人工 confirm）、`integrate`（复用 gate CLI）、`jobs`/`stream`/`cancel`、`GET /api/skills`；人工动作继续走 `approveFeature/rejectFeature`（confirm + token + CSRF + Agent 名黑名单）。
- 优点：复用同一状态机与契约；Agent 无 token 无法调用人工端点；可测试（jobs 7 例 + server-console 9 例）；零依赖。
- 缺点：为执行 Skill 需依赖本机 Agent CLI 或配置 `agentRunner`；实现与 ADR 倒置需治理补记（本文件）。

### 方案 B：前端直调 LLM API Key（被拒）

- 说明：浏览器保存 LLM Key 直接驱动 Skill 提示词，server 只做文件读写。
- 优点：无需 Job/CLI 适配。
- 缺点：密钥暴露在前端；重复实现 Skill 逻辑且跨 Agent 漂移；无 allowlist/沙箱/日志审计。
- 被拒原因：违背凭据最小暴露与门禁可审计要求。

### 方案 C：开放任意 shell 命令 API（被拒）

- 说明：门户直接提供受 token 保护的“执行命令”端点。
- 优点：实现最简单、能力无限。
- 缺点：路径/命令注入面巨大；Agent 借 token 或浏览器误操作可越权；不可测试、不可审计。
- 被拒原因：必须 allowlist（skill 枚举 + 确定性动作）并剥离子进程凭据。

## 决策

采用方案 A：M12 后端以确定性动作 API + 受控 Job 执行器实现；人工动作与 Agent 动作分权（Job 子进程 env 白名单、无会话 token；人工动作需 confirm + token + CSRF + 人工姓名）；所有写操作复用既有 lib；运行记录 `specs/<feature>/runs/<node>/<jobId>.json` 脱敏持久化；新增 `tests/jobs.test.mjs`（7 例）与 `tests/server-console.test.mjs`（9 例）。前端工作台（M12.4）与 E2E/文档（M12.5/M12.6）并入平台阶段（M15），本 ADR 只覆盖已交付的后端操作台能力。

## 后果

### 正面

- Web 门户可程序化执行完整 ui-flow 操作（除人工审批仍由人工确认）；
- 人工/Agent 隔离有多层测试（env 白名单、token 不落盘、Agent 名黑名单、confirm 字段）；
- Job 执行队列/超时/取消/SSE/持久化/脱敏可复用为平台任务执行器基础。

### 负面 / 风险

- 实现早于 ADR（本文件为补记）；
- 依赖本机 Agent CLI 或 `agentRunner` 配置，缺工具链时 Job 失败（明确报错）；
- 路径/上传/文档白名单需持续维护。

## 迁移与兼容

- 仅新增 API 与 `runs/` 持久化目录，不改 gate/协议 Schema；既有 approve/reject 行为不变；
- `GET /api/features/:f` 新增 `featureAdrs`；`/api/features/:f` 原有字段保持；
- 独立 `scripts/lib/jobs.mjs`/`portal-data.mjs` 可被 `packs/ui-flow` 与平台内核复用/参考（见 `adr-0005`）。

## 回滚

删除新增端点与 `jobs/server-console` 测试、移除 `runs/` 目录即可回到 M10 门户；需新增 ADR 记录。已产生的 `runs/*.json` 保留无害。
