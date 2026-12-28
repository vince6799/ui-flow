---
brief_version: 1
feature: "{{feature}}"
platforms: [web]   # web | macos | windows | linux | android | ios（D3=B 拆 feature 时单平台，命名 <feature>-<platform>）
status: draft
grill_rounds: 0
created: "{{today}}"
updated: "{{today}}"
---

# Brief: {{feature}}

## 1. Problem

<!-- 一段话说明要解决的用户问题，以及不做会怎样。禁止写 TBD。 -->

## 2. Users & Scenarios

- **Primary user**: 
- **Scenario 1**: 

## 3. Scope

### In scope

- 

### Out of scope

- 

## 4. Acceptance Criteria

- [ ] AC1: 
- [ ] AC2: 

## 5. Decisions

<!-- Source 列只能填 user（用户明确回答）或 A<n>（引用下方 Assumptions 的编号）。 -->

| ID | Question | Decision | Source | Confidence |
|----|----------|----------|--------|------------|
| D1 |  |  | user | - |

## 6. Assumptions

<!-- 格式固定：- ASSUMPTION A<n>: <假设内容> — default: <将按此默认实现> — confidence: high|medium|low -->
<!-- 每条 ASSUMPTION 必须在 Decisions 表中被某一行引用。无假设时保留本章节并写「（无）」。 -->

- ASSUMPTION A1:  — default:  — confidence: medium

## 7. Component Hints

<!-- 可选：提示 brief-to-variants 可能需要的组件与层级（Tonic / AntD Adapter / Custom）。 -->

- 
