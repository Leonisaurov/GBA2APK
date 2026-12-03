"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const rom=0x08000000,b=fs.readFileSync(process.argv[2]);
const syms=Object.fromEntries(fs.readFileSync(process.argv[3],"utf8").trim().split(/\n/).map(x=>{
    const [addr,,name]=x.trim().split(/\s+/);return [name,parseInt(addr,16)-rom];
}));
const {crt_tuple:at,copy_one:loop,title_writer:title,skin_writer:skin,skin_denied:denySkin,
    apply_selector:reader,palette_title:readerTitle,palette_write:write,palette_denied:denyRead,
    initial,skin_colors:colors}=syms;

function prove(b){
    const h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const seq=(p,a)=>p>=0&&p+2*a.length<=b.length&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(p<0||p+2>b.length||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return at+4<=b.length?{at,value:w(at)}:null;
    };
    const branch=(p,c)=>{
        const x=h(p);
        return c===null?(x&0xf800)===0xe000?p+4+((x<<21)>>20):-1:
            (x>>>8)===(0xd0|c)?p+4+((x<<24)>>23):-1;
    };
    const bl=p=>(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const L=(p,r)=>lit(p,r)?.value;
    const addr=L(at+2,2);
    if(addr===undefined||(addr&3)||addr<0x03000000||addr>=0x03007f00||
        L(at,1)!==rom+initial||L(at+4,4)!==addr+4||bl(at+6)!==loop||
        !seq(loop,[0x1aa3,0x3303,0x2003,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]))
        return null;
    if(L(title,2)!==addr||!seq(title+2,[0x2001,0x4240,0x6010])||
        branch(title+8,null)!==reader||w(initial)!==0xffffffff)
        return null;
    const cap=h(skin)&255;
    if(!seq(skin,[0x2800|cap])||cap!==2||branch(skin+2,8)!==denySkin||
        L(skin+4,2)!==addr||!seq(skin+6,[0x6010])||
        branch(skin+8,null)!==reader||!seq(denySkin,[0x4770]))
        return null;
    if(L(reader,2)!==addr||!seq(reader+2,[0x6810,0x1c41])||
        branch(reader+6,0)!==readerTitle||!seq(reader+8,[0x2800|cap])||
        branch(reader+10,8)!==denyRead||!seq(reader+12,[0x0040])||
        L(reader+14,2)!==rom+colors||colors+(cap+1)*2>b.length||
        !seq(reader+16,[0x5a10])||branch(reader+18,null)!==write||
        L(readerTitle,0)>0x7fff||L(readerTitle,0)===undefined||
        L(write,2)!==0x05000000||!seq(write+2,[0x8010])||!seq(denyRead,[0x4770]))
        return null;
    // This original fixture has three explicit diagnostic consumers of
    // the selector base: a separately identified neighbor canary write,
    // selector state readback, and neighbor canary readback. They do not
    // grant initializer ownership for the neighboring word.
    const allowed=new Set([at+2,at+10,at+44,at+62,title,skin+4,reader]);
    if(!seq(at+14,[0x6054])||!seq(at+46,[0x6810])||!seq(at+64,[0x6850]))return null;
    for(let q=syms.boot_thumb;q<=denyRead;q+=2){
        const op=h(q);if((op&0xf800)!==0x4800)continue;
        const v=L(q,(op>>>8)&7);
        if(v>=addr&&v<addr+8&&!(q===at+4&&v===addr+4)&&(!allowed.has(q)||v!==addr))return null;
    }
    return {slot:addr,seed:-1,legalSkin:[0,cap],destination:0x05000000,bytes:4};
}
const ok=prove(b);
assert.deepEqual(ok,{slot:0x03001560,seed:-1,legalSkin:[0,2],destination:0x05000000,bytes:4});
const cell=p=>((p+4)&~3)+4*(b.readUInt16LE(p)&255);
const mutations=[
    x=>x.writeUInt32LE(0,initial),                     // wrong initial enum
    x=>x.writeUInt32LE(0x03009560,cell(at+2)),          // actual IWRAM mirror
    x=>x.writeUInt32LE(0x03001568,cell(at+4)),          // extra copied word
    x=>x.writeUInt32LE(rom+initial+4,cell(at)),         // copied neighbor
    x=>x.writeUInt16LE(0x4249,title+4),                 // sentinel computation not matched
    x=>x.writeUInt16LE(0xd002,skin+2),                  // writer no unsigned cap
    x=>x.writeUInt16LE(0x2803,reader+8),                // reader could index beyond table
    x=>x.writeUInt32LE(rom+b.length-2,cell(reader+14)), // clipped color table
    x=>x.writeUInt32LE(0x05000002,cell(write)),         // adjacent palette entry
    x=>x.writeUInt32LE(0x03001564,cell(reader)),        // neighboring consumer (shared literal)
    x=>x.writeUInt16LE(0x6050,skin+6),                 // neighboring writer
    x=>x.writeUInt16LE(0x6850,at+46),                  // changed slot-to-neighbor readback
    x=>{const p=syms.boot_thumb; x.writeUInt16LE(0x4a00|((cell(reader)-((p+4)&~3))/4),p);}, // another direct consumer
];
for(const mutate of mutations){ const x=Buffer.from(b);mutate(x);assert.equal(prove(x),null); }
console.log(`PASS palette selector fixture metadata and ${mutations.length} malformed owner/alias/range negatives`);

// Optional seed proof (not the stronger dynamic-owner witness above).
const api=require("../../tools/thumb-gnu-startup-copy");
const slot=ok.slot,dest=ok.destination,scope={section:"data",layout:"devkitarm-heap-and-constructors",
    src:rom+initial,dst:slot,end:slot+4,bytes:4,site:rom+loop+10,link:rom+at+11};
const seed=api.paletteSentinelWord(b,scope);
assert.deepEqual(seed,{src:scope.src,dst:slot,end:slot+4,site:scope.site,link:scope.link,
    copyEnd:scope.end,kind:"paletteTitleSentinel"});
assert.equal(dest,0x05000000);
assert.deepEqual(api.collect(b),[],"minimal fixture isn't a whole devkitARM layout");
const sameSeed=x=>assert.deepEqual(api.paletteSentinelWord(x,scope),seed);
for(const mutate of [
    x=>x.writeUInt16LE(0x2803,skin), // the later skin writer has a different cap
    x=>x.writeUInt16LE(0x2803,reader+8), // non-sentinel reader path changes
    x=>x.writeUInt32LE(0xcafebabe,initial+4), // the neighboring word is never claimed
]){
    const x=Buffer.from(b);mutate(x);sameSeed(x);
}
for(const mutate of [
    x=>x.writeUInt32LE(0,initial),
    x=>x.writeUInt32LE(0x03009560,cell(reader)), // mirrored IWRAM alias
    x=>x.writeUInt32LE(0x03001564,cell(reader)), // neighboring slot
    x=>x.writeUInt32LE(0x05000002,cell(write)),  // neighboring palette entry
    x=>x.writeUInt32LE(0x02000000,cell(write)),  // not palette
    x=>x.writeUInt16LE(0x6010,write+2),         // 32-bit instead of 16-bit
    x=>x.writeUInt16LE(0x1c81,reader+4),        // +2 no longer proves -1 branch
    x=>x.writeUInt16LE(0x4249,title+4),         // incorrect reset value
    x=>x.writeUInt16LE(0x6050,title+6),         // reset writes neighboring word
]){
    const x=Buffer.from(b);mutate(x);assert.equal(api.paletteSentinelWord(x,scope),null);
}
assert.equal(api.paletteSentinelWord(b,{...scope,src:scope.src-4}),null,"different source word");
assert.equal(api.paletteSentinelWord(b,{...scope,dst:slot+4,end:slot+12}),null,"neighbor owner");
const guard=api.guard([seed]).slice(3).split("){R[0]")[0],g=new Function("R",`return ${guard}`);
const regs=[];regs[1]=seed.src;regs[2]=seed.dst;regs[3]=scope.bytes;regs[4]=scope.end;regs[14]=scope.link;
assert.equal(g(regs),true);
for(const i of [1,2,3,4,14]){const r=regs.slice();r[i]+=4;assert.equal(g(r),false);}
const next=regs.slice();next[1]+=4;next[2]+=4;next[3]-=4;
assert.equal(g(next),false,"legitimate following cursor is still refused");
if(process.argv[4])api.emitJava(process.argv[4],[seed]);
console.log("PASS one optional initial palette sentinel: dynamic enum and neighboring bytes unchanged/unadmitted");
