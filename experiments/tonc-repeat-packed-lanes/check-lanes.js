"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const rom=0x08000000,bytes=fs.readFileSync(process.argv[2]);
const sym=Object.fromEntries(fs.readFileSync(process.argv[3],"utf8").trim().split(/\n/).map(line=>{
    const [addr,,n]=line.trim().split(/\s+/);return [n,parseInt(addr,16)-rom];
}));
const {initial,sample,set_mask:mask,set_delays:delay,get_repeat:get,finish,changed,copy_record:copy,copy_tuple:tuple,after_copy:ret,entry}=sym;
const dst=0x03001960,scope={src:rom+initial,dst,end:dst+8,site:rom+copy+2,link:rom+(ret|1)};
const api=require("../../tools/thumb-gnu-startup-copy");
function prove(b,row){
    const h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const fits=(p,n)=>p>=0xc0&&p+n<=b.length;
    const seq=(p,a)=>fits(p,a.length*2)&&a.every((op,i)=>h(p+i*2)===op);
    const lit=(p,r)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fits(q,4)?w(q):null;
    };
    const branch=(p,c)=>{
        const v=h(p);
        return c===null?(v&0xf800)===0xe000?p+4+((v<<21)>>20):-1:
            v>>>8===(0xd0|c)?p+4+((v<<24)>>23):-1;
    };
    const bl=p=>(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    if(![row.src,row.dst,row.end].every(Number.isInteger)||((row.dst|row.src)&3)||
        row.dst<0x03000000||row.dst+8>0x03007f00||row.end-row.dst!==8||
        row.src!==rom+initial||!fits(row.src-rom,8)||row.link!==rom+(ret|1)||
        tuple!==entry+8||ret!==tuple+12||lit(entry,5)!==row.dst||
        !seq(entry+6,[0x60a8])||lit(tuple,1)!==row.src||
        !seq(tuple+2,[0x002a,0x1c6c,0x3407])||bl(tuple+8)!==copy||
        !seq(copy,[0x1aa3,0xc901,0xc201,0x3b04,0xd1fb,0x4770]))return null;
    // Model canonical defaults as typed field declarations, then demand
    // exact agreement. Never serialize the two input words themselves.
    const keyMask=(1<<10)-1,initialDelay=60,repeatDelay=30;
    const words=[keyMask<<16,initialDelay|(initialDelay<<8)|(repeatDelay<<16)];
    if(words.some((v,i)=>w(row.src-rom+4*i)!==v))return null;
    const current=lit(sample+2,2);
    if(current===null||(current&1)||current<0x03000000||current+4>0x03007f00||
        current<row.dst+8&&row.dst<current+4||lit(sample+6,3)!==0x04000130||
        lit(sample+22,2)!==row.dst||!seq(sample,[0xb510])||!seq(sample+4,[0x8811])||
        !seq(sample+8,[0x8051,0x881b,0x43db,0x2000,0x059b,0x0d9b,0x8013])||
        !seq(sample+24,[0x8010,0x7950,0x2800])||branch(sample+30,0)!==finish||
        !seq(sample+32,[0x8854,0x4059,0x4221])||branch(sample+38,1)!==changed||
        !seq(sample+40,[0x7911,0x3901,0x0609,0x0e09,0x7111])||branch(sample+50,1)!==finish||
        !seq(sample+52,[0x7991,0x7111,0x0021,0x4019,0x8011])||
        !seq(finish,[0xbc10,0xbc01,0x4700])||!seq(changed,[0x8013,0x7110])||
        branch(changed+4,null)!==finish)return null;
    if(lit(get,3)!==row.dst||!seq(get+2,[0x881b,0x4018,0x4770])||
        lit(mask,3)!==row.dst||!seq(mask+2,[0x0580,0x0d80,0x8058,0x4770])||
        lit(delay+2,3)!==row.dst||!seq(delay,[0x0600])||
        !seq(delay+4,[0x0c02,0x0e00,0x4310,0x7199,0x8098,0x4770]))return null;
    return {...row,copyEnd:row.end,kind:"toncRepeat",words};
}
const plan=prove(bytes,scope);
assert.deepEqual(plan,{...scope,copyEnd:scope.end,kind:"toncRepeat",words:[0x03ff0000,0x001e3c3c]});
const pool=p=>((p+4)&~3)+4*(bytes.readUInt16LE(p)&255);
const negatives=[
    x=>x.writeUInt8(1,initial),                         // result not initial zero
    x=>x.writeUInt16LE(0x7ff,initial+2),                // invalid key mask
    x=>x.writeUInt8(61,initial+5),                      // alternate initial delay
    x=>x.writeUInt8(1,initial+7),                       // unknown padding lane
    x=>x.writeUInt32LE(0x03009960,pool(get)),           // mirrored IWRAM
    x=>x.writeUInt32LE(0x03001964,pool(get)),           // neighbor owner
    x=>x.writeUInt32LE(0x04000132,pool(sample+6)),      // wrong hardware input
    x=>x.writeUInt32LE(dst+2,pool(sample+2)),           // prev/current overlaps record
    x=>x.writeUInt16LE(0x7990,sample+26),               // wrong countdown gate byte
    x=>x.writeUInt16LE(0xd00d,sample+30),               // early exit misses branch target
    x=>x.writeUInt16LE(0x80d8,mask+6),                 // mask writes +6
    x=>x.writeUInt16LE(0x71d9,delay+10),                // reload writes +7
    x=>x.writeUInt16LE(0x7098,delay+12),                // byte rather than packed halfword
    x=>x.writeUInt16LE(0x80d8,delay+12),                // overlaps reload/padding
];
for(const mutate of negatives){const x=Buffer.from(bytes);mutate(x);assert.equal(prove(x,scope),null);}
assert.equal(prove(bytes,{...scope,end:scope.dst+4}),null,"partial source/destination");
assert.equal(prove(bytes,{...scope,end:scope.dst+12}),null,"neighbor window");
assert.equal(prove(bytes,{...scope,src:scope.src+1}),null,"misaligned ROM");
const g=new Function("R",`return ${api.guard([plan]).split("){R[0]")[0].slice(3)}`);
const regs=i=>{const r=[];r[1]=plan.src+4*i;r[2]=plan.dst+4*i;r[3]=8-4*i;r[4]=plan.copyEnd;r[14]=plan.link;return r;};
assert.equal(g(regs(0)),true);assert.equal(g(regs(1)),true);assert.equal(g(regs(2)),false);
console.log(`PASS paired lanes, hardware sampler, 3 owner helpers; ${negatives.length+3} malformed regions/lanes refused, third word not licensed`);

