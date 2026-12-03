"use strict";

const assert=require("node:assert/strict"),{proveEepromDma}=require("../eeprom-dma-proof");
const bits=(x,n)=>Array.from({length:n},(_,i)=>x>>>(n-i-1)&1);
function closed(bitsCount,romLength,port,base,bias,exit=false){
    const root={isa:"arm",address:0x08000200+bias},readSite={isa:"thumb",address:root.address+8},
        response={isa:"thumb",address:root.address+14},writeSite={isa:"arm",address:root.address+20},
        poll={isa:"thumb",address:root.address+26},page=bitsCount===6?63:1023,
        input=(site,count,words,next,end=false)=>({
            root:root.address,site,kind:"dma",channel:3,width:2,timing:"immediate",
            control:0x8040,source:base,destination:port,count,words,sourceStep:2,destinationStep:0,
            flow:end?"closed-exit-without-next-port-operation":"closed-next-port-operation",next,
        });
    return {romLength,root,competingMedia:false,read:{
        request:input(readSite,3+bitsCount,[1,1,...bits(page,bitsCount),0],response.address|1),
        response:{root:root.address,site:response,kind:"dma",channel:3,width:2,timing:"immediate",
            control:0xc100,source:port,destination:base+0x100,count:68,sourceStep:0,destinationStep:2},
    },write:{
        command:input(writeSite,67+bitsCount,[1,0,...bits(page,bitsCount),
            ...Array.from({length:64},(_,i)=>i%3===0?null:i&1),0],exit?null:(poll.address|1),exit),
        ready:exit?null:{root:root.address,site:poll,kind:"bit-ready-poll",width:2,port,mask:1,busy:0,ready:1},
    }};
}
for(const [addressBits,romLength,port,base,bias,exit] of [
    [6,0x4000,0x0d000000,0x02004000,0,false],
    [14,0x1800000,0x0dffff00,0x03002000,0x620,true]
]){
    const w=closed(addressBits,romLength,port,base,bias,exit),r=proveEepromDma(w);
    assert.deepEqual(r,{protocol:"eeprom-dma-v1",port,capacity:addressBits===6?512:8192,addressBits,roles:{
        readCommand:w.read.request.site.address|1,readResponse:w.read.response.site.address|1,
        writeCommand:w.write.command.site.address,readyPoll:exit?null:(w.write.ready.site.address|1),
    }});
    assert(Object.isFrozen(r)&&Object.isFrozen(r.roles));
    // Selector is only the geometry and native roles, not the fixture
    // payload or save data; changing a proven single-bit value is benign.
    const alternate=structuredClone(w);alternate.write.command.words[2+addressBits]=1;
    assert.deepEqual(proveEepromDma(alternate),r);
    for(const alter of [
        x=>{x.competingMedia=true;},x=>{delete x.competingMedia;},
        x=>{x.read.request.words[0]=0;},x=>{x.read.request.words[1]=0;},
        x=>{x.read.request.words[x.read.request.count-1]=1;},x=>{x.read.request.words[2]=null;},
        x=>{x.write.command.words[2+addressBits]=2;},
        x=>{x.write.command.words.pop();},x=>{x.read.response.count=67;},
        x=>{x.read.response.source+=2;},x=>{x.read.request.next=-1;},
        x=>{x.read.request.flow="unproved";},x=>{x.read.request.root+=4;},
        x=>{x.read.request.source=0x03007df0;},x=>{x.read.response.destination++;},
        x=>{x.write.command.sourceStep=0;},x=>{x.write.command.destinationStep=2;},
        x=>{x.write.command.control|=0x0400;},x=>{x.read.response.control|=0x0200;},
        x=>{x.read.response.channel=2;},x=>{x.read.request.width=4;},
        x=>{x.read.request.timing="vblank";},x=>{x.write.command.flow="unproved";},
        x=>{x.read.response.site={...x.read.request.site};x.read.request.next=x.read.response.site.address|1;},
        x=>{x.read.response.site={isa:"thumb",address:x.write.command.site.address+2};x.read.request.next=x.read.response.site.address|1;},
        x=>{x.romLength=port&0x1ffffff|1;},
        x=>{x.romLength=0x2000000;},
        x=>{
            const c=closed(addressBits===6?14:6,romLength,port,base,bias,exit).write.command;
            x.write.command=c;
        },
    ]){
        const copy=structuredClone(w);alter(copy);assert.equal(proveEepromDma(copy),null);
    }
    if(!exit){
        for(const alter of [x=>{x.write.ready.mask=3;},x=>{x.write.ready.port+=2;},x=>{x.write.ready=null;}]){
            const copy=structuredClone(w);alter(copy);assert.equal(proveEepromDma(copy),null);
        }
    }else{
        const badPage=structuredClone(w);badPage.read.request.words[2]=1;
        assert.equal(proveEepromDma(badPage),null,"14 address lanes cannot exceed 1023 physical pages");
        const earlyPort=closed(14,romLength,0x0d100000,base,bias,true);
        assert.equal(proveEepromDma(earlyPort),null,"must not repurpose an owned large-ROM mirror");
    }
}
assert.equal(proveEepromDma(undefined),null);
console.log("PASS offline EEPROM DMA witness: two relocated geometries, exact pairs, bounded payload and fail-closed aliases; no Game/ROM inference");
