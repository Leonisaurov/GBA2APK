"use strict";
const publisher=require("./arm-word-burst-copy-proof"),closure=require("./arm-burst-interworking-proof");
const BASE=0x08000000,limit=64;
const comment=/^\s*\/\* 0x([0-9a-f]+):/i;
function inventory(rom,entry,blocks){
    const scope="static diagnostic from already emitted boot/encoded ARM edges only; requires live install; no data, execution or runtime coverage granted";
    const report={scope,rootStarts:0,producerReceipts:0,interworkingReceipts:0,requiresLiveInstall:true,
        truncated:false,rootedDonorConflicts:0,otherEmittedDonorOverlaps:0,examples:[]};
    const real=new Map(),romSites=new Set(),end=BASE+rom.length,insWidth=b=>b.key&1?2:4;
    const sites=b=>(b.lines??[]).map(line=>parseInt(comment.exec(line)?.[1],16)).filter(pc=>pc>=BASE&&pc<end);
    for(const b of blocks){
        if(b.aliasOf!==undefined||b.key<BASE||b.key>=end)continue;
        real.set(b.key,b);
        for(const pc of sites(b)){
            const n=insWidth(b);
            for(let offset=0;offset<n;offset+=2)romSites.add(pc+offset);
        }
    }
    const seen=new Set(),arm=new Set(),queue=[entry];
    for(let at=0;at<queue.length;at++){
        const b=real.get(queue[at]);
        if(!b||seen.has(b.key))continue;
        seen.add(b.key);
        if(b.key&1)continue; // no inferred interworking or raw pointer seeds in this proof
        const a=sites(b);
        for(const pc of a)if(!(pc&3)&&pc!==b.auditUnsupported)arm.add(pc);
        for(const e of b.succs??[]){
            if(e.thumb)continue;
            // A tagged ARM opcode edge or a translator block split at the
            // exact consecutive ARM instruction. An indirect call's plain
            // nomination/return candidate is not an authenticated edge.
            const encoded=e.auditDirect?.from===b.key&&e.auditRoute?.kind==="encoded-target";
            const split=e.local&&b.continuation?.returns===true&&b.continuation.addr===e.addr&&
                a.length&&a[a.length-1]+4===e.addr;
            if(encoded||split)queue.push(e.addr);
        }
    }
    const starts=[];
    for(const pc of arm){
        const p=pc-BASE;
        if(p<0xc0||p+16>rom.length||![4,8,12].every(n=>arm.has(pc+n)))continue;
        if((rom.readUInt32LE(p)&0x0f7f0000)!==0x051f0000||
            (rom.readUInt32LE(p+12)>>>20)!==0xe8b)continue;
        starts.push(pc);
        if(starts.length>limit)return {...report,truncated:true};
    }
    report.rootStarts=starts.length;
    const rows=publisher.discover(rom,{armStarts:starts});
    for(const p of rows){
        const complete=[0,4,8,12,16,20,24,28].every(offset=>arm.has(p.start+offset))&&
            [0,4,8].every(offset=>arm.has(p.launcher+offset));
        if(!complete)continue;
        // An independent boot/encoded donor root is a conflict. Merely
        // emitted code may stem from a raw pointer guess; disclose this
        // overlap without turning it into either permission or proof.
        let rooted=false,other=false;
        for(let off=0;off<p.bytes;off+=2){
            const at=p.source+off;
            rooted||=arm.has(at&~3);
            other||=romSites.has(at);
        }
        if(rooted){report.rootedDonorConflicts++;continue;}
        if(other)report.otherEmittedDonorOverlaps++;
        report.producerReceipts++;
        const q=closure.inspect(rom,{receipt:p,armStarts:starts});
        if(q)report.interworkingReceipts++;
        if(report.examples.length<16)report.examples.push({publisher:p.start,
            source:p.source,destination:p.destination,bytes:p.bytes,copyLoad:p.load,copyStore:p.store,
            launcher:p.launcher,requiresLiveInstall:true,
            interworking:q?{steps:q.steps,decodedBytes:q.spans[1],opaqueBytes:q.installedBytes-q.spans[1]}:null});
    }
    return report;
}
module.exports={inventory};
