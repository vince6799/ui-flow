# 审批 / 打回 / 重跑 SOP（ui-gatekeeper）

状态机权威定义：`specs/README.md §2`。本文件是人工操作视角的 SOP。

## 1. 审批通过

```bash
node scripts/gate.mjs approve --feature <f> --by 张三 --variant V2 --checklist specs/<f>/checklist.md --comment "四态齐全"
```

- 需要在终端交互确认（输入 `yes`）
- 结果：`state=ui_approved`，`ui_approved=true`，`approved_variant=V2`
- 之后 `api/` 变更才被 `check-boundaries.mjs` 放行

## 2. 打回（审批前）

```bash
node scripts/gate.mjs reject --feature <f> --by 张三 --reason "错误态缺少重试入口，列顺序与 brief 不符"
```

- 结果：`state=draft`，`ui_approved=false`；`variants` 保留作历史
- 重跑：brief-to-variants 从 **新的 V<n>** 开始，不得复用 V1/V2

## 3. 打回（审批后 / 已接入 API 后）

```bash
node scripts/gate.mjs reject --feature <f> --by 张三 --reason "API 字段缺失导致 error 态无法渲染" --purge
```

- 结果：`state=draft`，`ui_approved=false`，`api_integration=null`
- `--purge` 会删除 `api_integration.files` 登记的所有 `api/` 文件，保证无脏产物
- 不加 `--purge` 时命令会列出待清理文件，由人工决定

## 4. 只重做 API 接入（保留审批）

```bash
node scripts/gate.mjs reintegrate --feature <f> --by 张三 --reason "接口路径变更，需重新映射" --purge
```

- 结果：`api_integrated → ui_approved`，`ui_approved` 保持 true

## 5. 撤销误审批

没有「直接撤销」命令。审批是审计记录，撤销 = 执行 `reject`（原因写明「误审批」）。

## 6. 常见问题

| 现象 | 原因 | 处理 |
|------|------|------|
| `HUMAN_REQUIRED` | Agent 试图执行 approve | 必须由人在终端运行 |
| `AGENT_NAME_REJECTED` | `--by` 填了 claude/codex 等 | 填真实姓名 |
| `ILLEGAL_TRANSITION` | 在 `draft` 状态执行 approve | 先 `ready` |
| `DUPLICATE_VARIANT` | 打回后复用了旧 ID | 新变体用 V<next> |
| 非交互环境无法确认 | CI/管道中运行 approve | 不要在 CI 审批；本地终端执行 |
