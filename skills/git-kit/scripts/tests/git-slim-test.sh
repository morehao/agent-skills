#!/usr/bin/env bash
# 只在一次性克隆里瘦身，不读取用户仓库或访问网络。
set -euo pipefail
TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
(
  cd "$TMP"
  git init -q -b main source
  git -C source -c user.name=fixture -c user.email=fixture@example.invalid \
    commit -qm 'init' --allow-empty
  git -C source branch feature/v1.2
  git -C source branch feature/v1x2
  git clone -q --no-local source clone
  cd clone
  git config user.name reader
  git config user.email reader@example.invalid
  git checkout -q feature/v1.2
  git pack-refs --all

  # 当前分支和默认分支不同，两者都应可解析；相似名称的嵌套分支应被清理。
  bash "$TESTS_DIR/../git-slim.sh" 7
  test "$(git rev-parse --verify origin/feature/v1.2)" = "$(git rev-parse HEAD)"
  test "$(git symbolic-ref refs/remotes/origin/HEAD)" = refs/remotes/origin/main
  git rev-parse --verify origin/HEAD >/dev/null
  if git show-ref --verify --quiet refs/remotes/origin/feature/v1x2; then
    echo '未清理其他远端跟踪分支' >&2
    exit 1
  fi
)
echo "通过：瘦身后当前分支和默认分支的跟踪引用完好"
