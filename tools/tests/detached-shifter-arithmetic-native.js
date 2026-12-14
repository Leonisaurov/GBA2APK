"use strict";
// Synthetic oracle: shift carry through ADCS/SBCS, including register shift
// amounts whose low byte is 0/31/32/33/255; no imported game payload.
// ARM arithmetic with an inline shift must use CPSR.C, not shifter C.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
      {execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"Usage: node tools/tests/detached-shifter-arithmetic-native.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-shift-carry-native-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const base=0x08000000, sink=0x02000400, sentinel=0x74c2b7a9;
const u=x=>BigInt.asUintN(32,x), signed=x=>BigInt.asIntN(32,x);
const vectors=[
    [0,0xffffffff,0,0], [0x80000001,0x7fffffff,1,1],
    [0xffffffff,0x80000000,2,0], [0x80000000,1,31,1],
    [0x80000001,0xffffffff,32,0], [0x7fffffff,0x7fffffff,33,1],
    [0x80000000,0,255,0], [1,0xffffffff,256,1],
    [0x80000000,0x80000000,257,0], [0xffffffff,0x7fffffff,0x800001ff,1]
];
function shift(kind,x,s,c){
    if(s===0)return [x,c];
    s=BigInt(s);
    if(kind===0)return [u(x<<s),s>32n?0n:x>>(32n-s)&1n];
    if(kind===1)return [x>>s,s>32n?0n:x>>(s-1n)&1n];
    if(kind===2){const y=signed(x);return [u(y>>s),y>>(s-1n)&1n];}
    const n=s%32n,y=u((x>>n)|(x<<(32n-n)));
    return [y,y>>31n];
}
function add(x,y,c){
    const sum=x+y+c, sy=signed(x)+signed(y)+c, result=u(sum);
    return [result,sum>>32n,(sy!==signed(result))?1n:0n];
}
function predict(kind,[x,y,n,initialCarry],mut){
    x=BigInt(x);y=BigInt(y);
    const [s,c]=shift(kind,x,n&255,BigInt(initialCarry));
    const [a,ca]=add(s,mut?u(~y):y,c); // mutate ADC into SBC for one vector
    const [b,cb,vb]=add(a,u(~x),ca);
    const flags=((b>>31n)*8n+(b===0n?4n:0n)+cb*2n+vb)<<28n;
    return [s,a,b,flags].map(Number);
}
function flags(result,c,v){
    return ((result>>31n)*8n+(result===0n?4n:0n)+c*2n+v)<<28n;
}
function predictInline(kind,[x,y,n,initialCarry],mut){
    const c=BigInt(initialCarry),lhs=BigInt(y);
    const [s]=shift(kind,BigInt(x),n&255,c);
    const [a,ca,va]=add(lhs,mut?u(~s):s,c);
    const [b,cb,vb]=add(s,u(~lhs),c);
    return [flags(a,ca,va),a,b,flags(b,cb,vb)].map(Number);
}
function run(program,args,cwd=temp){
    return execFileSync(program,args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:120000,maxBuffer:4<<20});
}
function build(mutant,cart){
    // Outside mGBA's multiboot size limit; enforce cartridge boot.
    const rom=Buffer.alloc(0x40100);
    const w=(p,n)=>rom.writeUInt32LE(n>>>0,p), h=(p,n)=>rom.writeUInt16LE(n,p);
    const lb=(p,r,k)=>w(p,0xe59f0000|(r<<12)|(k-p-8));
    const ab=(p,k)=>w(p,0xea000000|(((k-p-8)>>2)&0xffffff));
    const first=0x240, stride=0x80, rows=[];
    ab(0,0xc0);rom[0xb2]=0x96;w(0xc0,0xe321f0df);ab(0xc4,first);
    for(const form of ["ARM","Thumb","ARM inline"]) for(let kind=0;kind<4;kind++) for(const v of vectors){
        const thumb=form==="Thumb",inline=form==="ARM inline";
        const i=rows.length, p=first+i*stride, pool=p+0x60, t=p+0x28, off=i*16;
        const mutate=mutant&&((thumb&&kind===3&&v===vectors[1])||(inline&&kind===1&&v===vectors[1]));
        rows.push({want:(inline?predictInline:predict)(kind,v,mutate),label:form+"/"+kind+"/"+v[2],mutate});
        [[0,v[0]],[1,v[1]],[2,v[2]],[4,sink],[7,v[3]<<29]].forEach(([r,n],i)=>{
            lb(p+4*i,r,pool+4*i);
            w(pool+4*i,n);
        });
        w(p+20,0xe128f007); // MSR CPSR_f,r7: controlled input flags before shifter.
        let q;
        if(thumb){
            lb(p+24,7,pool+20);w(p+28,0xe12fff17);w(pool+20,base+t+1);
            const shiftOp=[2,3,4,7][kind];
            [0x4603,0x4000|(shiftOp<<6)|(2<<3)|3,0x461d,
                0x4000|((mutate?6:5)<<6)|(1<<3)|5,0x462e,0x4186,
                0x4778,0x46c0].forEach((ins,n)=>h(t+2*n,ins));
            q=t+16;
        }else if(inline){
            // Both arithmetic operations get the same explicit CPSR carry,
            // independent of each shift's own carry-out and the other op.
            const shiftRegister=0x210|(kind<<5);
            w(p+24,(mutate?0xe0d15000:0xe0b15000)|shiftRegister);
            w(p+28,0xe10f3000); // MRS r3, CPSR
            w(p+32,0xe203320f); // AND r3, r3, #0xf0000000
            w(p+36,0xe128f007); // restore input CPSR_f
            w(p+40,0xe0f16000|shiftRegister); // RSCS r6, r1, r0, SHIFT r2
            q=p+44;
        }else{
            w(p+24,0xe1b03210|(kind<<5)); // MOVS r3,r0,SHIFT r2
            w(p+28,0xe0b35001);           // ADCS r5,r3,r1
            w(p+32,0xe0d56000);           // SBCS r6,r5,r0
            q=p+36;
        }
        w(q,0xe10f7000); w(q+4,0xe207720f); // Read only NZCV, independent of BIOS mode.
        [3,5,6,7].forEach((r,n)=>w(q+8+n*4,0xe5840000|(r<<12)|off|n*4));
        ab(q+24,p+stride);
    }
    const tail=first+rows.length*stride,done=tail+16;
    lb(tail,0,done+4);lb(tail+4,4,done+8);w(tail+8,0xe5840000);w(tail+12,0xe3a00000);
    w(done+4,sentinel);w(done+8,sink+rows.length*16);
    ab(done,done);fs.writeFileSync(cart,rom);
    return {rows,done:base+done};
}
const python=String.raw`
import runpy,struct,sys
from pathlib import Path
snapshot=runpy.run_path(sys.argv[1])["snapshot"]
state=snapshot(Path(sys.argv[2]),Path(sys.argv[3]).read_bytes())
count=int(sys.argv[4])
marker=struct.pack("<I",int(sys.argv[5]))
# Ignore the bounded CPU/register header (which can retain the last bus word).
offset=state.find(marker,0x1000)
assert offset>=count*16 and state.find(marker,offset+1)==-1, "unique guest completion marker missing"
for i in range(count):
    print(" ".join(f"{x:08x}" for x in struct.unpack_from("<4I",state,offset-count*16+i*16)))
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function trial(mutant){
    const cwd=fs.mkdtempSync(path.join(temp,"case-"));
    const cart=path.join(cwd,"fixture.gba"),gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes");
    const {rows,done}=build(mutant,cart);
    const native=run("python3",["-c",python,path.join(repo,"tools/tests/dma-writeonly-openbus-oracle.py"),oracle,cart,String(rows.length),String(sentinel)],cwd);
    run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"512","--java-dir",gen,
        "--profile",path.join(repo,"tools/profile-empty.json"),"--no-cartridge","--audit",path.join(cwd,"audit.json")],cwd);
    fs.unlinkSync(cart);
    const probe=path.join(cwd,"Probe.java");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(600000);
        if(g.R[15]!=${done}||(g.CPSR&32)!=0||g.rw(${sink}+16*${rows.length})!=${sentinel})throw new AssertionError("terminal ARM loop not reached");
        for(int i=0;i<${rows.length};i++){
            int p=${sink}+i*16;
            System.out.printf("%08x %08x %08x %08x%n",g.rw(p),g.rw(p+4),g.rw(p+8),g.rw(p+12));
        }
    }
}`);
    run(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(repo,"java/src/com/gba2apk/game")),probe],cwd);
    const detached=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"],cwd);
    const parse=s=>s.trim().split("\n").map(line=>line.split(" ").map(v=>Number.parseInt(v,16)));
    const a=parse(native),b=parse(detached);
    assert.equal(a.length,rows.length);assert.equal(b.length,rows.length);
    rows.forEach(({want,label},i)=>{
        assert.deepEqual(a[i],want,"native "+label);
        assert.deepEqual(b[i],want,"detached "+label);
    });
    return {a,rows};
}
try{
    const regular=trial(false), changed=trial(true);
    assert.equal(changed.rows.filter(r=>r.mutate).length,2);
    changed.rows.forEach((r,i)=>{
        if(r.mutate)assert.notDeepEqual(changed.a[i],regular.a[i],"mutant must fail baseline oracle");
        else assert.deepEqual(changed.a[i],regular.a[i],"mutant must not leak into neighboring vector");
    });
    console.log("PASS 80 ARM/Thumb shifter→ADC→SBC and 40 ARM inline ADC/RSC carry/overflow vectors; cartridge-free Java=mGBA=integer oracle; two independent ADC→SBC controls detected");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
