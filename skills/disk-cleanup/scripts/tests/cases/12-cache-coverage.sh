#!/usr/bin/env bash
# 用例 12：内容签名 + worktree 根发现（varfolders / projectcache / dshtmp / projects）。
# 都是假 HOME 里的夹具，不碰真实磁盘。

# 造一个最小 GOCACHE：16 个十六进制分片 + 一个 v1 的 *-a 元数据文件
dc_cov_make_gocache() {
    local d="$1" h
    for h in 00 01 02 03 04 05 06 07 08 09 0a 0b 0c 0d 0e 0f; do
        mkdir -p "$d/$h" || return 1
    done
    printf 'v1 0000 0000 0 0\n' > "$d/00/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef-a"
}

# 把 fixture 里所有文件的 mtime 拉到 2020，变成「旧缓存」
dc_cov_make_old() {
    local root="$1"
    find "$root" -type f -exec touch -t 202001010000 {} + 2>/dev/null
    find "$root" -type d -exec touch -t 202001010000 {} + 2>/dev/null
}

# 造一个够大的 blob（projectcache ≥50MB，dshtmp/projects ≥10/50MB 门槛）
dc_cov_blob() {
    dd if=/dev/zero of="$1" bs=1024 count="${2:-51201}" >/dev/null 2>&1
}

dc_case_cache_signature_helpers() {
    local base="$DC_TMPHOME/sig"
    local good="$base/good" bad="$base/bad" small="$base/small" wrong="$base/wrong"
    local mod="$base/mod" modbad="$base/modbad"
    dc_cov_make_gocache "$good" || { dc_fail '无法造 GOCACHE fixture'; return 1; }
    dc_assert_ok 'GOCACHE 指纹应命中' dc_is_go_build_cache "$good"

    for h in 00 01 02 03 04 05 06 07 08 09 0a 0b 0c 0d 0e 0f; do mkdir -p "$bad/$h"; done
    dc_assert_nonzero '缺 *-a 元数据不应命中' dc_is_go_build_cache "$bad"

    dc_cov_make_gocache "$small"
    rm -rf -- "$small/0f"
    dc_assert_nonzero '十六进制分片 <16 不应命中' dc_is_go_build_cache "$small"

    dc_cov_make_gocache "$wrong"
    printf 'not-v1\n' > "$wrong/00/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef-a"
    dc_assert_nonzero '首行不是 v1 不应命中' dc_is_go_build_cache "$wrong"
    dc_assert_nonzero '普通目录不是 GOCACHE' dc_is_go_build_cache "$base"

    mkdir -p "$mod/cache/download/example.com/x/@v"
    printf 'x' > "$mod/cache/download/example.com/x/@v/v1.0.0.ziphash"
    dc_assert_ok 'GOMODCACHE 指纹应命中' dc_is_go_mod_cache "$mod"
    mkdir -p "$modbad/cache/download/example.com/x/@v"
    dc_assert_nonzero '没有 ziphash 不应命中' dc_is_go_mod_cache "$modbad"
}

dc_case_vf_go_cache_dirs_signature() {
    local t="$DC_TMPHOME/vfgo/T"
    local tmpgo="$t/tmp.ABCDEF" plain="$t/tmp.PLAIN" recent="$t/tmp.RECENT"
    dc_cov_make_gocache "$tmpgo" || { dc_fail '无法造 tmp.* GOCACHE'; return 1; }
    mkdir -p "$plain"; printf 'x' > "$plain/file"
    dc_cov_make_gocache "$recent"
    dc_cov_make_old "$t"
    # 内容改写为「刚写入」：顶层目录 mtime 仍是旧的，但树内有新文件 → 必须跳过
    touch "$recent/00/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef-a"

    local got
    got=$(vf_go_cache_dirs "$t" | tr '\0' '\n')
    dc_assert_contains "$got" "$tmpgo" 'tmp.* 的 GOCACHE 应被签名认出来'
    dc_assert_begin
    case "$got" in *"$plain"*) dc_fail '普通 tmp 目录不应被签名认成 GOCACHE' ;; esac
    dc_assert_begin
    case "$got" in *"$recent"*) dc_fail '树内有新文件的 GOCACHE 应被 tree_active 跳过' ;; esac

    # 测量去重：整删目录里的旧文件已算进 subset_kb，union 不应超过目录自身 du
    local u du
    u=$(vf_union_kb vf_go_cache_dirs "$t")
    du=$(du_kb "$tmpgo")
    dc_assert_begin
    if [[ "$u" -le "$du" && "$u" -ge 0 ]]; then :; else dc_fail "union 算重了：union=$u du=$du"; fi
}

