"use strict";
// Test-only proof source. These names/widths/values come from the original
// assembly, not a scan of initializer bytes. No production recognizer.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const [directory,flat,nm,variant]=process.argv.slice(2), padded=variant==="padding";
const ROM=0x08000000,DST=0x02000110;
const bytes=fs.readFileSync(flat),symbols=new Map();
for(const row of fs.readFileSync(nm,"utf8").trim().split("\n")){
    const [name,kind,address,size]=row.trim().split(/\s+/);
    if(!name||!address)continue;
    assert(!symbols.has(name));
    symbols.set(name,{kind,address:parseInt(address,16),size:size&&parseInt(size,16)});
}
const start=symbols.get("record_begin").address,end=symbols.get("record_end").address;
const pc=symbols.get("copy_load").address, link=symbols.get("resume_arm").address;
assert.equal(end-start,12);
assert.equal(start&3,0);
assert.ok(start>=ROM+0xc0&&end<=ROM+bytes.length);
assert.equal(bytes.readUInt16LE(pc-ROM),0xc901);
assert.equal(bytes.readUInt16LE(pc-ROM+2),0xc201);
assert.equal(bytes.readUInt16LE(pc-ROM+4),0x3b04);
assert.equal(bytes.readUInt16LE(pc-ROM+6),0xd1fb);
assert.equal(bytes.readUInt16LE(pc-ROM+8),0x4770);
// Intentional distinction: an exact zero in a linker gap has NO field.
assert.equal(symbols.has("field_flag"),!padded);
const declared=[["field_all_ones",4,0xffffffff],["field_code",1,0xd1],
    ...(!padded?[["field_flag",1,0]]:[]),["field_count",2,0x7f23],["field_zero",4,0]];
const lanes=new Map();
for(const [name,width,value] of declared){
    const sym=symbols.get(name);
    assert.ok(sym&&sym.size===width&&sym.address>=start&&sym.address+width<=end);
    assert.equal(bytes.readUIntLE(sym.address-ROM,width),value);
    for(let j=0;j<width;j++){
        const address=sym.address+j;
        assert.ok(!lanes.has(address),"overlapping typed fields");
        lanes.set(address,{value,width,first:sym.address,shift:j*8});
    }
}
const hex=x=>"0x"+x.toString(16),cases=[];
for(let addr=start;addr<end;addr+=4){
    const fields=Array.from({length:4},(_,i)=>lanes.get(addr+i));
    if(fields.some(x=>!x))continue; // no implicit zero for unowned lanes
    const terms=[];
    for(let i=0;i<4;){
        const f=fields[i];
        assert.equal(f.first,addr+i);assert.equal(f.shift,0);
        assert.ok(i+f.width<=4);
        for(let j=0;j<f.width;j++)assert.equal(fields[i+j].first,f.first);
        terms.push("("+hex(f.value)+"L<<"+8*i+")");
        i+=f.width;
    }
    cases.push("case "+hex(addr)+":return "+terms.join("|")+";");
}
assert.equal(cases.length,padded?2:3);
const file=path.join(directory,"JavaBlock0.java");
const java=fs.readFileSync(file,"utf8");
const exact=/int _b=R\[1\];[^\n]*R\[_i\]=g\.rw\(\(_b \+ 4\*_k\) & ~0x3\);[^\n]*R\[1\] = _b \+ 4;/g;
let weaves=0;
const out=java.replace(exact,line=>{weaves++;return line.replace("g.rw(","KnownInitRecord.read(g,");});
assert.equal(weaves,1);
fs.writeFileSync(file,out);
fs.writeFileSync(path.join(directory,"KnownInitRecord.java"),`
package com.gba2apk.game;
final class KnownInitRecord {
    static final int SOURCE=${hex(start)}, END=${hex(end)}, LINK=${hex(link)}, DEST=${hex(DST)};
    static long lookup(int address){
        switch(address){${cases.join("")}default:return -1L;}
    }
    static int read(Game g,int address){
        int[] r=g.R;
        if(r[14]==LINK&&address==r[1]&&address>=SOURCE&&address<END&&
                r[2]==DEST+(address-SOURCE)&&r[3]==END-address){
            long token=lookup(address);
            if(token>=0)return g.readProvedCartWord(address,(int)token);
        }
        return g.rw(address);
    }
}
`,{flag:"wx"});
