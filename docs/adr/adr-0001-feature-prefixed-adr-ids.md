---
adr: "adr-0001"
title: "ADR 编号使用 feature 前缀防冲突（<feature>-<NNNN>）"
status: accepted
date: 2025-01-04
deciders: [vince6799]
related: [M11]
---

# ADR-adr-0001：ADR 编号使用 feature 前缀防冲突

## 背景与问题

原 ADR 编号为全局连续 `NNNN`（0001、0002…）：并行分支/多个 Agent 同时新增 ADR 时都会占用「下一个号码」，合并必然冲突且需要手工重排编号；不同主题（feature）的 ADR 无法独立维护。

## 约束

- 编号方案需与文件名、frontmatter `adr`、替代链（supersedes/superseded_by）、索引一致可校验；
- 兼容已回填的 8 篇 ADR（迁移后引用关系仍可读）；
- 零依赖校验（Node），保持 `check-adr` 的既有检查项。

## 候选方案

### 方案 A：`<feature>-<NNNN>-<slug>.md`，同一 feature 内序号从 0001 递增（已采纳）

- 说明：`feature` 为 kebab-case 主题/功能名（如 `gate`、`tier`、`platform`、`portal`、`adr`）；frontmatter `adr: "<feature>-<NNNN>"` 与文件编号一致；同一 feature 内连续、跨 feature 允许相同序号；替代链引用完整编号（如 `gate-0002`）。
- 优点：不同 feature/分支天然不抢号；冲突面缩小到同一主题；索引与引用更可读。
- 缺点：需要按 feature 维护连续序号（校验已强制）；已回填 ADR 需重命名一次。

### 方案 B：全局编号 + 合并时重新分配（被拒）

- 说明：保持 0001、0002… 全局连续，合并冲突时人工/脚本重排并更新所有引用。
- 优点：编号完全扁平。
- 缺点：并行开发下每次合并都可能改号与改引用；历史链接失效。
- 被拒原因：无法从机制上避免冲突，且重排成本随 ADR 数量增长。

### 方案 C：日期前缀（YYYYMMDD-slug）（被拒）

- 说明：用日期替代序号。
- 优点：无需协调序号。
- 缺点：同一天多篇仍冲突；失去连续序号可读性；与替代链定位不直观。
- 被拒原因：仍未解决同主题并行新增的冲突。

## 决策

采用方案 A：ADR 编号为 `<feature>-<NNNN>`（如 `gate-0001`、`adr-0001`），文件名 `<feature>-<NNNN>-<slug>.md`；同一 feature 内序号从 0001 连续递增，跨 feature 允许重复序号；`supersedes`/`superseded_by` 使用完整编号。现有 8 篇回填 ADR 同步迁移：`gate-0001`、`tier-0001`、`init-0001`、`platform-0001`、`tokens-0001`、`contracts-0001`、`portal-0001`、`toolkit-0001`。

## 后果

### 正面

- 不同 feature/分支新增 ADR 不再争抢同一个全局号码，合并冲突大幅降低；
- 编号自带主题语义，索引可读性提升；
- 校验按 feature 独立连续，仍能发现漏号/重复。

### 负面 / 风险

- 同一 feature 下并行新增仍需协调序号（冲突面已从全局缩小到单一主题）；
- 旧编号（0001–0008）需一次性重命名迁移，已有外部链接需同步更新。

## 迁移与兼容

- 已回填仓库内 8 篇 ADR 重命名并更新 frontmatter `adr`；`docs/adr/README.md` 索引用 `check-adr --sync-index` 重新生成；README/troubleshooting/PR 模板同步新格式。
- `check-adr` 校验规则更新（`ADR_FILE_RE` / `ADR_ID_RE`、按 feature 分组连续性、`--changed` 覆盖正则）；无数据协议（brief/gate）变更。

## 回滚

回退为全局 `NNNN` 编号需反向重命名并把 `validateAdrDir` 改回全局连续校验（需新 ADR 记录）；已产生的引用改回纯数字编号。
