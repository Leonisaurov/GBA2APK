"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{prepare}=require("../world-layout");
const BASE=0x08000000,root=path.resolve(__dirname,"../.."),jvm=process.argv.includes("--jvm"),
    tmp=jvm?fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),"tile-transition-")):null;
try{
for(const [id,origin,desc] of [[0,0,0x03001500],[1,0x600,0x02003200]]){
    const rom=Buffer.alloc(0x6000),L=0x340+origin,S=L+0x40,V=S+0x70,W=S+0xe0,B=W+64,Q=L+0x200,A=Q+36,G=L+0x2c0,
        last=L+0x430,draw=L+0x4c0,U=L+0x540,M=L+0x590,F=L+0x610,BIOS=L+0x660,task=L+0x6a0,
        t=0x2800+id*0xc0,fa=0x1c00+id*0x40,attrs=0x2340+id*0x40,pix=0x3000+id*0x800,
        h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        op=(p,...v)=>v.forEach((n,i)=>h(p+2*i,n)),
        bl=(p,x)=>{const d=x-p-4;op(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,r,c,v)=>{h(p,0x4800|(r<<8)|((c-((p+4)&~3))>>2));w(c,v);};
    op(L,0xb500,0x1c02,0x0409,0x0c09,0xe005,0x8810,0x4288,0xd101,0x1c10,0xe004,
        0x320c,0x6850,0x2800,0xd1f6,0x2000,0xbc02,0x4708);
    op(Q,0xb500,0x1c03,0x1c0a,0,0x1c19,0,0,0x0600,0x2800,0xd003,0x2012,0xe002,
        0,0,0x20f1,0xbc02,0x4708,0);
    lit(Q+6,0,Q+24,BASE+t);bl(Q+10,A);
    op(A,0xb510,0x1c04,0x1c08,0x1c11,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x2800,0xd003,0x7880,0x0600,0x1600,0xe001,0x2001,0x4240,0xbc10,0xbc02,0x4708);
    bl(A+8,G);bl(A+20,L);
    op(S,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x1c04,0x2800,0xd00d,0x78c0,0,0x2800,0xd100,0,0x1c08,0,0,0x1c01,0x1c20,0x1c2a,0x1c33,0,0,
        0xbc70,0xbc01,0x4700);
    bl(S+12,G);bl(S+24,L);lit(S+36,1,S+80,BASE+fa+16);lit(S+42,1,S+84,BASE+fa);
    bl(S+46,last);bl(S+58,draw);
    op(W,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409,0,0,0x0600,0x0e00,0,0,0x0600,0x2800,
        0xd004,0,0x1c21,0x1c2a,0,0,0xbc30,0xbc01,0x4700);
    bl(W+14,last);bl(W+22,last);lit(W+32,0,W+48,BASE+t);bl(W+38,S);
    op(V,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31,0,0,0x1c01,0x0409,0x0c09,0x1c20,0,0,
        0x1c02,0x1c14,0x2a00,0xd102,0x2001,0x4240,0xe010,0x78d0,0x2800,0xd005,0,0x1c10,
        0xe004,0,0,0,0,0x1c20,0x1c2a,0x1c33,0,0,0x0600,0x1600,0xbc70,0xbc02,0x4708);
    bl(V+12,G);bl(V+24,L);lit(V+48,1,V+56,BASE+fa+16);lit(V+60,1,V+84,BASE+fa);bl(V+68,task);
    op(B,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409,0,0,0x0600,0x0e00,0,0,0x0600,0x2800,
        0xd009,0,0x1c21,0x1c2a,0,0,0x0600,0x1600,0xe003,0,0,0x2001,0x4240,0xbc30,0xbc02,0x4708);
    bl(B+14,last);bl(B+22,last);lit(B+32,0,B+48,BASE+t);bl(B+38,V);
    // The original synthetic task accepts both coordinates and the
    // exact row/descriptor pair, then returns the descriptor's low byte.
    op(task,0xb5f0,0x4647,0xb480,0x1c06,0x1c0d,0x1c17,0x4698,0x1c28,0xbc08,0x4698,0xbcf0,0xbc02,0x4708);
    op(G,0xb5f0,0x464f,0x4646,0xb4c0,0x4680,0x4689,0x2800,0xdb13,0,0x680a,0x4590,0xda0f,0x4648,
        0x2800,0xdb0c,0x6848,0x4581,0xda09,0x4648,0x4350,0x4440,0x6889,0x0040,0x1840,0x8807,0xe01e);
    lit(G+16,1,G+52,desc);
    // The synthetic out-of-grid path returns a neutral tile. Production
    // proof identifies the in-grid projection and original restored exit.
    op(G+56,0x2700,0xe01a);
    op(G+114,0,0x4287,0xd007,0x4007,0x1c38,0xe021);
    lit(G+114,0,G+132,1023);
    op(G+136,0xe01d);
    op(G+190,0x4308,0x4038,0xbc18,0x4698,0x46a1,0xbcf0,0xbc02,0x4708);
    op(last,0xb500,0x1c01,0xe000,0x3104,0x7808,0x2800,0xd1fb,0x1f08,0xbc02,0x4708);
    op(draw,0xb5f0,0x1c04,0x1c0d,0x1c16,0x1c1f,0x8869,0,0x4281,0xd108,0x1c20,0x1c31,0x1c3a,
        0,0,0xe00d,0,0,0,0x8869,0x6860,0x1840,0,0,0x68a3,0x1c20,0x1c31,0x1c3a,0,0,0xbcf0,0xbc01,0x4700);
    lit(draw+12,0,draw+32,65535);bl(draw+24,last);bl(draw+42,U);bl(draw+54,M);
    op(U,0xb500,0,0x2240,0,0,0xbc01,0x4700);lit(U+2,1,U+16,0x06004900);bl(U+6,BIOS);
    op(BIOS,0xdf0c,0x4770);
    op(M,0xb570,0xb084,0x1c0d,0x1c16,0x1c1c,0x78c0,0x2800,0xd106,0x21fe,0x0089,0x4668,0x1c22);
    bl(M+24,F);
    op(F,0xb570,0x1c06,0x0409,0x0c0d,0x2400,0x1c31,0x7810,0x0700,0x0c03,0x3201,
        0x1928,0x4303,0x800b,0x3102,0x3401,0x2c03,0xddf4,0x2c07,0xdc09,0x0060,0x1981,
        0x7810,0x0303,0x3201,0x800b,0x3102,0x3401,0x2c07,0xddf7,0xbc70,0xbc01,0x4700);
    w(fa,0xffff0004);w(fa+4,4);
    w(fa+16,0xffff0004);w(fa+20,4);w(fa+24,0x00200004);
    const keys=[18+id,93+id,511-id];
    keys.forEach((k,i)=>{
        const p=t+i*12;h(p,k);rom[p+2]=(i+id)&1;rom[p+3]=i&1;
        w(p+4,BASE+pix+0x200*i);w(p+8,BASE+attrs+8*i);
        rom.fill(i*2+1,attrs+8*i,attrs+8*i+8);
    });
    const owned=[BASE+L+22,BASE+L+10,BASE+A+28,BASE+V+42],sites=b=>prepare(b).sites;
    let result=sites(rom);
    assert.equal(result.size,4);assert(owned.every(p=>result.has(p)));
    assert.match(result.get(owned[0]),/readProvedCartWord/);
    assert(result.get(owned[0]).includes("case 0x"+(BASE+t+40).toString(16)));
    assert(!result.get(owned[0]).includes("case 0x"+(BASE+t+52).toString(16)));
    assert.match(result.get(owned[1]),/readProvedCartHalf/);assert.match(result.get(owned[2]),/readProvedCartByte/);
    for(const [p,v,n=2] of [
        [L+20,0x3208],[L+22,0x6890],[L+26,0xd0f6],[L+32,0x4700],
        [G+34,0x4649],[G+132,1024,4],[A+28,0x78c0],[A+38,0x4249],
        [Q+24,BASE+t+12,4],[S+34,0x7880],[W+48,BASE+t+12,4],[draw+46,0x6863],
        [U+4,0x2220],[BIOS,0xdf0b],[F+54,0x2c08],
        [t+12,keys[0]],[t+2,2,1],[t+3,2,1],[t+4,BASE+G,4],[t+8,BASE+t,4],
        [attrs,16,1],[t+36+8,BASE+attrs,4],[fa+8,1],[fa+22,1],
    ]){
        const b=Buffer.from(rom);if(n===4)b.writeUInt32LE(v,p);else if(n===2)b.writeUInt16LE(v,p);else b.writeUInt8(v,p);
        assert(!sites(b).has(owned[0]),"unexpected transition claim for synthetic mutation "+p);
    }
    assert.match(result.get(owned[3]),/readProvedCartByte/);
    assert(!result.has(BASE+S+34));
    for(const [p,v,n=2] of [
        [V+34,0xd101],[V+38,0x4249],[V+42,0x7890],[V+46,0xd004],
        [V+50,0x1c18],[V+62,0x1c28],[V+64,0x1c32],[V+72,0x0640],[V+80,0x4700],
        [V+56,BASE+fa,4],[V+84,BASE+fa+16,4],[B+30,0xd008],[B+48,BASE+t+12,4],
        [task+10,0x1c1f],
    ]){
        const b=Buffer.from(rom);if(n===4)b.writeUInt32LE(v,p);else b.writeUInt16LE(v,p);
        const x=sites(b);assert.equal(x.size,3);assert(!x.has(owned[3]));
        assert(owned.slice(0,3).every(p=>x.has(p)));
    }
    const neighbor=Buffer.from(rom);neighbor.writeUInt32LE(0xdeadbeef,t+48);
    assert.deepEqual([...sites(neighbor)],[...result]);
    if(!jvm)continue;
    const boot=0x240;
    w(0,0xea00007e);rom[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,BASE+boot+1);
    const vb=0x2a0;
    op(boot,0xb500,0x2e02,0xd000|(((vb-(boot+4)-4)>>1)&255),0x1c0a,0x1c01,0,0,0,0x2709,0xe7fe);
    lit(boot+10,0,boot+32,BASE+t);bl(boot+12,A);
    op(vb,0x1c0a,0x1c01,0,0,0,0x2709,0xe7fe);
    lit(vb+4,0,vb+20,BASE+t);bl(vb+6,V);
    const r=path.join(tmp,"case"+id+".gba"),out=path.join(tmp,"g"+id),classes=path.join(tmp,"c"+id),probe=path.join(tmp,"Probe.java");
    fs.writeFileSync(r,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),r,"160","--java-dir",out,"--profile",
        path.join(root,"tools/profile-empty.json"),"--no-cartridge"],{stdio:"inherit"});
    fs.unlinkSync(r);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
public class Probe {
    public static void main(String[] args){
        int[] keys={${keys.join(",")},901},expected={${id},${1-id},${id},-1};
        for(int route=1;route<=3;route++)for(int x=0;x<keys.length;x++){
            if(route==3&&x!=0)continue;
            Game g=new Game(new byte[0]);int d=${desc},tiles=${desc+0x100};
            if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
            g.ww(d,4);g.ww(d+4,1);g.ww(d+8,tiles);
            for(int j=0;j<keys.length;j++)g.wh(tiles+2*j,(j<<10)|keys[j]);
            if(route==3)g.beginIndexedTileCopy(${BASE+t+3},-1,1,new String[]{"10"});
            g.R[0]=x;g.R[6]=Math.min(2,route);g.stepFrame(280896);
            int want=route==1?expected[x]:(x==keys.length-1?-1:(${fa}+16*(route==3?1:x&1))&255);
            if(g.R[0]!=want||g.R[7]!=9||g.rw(d+8)!=tiles)
                throw new AssertionError("mode/variant or miss route="+route+" x="+x+" got "+g.R[0]+" expected="+want);
        }
        System.out.println("PASS detached coordinates: old mode, exact sibling variant, terminal miss, variant overlay");
    }
}
`);
    const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin"):"",
        bin=f=>j?path.join(j,f):f,dyn=path.join(root,"java/src/com/gba2apk/game"),
        list=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f));
    execFileSync(bin("javac"),["--release","8","-d",classes,...list(out),...list(dyn),probe],{stdio:"inherit"});
    execFileSync(bin("java"),["-cp",classes,"com.gba2apk.game.Probe"],{stdio:"inherit"});
}
console.log("PASS two relocated tile-transition directories, 48 base and 28 sibling-only negative controls, unchanged neighbor");
}finally{if(tmp)fs.rmSync(tmp,{recursive:true,force:true});}
