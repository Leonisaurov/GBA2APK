"use strict";
const producer=require("./arm-word-burst-copy-proof");
const BASE=0x08000000, mask=(op,m)=>(op&m)>>>0;
const keys=["kind","start","source","destination","bytes","iterations","stride","load","store","decrement","loopBranch",
    "exitBranch","launcher","launch","returnTo","entry","sourceReg","destinationReg","countReg","launchReg",
    "requiresExecution","coverage"];
function equal(a,b){
    return a&&b&&keys.every(k=>a[k]===b[k])&&["lanes","immutablePools"].every(k=>
        Object.isFrozen(a[k])&&Array.isArray(a[k])&&a[k].length===b[k].length&&a[k].every((v,i)=>v===b[k][i]));
}
function adr(op,pc){
    const t=mask(op,0xffff0f00);
    if(t!==0xe28f0000&&t!==0xe24f0000)return null;
    return {reg:op>>>12&15,address:pc+8+(op&255)*(t===0xe28f0000?1:-1)};
}
// Static decoded-span receipt only. Never makes guest memory executable.
function inspect(rom,{receipt,armStarts=[]}={},isProtected=()=>false){
    if(!receipt||!Object.isFrozen(receipt)||typeof isProtected!=="function")return null;
    // Re-establish custody on this input, including withdrawal of ambiguous
    // target banks. Caller owns the complete bounded rooted producer set.
    const live=producer.discover(rom,{armStarts},isProtected).find(p=>p.start===receipt.start);
    if(!equal(receipt,live)||live.bytes!==32||live.entry!==live.destination)return null;
    const src=live.source-BASE,dst=live.destination,w=i=>rom.readUInt32LE(src+i),h=i=>rom.readUInt16LE(src+i);
    const save=w(0),init=w(4),target=adr(w(8),dst+8),resume=adr(w(12),dst+12);
    const saved=save>>>12&15,arith=init>>>12&15;
    // r12 is caller-saved under the GBA interworking ABI; keeping the
    // return scratch there avoids claiming preservation of general r4–r11.
    // Test fixtures may also use another scratch: its clobber is declared.
    if(mask(save,0xffff0fff)!==0xe1a0000e||saved>=13||arith>=8||saved===arith||
        mask(init,0xffff0f00)!==0xe3a00000||!target||target.reg>=13||target.reg===saved||
        target.reg===arith||target.address!==dst+25||!resume||resume.reg!==14||resume.address!==dst+20||
        w(16)!==((0xe12fff10|target.reg)>>>0)||w(20)!==((0xe12fff10|saved)>>>0)||
        (h(24)&0xff00)!==(0x3000|(arith<<8))||h(26)!==0x4770)return null;
    // The last word is opaque. These targets are contextual, never global
    // synthetic roots or a substitute for an executed stock installation.
    return Object.freeze({kind:"arm-burst-interworking-proof",producer:receipt,source:live.source,destination:dst,
        installedBytes:32,spans:Object.freeze([0,28]),
        steps:Object.freeze([
            Object.freeze({at:dst+16,destination:dst+25,mode:"Thumb",link:dst+20}),
            Object.freeze({at:dst+26,destination:dst+20,mode:"ARM",link:dst+20}),
            Object.freeze({at:dst+20,destination:live.returnTo,mode:"ARM",outerLinkRegister:saved})
        ]),clobbers:Object.freeze([saved,arith,target.reg,14]),requiresLiveInstall:true});
}
module.exports={inspect};
