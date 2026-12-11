#!/usr/bin/env python3
"""Independent bounded test oracle (BPS1 SourceRead/TargetRead, authored bytes only)."""
import hashlib
import random
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

JAVA = sys.argv[1]
CLASSES = sys.argv[2]
COMMAND = [JAVA, '-Xmx8m', '-cp', CLASSES, 'app.gbamaker.maker.BpsExportCli']


def decode(src, blob):
    assert blob[:4] == b'BPS1' and len(blob) >= 19
    base_crc, result_crc, patch_crc = struct.unpack('<III', blob[-12:])
    assert zlib.crc32(src) == base_crc
    assert zlib.crc32(blob[:-4]) == patch_crc
    i, limit = 4, len(blob)-12
    def number():
        nonlocal i
        value, shift = 0, 1
        for _ in range(6):
            assert i < limit
            b = blob[i]
            i += 1
            value += (b & 127) * shift
            if b & 128:
                return value
            shift *= 128
            value += shift
        raise AssertionError('Unterminated biased integer')
    assert number() == len(src)
    expected = number()
    assert 192 <= expected <= 32*(1<<20)
    assert number() == 0  # no environmental metadata from this writer
    result = bytearray()
    modes = []
    while i < limit:
        token = number()
        mode, count = token % 4, token // 4 + 1
        at = len(result)
        assert at+count <= expected
        if mode == 0:
            assert at+count <= len(src)
            result.extend(src[at:at+count])
        elif mode == 1:
            assert i+count <= limit
            result.extend(blob[i:i+count])
            i += count
        else:
            raise AssertionError('Unexpected copy opcode')
        modes.append(mode)
    assert i == limit and len(result) == expected
    assert zlib.crc32(result) == result_crc
    return bytes(result),modes


def run(*args, fail=False):
    status = subprocess.run(COMMAND+list(map(str,args)),capture_output=True,timeout=60)
    if fail:
        assert status.returncode!=0, 'Expected fail-closed'
    else:
        assert status.returncode==0, status.stderr.decode(errors='replace')


def positive(root, src, edited, *, compact=None, exact_modes=None):
    original, modified, patch = (root/n for n in ('base.gba','edited.gba','test.bps'))
    original.write_bytes(src)
    modified.write_bytes(edited)
    patch.write_bytes(b'prior destination')
    run(original,modified,patch)
    data = patch.read_bytes()
    actual,modes=decode(src,data)
    assert actual == edited
    if compact is not None:
        assert len(data) < compact
    if exact_modes is not None:
        assert modes == exact_modes
    run(original,modified,patch)
    assert patch.read_bytes() == data, 'Output should be deterministic'
    assert original.read_bytes()==src and modified.read_bytes()==edited
    assert not list(root.glob('*.part'))


def main(root):
    rnd = random.Random(0x425053)
    raw = bytes(rnd.getrandbits(8) for _ in range(140000))
    cases = 0
    for length in (192, 255, 256, 16_511, 16_512, 65_535, 65_536, 65_537, 131_072):
        no_op=raw[:length]
        positive(root,no_op,no_op,compact=42,exact_modes=[0]*((length+65535)//65536))
        cases += 1
    for count in (1, 31, 32, 33, 127, 128, 65535,65536):
        n = max(192,count+64)
        src = raw[:n]
        tgt = bytearray(src)
        for i in range(32,32+count):
            tgt[i] ^= 0xff
        positive(root,src,tgt)
        cases += 1
    positive(root,b'X'*192,b'Y'*192,exact_modes=[1])
    positive(root,raw[:192],raw[:192]+b'Z'*30000,compact=30030,exact_modes=[0,1])
    positive(root,raw[:70000],raw[:192],compact=32,exact_modes=[0])
    positive(root,raw[:500],b'A'*1000,exact_modes=[1])
    cases += 4

    original, modified, patch = (root/n for n in ('base.gba','edited.gba','test.bps'))
    base,target = raw[:768],bytes(1024)
    positive(root,base,target)
    accepted = patch.read_bytes()
    result = root/'replayed.gba'
    result.write_bytes(b'sentinel')
    for damaged in (accepted[:-1],accepted[:-1]+bytes([accepted[-1]^1])):
        patch.write_bytes(damaged)
        run('--apply',original,patch,result,fail=True)
        assert result.read_bytes()==b'sentinel'
    patch.write_bytes(accepted)
    wrong = root/'wrong.gba'
    wrong.write_bytes(base[:-1]+bytes([base[-1]^1]))
    run('--apply',wrong,patch,result,fail=True)
    assert result.read_bytes()==b'sentinel'
    alias = root/'alias.bps'
    alias.hardlink_to(modified)
    run(original,modified,alias,fail=True)
    alias.unlink()
    alias.symlink_to(original)
    run(original,modified,alias,fail=True)
    run(original,modified,original,fail=True)
    run(original,modified,modified,fail=True)
    assert original.read_bytes()==base and modified.read_bytes()==target and patch.read_bytes()==accepted
    wrong.write_bytes(b'x'*191)
    run(original,wrong,patch,fail=True)
    with wrong.open('r+b') as f:
        f.truncate(32*(1<<20)+1)
    run(wrong,modified,patch,fail=True)
    assert patch.read_bytes()==accepted and not list(root.glob('*.part'))
    wrong.unlink()
    assert cases==21
    print(f'PASS {cases} boundary/edit families plus independent CRC/command parsing and alias/corruption negatives')

    # Small physical workspace footprint; real 4 MiB replay with -Xmx8m.
    with original.open('wb') as f:
        f.truncate(4*(1<<20))
    with modified.open('wb') as f:
        f.truncate(4*(1<<20))
        for offset in (0,127,128,65535,65536,4*(1<<20)-1):
            f.seek(offset)
            f.write(bytes([31+(offset % 79)]))
    run(original,modified,patch)
    assert len(patch.read_bytes())<330
    run('--apply',original,patch,result)
    assert hashlib.sha256(result.read_bytes()).digest() == hashlib.sha256(modified.read_bytes()).digest()
    assert not list(root.glob('*.part'))
    print('PASS 4 MiB sparse round trip at -Xmx8m; no .part residue')


with tempfile.TemporaryDirectory(prefix='bps-export-oracle-') as work:
    main(Path(work))
