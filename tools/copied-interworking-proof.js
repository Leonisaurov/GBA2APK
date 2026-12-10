"use strict";

// The first recovered family is a closed table of 16-byte GNU linker
// forwarders. This recognizer does not interpret their destination on the
// host: it only admits a small leaf whose control flow and effects close.
const ROM=0x08000000;
function inspect(rom,region,providers){
    const src=region.source-ROM, count=region.bytes, dst=region.destination;
    const validSource=(p,n)=>p>=0xc0&&p+n<=rom.length;
    if(region.role!=="copy"||!count||count>1024||(count&15)||
        ((src|dst)&3)||!validSource(src,count)||dst<0x03000000||dst+count>0x03007ffc)
        return null;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const resident=(p,n)=>validSource(p,n)&&!providers.some(r=>
        p+ROM<r.source+(r.role==="fill"?4:r.bytes)&&r.source<p+ROM+n);
    const proveLeaf=p=>{
        // Exact straight-line Thumb data-processing on caller-saved R0–R3.
        // No stack, RAM, PC/LR writes, high-register operations or SWIs.
        for(let i=0;i<16;i++,p+=2){
            if(!resident(p,2))return false;
            const op=h(p),reg=op>>>8&7;
            if(op===0x4770)return i>0;
            if((op&0xe000)!==0x2000||reg>3)return false;
        }
        return false;
    };
    const forwarders=[];
    for(let at=0;at<count;at+=16){
        const p=src+at;
        if(h(p)!==0x4778||h(p+2)!==0xe7fd||w(p+4)!==0xe59fc000||w(p+8)!==0xe12fff1c)
            return null;
        const dest=w(p+12);
        if(!(dest&1)||!proveLeaf((dest&~1)-ROM))return null;
        forwarders.push({source:p+ROM,thumb:dst+at+1,arm:dst+at+4,
            destination:dest,literal:at+12});
    }
    return {bank:dst,bytes:count,forwarders};
}
module.exports={inspect};
