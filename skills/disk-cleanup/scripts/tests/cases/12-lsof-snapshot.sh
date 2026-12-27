#!/usr/bin/env bash
# 用例 12：lsof 全量快照（在用判定提速）。
# 依赖 run.sh 已载入 lib/* 并把 HOME 指到假目录。
#
# 快照把「此刻所有被打开的路径」一次枚举进文件，is_path_in_use 先 grep 快照，
# 于是 2 万文件的轮次只需 1 次 lsof（而不是每个文件 1 次）。
# 这里用一个假的 lsof 垫片（PATH 前置）验证：
#   ① 快照 load 把 n/ 行的前导 n 去掉 → 绝对路径（不是相对路径）；
#   ② is_path_in_use 命中快照 = 在用（0），未命中 = 空闲（1）——不再逐条 lsof；
#   ③ TTL 过期后 ensure 会重新 load；
#   ④ lsof 不可用（mode=none）时保持原语义：DC_PROBE_UNKNOWN=1，不判在用。

# 造一个假 lsof 垫片：-F pn 全量输出一条「n/<路径>」；其它调用一律失败。
# 每次调用记一行到计数文件，用来断言「没去逐条 lsof」。
_dc_snap_shim() {
    local shimdir="$1" callsfile="$2" opentarget="$3"
    mkdir -p -- "$shimdir"
    cat >"$shimdir/lsof" <<EOF
#!/bin/bash
printf 'x\n' >>'$callsfile'
case "\$*" in
    *"-F pu -p 1"*)
        # 经由 sudo 垫片（带 DC_SNAP_SUDO=1）→ 探针成功 = mode=sudo
        [ "\${DC_SNAP_SUDO:-0}" = "1" ] && { printf 'p1\nu0\n'; exit 0; }
        exit 1 ;;                      # 非 root 探针失败 → 走 sudo 分支
    *"-F pn"*)                         # 全量快照调用
        printf 'p1\nfcwd\nn%s\n' '$opentarget'
        exit 0 ;;
esac
exit 1
EOF
    chmod +x "$shimdir/lsof"
    # sudo -n lsof ... → 转给同一个垫片（不真提权），并打上 DC_SNAP_SUDO 标记
    cat >"$shimdir/sudo" <<'EOF'
#!/bin/bash
while [ "${1:-}" = "-n" ]; do shift; done
DC_SNAP_SUDO=1 exec "$@"
EOF
    chmod +x "$shimdir/sudo"
}

# 快照 load：n/ 行去掉前导 n → 绝对路径；hit/miss 正确；is_path_in_use 走快照。
dc_case_lsof_snapshot_roundtrip() {
    local saved_path="$PATH" tmp="$HOME/dc-snap-case" shim="$HOME/.dc-snap-shim" calls="$HOME/.dc-snap-calls"
    rm -rf -- "$tmp" "$shim"; rm -f -- "$calls"
    mkdir -p -- "$tmp"
    local open="$tmp/dc-snap-open.txt" closed="$tmp/dc-snap-closed.txt"
    : >"$open"; : >"$closed"
    _dc_snap_shim "$shim" "$calls" "$open"
    PATH="$shim:$PATH"

    DC_LSOF_SNAP_FILE=""; DC_LSOF_SNAP_TS=0; DC_LSOF_MODE=""
    dc_lsof_snapshot_load
    dc_assert_eq 0 "$?" '快照 load 应成功（mode 走 sudo 分支）'
    dc_assert_ok '快照文件应已生成' test -f "$DC_LSOF_SNAP_FILE"
    dc_assert_ok '快照应含该绝对路径（去掉前导 n）' grep -Fqx "$open" "$DC_LSOF_SNAP_FILE"
    dc_assert_nonzero '快照不应留下前导 n 的原始行' grep -Fqx "n$open" "$DC_LSOF_SNAP_FILE"

    # is_path_in_use 走快照：hit → 在用；未命中 → 空闲
    local rc=0
    is_path_in_use "$open" || rc=$?
    dc_assert_eq 0 "$rc" 'is_path_in_use 对快照命中应返回 0（在用）'
    rc=0
    is_path_in_use "$closed" || rc=$?
    dc_assert_eq 1 "$rc" 'is_path_in_use 对快照未命中应返回 1（空闲）'

    PATH="$saved_path"
    DC_LSOF_SNAP_FILE=""; DC_LSOF_SNAP_TS=0; DC_LSOF_MODE=""
    rm -rf -- "$tmp" "$shim"; rm -f -- "$calls"
}

