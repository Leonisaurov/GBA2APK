"use strict";

const crypto=require("node:crypto");
const {inspect:inspectCopy}=require("./thumb-counted-install-audit");
const ROM=0x08000000, END=ROM+0x02000000;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// Half-open physical WRAM range or null. An adjacent extent may end
// exactly at the bank boundary, but an executable installation may not
// write across a mirror boundary or touch the BIOS IRQ slot.
function range(start,bytes,safeInstall=false){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(bytes)||bytes<=0)return null;
    const region=Math.floor(start/0x1000000), span=region===2?0x40000:region===3?0x8000:0;
    if(!span||start+bytes>(region+1)*0x1000000)return null;
    const offset=start%span, limit=safeInstall&&region===3?span-4:span;
    if(offset+bytes>limit)return null;
    return {start:region*0x1000000+offset,bytes};
}

// Evidence for ONE counted Thumb copy and a deliberately small,
// position-independent register-only Thumb leaf. No arbitrary decoded
// span, emulator, entry registration, or permission to treat the owner
// labels as clearance. A future emitter must separately prove complete
// ingress/owner inventory and verify live bytes at every invocation.
// Occupied scopes supplied here must be trusted inventories; absence
// from them is never a global proof of empty space.
function inspect(rom,entry,{romClaims,ramClaims}={}){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Array.isArray(romClaims)||romClaims.length>128||
        !Array.isArray(ramClaims)||ramClaims.length>128)return refuse("owner-inventory");
    const copy=inspectCopy(rom,entry);
    if(!copy)return refuse("copy-shape");
    if(copy.bytes<4||copy.bytes>64||copy.bytes%4||(copy.source&3)||(copy.destination&3))
        return refuse("leaf-geometry");
    const installed=range(copy.destination,copy.bytes,true);
    if(!installed)return refuse("ram-geometry");
    let exactOwner=false;
    for(const claim of romClaims){
        if(!claim||!Number.isSafeInteger(claim.start)||!Number.isSafeInteger(claim.bytes)||
            claim.start<ROM+0xc0||claim.bytes<=0||claim.start+claim.bytes>Math.min(END,ROM+rom.length)||
            !["copy-code-owner","decoded","literal","data"].includes(claim.kind))return refuse("rom-claim");
        if(!overlap(copy.source,copy.bytes,claim.start,claim.bytes))continue;
        if(claim.kind!=="copy-code-owner"||claim.start!==copy.source||claim.bytes!==copy.bytes||exactOwner)
            return refuse("rom-conflict");
        exactOwner=true;
    }
    if(!exactOwner)return refuse("missing-copy-code-owner");
    for(const claim of ramClaims){
        const r=claim&&range(claim.start,claim.bytes);
        if(!r)return refuse("ram-claim");
        if(overlap(r.start,r.bytes,installed.start,installed.bytes))return refuse("physical-ram-conflict");
    }
    const source=rom.subarray(copy.source-ROM,copy.source-ROM+copy.bytes);
    for(let pc=0;pc<source.length;pc+=2){
        const op=source.readUInt16LE(pc);
        if(pc===source.length-2?op!==0x4770:
            (op&0xe000)!==0x2000&&(op&0xfc00)!==0x4000)
            return refuse("not-register-leaf");
    }
    return {status:"guarded-leaf-candidate",admission:false,entry,start:installed.start,
        bytes:copy.bytes,copiedThumbKey:installed.start+1,returnKind:"original-bx-lr",
        sha256:crypto.createHash("sha256").update(source).digest("hex")};
}

// Diagnostic live-image validation. readWord must be a quiet MATERIALIZED
// canonical WRAM peek (not guest read); negative/null means unavailable.
// Validation does not mutate executable tags. Matching bytes prove current
// contents only, not which writer retired or whether an IRQ was observed.
function verifyImage(receipt,readWord){
    if(!receipt||receipt.status!=="guarded-leaf-candidate"||typeof readWord!=="function"||
        range(receipt.start,receipt.bytes,true)?.start!==receipt.start||receipt.bytes<4||receipt.bytes>64||
        (receipt.start&3)||(receipt.bytes&3)||typeof receipt.sha256!=="string"||
        !/^[0-9a-f]{64}$/.test(receipt.sha256))return false;
    const data=Buffer.alloc(receipt.bytes);
    for(let i=0;i<receipt.bytes;i+=4){
        const word=readWord(receipt.start+i);
        if(!Number.isSafeInteger(word)||word<0||word>0xffffffff)return false;
        data.writeUInt32LE(word,i);
    }
    return crypto.createHash("sha256").update(data).digest("hex")===receipt.sha256;
}
module.exports={inspect,verifyImage};
