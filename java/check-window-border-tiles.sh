#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/window-border-tiles.js" "$d"
mkdir "$d/bundle"
bash "$root/factory/stage-compiler.sh" "$d/bundle"
node "$root/factory/tests/shim-parity.js" "$d/bundle" "$d/fixtures" "$d/parity"
for dir in "$d"/parity/node/*; do
    grep -q 'NativeWindowBorderTiles.copy0(g)' "$dir"/*.java
done
cat >"$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
import java.util.Arrays;
final class Game {
    final int[] R=new int[16],addr=new int[8],value=new int[8];
    int writes;
    void ww(int a,int v){addr[writes]=a;value[writes++]=v;}
}
final class Probe {
    static void check(boolean b){if(!b)throw new AssertionError();}
    static Game game(int link,int src,int width,int height,int x,int y,int buffer){
        Game g=new Game();
        g.R[14]=link;g.R[0]=src;g.R[1]=buffer+(y*width+x)*32;g.R[2]=0x04000008;
        g.R[4]=x;g.R[5]=y;g.R[6]=width;g.R[7]=height;g.R[8]=buffer;
        return g;
    }
    public static void main(String[] args){
        int link=Integer.parseInt(args[0]),src=Integer.parseInt(args[1]),
            middle=Integer.parseInt(args[2]),last=Integer.parseInt(args[3]),id=Integer.parseInt(args[4]);
        for(int[] rec:new int[][]{{0,0,5,4,0},{3,1,5,4,middle},{2,3,5,4,last},{0,0,1,1,0}}){
            int x=rec[0],y=rec[1],w=rec[2],h=rec[3],t=rec[4];
            Game g=game(link,src+32*t,w,h,x,y,id==0?0x02040_000-w*h*32:0x03008_000-w*h*32);
            int[] before=g.R.clone();
            check(NativeWindowBorderTiles.copy0(g));check(g.writes==8);check(Arrays.equals(g.R,before));
            for(int i=0;i<8;i++){
                check(g.addr[i]==g.R[1]+4*i);
                check(g.value[i]==0xda700000+id*0x10000+256*t+i);
            }
        }
        int[] b={14,2,2,2,0,0,0,1,1,4,4,5,5,6,6,7,7,8,8,8,8};
        int[] v={link+2,0x04000009,0x05000008,8,src,src+32*middle+1,src+32*last,
            0x02001101,0x02001104,-1,5,-1,4,0,33,0,33,0x0203ffff,0x0203fff0,0x03007fe0,0x06000000};
        for(int i=0;i<b.length;i++){
            Game g=game(link,src+32*middle,5,4,3,1,0x02001000);g.R[b[i]]=v[i];
            int[] before=g.R.clone();
            check(!NativeWindowBorderTiles.copy0(g));check(g.writes==0);check(Arrays.equals(g.R,before));
        }
        System.out.println("PASS window border JVM: 32 expected writes; 21 calls rejected with no side effects");
    }
}
JAVA
for dir in "$d"/0 "$d"/1; do
    read -r -a args <"$dir/args"
    "${j}javac" --release 8 -d "$dir" "$dir/NativeWindowBorderTiles.java" "$d/Probe.java"
    "${j}java" -cp "$dir" com.gba2apk.game.Probe "${args[@]}"
done
