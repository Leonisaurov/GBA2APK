"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const ROM=0x08000000,b=fs.readFileSync(process.argv[2]);
const s=Object.fromEntries(fs.readFileSync(process.argv[3],"utf8").trim().split(/\n/).map(line=>{
    const [addr,,name]=line.trim().split(/\s+/);return [name,parseInt(addr,16)-ROM];
}));
const slot=s.Slot+ROM,ctx=s.Context+ROM,end=s.EndContext+ROM,n=end-ctx;
const spec={slot,source:ROM+s.binding,rootKind:"opaque-context",
    objects:[{begin:ctx,end,kind:"opaque-context",binding:s.Context}],
    copied:{source:ROM+s.binding,start:slot,end:slot+8}};
function prove(b,spec){
    const {slot,source,rootKind,objects,copied}=spec,h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const fit=(p,n)=>p>=0xc0&&p+n<=b.length;
    const ram=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&(p&3)===0&&n>0&&
        p>=0x03000000&&n<=0x03007f00-p;
    const seq=(p,l)=>fit(p,l.length*2)&&l.every((op,i)=>h(p+2*i)===op);
    const lit=(p,r)=>{
        if(!fit(p,2)||h(p)>>>8!==(0x48|r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const g=s.get_context;
    if(!ram(slot,4)||!ram(copied.start,copied.end-copied.start)||
        slot<copied.start||slot+4>copied.end||source!==copied.source+slot-copied.start||
        !fit(source-ROM,4)||lit(g,2)!==slot||!seq(g+2,[0x6810,0x4770])||
        bl(s.entry)!==g||!seq(s.read_target,[0x6843])||
        bl(s.write_path)!==g||!seq(s.write_path+4,[0x6003]))return null;
    const target=w(source-ROM);
    const atTarget=objects.filter(o=>o.begin<=target&&target<o.end);
    if(atTarget.length!==1)return null;
    const [o]=atTarget;
    if(!ram(o.begin,o.end-o.begin)||target!==o.begin||o.end-o.begin<8||
        o.kind!==rootKind||o.binding!==s.Context||o.begin!==s.Context+ROM||o.end!==s.EndContext+ROM||
        (o.begin<copied.end&&copied.start<o.end))return null;
    for(let p=s.entry;p<g;p+=2){
        if(bl(p)===g&&p!==s.entry&&p!==s.write_path)return null;
    }
    return {slot,source,target,bytes:4,dataRights:[],execRights:[]};
}
const ok=prove(b,spec);
assert.deepEqual(ok,{slot,source:ROM+s.binding,target:ctx,bytes:4,dataRights:[],execRights:[]});
const value=v=>{const x=Buffer.from(b);x.writeUInt32LE(v,s.binding);return x;};
for(const v of [ctx+4,ctx+0x8000,0x02000000,slot,end])
    assert.equal(prove(value(v),spec),null);
for(const root of [
    {...spec,objects:[]},
    {...spec,objects:[{...spec.objects[0],kind:"opaque-video"}]},
    {...spec,objects:[{...spec.objects[0],binding:s.Slot}]},
    {...spec,objects:[{...spec.objects[0],end:ctx+4}]},
    {...spec,objects:[...spec.objects,{begin:ctx,end,kind:"opaque-context",binding:s.Context}]},
    {...spec,copied:{...spec.copied,end:slot}}
])assert.equal(prove(b,root),null);
const pcEscapes=Buffer.from(b);pcEscapes.writeUInt16LE(0x4700,s.read_target); // BX R0
assert.equal(prove(pcEscapes,spec),null);
const ptrEscapes=Buffer.from(b);ptrEscapes.writeUInt16LE(0x6008,s.write_path+4); // STR R0,[R1]
assert.equal(prove(ptrEscapes,spec),null);
const opaqueNeighbor=Buffer.from(b);opaqueNeighbor.writeUInt32LE(0,s.binding+4);
assert.deepEqual(prove(opaqueNeighbor,spec),ok,"proof may not inspect or license the neighbor");
console.log("PASS pointer-only owned root; interior, alias, escape, context ambiguity and arbitrary execution refused");