# TTL 过期后 ensure 应重新 load；TTL 内不重复调 lsof。
dc_case_lsof_snapshot_ttl() {
    local saved_path="$PATH" tmp="$HOME/dc-snap-ttl" shim="$HOME/.dc-snap-shim2" calls="$HOME/.dc-snap-calls2"
    rm -rf -- "$tmp" "$shim"; rm -f -- "$calls"
    mkdir -p -- "$tmp"; local open="$tmp/dc-snap-open.txt"; : >"$open"
    _dc_snap_shim "$shim" "$calls" "$open"
    PATH="$shim:$PATH"

    DC_LSOF_SNAP_FILE=""; DC_LSOF_SNAP_TS=0; DC_LSOF_MODE=""
    dc_lsof_snapshot_ensure
    dc_assert_eq 0 "$?" 'ensure 首次应 load 成功'
    local n1 n2 n3
    n1=$(wc -l < "$calls" 2>/dev/null | tr -d ' ')
    dc_lsof_snapshot_ensure
    n2=$(wc -l < "$calls" 2>/dev/null | tr -d ' ')
    dc_assert_eq "$n1" "$n2" 'TTL 内 ensure 不应再调 lsof'

    # 把时间戳拨回 TTL 之外 → 应重新 load
    DC_LSOF_SNAP_TS=$(( $(date +%s) - DC_LSOF_SNAP_TTL - 1 ))
    dc_lsof_snapshot_ensure
    n3=$(wc -l < "$calls" 2>/dev/null | tr -d ' ')
    dc_assert_gt "$n2" "$n3" '超 TTL 后 ensure 应重新 load'

    PATH="$saved_path"
    DC_LSOF_SNAP_FILE=""; DC_LSOF_SNAP_TS=0; DC_LSOF_MODE=""
    rm -rf -- "$tmp" "$shim"; rm -f -- "$calls"
}

# lsof 探针全失败（mode=none）时：is_path_in_use 应置 DC_PROBE_UNKNOWN=1 且不判在用（原语义）。
dc_case_lsof_snapshot_mode_none() {
    local saved_path="$PATH" shim="$HOME/.dc-snap-noneshim"
    rm -rf -- "$shim"; mkdir -p -- "$shim"
    printf '#!/bin/bash\nexit 1\n' >"$shim/lsof"; chmod +x "$shim/lsof"
    printf '#!/bin/bash\nexit 1\n' >"$shim/sudo"; chmod +x "$shim/sudo"
    PATH="$shim:$PATH"

    DC_LSOF_MODE=""; DC_PROBE_UNKNOWN=0
    DC_LSOF_SNAP_FILE=""; DC_LSOF_SNAP_TS=0
    local f="$HOME/dc-snap-none.txt"; : >"$f"
    local rc=0
    is_path_in_use "$f" || rc=$?
    dc_assert_eq 1 "$rc" 'lsof 不可用时 is_path_in_use 不应判在用'
    dc_assert_eq 1 "$DC_PROBE_UNKNOWN" 'lsof 不可用时应置 DC_PROBE_UNKNOWN=1'

    PATH="$saved_path"
    DC_LSOF_MODE=""; DC_PROBE_UNKNOWN=0; DC_LSOF_SNAP_FILE=""; DC_LSOF_SNAP_TS=0
    rm -rf -- "$shim"; rm -f -- "$f"
}

DC_CASES+=(
    dc_case_lsof_snapshot_roundtrip
    dc_case_lsof_snapshot_ttl
    dc_case_lsof_snapshot_mode_none
)
