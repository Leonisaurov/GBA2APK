"use strict";
const {inspect}=require("../local-thumb-dispatch");
const assert=require("node:assert/strict");
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
assert.ok(process.argv.length===2||process.argv.length===3&&process.argv[2]==="--aot");
const ROM=0x08000000;
function fixture(rel=0,mutant=""){
const rom=Buffer.alloc(0x900), h=(p,v)=>rom.writeUInt16LE(v,p+rel),w=(p,v)=>rom.writeUInt32LE(v,p+rel);
const B=(from,to)=>0xe000|((to-from-4)>>1&2047);
rom.writeUInt32LE(0xea00002e,0); // ARM ROM entry to the interworking veneer.
rom[0xb2]=0x96;
rom.writeUInt32LE(0xe59f7000,0xc0);
rom.writeUInt32LE(0xe12fff17,0xc4);
rom.writeUInt32LE(ROM+rel+0x141,0xc8);
[0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb081].forEach((x,i)=>h(0x140+2*i,x));
h(0x178,0x2801);h(0x17a,0xd809);
const [ix,base,rd]=rel?[5,6,4]:[1,2,3];
// Independent register allocation and producer order in the second layout.
h(rel?0x17e:0x17c,0x0080|ix);h(rel?0x17c:0x17e,0x4807|(base<<8));
h(0x180,0x5800|(ix<<6)|(base<<3)|rd);h(0x182,0x4687|(rd<<3));
h(0x190,0x2311);h(0x192,B(0x192,0x1d0));
w(0x19c,ROM+rel+0x1a0);
w(0x1a0,ROM+rel+0x190);w(0x1a4,ROM+rel+(mutant==="entry"?0x1a2:0x1c0));
h(0x1a8,B(0x1a8,0x190));
h(0x1c0,0x2312);
if(mutant==="conditional"||mutant==="clean-conditional"){
    const target=mutant==="conditional"?0x1a6:0x190;
    h(0x1c2,0xd000|((target-0x1c6)>>1&255));
    h(0x1c4,B(0x1c4,0x1d0));
}else if(mutant==="callee"){
    const delta=0x1a6-0x1c6;
    h(0x1c2,0xf000|((delta>>12)&2047));
    h(0x1c4,0xf800|((delta>>1)&2047));
    h(0x1c6,B(0x1c6,0x1d0));
}else h(0x1c2,B(0x1c2,mutant==="branch"?0x1a6:0x1d0));
[0xb001,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700].forEach((x,i)=>h(0x1d0+2*i,x));
return rom;
}

for(const rel of [0,0x180]){
    const read=0x180+rel;
    for(const kind of ["","clean-conditional"]){
        const p=inspect(fixture(rel,kind),read);
        assert.deepEqual(p?.targets,[ROM+rel+0x190,ROM+rel+0x1c0],kind);
        assert.equal(p.table,ROM+rel+0x1a0);
    }
    for(const kind of ["entry","branch","conditional","callee"])
        assert.equal(inspect(fixture(rel,kind),read),null,kind);
}
console.log("Two relocated Thumb switches: direct and conditional code paths retained; eight table-as-code mutations refused");

if(process.argv.includes("--aot")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-data-owner-"));
    try{
        for(const rel of [0,0x180])for(const kind of ["","clean-conditional","entry","branch","conditional","callee"]){
            const out=path.join(d,rel+"-"+kind), input=out+".gba", report=out+".json";
            fs.mkdirSync(out);fs.writeFileSync(input,fixture(rel,kind));
            const r=spawnSync(process.execPath,[path.join(root,"tools/recompiler.js"),input,"256",
                "--java-dir",out,"--profile",path.join(root,"tools/profile-empty.json"),
                "--audit",report,"--no-cartridge"],{encoding:"utf8",cwd:d});
            assert.equal(r.status,0,r.stderr);
            const audit=JSON.parse(fs.readFileSync(report,"utf8"));
            const route=audit.typedThumbSwitchRoutes?.examples?.find(x=>x.site===ROM+rel+0x180);
            if(kind&&kind!=="clean-conditional")assert.equal(route,undefined,kind);
            else assert.deepEqual(route?.targets,[0x190,0x1c0].map(x=>({key:(ROM+rel+x)|1,emitted:true})),kind);
        }
    }finally{fs.rmSync(d,{recursive:true,force:true});}
    console.log("Stock AOT audit emits only the four disjoint candidates; none of eight overlaps are admitted");
}
