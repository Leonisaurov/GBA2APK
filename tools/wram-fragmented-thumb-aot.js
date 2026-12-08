"use strict";

// Build-time-only Thumb BL adapter. The upstream rooted install proof and
// independent decoded instruction inventory are mandatory inputs. Neither
// this module nor its output can admit a runtime dispatch.
const {createHash}=require("node:crypto");
const {prepare:verifyImage}=require("./wram-code-image-receipts");
const {translateThumb}=require("./arm");
const ROM=0x08000000, MAX_ROM=0x02000000;
function stage(rom,image,heads){
    const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>MAX_ROM)return no("rom");
    const receiptModel=verifyImage(image,heads);
    if(receiptModel.status!=="verified-image-receipts")return no(receiptModel.reason);
    const read=(left,right)=>{
        if(!Number.isSafeInteger(left)||right!==left+1||
           left<ROM+0xc0||right>=ROM+rom.length)return null;
        return rom[left-ROM]|rom[right-ROM]<<8;
    };
    const byAddress=new Map();
    for(const head of heads){
        const a=head.address, origins=head.origins;
        const first=read(origins[0].source,origins[1].source);
        const second=head.width===4?read(origins[2].source,origins[3].source):null;
        if(first===null||(head.width===2?((first&0xf000)===0xf000||
            translateThumb(first,a,null)===null):second===null))return no("instruction-bytes");
        byAddress.set(a,{first,second});
    }
    const rows=[];
    for(const pair of image.pairs){
        const pc=pair.address, {first:hi,second:lo}=byAddress.get(pc);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return no("split-bl-encoding");
        // Signed high half and nonnegative low half form a single byte
        // displacement from the logical (not physical alias-normalized) PC.
        const upper=hi&0x07ff, lower=lo&0x07ff;
        const target=(pc+4+(upper-(upper>=1024?2048:0))*4096+lower*2)>>>0;
        const link=(pc+4)|1;
        if((target|1)!==pair.target||link!==pair.link||
           !byAddress.has(target)||!byAddress.has(link&~1))return no("split-bl-route");
        const emit=translateThumb(hi,pc,lo);
        const expected=`R[14] = ${link}u; R[15] = 0x${target.toString(16).padStart(8,"0")}; goto gba_dispatch;`;
        if(emit!==expected)return no("translator-disagreement");
        rows.push(Object.freeze({key:pc|1,address:pc,bytes:4,isa:"Thumb",
            targetKey:target|1,continuationKey:link,emit}));
    }
    rows.sort((a,b)=>a.address-b.address);
    // Stable diagnostic identity includes the exact input ROM, logical
    // launch, ordered physical fragments and independently supplied heads.
    // Keep original words and byte arrays out of the candidate rows.
    const hash=createHash("sha256").update("GBA2APK WRAM fragmented Thumb AOT v1\0");
    hash.update(createHash("sha256").update(rom).digest("hex"));
    const geometry=image.intervals.map(x=>[x.destination,x.source,x.bytes,x.owner,x.writer,x.writerBytes]);
    hash.update(JSON.stringify([image.destination,image.bytes,image.launchKey,geometry,
        [...heads].sort((a,b)=>a.address-b.address).map(h=>[h.address,h.width]),
        rows.map(r=>[r.address,r.targetKey,r.continuationKey])]));
    return Object.freeze({status:"candidate-thumb-aot",admission:false,
        imageId:hash.digest("hex"),receiptModel,rows:Object.freeze(rows)});
}
module.exports={stage};