// Exercise the actual optional matcher separately from the fixture's
// symbol-bound proof above. Default compact recognition must not change.
const {keyRepeatStartupRecords,packedKeyRepeatStartupRecords}=require("../../tools/crt-resource-audit");
const row={source:scope.src,destination:scope.dst,bytes:scope.end-scope.dst};
const scan=(b,r=row)=>Array.from(packedKeyRepeatStartupRecords(b,r));
assert.deepEqual([...keyRepeatStartupRecords(bytes,row,true)],[]);
assert.deepEqual(scan(bytes),[dst]);
for(const mutate of negatives){const b=Buffer.from(bytes);mutate(b);assert.deepEqual(scan(b),[]);}
assert.deepEqual(scan(bytes,{...row,bytes:4}),[]);
assert.deepEqual(scan(bytes,{...row,source:row.source+1}),[]);
assert.deepEqual(scan(bytes,{...row,source:rom+0xc0}),[]);
assert.deepEqual(scan(bytes,{...row,source:rom+0x200004}),[]);
// Candidate exhaustion must discard a valid early answer, not retain it.
const hitPad=Buffer.alloc(2*1100);
for(let i=0;i<hitPad.length;i+=2)hitPad.writeUInt16LE(0x7950,i);
const padded=Buffer.concat([bytes.subarray(0,initial),hitPad,bytes.subarray(initial)]);
assert.deepEqual(scan(padded,{...row,source:row.source+hitPad.length}),[]);
// Factory-like iterable mechanics: never iterate more than cap + one,
// require a valid before-data interval and no clipped scalar read.
let nexts=0,queries=0;
const mock={length:bytes.length,readUInt16LE:bytes.readUInt16LE.bind(bytes),
    readUInt32LE:bytes.readUInt32LE.bind(bytes),matchHalfwords(mask,value,from,to){
        queries++;
        assert.deepEqual([mask,value,from,to],[0xffff,0x7950,0xda,initial-47]);
        return (function*(){for(let i=0;i<5000;i++){nexts++;yield sample+26;}})();
    }};
assert.deepEqual(scan(mock),[]); // duplicate owner refuses before cap
assert.equal(queries,1);assert.equal(nexts,2);
nexts=0;
mock.matchHalfwords=function(){return(function*(){for(let i=0;i<5000;i++){nexts++;yield 0xda;}})();};
assert.deepEqual(scan(mock),[]);assert.equal(nexts,1025);
if(process.argv[4])api.emitJava(process.argv[4],[{...plan}]);
console.log("PASS opt-in matcher, default distinct, duplicate owner and capped scan fail closed");
