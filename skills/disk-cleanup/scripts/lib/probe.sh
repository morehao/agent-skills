#!/usr/bin/env bash
# 探测命令族：把「文件/App 现在是否真的在用」变成可判定的事实。
# 原则：探测不到 → 记为未知并被调用方按保守方向处理；绝不把未知当空闲。
[[ -n "${_DC_PROBE_LOADED:-}" ]] && return 0
_DC_PROBE_LOADED=1

DC_LSOF_MODE=""

# ---------- lsof 全量快照（在用判定提速） ----------
# 逐条 `lsof -- <path>` 的贵在「起进程 + 遍历所有进程」，查 1 个路径和查 2 万个一样贵
# （实测：1 次全量 lsof -nP -F pn 0.23s，逐条一次 0.19s；batching 2 万文件差 3 个数量级）。
# 所以一轮清理里只做一次全量枚举，把「此刻所有被打开的路径」存到快照文件，
# is_path_in_use 先 grep 快照；快照过期（TTL）就重刷一次。
# 语义与逐条 lsof 相同（「现在有没有进程开着它」），区别只是判定时点统一为快照那一刻；
# TTL 内的判定是同一瞬间的事实，不是「过期很久的旧账」。
DC_LSOF_SNAP_FILE=""
DC_LSOF_SNAP_TS=0
DC_LSOF_SNAP_TTL=${DC_LSOF_SNAP_TTL:-60}

# dc_lsof_snapshot_load：生成/刷新全量快照。成功返回 0。
# 快照文件内容：一行一个被打开的路径（lsof -F pn 的 n 行去掉 n/ 前缀），排序去重。
# 失败（lsof 不可用 → none / 超时 / 空输出）返回 1，由调用方回退逐条 lsof。
dc_lsof_snapshot_load() {
    local mode out rc=0 f
    probe_lsof_mode >/dev/null
    mode="$DC_LSOF_MODE"
    [[ "$mode" == "none" ]] && return 1
    if [[ -z "$DC_LSOF_SNAP_FILE" ]]; then
        # 固定目录、每次覆盖同名文件（不按 $$ 起名，免得 TMPDIR 里无限累积）；
        # 目录不可写时退到 TMPDIR 根。快照不主动删（同 manifest 一样留在台账旁可追溯）。
        local snapdir
        snapdir="${TMPDIR:-/tmp}"
        snapdir="${snapdir%/}/disk-cleanup-$(id -u 2>/dev/null || printf 0)"
        mkdir -p -- "$snapdir" 2>/dev/null || snapdir="${TMPDIR:-/tmp}"
        DC_LSOF_SNAP_FILE="$snapdir/lsof-snap.txt"
    fi
    f="$DC_LSOF_SNAP_FILE"
    if [[ "$mode" == "sudo" ]]; then
        out=$(run_timeout "$DC_TIMEOUT_QUERY" sudo -n lsof -nP -F pn 2>/dev/null) || rc=$?
    else
        out=$(run_timeout "$DC_TIMEOUT_QUERY" lsof -nP -F pn 2>/dev/null) || rc=$?
    fi
    # 超时按保守方向：生成失败 → 回退逐条 lsof（调用方处理），不当空闲
    [[ "$rc" -eq 124 ]] && return 1
    # lsof 失败（rc!=0）或压根没拿到任何被打开路径 → 不能当「无命中」的空快照
    # （空快照会把所有文件都判空闲 = 把安全闸拆了）；按加载失败回退逐条 lsof。
    if [[ "$rc" -ne 0 || -z "$out" ]]; then return 1; fi
    # n 行形如 "n/abs/path"（n 后面紧跟绝对路径）；去掉前导 n 得 /abs/path，
    # 与 is_path_in_use 收到的绝对路径可直接比较。
    printf '%s\n' "$out" | awk '/^n\//{print substr($0,2)}' | sort -u >"$f" 2>/dev/null || return 1
    # 一道兜底：awk 抽出来是 0 条（输出里根本没有 n 行）也要按加载失败处理
    [[ -s "$f" ]] || return 1
    DC_LSOF_SNAP_TS=$(date +%s)
    return 0
}

# dc_lsof_snapshot_ensure：快照不存在或过期（TTL）就加载一次；返回 0 = 快照可用。
dc_lsof_snapshot_ensure() {
    local now
    if [[ -n "$DC_LSOF_SNAP_FILE" && -f "$DC_LSOF_SNAP_FILE" ]]; then
        now=$(date +%s)
        if [[ $((now - DC_LSOF_SNAP_TS)) -lt $DC_LSOF_SNAP_TTL ]]; then
            return 0
        fi
    fi
    dc_lsof_snapshot_load
}

