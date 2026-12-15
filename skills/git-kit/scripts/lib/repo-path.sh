#!/usr/bin/env bash
# 预检和 CHANGELOG 写入共用。调用脚本提供 die，参数缺失也必须报错，不能退回自动探测。
git_kit_repo_file() {
  local option="$1" path="${2:-}"
  # Git 的 <rev>:<path> 统一用 /。实际写盘时保留 POSIX 文件名中的字面反斜杠。
  if [[ "$option" != --write || "$OSTYPE" == msys* || "$OSTYPE" == cygwin* || "$OSTYPE" == win32* ]]; then
    path="${path//\\//}"
  fi
  # 先剥掉前缀，再检查最终路径，避免 .\ 变成空值、./C:/ 绕过盘符检查。
  while [ "${path#./}" != "$path" ]; do path="${path#./}"; done
  case "$path" in
    ''|.|*/.|*/|*$'\n'*|*$'\r'*) die "$option 必须指定文件路径" ;;
    /*|[A-Za-z]:*)       die "$option 必须是仓内相对路径（当前：$path）" ;;
    ..|../*|*/../*|*/..) die "$option 不能跳出仓库（当前：$path）" ;;
  esac
  printf '%s' "$path"
}
