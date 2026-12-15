#!/usr/bin/env bash
# remote.sh 远端 URL 解析夹具：纯文本解析，不联网、不需要 git / gh / glab。
#
# 覆盖：github（scp / https）、gitlab（ssh:// 带用户 / 自建 + 端口 / scp-like）、
#       gitea、POSIX 本地路径、file:// 本地路径、Windows 盘符本地路径（C:/… 与 file:///C:/…）、
#       scp-like 单字母主机（git@h:/…，不是盘符），以及 <repo-id>（slug）拼接。
#
# 已知行为变化（见 docs/git-kit.md「跨平台」）：不带 user@ 的单字母主机 `h:/srv/repo.git`
# 与盘符 `C:/…` 在字符串上不可区分，本实现按盘符处理（解析为本地路径）。
#
# 用法：bash skills/git-kit/scripts/tests/remote-test.sh
# 退出码：0 全部通过 / 1 有失败断言。

set -u

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../lib/remote.sh
. "$TESTS_DIR/../lib/remote.sh"

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); printf 'ok   %s\n' "$1"; }
bad() {
  FAIL=$((FAIL + 1))
  printf 'FAIL %s\n' "$1"
  printf '     %s\n' "$2"
}

# check <url> <want_host> <want_path> <want_platform>
check() {
  local url="$1" want_host="$2" want_path="$3" want_platform="$4"
  local got_host got_path got_platform
  got_host="$(git_remote_host "$url")"
  got_path="$(git_remote_path "$url")"
  got_platform="$(git_remote_platform "$got_host")"
  if [ "$got_host" = "$want_host" ] && [ "$got_path" = "$want_path" ] && [ "$got_platform" = "$want_platform" ]; then
    ok "url: $url"
  else
    bad "url: $url" "实际 host=[$got_host] path=[$got_path] platform=[$got_platform]；期望 host=[$want_host] path=[$want_path] platform=[$want_platform]"
  fi
}

# check_slug <url> <want_slug>
check_slug() {
  local got
  got="$(git_remote_slug "$1")"
  if [ "$got" = "$2" ]; then ok "slug: $1 → $got"; else bad "slug: $1" "实际 [$got]，期望 [$2]"; fi
}

echo "== remote.sh 远端 URL 解析 =="

# github：scp-like 与 https
check "git@github.com:owner/repo.git" github.com owner/repo github
check "https://github.com/owner/repo.git" github.com owner/repo github

# gitlab：ssh:// 带用户、自建 + 端口、scp-like
check "ssh://git@gitlab.com/group/sub/repo.git" gitlab.com group/sub/repo gitlab
check "https://gitlab.example.com:8443/group/sub/repo.git" gitlab.example.com:8443 group/sub/repo gitlab
check "git@gitlab.example.com:group/sub/repo.git" gitlab.example.com group/sub/repo gitlab

# gitea（平台判定的第三类）
check "https://gitea.example.com/org/repo.git" gitea.example.com org/repo gitea

# scp-like 单字母主机（带 user@）：不是盘符，仍是远端
check "git@h:/srv/repo.git" h srv/repo unknown

# POSIX 本地路径
check "/srv/git/repo.git" "" srv/git/repo unknown
check "file:///srv/git/repo.git" "" srv/git/repo unknown

# Windows 盘符本地路径 → host 为空（与 POSIX 本地路径同义）
check "C:/repos/demo.git" "" repos/demo unknown
check "file:///C:/repos/demo.git" "" repos/demo unknown
check "C:/Users/team@github.com/org/demo.git" "" Users/team@github.com/org/demo unknown
check "file:///C:/Users/team@github.com/org/demo.git" "" Users/team@github.com/org/demo unknown
check 'C:\Users\team@company.com\demo.git' "" Users/team@company.com/demo unknown
check "/srv/team@github.com/demo.git" "" srv/team@github.com/demo unknown
check "https://github.com/owner/repo@dev.git" github.com owner/repo@dev github
check "github.com:owner/repo@dev.git" github.com owner/repo@dev github
# 已知行为变化：不带 user@ 的单字母主机按盘符（本地路径）处理
check "h:/srv/repo.git" "" srv/repo unknown

# <repo-id>：有 host 的拼 HOST/path；本地路径退化为纯 path（调用方应省略 --repo）
check_slug "git@github.com:owner/repo.git" github.com/owner/repo
check_slug "https://gitlab.example.com:8443/group/sub/repo.git" gitlab.example.com:8443/group/sub/repo
check_slug "C:/repos/demo.git" repos/demo

# ---------- 汇总 ----------
echo
if [ "$FAIL" -eq 0 ]; then
  echo "全部通过：${PASS} 条断言"
  exit 0
fi
echo "失败：${FAIL} 条（通过 ${PASS} 条）"
exit 1
