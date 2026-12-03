#!/usr/bin/env python3
"""Compare two already event-aligned Headless/mGBA PPMs without executing a game."""
import argparse
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

W,H=240,160
HEAD=b'P6\n240 160\n255\n'

def read_file(path):
    stream=path.read_bytes()
    if not stream.startswith(HEAD) or len(stream)!=len(HEAD)+W*H*3:
        raise ValueError(f'Not a 240x160 PPM from the harness: {path.name}')
    data=stream[len(HEAD):]
    return [(data[i]>>3)|(data[i+1]>>3)<<5|(data[i+2]>>3)<<10 for i in range(0,len(data),3)]

def rect(s):
    try:
        name, coords=s.split(':')
        x,y,w,h=map(int,coords.split(','))
    except ValueError:
        raise argparse.ArgumentTypeError('region must be name:x,y,width,height')
    if not name or name=='full' or x<0 or y<0 or w<=0 or h<=0 or x+w>W or y+h>H:
        raise argparse.ArgumentTypeError('invalid region name or bounds')
    return name,(x,y,w,h)

def compare(a,b,r):
    x,y,w,h=r
    changed=[(u,v) for v in range(y,y+h) for u in range(x,x+w)
             if a[v*W+u]!=b[v*W+u]]
    return dict(total=w*h,pixels=len(changed),first=changed[0] if changed else None,
                bounds=[min(i for i,j in changed),min(j for i,j in changed),
                        max(i for i,j in changed)+1,max(j for i,j in changed)+1] if changed else None,
                tiles=len({(i//8,j//8) for i,j in changed}))

def self_test():
    with TemporaryDirectory() as directory:
        a,b=(Path(directory)/name for name in ('a.ppm','b.ppm'))
        first=bytearray(W*H*3)
        second=bytearray(first)
        second[0]=7 # same RGB555 value despite different RGB888 storage
        for u,v in ((7,8),(8,8),(239,159)):
            second[3*(v*W+u)+1]=8
        a.write_bytes(HEAD+first)
        b.write_bytes(HEAD+second)
        old,new=read_file(a),read_file(b)
        assert compare(old,new,(0,0,W,H)) == dict(total=38400,pixels=3,
            first=(7,8),bounds=[7,8,240,160],tiles=3)
        assert compare(old,new,(7,8,2,1)) == dict(total=2,pixels=2,
            first=(7,8),bounds=[7,8,9,9],tiles=2)
        assert compare(old,new,(0,0,1,1))['pixels'] == 0
        b.write_bytes(HEAD+second[:-1])
        try:
            read_file(b)
        except ValueError:
            pass
        else:
            raise AssertionError('truncated capture was accepted')
    print('PASS event-aligned RGB555 regions, 8x8 boundaries and truncation guard')

def main():
    if sys.argv[1:] == ['--self-test']:
        self_test()
        return 0
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('a',type=Path)
    p.add_argument('b',type=Path)
    p.add_argument('--roi',default=[],action='append',type=rect)
    p.add_argument('--same',default=[],action='append',help='require chosen named region to match')
    p.add_argument('--different',default=[],action='append',help='require positive/negative control to differ')
    args=p.parse_args()
    regions={'full':(0,0,W,H), **dict(args.roi)}
    if len(regions)!=1+len(args.roi) or not set(args.same+args.different)<=regions.keys() or set(args.same)&set(args.different):
        p.error('invalid named region policy')
    try:
        a,b=read_file(args.a),read_file(args.b)
    except (OSError,ValueError) as e:
        p.error(str(e))
    observed={name:compare(a,b,r) for name,r in regions.items()}
    print(json.dumps(observed,sort_keys=True))
    return int(any(observed[k]['pixels'] for k in args.same) or
               any(not observed[k]['pixels'] for k in args.different))

if __name__=='__main__':
    raise SystemExit(main())
