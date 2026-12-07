"use strict";
const {inspect,verifyImage}=require("./thumb-counted-exec-receipt");
const {inspect:inspectCopy}=require("./thumb-counted-install-audit");
const ROM=0x08000000;

// Offline verifier for a supplied, contiguous retirement/bus trace.
// The caller is responsible for authenticating the trace and capturing
// *all* writers, including DMA/interrupts. This routine neither captures
// the trace nor proves that every path reaches this ingress.
function inspectTrace(rom,entry,claims,events,readWord){
    const fail=reason=>({status:"indeterminate",reason,admission:false});
    const receipt=inspect(rom,entry,claims);
    if(receipt.admission!==false||receipt.status!=="guarded-leaf-candidate")
        return fail(receipt.reason??"copy-receipt");
    const copy=inspectCopy(rom,entry);
    if(!Array.isArray(events)||events.length!==6+6*copy.iterations)
        return fail("retirement-count");
    const first=events[0]?.seq;
    if(!Number.isSafeInteger(first)||first<0||first>Number.MAX_SAFE_INTEGER-events.length)
        return fail("retirement-sequence");
    const bytes=copy.bytes;
    const fit=(a,n)=>Number.isSafeInteger(a)&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const entryPc=entry-1,ret=events.at(-3),launch=events.at(-2),jump=events.at(-1);
    const continuation=ret?.next;
    if(!Number.isSafeInteger(continuation)||!fit(continuation&~1,4))
        return fail("return-target");
    const t=continuation&1,a=continuation-t,n=t?2:4;
    if(a%n||!fit(a,2*n)||jump?.next!==receipt.copiedThumbKey)
        return fail("ingress-target");
    let reg,pool;
    if(t){
        const op=h(a);
        if((op&0xf800)!==0x4800)return fail("ingress-literal");
        reg=op>>>8&7;pool=((a+4)&~3)+4*(op&255);
        if(h(a+2)!==(0x4700|(reg<<3)))return fail("ingress-bx");
    }else{
        const op=w(a);
        reg=op>>>12&15;
        if((op&0xff7f0000)>>>0!==0xe51f0000||reg>=13)
            return fail("ingress-literal");
        pool=a+8+((op&0x800000)?1:-1)*(op&4095);
        if(w(a+4)!==(0xe12fff10|reg)>>>0)return fail("ingress-bx");
    }
    if((pool&3)||!fit(pool,4)||w(pool)!==receipt.copiedThumbKey||launch?.loaded!==receipt.copiedThumbKey)
        return fail("ingress-literal-value");
    if(ret?.link!==continuation||jump?.target!==receipt.copiedThumbKey)
        return fail("live-transfer");
    const path=[entry,entry+2,entry+4];
    for(let k=0;k<copy.iterations;k++)
        for(let i=6;i<=16;i+=2)path.push(entry+i);
    path.push(entry+18,continuation,continuation+n);
    const physical=address=>{
        if(address>=0x02000000&&address<0x03000000)return 0x02000000+(address&0x3ffff);
        if(address>=0x03000000&&address<0x04000000)return 0x03000000+(address&0x7fff);
        return address;
    };
    for(let i=0;i<events.length;i++){
        const e=events[i],next=path[i+1]??receipt.copiedThumbKey;
        if(!e||e.seq!==first+i||e.key!==path[i]||e.next!==next||!Array.isArray(e.writes)||e.writes.length>8)
            return fail("retirement-sequence");
        const writes=e.writes;
        const producer=e.key===entryPc+9;
        const offset=producer?((i-4)/6)*copy.width:0;
        let seenStore=false;
        for(const z of writes){
            if(!z||!["cpu","dma","other"].includes(z.actor)||!Number.isSafeInteger(z.address)||z.address<0||
                ![1,2,4].includes(z.width)||z.address>0x100000000-z.width||
                !Number.isSafeInteger(z.value)||z.value<0||z.value>=2**(8*z.width))
                return fail("writer-inventory");
            if(z.actor==="cpu"){
                const expected=producer&&rom.readUIntLE(copy.source-ROM+offset,copy.width);
                if(!producer||seenStore||z.address!==copy.destination+offset||
                    z.width!==copy.width||z.value!==expected)return fail("producer-store");
                seenStore=true;
            }else{
                // Caller supplies effective bus write lanes, including e.g.
                // DMA alignment, not the original unaligned address.
                for(let j=0;j<z.width;j++){
                    const p=physical(z.address+j);
                    if(p>=receipt.start&&p<receipt.start+bytes)return fail("interfering-write");
                }
            }
        }
        if(producer&&!seenStore)return fail("missing-store");
    }
    if(!verifyImage(receipt,readWord))return fail("live-image");
    return {status:"observed-completed-ingress-candidate",admission:false,
        scope:"one supplied complete retirement trace; no global ingress or runtime admission claim",
        copiedThumbKey:receipt.copiedThumbKey, stores:copy.iterations, continuation, ingress:continuation+n};
}
module.exports={inspectTrace};
