# brief.md 格式速查（brief-griller）

权威定义见 `specs/README.md §1`；本文件只是速查表。

## Frontmatter

```yaml
---
brief_version: 1
feature: data-table          # = 目录名（D3=B：<feature>-<platform>）
platforms: [web]             # 必填数组：web|macos|windows|linux|android|ios
status: ready                # draft | grilling | ready
grill_rounds: 1              # 0–2
created: 2025-01-01
updated: 2025-01-01
---
```

## 章节顺序（固定）

1. `## 1. Problem`
2. `## 2. Users & Scenarios`
3. `## 3. Scope` → `### In scope` / `### Out of scope`
4. `## 4. Acceptance Criteria` → `- [ ] AC1: ...`
5. `## 5. Decisions` → 表格 `ID | Question | Decision | Source | Confidence`
6. `## 6. Assumptions`
7. `## 7. Component Hints`

## ASSUMPTION 标记（逐字匹配）

```
- ASSUMPTION A1: <内容> — default: <默认做法> — confidence: high
```

- 分隔符是 em dash `—`（U+2014），前后各一个空格
- `Source` 只能是 `user` 或 `A<n>`
- 无假设时写 `（无）`

## Lint 会拒绝的情况

- 章节缺失或乱序；§1–§3 为空
- 没有 AC；AC 编号重复
- §1–§4 或 Decision 列出现 `TBD` / `TODO` / `???`
- ASSUMPTION 格式不符；孤儿假设；Source 引用不存在的 `A<n>`
- `status: ready` 但 `grill_rounds > 2`

## 检查命令

```bash
node scripts/brief-lint.mjs specs/<feature>/brief.md
```