# dc_lsof_snapshot_hit <path>：0 = 快照里有这个路径（被打开）；1 = 没有。
dc_lsof_snapshot_hit() {
    local p="${1:-}"
    [[ -n "$p" ]] || return 1
    grep -Fqx -- "$p" "$DC_LSOF_SNAP_FILE" 2>/dev/null
}

# probe_lsof_mode：非 root 的 lsof 在 macOS 上会静默漏掉 root 进程（退出码 1、无诊断），
# 所以先探一次能力，再决定用哪种调用方式。
probe_lsof_mode() {
    local rc=0 out
    if [[ -n "$DC_LSOF_MODE" ]]; then printf '%s' "$DC_LSOF_MODE"; return; fi
    if ! command -v lsof >/dev/null 2>&1; then
        DC_LSOF_MODE="none"
        printf '%s' "$DC_LSOF_MODE"
        return
    fi
    out=$(run_timeout "$DC_TIMEOUT_QUICK" lsof -F pu -p 1 2>/dev/null) || rc=$?
    if [[ "$rc" -eq 0 && -n "$out" ]]; then
        DC_LSOF_MODE="direct"
    else
        # 上面的失败把 rc 留住了；不重置的话 sudo 成功也会被 rc!=0 判成 none
        rc=0
        out=$(run_timeout "$DC_TIMEOUT_QUICK" sudo -n lsof -F pu -p 1 2>/dev/null) || rc=$?
        if [[ "$rc" -eq 0 && -n "$out" ]]; then
            DC_LSOF_MODE="sudo"
        else
            DC_LSOF_MODE="none"
        fi
    fi
    printf '%s' "$DC_LSOF_MODE"
}

# is_path_in_use <path>：0 = 正在被打开
# 探测超时 → 当作在用（保守）；lsof 不可用 → 未知，不当在用但置 DC_PROBE_UNKNOWN。
# 优先查全量快照（见上面的 dc_lsof_snapshot_*）；快照拿不到/过期且加载失败才回退逐条 lsof。
is_path_in_use() {
    local p="${1:-}" mode rc=0 out
    [[ -e "$p" ]] || return 1
    # 不能 mode=$(probe_lsof_mode)：那在子 shell 里跑，DC_LSOF_MODE 的缓存设不回来，
    # 于是每调用一次都重新 probe（2 次 lsof 探针）——2 万文件就是 4 万次探针。
    # 先在本 shell 调一次（缓存下来），再读 $DC_LSOF_MODE。
    probe_lsof_mode >/dev/null
    mode="$DC_LSOF_MODE"
    if [[ "$mode" == "none" ]]; then
        DC_PROBE_UNKNOWN=1
        return 1
    fi
    # 快照优先：TTL 内复用，不逐条起 lsof
    if dc_lsof_snapshot_ensure; then
        dc_lsof_snapshot_hit "$p" && return 0
        return 1
    fi
    # 快照加载失败（超时等）→ 回退逐条 lsof（原逻辑，保守语义不变）
    if [[ "$mode" == "sudo" ]]; then
        out=$(run_timeout "$DC_TIMEOUT_QUICK" sudo -n lsof -nP -F pn -- "$p" 2>/dev/null) || rc=$?
    else
        out=$(run_timeout "$DC_TIMEOUT_QUICK" lsof -nP -F pn -- "$p" 2>/dev/null) || rc=$?
    fi
    [[ "$rc" -eq 124 ]] && return 0
    [[ -n "$out" ]] && return 0
    return 1
}

# app_bundle_ids_running：运行中 App 的 bundle id（换行分隔）
# osascript 常被 TCC 拒绝，必须用 lsappinfo 兜底。
app_bundle_ids_running() {
    local out=""
    out=$(run_timeout "$DC_TIMEOUT_QUERY" osascript -e \
        'tell application "System Events" to get bundle identifier of every application process' 2>/dev/null) || out=""
    if [[ -n "$out" ]]; then
        printf '%s' "$out" | tr ',' '\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$'
        return 0
    fi
    if command -v lsappinfo >/dev/null 2>&1; then
        out=$(run_timeout "$DC_TIMEOUT_QUICK" lsappinfo list 2>/dev/null) || out=""
        [[ -z "$out" ]] && return 1
        printf '%s\n' "$out" | sed -n 's/.*bundleID="\([^"]*\)".*/\1/p' | grep -v '^$'
        return 0
    fi
    return 1
}

