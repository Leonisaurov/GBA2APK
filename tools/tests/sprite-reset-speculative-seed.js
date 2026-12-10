"use strict";
// Compile-only regression. No cartridge bytes from any existing title.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process"),orig=require("../oam-template"),reset=require("../sprite-reset-template");
const B=0x08000000,addr=o=>B+o, r=Buffer.alloc(0x2000,255);
const H=(p,...v)=>v.forEach((n,i)=>r.writeUInt16LE(n,p+2*i)),W=(p,v)=>r.writeUInt32LE(v>>>0,p);
const BL=(p,q)=>{const d=q-p-4;H(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));};
const LT=(p,reg,pool,x)=>{H(p,0x4800|reg<<8|((pool-((p+4)&~3))>>>2));W(pool,x);};
const BRA=(p,t)=>W(p,0xea000000|(((t-p-8)>>2)&0xffffff));
const cp=0x4c0, rs=0x450, owner=0x360, init=0x200, flush=0x280,bios=0x2e0, oam=0x900,src=0xa00, anim=0xb00,aff=0xb10,def=0xb20,cb=0x600,frame=0xb60,af=0xba0;
const dest=0x03001800,arena=0x0200c000;
const M=[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919,0x1c18,0x4328,0x2103,0x4008,0x2800,0xd113,0x1c29,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0xcb01,0xc101,0x3a10,0x2a0f,0xd8f4,0x2a03,0xd904,0xcb01,0xc101,0x3a04,0x2a03,0xd8fa,0x1c0c,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,0x7020,0x3301,0x3401,0x3a01,0x428a,0xd1f8,0x1c28,0xbd30];
BRA(0,0xc0);W(0xc0,0xe12fff1e); H(cb,0x4770);H(cp,...M);
H(init,0xb570,0x0600,0x0609,0x0e0c,0x0e03,0x42a3,0xd20c,0x4e00,0x4d00,0x00d8,0x1980,0x6829,0x686a,0x6001,0x6042,0x1c58,0x0600,0x0e03,0x42a3,0xd3f4,0xbc70,0xbc01,0x4700);
LT(init+14,6,0x240,dest);LT(init+16,5,0x244,addr(oam));
H(flush,0xb500,0x4a00,0x4900,0x1850,0x7801,0x2001,0x4008,0x2800,0xd106,0x1c10,0x3038,0x21e0,0x04c9,0x4a00,0xf000,0xf800,0xbc01,0x4700);
LT(flush+2,2,0x2b0,dest-56);LT(flush+26,2,0x2b4,0x04000100);BL(flush+28,bios);H(bios,0xdf0b,0x4770);
H(rs,0xb500,0x4900,0x2244,0xf000,0xf800,0xbc01,0x4700);LT(rs+2,1,0x470,addr(src));BL(rs+6,cp);
H(owner,0xb530,0x2400,0x0120,0x1900,0x0080,0x4d00,0x1940,0xf000,0xf800,0x4800,0x1820,0x7004,0x1c60,0x0600,0x0e04,0x2c3f,0xd9f0,0x0120,0x1900,0x0080,0x1940,0xf000,0xf800,0xbc30,0xbc01,0x4700);
LT(owner+10,5,0x3c0,arena);LT(owner+18,0,0x3c4,arena+0x1500);BL(owner+14,rs);BL(owner+42,rs);
W(oam,0x00000200);W(oam+4,0);r.fill(0,src,src+68);W(src,0x200); W(src+8,addr(anim));W(src+16,addr(aff));W(src+20,addr(def));W(src+28,addr(cb)+1);W(src+64,0xff000000);
W(anim,addr(frame));W(aff,addr(af));W(frame,65535);W(af,32767);W(af+4,0);
[0xffff0000,addr(oam),addr(anim),0,addr(aff),addr(cb)+1].forEach((x,i)=>W(def+i*4,x));
W(0xc00,addr(src));W(0xc04,addr(src+4));W(0xc08,addr(src+68));W(src+68,0xe12fff1e);
assert.deepEqual(reset.prepare(r,orig.prepare(r).plans).plans.map(p=>p.source),[addr(src)]);
// Inject three independent candidates: reset start and interior are
// template data, while the exact ending boundary is ordinary code.
const raw=Buffer.from(r);
BRA(0xc0,src);
const direct=Buffer.from(r);
raw.copy(r);
BRA(src+68,src);
const incoming=Buffer.from(r);

const root=fs.mkdtempSync(path.join(os.tmpdir(),"sprite-reset-speculative-seed-"));
const compiler=path.join(__dirname,"..","recompiler.js"),profile=path.join(__dirname,"..","profile-empty.json");
const baseline=process.argv.includes("--expect-unfiltered");
function compile(name,bytes) {
    const file=path.join(root,name+".gba"),audit=path.join(root,name+".json");
    fs.writeFileSync(file,bytes);
    execFileSync(process.execPath,["--max-old-space-size=320",compiler,file,"1200",
        "--java-dir",path.join(root,name),"--profile",profile,"--no-cartridge","--audit",audit,
        "--audit-pointer-targets",`0x${addr(src).toString(16)},0x${addr(src+4).toString(16)},0x${addr(src+68).toString(16)}`],
        {encoding:"utf8",timeout:15000,maxBuffer:1<<20});
    const report=JSON.parse(fs.readFileSync(audit,"utf8"));
    return (report.codeDiscovery.pointerSchedule??report.pointerSchedule).targets;
}
try{
    const guesses=compile("raw",raw), branch=compile("direct",direct), late=compile("incoming",incoming);
    for(const [name,rows] of [["raw",guesses],["direct",branch],["incoming",late]]){
        assert.equal(rows.length,3,name);
        assert.deepEqual(rows.map(x=>x.occurrences),[2,1,1],name);
        assert.deepEqual(rows.map(x=>x.rawAttempts),baseline?[2,1,1]:[0,0,1],name);
        assert.deepEqual(rows.map(x=>x.emitted),baseline?[true,true,true]:[name!=="raw",false,true],name);
    }
    console.log(baseline?"PASS sprite reset speculative seeds reproducible before filter":
        "PASS sprite reset raw guesses fenced; direct edges and exact boundary preserved");
}finally{fs.rmSync(root,{recursive:true,force:true});}
