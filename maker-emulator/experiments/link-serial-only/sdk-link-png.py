"""Bounded PNG sampler for screenshots produced by Android screencap."""
import struct
import zlib

PNG = b"\x89PNG\r\n\x1a\n"


def paeth(a, b, c):
    p = a + b - c
    aa, bb, cc = abs(p-a), abs(p-b), abs(p-c)
    return a if aa <= bb and aa <= cc else b if bb <= cc else c


def sample(data):
    if len(data) > 16_000_000 or not data.startswith(PNG):
        raise ValueError("not a complete Android PNG")
    width = height = channels = 0
    chunks = []
    pos = len(PNG)
    completed = False
    while pos + 12 <= len(data):
        n, kind = struct.unpack_from(">I4s", data, pos)
        end = pos + 12 + n
        if end > len(data):
            raise ValueError("truncated PNG chunk")
        body = data[pos+8:pos+8+n]
        if zlib.crc32(kind+body) != struct.unpack_from(">I", data, end-4)[0]:
            raise ValueError("PNG checksum mismatch")
        if kind == b"IHDR":
            if pos != 8 or n != 13:
                raise ValueError("unsupported PNG header")
            width, height, bits, color, comp, filt, inter = struct.unpack(">IIBBBBB",body)
            if not (8 <= width <= 4096 and 8 <= height <= 4096 and
                    bits == 8 and color in (2, 6) and comp == filt == inter == 0):
                raise ValueError("unsupported Android PNG pixel layout")
            channels = 3 if color == 2 else 4
        elif kind == b"IDAT":
            chunks.append(body)
        elif kind == b"IEND":
            completed = n == 0 and end == len(data)
            break
        pos = end
    if not (completed and channels and chunks):
        raise ValueError("missing Android PNG data/end")
    stride = width*channels
    cap = height*(stride+1)
    if cap > 24_000_000:
        raise ValueError("oversized PNG raster")
    d = zlib.decompressobj()
    raster = d.decompress(b"".join(chunks), cap+1)
    if len(raster) != cap or not d.eof or d.unused_data:
        raise ValueError("invalid PNG raster size")
    row, col = round(height*.26), round(width*.45)*channels
    prev = bytearray(stride)
    for y in range(row+1):
        method = raster[y*(stride+1)]
        line = bytearray(raster[y*(stride+1)+1:(y+1)*(stride+1)])
        if method > 4:
            raise ValueError("invalid PNG filter")
        if method:
            for x in range(stride):
                left = line[x-channels] if x >= channels else 0
                up, upper_left = prev[x], prev[x-channels] if x >= channels else 0
                delta = left if method == 1 else up if method == 2 else (left+up)//2 if method == 3 else paeth(left,up,upper_left)
                line[x] = (line[x]+delta) & 255
        prev = line
    return width,height,tuple(prev[col:col+3])
