#!/usr/bin/env python3
"""Generate pinned ~10 KB 2-stage const Unicode GeneralCategory table for bpurs_base.

Matches local `/opt/homebrew/bin/purs 0.15.17` (built with GHC 9.14.1 / base-4.22.0.0),
which uses Unicode 17.0.0 (`GHC.Internal.Unicode.Char.UnicodeData.GeneralCategory`).

Encoding:
- Code points >= 0x20000 (Planes 2..16) have only 13 contiguous non-Cn ranges (CJK Ext B..J,
  Plane 14 tags/variation selectors, Planes 15..16 PUA) handled directly in O(1).
- Large uniform spans (>= 2048 code points, 16-aligned) inside 0x00000..0x1FFFF are also
  handled directly in O(1), leaving 12 compact segments totaling 48,128 code points.
- Those 48,128 code points are encoded as a 2-stage const table:
    STAGE1: [u16; 3008]  (6,016 bytes) -> 16-codepoint block start offset into 5-bit stream
    STAGE2: [u8; 4303]   (4,303 bytes) -> overlap-packed 5-bit GeneralCategory values (0..29)
  Total const table data size: 10,319 bytes (~10.08 KiB), O(1) lookup, 0 heap allocations.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

EXPECTED_UNICODE_VERSION = "17.0.0"

CATS = [
    "Lu", "Ll", "Lt", "Lm", "Lo",
    "Mn", "Mc", "Me",
    "Nd", "Nl", "No",
    "Pc", "Pd", "Ps", "Pe", "Pi", "Pf", "Po",
    "Sm", "Sc", "Sk", "So",
    "Zs", "Zl", "Zp",
    "Cc", "Cf", "Cs", "Co", "Cn",
]
CAT_IDX = {c: i for i, c in enumerate(CATS)}

BLOCK_BITS = 4
BLOCK_SIZE = 1 << BLOCK_BITS
TABLE_LIMIT = 0x20000


def pack_overlap_bytes(uniq_blocks: list[bytes]) -> tuple[bytes, dict[bytes, int]]:
    buf = bytearray()
    offsets: dict[bytes, int] = {}
    remaining = list(uniq_blocks)
    cur = remaining.pop(0)
    buf.extend(cur)
    offsets[cur] = 0
    while remaining:
        best_i = -1
        best_ov = -1
        best_pos = -1
        for i, blk in enumerate(remaining):
            pos = buf.find(blk)
            if pos != -1:
                best_i = i
                best_ov = len(blk)
                best_pos = pos
                break
        if best_i != -1:
            blk = remaining.pop(best_i)
            offsets[blk] = best_pos
            continue
        for i, blk in enumerate(remaining):
            max_ov = min(len(buf), len(blk) - 1)
            for ov in range(max_ov, best_ov, -1):
                if buf[-ov:] == blk[:ov]:
                    best_ov = ov
                    best_i = i
                    break
        if best_i == -1:
            best_i = 0
            best_ov = 0
        blk = remaining.pop(best_i)
        offsets[blk] = len(buf) - best_ov
        buf.extend(blk[best_ov:])
    return bytes(buf), offsets


def pack_5bit(stream: bytes) -> bytes:
    """Pack a sequence of 5-bit values (0..31) LSB-first into bytes (+1 trailing 0 sentinel)."""
    total_bits = len(stream) * 5
    out = bytearray((total_bits + 7) // 8 + 1)
    for idx, val in enumerate(stream):
        assert 0 <= val < 30
        bit_off = idx * 5
        byte_off = bit_off >> 3
        shift = bit_off & 7
        word = val << shift
        out[byte_off] |= word & 0xFF
        out[byte_off + 1] |= (word >> 8) & 0xFF
    return bytes(out)


def find_uniform_and_kept_ranges(full_low: bytes) -> tuple[list[tuple[int, int, int]], list[tuple[int, int, int]]]:
    """Find 16-aligned uniform spans >= 2048 codepoints and the remaining kept ranges."""
    uniform: list[tuple[int, int, int]] = []
    i = 0
    n = len(full_low)
    while i < n:
        j = i + 1
        cat = full_low[i]
        while j < n and full_low[j] == cat:
            j += 1
        ai = (i + BLOCK_SIZE - 1) & ~(BLOCK_SIZE - 1)
        aj = j & ~(BLOCK_SIZE - 1)
        if aj - ai >= 2048:
            uniform.append((ai, aj, cat))
        i = j

    kept: list[tuple[int, int, int]] = []
    pos = 0
    compact_offset = 0
    for a, b, _cat in uniform:
        if pos < a:
            kept.append((pos, a, compact_offset))
            compact_offset += a - pos
        pos = b
    if pos < n:
        kept.append((pos, n, compact_offset))
        compact_offset += n - pos
    return uniform, kept


def find_high_ranges(full_all: bytes) -> list[tuple[int, int, int]]:
    """Find all contiguous non-Cn ranges for cp >= 0x20000."""
    cn = CAT_IDX["Cn"]
    ranges: list[tuple[int, int, int]] = []
    i = TABLE_LIMIT
    n = len(full_all)
    while i < n:
        cat = full_all[i]
        if cat == cn:
            i += 1
            continue
        j = i + 1
        while j < n and full_all[j] == cat:
            j += 1
        ranges.append((i, j, cat))
        i = j
    return ranges


def simulate_lookup(
    cp: int,
    uniform: list[tuple[int, int, int]],
    kept: list[tuple[int, int, int]],
    high_ranges: list[tuple[int, int, int]],
    stage1: list[int],
    stage2: bytes,
) -> int:
    if cp >= 0x110000:
        return CAT_IDX["Cn"]
    if cp >= TABLE_LIMIT:
        for lo, hi, cat in high_ranges:
            if lo <= cp < hi:
                return cat
        return CAT_IDX["Cn"]
    for lo, hi, cat in uniform:
        if lo <= cp < hi:
            return cat
    for lo, hi, base in kept:
        if lo <= cp < hi:
            c = base + (cp - lo)
            idx = stage1[c >> BLOCK_BITS] + (c & (BLOCK_SIZE - 1))
            bit_off = idx * 5
            byte_off = bit_off >> 3
            shift = bit_off & 7
            word = stage2[byte_off] | (stage2[byte_off + 1] << 8)
            return (word >> shift) & 31
    raise AssertionError(f"uncovered codepoint U+{cp:04X}")


def format_array(values: list[int] | bytes, suffix: str, per_line: int) -> str:
    lines = []
    for i in range(0, len(values), per_line):
        chunk = values[i : i + per_line]
        items = ", ".join(f"{v}{suffix}" for v in chunk)
        lines.append(f"    {items}")
    return ",\n".join(lines)


def render_blood(
    version: str,
    uniform: list[tuple[int, int, int]],
    kept: list[tuple[int, int, int]],
    high_ranges: list[tuple[int, int, int]],
    stage1: list[int],
    stage2: bytes,
) -> str:
    s1_bytes = len(stage1) * 2
    s2_bytes = len(stage2)
    total_bytes = s1_bytes + s2_bytes

    lines: list[str] = []
    lines.append("// GENERATED FILE — DO NOT HAND-EDIT.")
    lines.append("// Generated by `scripts/gen_unicode_table.py` pinned to Unicode " + version)
    lines.append("// (matching local `/opt/homebrew/bin/purs 0.15.17`, GHC 9.14.1 / base-4.22.0.0).")
    lines.append(
        f"// Table footprint: STAGE1 ({len(stage1)} x u16 = {s1_bytes} B) + "
        f"STAGE2 ({len(stage2)} x u8 = {s2_bytes} B) = {total_bytes} bytes ({total_bytes / 1024:.2f} KiB)."
    )
    lines.append("")
    lines.append("namespace bpurs_base")
    lines.append("")
    lines.append(f'pub const UNICODE_VERSION: str = "{version}"')
    lines.append("")
    lines.append(f"pub const UNICODE_STAGE1_LEN: u64 = {len(stage1)}u64")
    lines.append("")
    lines.append(f"pub const UNICODE_STAGE2_LEN: u64 = {len(stage2)}u64")
    lines.append("")
    lines.append(f"pub const UNICODE_TABLE_BYTES: u64 = {total_bytes}u64")
    lines.append("")
    lines.append(f"priv const UNICODE_STAGE1: [u16; {len(stage1)}] = [")
    lines.append(format_array(stage1, "u16", 16))
    lines.append("]")
    lines.append("")
    lines.append(f"priv const UNICODE_STAGE2: [u8; {len(stage2)}] = [")
    lines.append(format_array(stage2, "u8", 20))
    lines.append("]")
    lines.append("")
    lines.append("/// Raw GeneralCategory index (0..29) for any Unicode code point. O(1), zero heap allocations.")
    lines.append("@inline")
    lines.append("pub fn unicode_category_raw(cp: u32) -> u8 {")
    lines.append("    if cp >= 0x110000u32 {")
    lines.append("        29u8")
    lines.append("    } else if cp >= 0x20000u32 {")
    lines.append("        unicode_category_high(cp)")
    lines.append("    } else {")
    lines.append("        unicode_category_low(cp)")
    lines.append("    }")
    lines.append("}")
    lines.append("")
    lines.append("priv fn unicode_category_high(cp: u32) -> u8 {")
    for idx, (lo, hi, cat) in enumerate(high_ranges):
        prefix = "    if" if idx == 0 else "    } else if"
        lines.append(f"{prefix} cp >= 0x{lo:X}u32 && cp < 0x{hi:X}u32 {{")
        lines.append(f"        {cat}u8")
    lines.append("    } else {")
    lines.append("        29u8")
    lines.append("    }")
    lines.append("}")
    lines.append("")
    lines.append("priv fn unicode_category_low(cp: u32) -> u8 {")
    # Build ordered dispatch over uniform + kept ranges so each branch is clean and shallow.
    # First check uniform spans (ordered by range), then map kept spans into compact index.
    for idx, (lo, hi, cat) in enumerate(uniform):
        prefix = "    if" if idx == 0 else "    } else if"
        lines.append(f"{prefix} cp >= 0x{lo:X}u32 && cp < 0x{hi:X}u32 {{")
        lines.append(f"        {cat}u8")
    lines.append("    } else {")
    lines.append("        unicode_table_lookup(unicode_compact_index(cp))")
    lines.append("    }")
    lines.append("}")
    lines.append("")
    lines.append("priv fn unicode_compact_index(cp: u32) -> u32 {")
    for idx, (lo, hi, base) in enumerate(kept):
        if idx == 0:
            lines.append(f"    if cp < 0x{hi:X}u32 {{")
            lines.append("        cp")
        elif idx == len(kept) - 1:
            lines.append("    } else {")
            lines.append(f"        {base}u32 + (cp - 0x{lo:X}u32)")
            lines.append("    }")
        else:
            lines.append(f"    }} else if cp < 0x{hi:X}u32 {{")
            lines.append(f"        {base}u32 + (cp - 0x{lo:X}u32)")
    lines.append("}")
    lines.append("")
    lines.append("@inline")
    lines.append("priv fn unicode_table_lookup(compact: u32) -> u8 {")
    lines.append("    let blk = (compact >> 4u32).to_u64()")
    lines.append("    let off = UNICODE_STAGE1[blk].to_u64() + (compact & 15u32).to_u64()")
    lines.append("    let bit_off = off * 5u64")
    lines.append("    let byte_off = bit_off >> 3u64")
    lines.append("    let shift = (bit_off & 7u64).to_u16()")
    lines.append("    let lo = UNICODE_STAGE2[byte_off].to_u16()")
    lines.append("    let hi = UNICODE_STAGE2[byte_off + 1u64].to_u16()")
    lines.append("    let word = lo | (hi << 8u16)")
    lines.append("    let cat = (word >> shift) & 31u16")
    lines.append("    cat.to_u8()")
    lines.append("}")
    lines.append("")
    return "\n".join(lines)


def verify_against_purs(purs_bin: str) -> None:
    """Spot-check Unicode 17.0.0 classification parity directly against local `purs`."""
    probes = [
        ("Ll 17.0 U+A7CF", "module P where\n\ua7cf = 1\n", True),
        ("Lu 17.0 U+A7CE", "module P where\ndata \ua7ce = \ua7ce\n", True),
        ("Ll 17.0 U+16EBB", "module P where\n\U00016ebb = 1\n", True),
        ("Lu 17.0 U+16EA0", "module P where\ndata \U00016ea0 = \U00016ea0\n", True),
        ("Cn post-17.0 U+16ED4", "module P where\n\U00016ed4 = 1\n", False),
        ("So 17.0 U+1FAEA op", "module P where\nf x y = x\ninfixl 5 f as \U0001faea\n", True),
        ("Sm U+2295 op", "module P where\nf x y = x\ninfixl 5 f as \u2295\n", True),
    ]
    with tempfile.TemporaryDirectory() as d:
        for label, src, expect_ok in probes:
            p = os.path.join(d, "P.purs")
            with open(p, "w", encoding="utf-8") as f:
                f.write(src)
            r = subprocess.run(
                [purs_bin, "compile", p, "-o", os.path.join(d, "out")],
                capture_output=True,
                text=True,
            )
            got_ok = r.returncode == 0
            if got_ok != expect_ok:
                raise RuntimeError(
                    f"purs probe failed for {label}: expected ok={expect_ok}, got {got_ok}\n{r.stderr}"
                )
    print(f"Verified {len(probes)} Unicode {EXPECTED_UNICODE_VERSION} probes against {purs_bin}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate bpurs_base Unicode GeneralCategory table")
    parser.add_argument(
        "--out",
        default="pkg/bpurs_base/src/unicode_data.blood",
        help="Output .blood path (relative to repo root)",
    )
    parser.add_argument(
        "--verify-purs",
        default=None,
        help="Optional path to purs 0.15.17 binary to cross-check Unicode probes",
    )
    args = parser.parse_args()

    version = unicodedata.unidata_version
    if version != EXPECTED_UNICODE_VERSION:
        print(
            f"ERROR: Python unicodedata version is {version}, expected {EXPECTED_UNICODE_VERSION} "
            f"to match local purs 0.15.17 (GHC 9.14.1 / base-4.22.0.0).",
            file=sys.stderr,
        )
        return 1

    full_all = bytes(CAT_IDX[unicodedata.category(chr(cp))] for cp in range(0x110000))
    full_low = full_all[:TABLE_LIMIT]
    uniform, kept = find_uniform_and_kept_ranges(full_low)
    high_ranges = find_high_ranges(full_all)

    compact = bytearray()
    for lo, hi, _base in kept:
        compact.extend(full_low[lo:hi])
    assert len(compact) % BLOCK_SIZE == 0

    blocks = [bytes(compact[i : i + BLOCK_SIZE]) for i in range(0, len(compact), BLOCK_SIZE)]
    uniq_blocks = list(dict.fromkeys(blocks))
    stream, offsets = pack_overlap_bytes(uniq_blocks)
    stage1 = [offsets[b] for b in blocks]
    stage2 = pack_5bit(stream)

    # Exhaustive verification across ALL 1,114,112 Unicode code points!
    for cp in range(0x110000):
        got = simulate_lookup(cp, uniform, kept, high_ranges, stage1, stage2)
        exp = full_all[cp]
        if got != exp:
            raise AssertionError(
                f"Mismatch at U+{cp:04X}: got {CATS[got]} ({got}), expected {CATS[exp]} ({exp})"
            )

    repo_root = Path(__file__).resolve().parent.parent
    out_path = Path(args.out)
    if not out_path.is_absolute():
        out_path = repo_root / out_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        render_blood(version, uniform, kept, high_ranges, stage1, stage2),
        encoding="utf-8",
    )

    total_bytes = len(stage1) * 2 + len(stage2)
    print(
        f"Generated {out_path} (Unicode {version}): "
        f"stage1={len(stage1)}x2B ({len(stage1)*2}B) + stage2={len(stage2)}B = "
        f"{total_bytes} bytes ({total_bytes / 1024:.2f} KiB); verified all 1,114,112 code points."
    )

    if args.verify_purs:
        verify_against_purs(args.verify_purs)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
