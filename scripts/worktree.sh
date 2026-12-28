#!/usr/bin/env bash
# 为某个功能创建独立 git worktree + 分支，供多 Agent 并行使用。
# 用法：bash scripts/worktree.sh <feature> [base=main]
# 环境变量：UI_FLOW_WT_DIR  指定 worktree 父目录（默认 ../<repo>-wt）
#
# 规范（specs/README.md §5）：
#   - 每个 worktree 只写 specs/<feature>/** 与 features/<feature>**
#   - packages/ui/** 与 design/tokens.css 的改动只能走独立 PR
#   - 合并前在 worktree 内执行 npm run check

set -euo pipefail

feature="${1:?用法: bash scripts/worktree.sh <feature> [base]}"
base="${2:-$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || echo main)}"
root="$(git rev-parse --show-toplevel)"
name="$(basename "$root")"
parent="${UI_FLOW_WT_DIR:-$root/../$name-wt}"
wt="$parent/$feature"
branch="feature/$feature"

if [[ ! "$feature" =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "feature 必须是 kebab-case：$feature" >&2
  exit 2
fi

if git show-ref --verify --quiet "refs/heads/$branch"; then
  git worktree add "$wt" "$branch" >/dev/null
else
  git worktree add -b "$branch" "$wt" "$base" >/dev/null
fi

# worktree 专属忽略规则，避免各分支的临时产物互相污染
exclude="$(git -C "$wt" rev-parse --git-path info/exclude)"
grep -q '^\.wt/$' "$exclude" 2>/dev/null || printf '.wt/\n*.log\n.DS_Store\n' >>"$exclude"

mkdir -p "$wt/specs/$feature" "$wt/features/$feature"
cat <<EOF
worktree 就绪
  路径   : ${wt}
  分支   : ${branch}（基于 ${base}）
  可写入 : specs/${feature}/** · features/${feature}/**
  禁止   : packages/ui/** · design/tokens.css · api/**（审批前）
下一步   : cd "${wt}" && node scripts/gate.mjs init --feature ${feature}
EOF
