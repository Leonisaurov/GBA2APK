"""Bounded PNG sampler for screenshots produced by Android screencap."""
import struct
import zlib

PNG = b"\x89PNG\r\n\x1a\n"


def paeth(a, b, c):
    p = a + b - c
    aa, bb, cc = abs(p-a), abs(p-b), abs(p-c)
    return a if aa <= bb and aa <= cc else b if bb <= cc else c


def viewport(data):
    """Resolve actual display dimensions, independent of pixel color/content."""
    if len(data)<33 or data[:16]!=PNG+b"\x00\x00\x00\x0dIHDR":
        raise ValueError("incomplete Android PNG header")
    if zlib.crc32(data[12:29])!=struct.unpack_from(">I",data,29)[0]:
        raise ValueError("PNG header checksum mismatch")
    w,h=struct.unpack_from(">II",data,16)
    if not (8<=w<=4096 and 8<=h<=4096):
        raise ValueError("invalid Android viewport dimensions")
    return w,h


def decode(data):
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
    return width,height,channels,raster


def points(decoded,points):
    w,h,ch,raster=decoded
    stride=w*ch
    if any(not (0<=x<w and 0<=y<h) for x,y in points):
        raise ValueError("PNG sample outside image")
    rows={}
    for x,y in points:
        rows.setdefault(y,set()).add(x)
    samples={}
    prev=bytearray(stride)
    for y in range(max(rows)+1):
        method=raster[y*(stride+1)]
        line=bytearray(raster[y*(stride+1)+1:(y+1)*(stride+1)])
        if method>4:
            raise ValueError("invalid PNG filter")
        if method:
            for x in range(stride):
                left=line[x-ch] if x>=ch else 0
                up,upper_left=prev[x],prev[x-ch] if x>=ch else 0
                delta=left if method==1 else up if method==2 else (left+up)//2 if method==3 else paeth(left,up,upper_left)
                line[x]=(line[x]+delta)&255
        for x in rows.get(y,()):
            samples[x,y]=tuple(line[x*ch:x*ch+3])
        prev=line
    return samples


def sample(data):
    decoded=decode(data)
    w,h=decoded[:2]
    p=round(w*.45),round(h*.26)
    return w,h,points(decoded,[p])[p]


# Coordinates are inside large painted fixture cells, not on glyph edges.
# Sample the middle band left/right of the A glyph to avoid the touch
# controls drawn over the fixture's framebuffer (cruceta, A/B, L/R, etc.).
_BACKGROUND=((74,37),(165,37),(70,65),(170,65),(70,105),(170,105),(75,130),(165,130))
_WHITE=((112,56),(120,56),(128,56),(104,64),(136,64),(112,80),(120,80),(128,80),
        (104,88),(136,88))
_HOLES=((104,56),(136,56),(112,64),(120,64),(128,64),(112,88),(120,88),(128,88))
_CANDIDATE_SCALES=(1.0,.98,.96,.94,.92,.90,.88,.86,.84,.82,.80,.76,.72,.68)


def fixture(data):
    """Return only a multispot rendered fixture signature, not guessed colors."""
    decoded=decode(data)
    w,h=decoded[:2]
    if w<=h:
        return w,h,"portrait"
    sets=[]
    coords=_BACKGROUND+_WHITE+_HOLES
    fit=min(w/240,h/160)
    for factor in _CANDIDATE_SCALES:
        k=fit*factor
        for dy in (0,-h*.018,h*.018,-h*.036,h*.036):
            project=lambda x,y:(round(w/2+(x-120)*k),round(h/2+(y-80)*k+dy))
            projected=[project(x,y) for x,y in coords]
            if len(set(projected))==len(coords) and all(0<=x<w and 0<=y<h for x,y in projected):
                sets.append(projected)
    if not sets:
        return w,h,"unmatched"
    colors=points(decoded,{p for seq in sets for p in seq})
    def is_color(pixel,phase):
        r,g,b=pixel
        if phase=="blue":
            return b>180 and max(r,g)<70
        if phase=="amber":
            return min(r,g)>180 and b<70
        if phase=="green":
            return g>180 and max(r,b)<70
        return min(r,g,b)>210
    found=set()
    for seq in sets:
        palette=[colors[p] for p in seq]
        if all(is_color(rgb,"green") for rgb in palette):
            found.add("green")
        i,j=len(_BACKGROUND),len(_BACKGROUND)+len(_WHITE)
        for phase in ("blue","amber"):
            if (all(is_color(rgb,phase) for rgb in palette[:i]+palette[j:]) and
                all(is_color(rgb,"white") for rgb in palette[i:j])):
                found.add(phase)
    return w,h,next(iter(found)) if len(found)==1 else "unmatched"
