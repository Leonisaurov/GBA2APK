"use strict";

// Diagnostic only. Decode original ARMv4T bytes and query an independently
// attested ledger; neither the instruction nor a successful query proves reachability.
const BASE=0x08000000, WINDOW=0x02000000, END=0x0d000000;
function offset(a,n){
    if(!Number.isSafeInteger(a)||a<BASE||a>=END||n>END-a)return null;
    const p=(a-BASE)%WINDOW;
    return p+n<=WINDOW?p:null;
}
function decode(rom, pc){
    if(!Buffer.isBuffer(rom)||rom.length>WINDOW||!Number.isSafeInteger(pc)||pc%4!==0)return null;
    const insOffset=offset(pc,4);
    if(insOffset===null||insOffset<0xc0||insOffset+4>rom.length)return null;
    const instruction=rom.readUInt32LE(insOffset),condition=instruction>>>28,
        destination=(instruction>>>12)&15;
    if(condition===15||destination===15)return null;
    let kind,imm;
    const single=instruction&0x0f7f0000;
    if(single===0x051f0000||single===0x055f0000){
        kind=single===0x051f0000?"LDR":"LDRB";imm=instruction&0xfff;
    }else if((instruction&0x0f7f0090)===0x015f0090){
        kind=[null,"LDRH","LDRSB","LDRSH"][(instruction>>>5)&3];
        imm=((instruction>>>4)&0xf0)|(instruction&15);
    }
    if(!kind)return null;
    const displacement=instruction&0x00800000?imm:-imm,
        effective=pc+8+displacement;
    // Odd LDRSH is a signed byte access, not an aligned halfword read.
    const laneWidth=kind==="LDR"?4:kind==="LDRH"||(kind==="LDRSH"&&effective%2===0)?2:1;
    const laneStart=effective-(effective%laneWidth), source=offset(laneStart,laneWidth);
    if(offset(effective,1)===null||source===null||source<0xc0||source+laneWidth>rom.length)return null;
    return Object.freeze({
        pc,instruction,condition,destination,kind,displacement,effective,laneStart,laneWidth,
        canonicalStart:BASE+source,signed:kind==="LDRSB"||kind==="LDRSH",
        rotate:(effective-laneStart)*8
    });
}
function inspect(rom,pc,ledger,claim){
    const footprint=decode(rom,pc), result=(status,extra={})=>
        Object.freeze({status,footprint,admission:false,...extra});
    if(!footprint)return result("unsupported");
    const {laneStart,laneWidth,canonicalStart,rotate,signed}=footprint,
        codeStart=BASE+offset(pc,4);
    if(canonicalStart<codeStart+4&&codeStart<canonicalStart+laneWidth)return result("instruction-data-overlap");
    if(ledger?.admission!==false||typeof ledger.inspect!=="function")return result("no-attested-ledger");
    const source=ledger.inspect(claim,laneStart,laneWidth);
    if(!source||source.status!=="consistent")return result(source?.status??"no-attested-lanes");
    // Match exact original bytes, not merely a value asserted by an adapter.
    const raw=rom.readUIntLE(canonicalStart-BASE,laneWidth);
    if(source.address!==canonicalStart||source.value!==raw)return result("mismatched-original");
    const shift=32-8*laneWidth;
    const value=signed?((raw<<shift)>>shift)>>>0:
        ((raw>>>rotate)|(raw<<((32-rotate)&31)))>>>0;
    return result("consistent",{value});
}
module.exports={decode,inspect};
