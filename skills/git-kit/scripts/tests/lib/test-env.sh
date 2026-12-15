#!/usr/bin/env bash
# 测试用 PATH 工具：从本机实际位置拼最小 PATH，不写死 /usr/bin（Windows Git Bash 的 git 在 /cmd 或 /mingw64/bin）。
# 被 release-preflight-test.sh / release-verify-test.sh / remote-test.sh source。
# bash 3.2 兼容（macOS 自带）：不用 mapfile / 关联数组 / ${var,,}。

# 按 command -v 的实际位置收目录并去重。
# sleep 与 mkdir 必须在名单里：release-verify.sh 的 run_with_timeout 调 sleep，npm 回退调 mkdir；
# 漏了它们在当前机器只是「碰巧还能过」（/bin 或 /usr/bin 被别的工具带进来），不该赌这个。
git_kit_tool_path() {
  local dirs="" c p d
  for c in git awk sed grep tr head cut mktemp rm cat mkdir date sleep sort dirname env bash sh uname id; do
    p="$(command -v "$c" 2>/dev/null || true)"
    [ -n "$p" ] || continue
    d="$(dirname "$p")"
    case ":$dirs:" in *":$d:"*) ;; *) dirs="${dirs}${dirs:+:}$d" ;; esac
  done
  printf '%s' "$dirs"
}

# 「CLI 缺失」用例要真的没有 gh/glab：把含它们的目录从工具 PATH 里剔除。
# 必须同时认 .exe —— Windows 上的二进制是 gh.exe，只查 gh 会漏。
# 用 while-read 而不是 for $(...)：目录名可能含空格（Program Files）。
git_kit_no_cli_path() {
  local out="" d
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    if [ -x "$d/gh" ] || [ -x "$d/gh.exe" ] || [ -x "$d/glab" ] || [ -x "$d/glab.exe" ]; then continue; fi
    out="${out}${out:+:}$d"
  done <<EOF
$(git_kit_tool_path | tr ':' '\n')
EOF
  printf '%s' "$out"
}
