"""Measure ordered fixed-width ARM7 timing only for a witnessed straight-line slice."""
import re
import sys


def costs(disassembly, thumb, resident_iwram, waitcnt, store_iwram, load_iwram):
    if waitcnt not in (0, 4, 16, 20):
        raise ValueError("unverified WAITCNT")
    lane = r"[0-9a-f]{4}" if thumb else r"[0-9a-f]{8}"
    active = False
    seen = False
    next_pc = None
    n, s = (4 if waitcnt & 4 else 5), (2 if waitcnt & 16 else 3)
    fetch = 1 if resident_iwram else s * (1 if thumb else 2)
    penalty = 0 if resident_iwram else n - s
    prefix = []
    for line in disassembly.splitlines():
        if re.search(r" <timed_begin>:$", line):
            active = True
            continue
        if re.search(r" <timed_end>:$", line):
            seen = active
            break
        if not active or not line.strip():
            continue
        m = re.fullmatch(r"\s*([0-9a-f]+):\s+" + lane + r"\s+(\w+)\s*([^;]*)(?:;.*)?", line)
        if m is None:
            raise ValueError("unknown instruction layout")
        pc, op, args = m.groups()
        pc = int(pc, 16)
        args = re.sub(r"\s+", "", args)
        if (next_pc is not None and pc != next_pc) or pc % (2 if thumb else 4):
            raise ValueError("unexpected address")
        next_pc = pc + (2 if thumb else 4)
        delta = fetch
        if op in ("str", "strh", "ldr", "ldrh"):
            load = op.startswith("ld")
            if args != ("r3,[r1,r7]" if load else "r2,[r1,r5]"):
                raise ValueError("unverified effective address")
            iwram = load_iwram if load else store_iwram
            beat = 1 if iwram else 3 if op.endswith("h") else 6
            delta += penalty + beat + int(load)
        elif not (op == "nop" or (op == "mov" and args == ("r8,r8" if thumb else "r0,r0"))):
            raise ValueError("unverified opcode: " + op)
        prefix.append((prefix[-1] if prefix else 0) + delta)
    if not seen or not prefix:
        raise ValueError("incomplete slice")
    boundary = 0 if resident_iwram else n + (0 if thumb else s) - 1
    return prefix, boundary


if __name__ == "__main__":
    transcript, *fields = sys.argv[1:]
    options = list(map(int, fields))
    if len(options) != 5 or any(options[i] not in (0, 1) for i in (0, 1, 3, 4)):
        raise SystemExit("invalid timing lane")
    with open(transcript, encoding="ascii") as f:
        prefix, boundary = costs(f.read(), *options)
    print(prefix[-1] + boundary)
