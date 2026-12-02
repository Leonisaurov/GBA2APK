"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
      path=require("node:path"),{execFileSync}=require("node:child_process");
const {clippedPackedGlyphRows}=require("../crt-resource-audit");
const {createGuardedMemory}=require("../guarded-memory");
// This fixture supplies already verified executable reachability to the
// resource recognizer. The independent bank-classifier tests cover CFG.
const ROM=0x08000000;
const synthetic=(src,dest,b,atlas)=>{
    const rom=Buffer.alloc(0x3000),base=src+b,thumb=new Set(),literal=[];
    const h=(where,value)=>{rom.writeUInt16LE(value,base+where);thumb.add(b+where);};
    const w=(where,value)=>{rom.writeUInt32LE(value,base+where);literal.push(b+where);};
    const put=(where,ops)=>ops.forEach((value,i)=>h(where+2*i,value));
    put(0,[0xb5f0,0x4657,0x46de,0x464e,0x4645,0xb5e0,0x4b0a,0x681b,0xb08b,0x0004,0x469a,
        0x9108,0x2b00,0xd100,0xe2ad,0x6841,0x2900,0xdc00,0xe2a9,0x4d05,0x2300,0x9509,0x2000,0x2507,0x4656,0x46a1,0x4694,0xe290]);
    put(0x40,[0x9909,0x3a20,0x0052,0x5a52,0x6874,0x68f1,0x1b09,0x3101,0x9101]);
    put(0xe0,[0x402c,0x1a64,0x4443,0x49f2,0x00db,0x468a,0x191b,0x2402,0x9902,0x408c]);
    put(0x4a4,[0x9902,0x408c,0x4641,0x46a2,0x009b,0xe001]);
    put(0x544,[0x4917,0x009b,0x585a,0x4322,0x505a,0x464b,0x6859,0x9b07]);
    put(0x55e,[0x464a,0x6812,0x5c12,0x2a0a,0xd011,0x1d1c,0x9407,0x2a20,0xd000,0xe566]);
    put(0x576,[0x4288,0xdbef,0xb00b,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700,
        0x2308,0x4698,0x2300,0x44c4,0xe7de]);
    put(0x596,[0x4b04,0x4a04,0x4805,0x4905]);
    w(0x38,0x03005420);w(0x3c,ROM+atlas);
    for(const [pool,sites] of [[0x4b0,[0xe6,0x134,0x182,0x1d4,0x228,0x27c,0x2c8,0x318,0x368,0x3b4,0x404,0x454,0x4a0]],
                               [0x5a4,[0x4f4,0x544]]]){
        w(pool,0x0600a400);
        for(const p of sites)h(p,0x4900|((pool-((p+4)&~3))>>2));
    }
    const signature=dest+0x2000,word=i=>(signature+i*1307+i%3*41)&65535;
    for(let i=1;i<=94;i++)rom.writeUInt16LE(word(i),atlas+2*i);
    rom.writeUInt16LE(0xbeef,atlas+190);
    const bank={source:ROM+src,dest,bytes:b+0x600,crtTable:true,
        entryPoints:[dest+b+1],instructions:[...thumb].map(offset=>({offset,thumb:true,width:2})),literals:literal};
    return {rom,base,bank,word,key:`${bank.source}:${dest}:${b+0x46}`};
};
let methods="",checks="";
for(const [j,a] of [[0,[0x400,0x03000000,0x50,0x1200]],[1,[0x840,0x03000400,0xa4,0x1752]]]){
    const {rom,base,bank,word,key}=synthetic(...a);
    const asset=clippedPackedGlyphRows(rom,[bank]).get(key);
    assert.ok(asset);
    for(const [pos,val] of [[0x2a,0x9108],[0x46,0x5a12],[0x566,0xd010],[0x56c,0x2a21],[0x570,0xe565]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(val,base+pos);
        assert.equal(clippedPackedGlyphRows(bad,[bank]).size,0);
    }
    assert.equal(clippedPackedGlyphRows(rom,[{...bank,literals:[]}]).size,0);
    assert.equal(clippedPackedGlyphRows(rom,[{...bank,entryPoints:[]}]).size,0);
    assert.equal(clippedPackedGlyphRows(rom,[bank,{source:ROM+a[3]+188,bytes:2}]).size,0);
    const truncated=rom.subarray(0,a[3]+189);
    assert.equal(clippedPackedGlyphRows(truncated,[bank]).size,0);
    const noSpace=Buffer.from(rom);noSpace[a[3]]=1;
    assert.equal(clippedPackedGlyphRows(noSpace,[bank]).size,0);
    const java=createGuardedMemory().lower("R[2]=g.original();",[["compact-glyph",asset]]).replace(/(0x[0-9a-f]+)u\b/g,"$1");
    methods+=`static int read${j}(int atlas,int index,int sp,int owner,boolean detached) {
        Program.NO_CARTRIDGE=detached; g.owner=owner; g.stack=sp; int[] R=new int[16];
        R[1]=atlas;R[2]=index;R[13]=sp; ${java} return R[2];
    }\n`;
    const atlas=ROM+a[3],call=`read${j}`;
    checks+=[...Array(94)].map((_,i)=>`expect(${word(i+1)},${call}(${atlas},${(i+1)*2},0x03004000,${atlas},true));`).join("\n");
    for(const [base,idx,sp,owner,detach] of [[atlas,0,0x03004000,atlas,true],[atlas,-2,0x03004000,atlas,true],
            [atlas,3,0x03004000,atlas,true],[atlas,190,0x03004000,atlas,true],[atlas+2,2,0x03004000,atlas,true],
            [atlas,2,0x03004000,atlas+2,true],[atlas,2,0x03007fdc,atlas,true],[atlas,2,0x03004001,atlas,true],
            [atlas,2,0x03004000,atlas,false]])checks+=`expect(-1,${call}(${base},${idx},${sp},${owner},${detach}));\n`;
}
const d=fs.mkdtempSync(path.join(os.tmpdir(),"crt-compact-glyphs."));
try{
    const p=path.join(d,"Probe.java");
    fs.writeFileSync(p,`class Probe {
        static class Program { static boolean NO_CARTRIDGE; }
        static final Probe g=new Probe(); int owner,stack;
        int rw(int address) { if(address!=stack+36)throw new AssertionError(); return owner; }
        int original() { return -1; }
        static void expect(int expected,int actual) { if(expected!=actual)throw new AssertionError(expected+" != "+actual); }
        ${methods}
        public static void main(String[] args) { ${checks} }
    }`);
    execFileSync(process.env.JAVA??"java",[p],{stdio:"inherit"});
} finally {fs.rmSync(d,{recursive:true,force:true});}
console.log("CRT compact glyphs: 188 exact 16-bit masks in Java, alternate layouts and strict scope");
