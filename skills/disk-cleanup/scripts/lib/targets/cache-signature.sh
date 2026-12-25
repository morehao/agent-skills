#!/usr/bin/env bash
# 缓存目录的内容签名：名字会变（tmp.XXXXXX、.cache、.tmp/gocache），格式不会。
# 只在「名字/路径看起来不像缓存」时当证据用；签名不命中的一律不进候选。
[[ -n "${_DC_T_CACHE_SIGNATURE_LOADED:-}" ]] && return 0
_DC_T_CACHE_SIGNATURE_LOADED=1

# dc_is_go_build_cache <dir>：Go GOCACHE 的结构指纹。
# 条件：顶层至少有 16 个 00-ff 的十六进制分片目录，且浅层有 *-a 元数据文件、首行以 "v1 " 开头。
# 只读、不跟随符号链接、不写任何文件。
dc_is_go_build_cache() {
    local d="${1:-}" n=0 p b f line
    [[ -n "$d" && -d "$d" ]] || return 1
    [[ -d "$d/00" ]] || return 1
    for p in "$d"/*; do
        [[ -d "$p" ]] || continue
        b="${p##*/}"
        case "$b" in
            [0-9a-f][0-9a-f]) n=$((n + 1)) ;;
        esac
        [[ "$n" -ge 16 ]] && break
    done
    [[ "$n" -ge 16 ]] || return 1
    f=$(run_timeout "$DC_TIMEOUT_QUICK" find "$d" -mindepth 2 -maxdepth 2 -type f -name '*-a' -print -quit 2>/dev/null) || return 1
    [[ -n "$f" ]] || return 1
    IFS= read -r line < "$f" || true
    case "$line" in
        'v1 '*) return 0 ;;
    esac
    return 1
}

# dc_is_go_mod_cache <dir>：Go GOMODCACHE 的结构指纹。
# 条件：cache/download 下存在 *.ziphash 文件。
dc_is_go_mod_cache() {
    local d="${1:-}" f
    [[ -n "$d" && -d "$d/cache/download" ]] || return 1
    f=$(run_timeout "$DC_TIMEOUT_QUERY" find "$d/cache/download" -maxdepth 8 -type f -name '*.ziphash' -print -quit 2>/dev/null) || return 1
    [[ -n "$f" ]]
}