# app_is_installed <bundle-id>：0 = 仍装着。
# mdfind 非 0 退出码必须当「装着」（Mole #1584 的教训：把查询失败缓存成没装 → 误删）。
app_is_installed() {
    local id="${1:-}" out rc=0
    [[ -n "$id" ]] || return 0
    if command -v mdfind >/dev/null 2>&1; then
        out=$(run_timeout "$DC_TIMEOUT_QUERY" mdfind "kMDItemCFBundleIdentifier == '$id'" 2>/dev/null) || rc=$?
        [[ "$rc" -ne 0 ]] && return 0
        [[ -n "$out" ]] && return 0
    fi
    # 没有 Spotlight 结果时再按标准位置兜一层
    local d
    for d in /Applications "$HOME/Applications" /Applications/Setapp "$HOME/Applications/Setapp"; do
        [[ -d "$d" ]] || continue
        if find "$d" -maxdepth 3 -name '*.app' -type d -print 2>/dev/null | while IFS= read -r a; do
            plutil -extract CFBundleIdentifier raw -o - "$a/Contents/Info.plist" 2>/dev/null
        done | grep -qx "$id"; then
            return 0
        fi
    done
    return 1
}

# pkg_apps：pkgutil receipts 里登记的 .app（装在 /opt、/usr/local 等非标准位置）
DC_PKG_APPS=""
DC_PKG_APPS_DONE=0

pkg_apps() {
    local pkgs p files out=""
    if [[ "$DC_PKG_APPS_DONE" == "1" ]]; then
        printf '%s\n' "$DC_PKG_APPS"
        return 0
    fi
    DC_PKG_APPS_DONE=1
    command -v pkgutil >/dev/null 2>&1 || return 0
    pkgs=$(run_timeout "$DC_TIMEOUT_QUERY" pkgutil --pkgs 2>/dev/null) || pkgs=""
    [[ -n "$pkgs" ]] || return 0
    while IFS= read -r p; do
        [[ -n "$p" ]] || continue
        files=$(run_timeout "$DC_TIMEOUT_QUERY" pkgutil --files "$p" 2>/dev/null) || continue
        out="${out}$(printf '%s\n' "$files" | grep -E '\.app/Contents/Info\.plist$' | sed -e 's#/Contents/Info.plist$##' | sed -e 's#^/*#/#' )
"
    done <<EOF
$pkgs
EOF
    DC_PKG_APPS=$(printf '%s' "$out" | grep -v '^$')
    printf '%s\n' "$DC_PKG_APPS"
}

# tree_active <dir> <days>：树内是否有 days 天内改动过的文件（0 = 活跃）
# 只看目录自身 mtime 会漏判：构建产物的 mtime 停在上次生成时间。
tree_active() {
    local dir="${1:-}" days="${2:-30}" mins out rc=0
    [[ -d "$dir" ]] || return 1
    mins=$((days * 1440))
    out=$(run_timeout "$DC_TIMEOUT_FIND" find "$dir" -type f -mmin -"$mins" -print -quit 2>/dev/null) || rc=$?
    [[ "$rc" -eq 124 ]] && return 0   # 超时按活跃处理（保守）
    [[ -n "$out" ]]
}

# write_probe <dir>：真实写权限。输出 writable|readonly|denied|missing
write_probe() {
    local dir="${1:-}" tmp err=""
    [[ -d "$dir" ]] || { printf 'missing'; return; }
    err=$(mktemp -d "$dir/.dc-write-probe.XXXXXX" 2>&1) || {
        case "$err" in
            *"Read-only file system"*) printf 'readonly' ;;
            *"Operation not permitted"*|*"Permission denied"*) printf 'denied' ;;
            *) printf 'denied' ;;
        esac
        return
    }
    rmdir -- "$err" 2>/dev/null || true
    printf 'writable'
}

# embedded_bundle_ids <app 路径>：App 内嵌次级 bundle id（xpc/appex/LoginItems/PlugIns）
embedded_bundle_ids() {
    local app="${1:-}" plist out
    [[ -d "$app/Contents" ]] || return 1
    while IFS= read -r plist; do
        out=$(plutil -extract CFBundleIdentifier raw -o - "$plist" 2>/dev/null) || continue
        [[ -n "$out" ]] && printf '%s\n' "$out"
    done < <(find "$app/Contents" -maxdepth 12 -name Info.plist -path '*/Contents/Info.plist' 2>/dev/null)
}

# app_version_count <dir>：目录下的版本型子目录数量（浏览器旧版本判定用）
app_version_dirs() {
    local dir="${1:-}"
    [[ -d "$dir" ]] || return 0
    find "$dir" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*' 2>/dev/null | sort -V
}

# dc_is_network_path <path>：外接/网络卷不参与自动删除
dc_is_network_path() {
    case "${1:-}" in
        /Volumes/*) return 0 ;;
    esac
    return 1
}