dc_case_project_scan_roots_worktree() {
    local old="${PROJECT_ROOTS:-}"
    local root="$DC_TMPHOME/covroot"
    local wt
    mkdir -p "$root"; root=$(resolve_path "$root")
    wt="$root/a/b/c/d/e/f/g/h/wt"
    mkdir -p "$wt" "$root/main/.git"
    printf 'gitdir: /nonexistent/.git/worktrees/wt\n' > "$wt/.git"
    PROJECT_ROOTS="$root"
    local got
    got=$(dc_project_scan_roots_list)
    dc_assert_contains "$got" "$root" '原始扫描根应保留'
    dc_assert_contains "$got" "$wt" '深度 12 内的 linked worktree 应作为独立根被加入'
    if [[ -n "$old" ]]; then PROJECT_ROOTS="$old"; else unset PROJECT_ROOTS; fi
}

dc_case_projectcache_signature_worktree_e2e() {
    local old="${PROJECT_ROOTS:-}"
    local root="$DC_TMPHOME/pcroot"
    local wt cache
    mkdir -p "$root"; root=$(resolve_path "$root")
    wt="$root/a/b/wt"
    cache="$wt/backend/.cache/go-build"
    mkdir -p "$cache"
    dc_cov_make_gocache "$cache"
    dc_cov_blob "$cache/00/blob" 51201
    printf 'gitdir: /nonexistent/.git/worktrees/wt\n' > "$wt/.git"
    dc_cov_make_old "$root"

    local out rc=0
    out=$(PROJECT_ROOTS="$root" bash "$DC_SCRIPT" --only projectcache --json 2>/dev/null) || rc=$?
    dc_assert_eq 0 "$rc" 'projectcache 查询应 exit 0'
    dc_assert_contains "$out" "$cache" 'worktree 内的 backend/.cache/go-build 应被签名识别并进入候选'
    dc_assert_contains "$out" '"deletable_kb":5' '旧的大缓存应计入本次可删（>50MB）'
    if [[ -n "$old" ]]; then PROJECT_ROOTS="$old"; else unset PROJECT_ROOTS; fi
}

dc_case_dshtmp_worktree_e2e() {
    local old="${PROJECT_ROOTS:-}"
    local root="$DC_TMPHOME/dsroot"
    local wt tmp
    mkdir -p "$root"; root=$(resolve_path "$root")
    wt="$root/a/b/c/d/e/f/g/h/wt"
    tmp="$wt/.dsh/tmp"
    mkdir -p "$tmp"
    dc_cov_blob "$tmp/blob" 11264
    printf 'gitdir: /nonexistent/.git/worktrees/wt\n' > "$wt/.git"
    dc_cov_make_old "$root"

    local out rc=0
    out=$(PROJECT_ROOTS="$root" bash "$DC_SCRIPT" --only dshtmp --json 2>/dev/null) || rc=$?
    dc_assert_eq 0 "$rc" 'dshtmp 查询应 exit 0'
    dc_assert_contains "$out" "$tmp" '深层的 worktree .dsh/tmp 应经 worktree 根被找到'

    # 同一个 .dsh/tmp 经 base 根和 worktree 根各扫一次，清单只能出现一次
    local n
    n=$(printf '%s' "$out" | grep -o "$tmp" | wc -l | tr -d ' ')
    dc_assert_eq 1 "$n" 'worktree 候选应去重（只出现一次）'
    if [[ -n "$old" ]]; then PROJECT_ROOTS="$old"; else unset PROJECT_ROOTS; fi
}

dc_case_projects_worktree_e2e() {
    local old="${PROJECT_ROOTS:-}"
    local root="$DC_TMPHOME/prjroot"
    local wt nm
    mkdir -p "$root"; root=$(resolve_path "$root")
    wt="$root/a/b/c/d/e/f/g/h/wt"
    nm="$wt/node_modules"
    mkdir -p "$nm"
    dc_cov_blob "$nm/blob" 51201
    printf 'gitdir: /nonexistent/.git/worktrees/wt\n' > "$wt/.git"
    dc_cov_make_old "$root"

    local out rc=0
    out=$(PROJECT_ROOTS="$root" bash "$DC_SCRIPT" --only projects --json 2>/dev/null) || rc=$?
    dc_assert_eq 0 "$rc" 'projects 查询应 exit 0'
    dc_assert_contains "$out" "$nm" 'worktree 的深层 node_modules 应经 worktree 根被找到'
    if [[ -n "$old" ]]; then PROJECT_ROOTS="$old"; else unset PROJECT_ROOTS; fi
}

DC_CASES+=(
    dc_case_cache_signature_helpers
    dc_case_vf_go_cache_dirs_signature
    dc_case_project_scan_roots_worktree
    dc_case_projectcache_signature_worktree_e2e
    dc_case_dshtmp_worktree_e2e
    dc_case_projects_worktree_e2e
)
