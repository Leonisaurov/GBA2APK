"use strict";
const a=require("node:assert/strict");
const LF=10;
function install(start,length,transport){
    a.ok(Number.isSafeInteger(start)&&start>=0);
    a.ok(Number.isSafeInteger(length)&&length>=0&&Number.isSafeInteger(start+length));
    const tokens=[];
    for(let j=0;j<length;j++){
        const b=transport(start+j);
        a.ok(Number.isInteger(b)&&b>=0&&b<=255);
        tokens.push(Object.freeze(b===LF?{kind:"lineBreak"}:
            b>=32&&b<=126?{kind:"glyph",index:b-32}:{kind:"ignoredByte",value:b}));
    }
    return Object.freeze({start,length,tokens:Object.freeze(tokens)});
}
function observe(item,p){
    const j=p-item.start;
    if(!Number.isSafeInteger(j)||j<0||j>=item.length)return {present:false};
    const t=item.tokens[j];
    return {present:true,value:t.kind==="lineBreak"?LF:t.kind==="glyph"?t.index+32:t.value};
}
function render(item){
    let line=0;
    const events=[];
    for(const t of item.tokens){
        if(t.kind==="lineBreak"){line++;events.push({lineBreak:line});}
        else if(t.kind==="glyph")events.push({line,glyph:t.index});
    }
    return events;
}
const payload=Uint8Array.of(0x47,0,LF,0x7e,255,0x21);
const backing=Uint8Array.of(123,...payload,124);
const accesses=[];
const item=install(1,payload.length,p=>{
    a.ok(p>=1&&p<1+payload.length,"outside synthetic resource");
    accesses.push(p);
    return backing[p];
});
a.deepEqual(accesses,[1,2,3,4,5,6]);
a.deepEqual(render(item),[{line:0,glyph:39},{lineBreak:1},{line:1,glyph:94},{line:1,glyph:1}]);
a.deepEqual(Uint8Array.from(accesses,p=>observe(item,p).value),payload);
a.deepEqual(observe(item,2),{present:true,value:0});
for(const p of [0,7,1.5])a.deepEqual(observe(item,p),{present:false});
a.throws(()=>install(1,7,p=>p===7?undefined:0));  // cannot extend from the typed source
// Every byte, not just the visible tokens, must round trip.
const all=install(0,256,p=>p);
for(let p=0;p<256;p++)a.deepEqual(observe(all,p),{present:true,value:p});
const empty=install(0,0,()=>a.fail("empty slice acquired backing"));
a.deepEqual(observe(empty,0),{present:false});
console.log("typed glyph object: synthetic rendering and all 256 byte observations agree; no CRT authority");
