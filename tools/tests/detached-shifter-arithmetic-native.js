"use strict";
// Synthetic oracle: shift carry through ADCS/SBCS, including register shift
// amounts whose low byte is 0/31/32/33/255; no imported game payload.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
      {execFileSync}=require("node:child_process");
assert.equal(process.argv.length,3,"Usage: node tools/tests/detached-shifter-arithmetic-native.js TRUSTED_MGBA_LIBRETRO");
const oracle=fs.realpathSync(process.argv[2]),repo=path.resolve(__dirname,"../..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-shift-carry-native-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const base=0x08000000, sink=0x02000400;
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
    ab(0,first);rom[0xb2]=0x96;
    for(const thumb of [false,true]) for(let kind=0;kind<4;kind++) for(const v of vectors){
        const i=rows.length, p=first+i*stride, pool=p+0x60, t=p+0x28, off=i*16;
        const mutate=mutant&&thumb&&kind===3&&v===vectors[1];
        rows.push({want:predict(kind,v,mutate),label:(thumb?"Thumb":"ARM")+"/"+kind+"/"+v[2],mutate});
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
    const done=first+rows.length*stride;
    ab(done,done);fs.writeFileSync(cart,rom);
    return {rows,done:base+done};
}
const python=String.raw`
import ctypes as C
from pathlib import Path
import struct, sys
lib=C.CDLL(sys.argv[1])
def cb(name,result,args,fn):
    f=C.CFUNCTYPE(result,*args)(fn)
    setter=getattr(lib,"retro_set_"+name)
    setter.argtypes=[type(f)]
    setter(f)
    return f
callbacks=[
    cb("environment",C.c_bool,[C.c_uint,C.c_void_p],lambda cmd,p:cmd==10),
    cb("video_refresh",None,[C.c_void_p,C.c_uint,C.c_uint,C.c_size_t],lambda *a:None),
    cb("audio_sample",None,[C.c_int16,C.c_int16],lambda *a:None),
    cb("audio_sample_batch",C.c_size_t,[C.c_void_p,C.c_size_t],lambda p,n:n),
    cb("input_poll",None,[],lambda:None),
    cb("input_state",C.c_int16,[C.c_uint,C.c_uint,C.c_uint,C.c_uint],lambda *a:0),
]
class Game(C.Structure):
    _fields_=[("path",C.c_char_p),("data",C.c_void_p),("size",C.c_size_t),("meta",C.c_char_p)]
rom=Path(sys.argv[2]).read_bytes()
buf=C.create_string_buffer(rom)
info=Game(b"synthetic-shifter-arithmetic.gba",C.addressof(buf),len(rom),None)
lib.retro_load_game.argtypes=[C.POINTER(Game)]
lib.retro_load_game.restype=C.c_bool
lib.retro_serialize_size.restype=C.c_size_t
lib.retro_serialize.argtypes=[C.c_void_p,C.c_size_t]
lib.retro_serialize.restype=C.c_bool
lib.retro_init()
try:
    if not lib.retro_load_game(C.byref(info)): raise RuntimeError("synthetic cartridge refused")
    try:
        for i in range(3):lib.retro_run()
        state=C.create_string_buffer(lib.retro_serialize_size())
        if not lib.retro_serialize(state,len(state)) or len(state)<0x61000 or struct.unpack_from("<I",state.raw)[0]!=0x0100000b:
            raise RuntimeError("unsupported native GBA state layout")
        # Pinned mGBA state GBA EWRAM base 0x21000; fixture starts at EWRAM + 0x400.
        for i in range(int(sys.argv[3])):
            print(" ".join(f"{x:08x}" for x in struct.unpack_from("<4I",state.raw,0x21400+i*16)))
    finally: lib.retro_unload_game()
finally: lib.retro_deinit()
`;
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function trial(mutant){
    const cwd=fs.mkdtempSync(path.join(temp,"case-"));
    const cart=path.join(cwd,"fixture.gba"),gen=path.join(cwd,"gen"),classes=path.join(cwd,"classes");
    const {rows,done}=build(mutant,cart);
    const native=run("python3",["-c",python,oracle,cart,String(rows.length)],cwd);
    run(process.execPath,[path.join(repo,"tools/recompiler.js"),cart,"512","--java-dir",gen,
        "--profile",path.join(repo,"tools/profile-empty.json"),"--no-cartridge"],cwd);
    fs.unlinkSync(cart);
    const probe=path.join(cwd,"Probe.java");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(600000);
        if(g.R[15]!=${done}||(g.CPSR&32)!=0)throw new AssertionError("terminal ARM loop not reached");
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
    assert.equal(changed.rows.filter(r=>r.mutate).length,1);
    changed.rows.forEach((r,i)=>{
        if(r.mutate)assert.notDeepEqual(changed.a[i],regular.a[i],"mutant must fail baseline oracle");
        else assert.deepEqual(changed.a[i],regular.a[i],"mutant must not leak into neighboring vector");
    });
    console.log("PASS 80 ARM/Thumb shifter→ADC→SBC carry/overflow vectors, cartridge-free Java=mGBA=integer oracle, live ADC→SBC mutant detected");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
