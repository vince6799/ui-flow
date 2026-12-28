# UI 验收清单：{{feature}}

> 关联 brief：`specs/{{feature}}/brief.md`　审批命令见 `ui-gatekeeper` Skill。
> 每一项必须附截图路径；任一项 FAIL 即执行 `gate.mjs reject`。

## 0. 元信息

| 项目 | 值 |
|------|----|
| 变体 ID | V_ |
| 变体路径 | features/{{feature}}/ui/<platform>/V_ |
| 四态截图 | empty: 　loading: 　error: 　success: |

## 1. 验收标准逐项核对（来自 brief §4）

| AC | 描述 | PASS/FAIL | 截图 | 备注 |
|----|------|-----------|------|------|
| AC1 |  |  |  |  |
| AC2 |  |  |  |  |

## 2. 四态覆盖

- [ ] empty：无数据时有明确空态，不是白屏
- [ ] loading：有加载反馈，布局不跳动
- [ ] error：错误态可读、可重试，不泄漏堆栈
- [ ] success：正常数据渲染与 brief 一致

## 3. 隔离与禁区

- [ ] `features/` 内无裸 `antd` / `@tonic-ui/*` 导入（`node scripts/scan-imports.mjs` 通过）
- [ ] 未改动 `packages/ui/` 与 `design/tokens.css`，或改动已在 `packages/ui/tiers.json` 登记
- [ ] 未新增 `api/` 目录或任何真实请求代码（变体阶段只允许 Mock）

## 4. 审批结论

- [ ] PASS → 由人工执行：`node scripts/gate.mjs approve --feature {{feature}} --by <你的名字> --variant V_`
- [ ] FAIL → 由人工执行：`node scripts/gate.mjs reject --feature {{feature}} --by <你的名字> --reason "<原因>" --purge`
