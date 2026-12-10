"""Original synthetic portable double-Thumb-CpuSet capture, no BIOS bytes."""
from pathlib import Path
import struct
import sys

image=bytearray(0x800)
path=sys.argv[1]
source=int(sys.argv[2],0) if len(sys.argv)>2 else 0x16000100
if not 0<=source<=0xffffffff or source&1:
    raise ValueError("expected an even 32-bit source")
def put(offset,x,half=False): struct.pack_into('<H' if half else '<I',image,offset,x)
put(0,0xea00002e);image[0xb2]=0x96
ram=0x02010300
canary=0x4567
p=0xc0
arm_pool=0x600
def arm(*ins):
    global p
    for x in ins:put(p,x);p+=4
def arm_lit(r,x):
    global arm_pool
    arm(0xe59f0000|r<<12|(arm_pool-p-8))
    put(arm_pool,x);arm_pool+=4
arm_lit(4,ram);arm_lit(3,canary);arm_lit(6,ram+72)
arm(0xe0c430b2,0xe1540006,0x1afffffc) # initialize all 36 halfwords
if source==0x02010700:
    arm_lit(4,source);arm_lit(3,0x55d2);arm_lit(6,source+32)
    arm(0xe0c430b2,0xe2833001,0xe1540006,0x1afffffb)
# PC-relative ADD uses a rotated immediate: select exact encodings for both
# runtime relocation (raw multiboot EWRAM) and conventional cartridge mode.
def adr(rd,address):
    delta=address-p-8
    for rot in range(16):
        for k in range(256):
            n=rot*2
            if ((k>>n)|(k<<(32-n)))&0xffffffff==delta:
                arm(0xe28f0000|rd<<12|rot<<8|k)
                return
    raise ValueError(f"unencodable ADR {delta:#x}")
adr(5,0x200);adr(4,0x180);arm(0xe3844001,0xe12fff14)
p=0x180
pool=0x1b0
def thumb(*ins):
    global p
    for x in ins:put(p,x,True);p+=2
def thumb_lit(r,v):
    global pool
    thumb(0x4800|r<<8|((pool-((p+4)&~3))//4));put(pool,v);pool+=4
for d in (ram+2,ram+38):
    thumb_lit(0,source);thumb_lit(1,d);thumb(0x2210,0xdf0b)
thumb(0x4728) # BX r5, return to ARM
p=0x200
arm_lit(4,0x04000000);arm_lit(3,0x0403);arm(0xe1c430b0)
arm_lit(4,ram);arm_lit(5,0x06000000);arm_lit(6,ram+72)
arm_lit(8,0x7fff)
# Render one halfword per row, low bit first. Black/white is reversible
# from a console-screen photo (no individual RGB555 level needs decoding).
arm(0xe0d430b2,0xe1a01005,0xe3a02001,0xe3a00010,0xe1130002,0x03a0c000,
    0x11a0c008,0xe0c1c0b2,0xe1a02082,0xe2500001,0x1afffff8,
    0xe2855e1e,0xe1540006,0x1afffff1,0xeafffffe)
Path(path).write_bytes(image)
