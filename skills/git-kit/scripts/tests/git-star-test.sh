#!/usr/bin/env bash
# 离线验证传给 gh 的 API 端点和 Windows CRLF 输出，不使用本机登录态。
set -euo pipefail
TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/gh" <<'STUB'
#!/usr/bin/env bash
case "$1 $2" in
  'auth status') exit 0 ;;
  'api --paginate')
    # 前导 / 会触发 MSYS 路径转换。要求脚本从源头传相对端点。
    for arg in "$@"; do
      if [ "$arg" = user/starred ]; then
        printf 'team/demo\thttps://example.invalid/demo\tPython\t80\tpython\tExample\r\n'
        exit 0
      fi
    done
    echo "未收到相对端点 user/starred" >&2 ;;
esac
exit 1
STUB
chmod +x "$TMP/gh"
PATH="$TMP:$PATH" bash "$TESTS_DIR/../git-star.sh" -o "$TMP/stars.md"
grep -Fq '[team/demo](https://example.invalid/demo)' "$TMP/stars.md"
if grep -q $'\r' "$TMP/stars.md"; then echo "表格仍包含 CR" >&2; exit 1; fi
echo "通过：Star API 端点和表格换行"
