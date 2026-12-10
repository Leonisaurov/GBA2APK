"use strict";
const a=require("node:assert/strict"),fs=require("node:fs");
const [image,sectionFile]=process.argv.slice(2),rom=fs.readFileSync(image),
    ELF=0x08000000,sections=new Map();
const rows=fs.readFileSync(sectionFile,"utf8");
for(const m of rows.matchAll(/^\s*\[\s*\d+\]\s+(\.\S+)\s+PROGBITS\s+([\da-f]+)\s+[\da-f]+\s+([\da-f]+)\s+[\da-f]+\s+([A-Z]+)\s/mgi)){
    const at=parseInt(m[2],16),bytes=parseInt(m[3],16);
    sections.set(m[1],{at,bytes,end:at+bytes,flags:m[4]});
}
const get=(name)=>{const s=sections.get(name);a.ok(s&&s.bytes>0&&s.at>=ELF&&s.end<=ELF+rom.length);
    a.ok(!(s.at&3)&&!(s.bytes&3)&&s.flags.includes("A")&&!s.flags.includes("W"));
    return s;};
const text=get(".text"),callbacks=get(".callbacks"),contexts=get(".contexts"),pairs=get(".pairs");
a.equal(text.at,ELF);a.equal(text.end,callbacks.at);a.equal(callbacks.end,contexts.at);a.equal(contexts.end,pairs.at);
a.ok(text.flags.includes("X")&&callbacks.flags.includes("X")&&!contexts.flags.includes("X")&&!pairs.flags.includes("X"));
a.equal(contexts.bytes,16);a.equal(pairs.bytes,16);
const inRange=(value,n,s)=>value>=s.at&&value+n<=s.end;
function word(at){
    a.ok(!(at&3)&&at>=ELF&&at+4<=ELF+rom.length,"ROM boundary");
    a.ok(!inRange(at,4,contexts),"proof must not read context/initializer values");
    return rom.readUInt32LE(at-ELF);
}
const branch=(at,word)=>at+8+((word<<8)>>6);
const reset=word(ELF);a.equal(reset>>>24,0xea);
const boot=branch(ELF,reset);
a.ok(boot>=ELF+0xc0&&inRange(boot,84,text));
a.equal(word(boot),0xe3a0d403);a.equal(word(boot+4),0xe28dda07);
let consumer=null;
for(let i=0;i<3;i++){
    const at=boot+8+20*i;
    a.equal(word(at),0xe3a00000+i);
    a.equal(word(at+4),0xe3a01002);
    const from=word(at+8);
    a.equal(from>>>24,0xeb);
    const next=branch(at+8,from);
    a.ok(consumer===null||consumer===next);
    consumer=next;
}
a.ok(inRange(consumer,32,text));
// Selector range, context in R0, step preserved in R1, and callback in
// R2 must be established from the emitted code, not a function name.
a.deepEqual([word(consumer),word(consumer+4),word(consumer+8)],[0xe3500002,0x23a00000,0x212fff1e]);
const literal=word(consumer+12);
a.equal((literal>>>12),0xe59f2);
const pool=consumer+20+(literal&4095);
a.ok(inRange(pool,4,text)&&pool>=consumer+28&&word(pool)===pairs.at);
a.deepEqual([word(consumer+16),word(consumer+20),word(consumer+24)],[0xe7b20180,0xe5922004,0xe12fff12]);

// This fixture has a closed callback region partitioned by exact leaf
// returns. No symbol names, exports or interior matches mint a body.
const bodies=new Map();
let start=callbacks.at,body=[];
for(let pc=callbacks.at;pc<callbacks.end;pc+=4){
    const op=word(pc);
    body.push(op);
    a.ok(body.length<=12,"unclosed callback body");
    if(op===0xe12fff1e){
        bodies.set(start,body);start=pc+4;body=[];
    }
}
a.equal(start,callbacks.end);
function callback(ptr){
    if((ptr&3)||!inRange(ptr,4,callbacks))return {status:"callback-outside-arm-domain"};
    const body=bodies.get(ptr);
    if(!body)return {status:"callback-interior"};
    if(body.some(op=>((op&0x0c500000)>>>0)===0x04000000&&(op>>>12&15)===0))
        return {status:"context-register-escapes"};
    if(body.length!==3||
        ![0xe5900000,0xe5900004].includes(body[0])||
        ![0xe0800001,0xe0400001].includes(body[1]))
        return {status:"callback-abi-unproved"};
    return {status:"scoped-leaf-r0-context-r1-word",fieldOffset:body[0]&4095,width:4};
}
const evidence=[];
for(let slot=0;slot<2;slot++){
    const cell=pairs.at+slot*8,ctx=word(cell),ptr=word(cell+4);
    const contextStatus=!inRange(ctx,8,contexts)||(ctx-contexts.at)%8?"context-interior-or-outside":"bounded-context-shape";
    const cb=callback(ptr);
    evidence.push({slot,contextStatus,callbackStatus:cb.status,selectorGuard:"unsigned<2",
        scopedRead:contextStatus==="bounded-context-shape"&&cb.width?
            {relativeCell:ctx-contexts.at,offset:cb.fieldOffset,width:cb.width}:null});
}
console.log(JSON.stringify({scope:"locally linked fixture only; scoped proof, not ownership from names or seed bytes",
    table:pairs.at,consumer,contextBounds:[contexts.at,contexts.end],evidence}));
