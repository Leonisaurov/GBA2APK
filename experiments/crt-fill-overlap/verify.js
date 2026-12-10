"use strict";

// Original fixture verifier. Producer objects and proofs are provided by the
// test author; no inferred ownership from words, and no admission hook.
module.exports=function verify(rows,objects){
    const ids=new Set();
    const rowReports=rows.map(row=>{
        if(ids.has(row.id))throw Error("duplicate-descriptor");
        ids.add(row.id);
        const {control,destination,source}=row;
        const mode=control&0x01000000?"fill":"copy",count=control&0x1fffff,bytes=4*count;
        const report={id:row.id,mode,localEffectValid:false,canonical:false,distinctSourceWords:0,writeWords:0};
        const reject=reason=>({...report,reason});
        if([control,source,destination].some(v=>!Number.isSafeInteger(v)||v<0||v>0xffffffff))return reject("invalid-word");
        if(((control&0xfee00000)>>>0)!==0x84000000||mode!==row.mode||count>16)
            return reject("unsupported-control");
        if((source|destination)&3)return reject("unaligned-word-transfer");
        if(!count){
            if(row.owners.length)return reject("no-op-cannot-own-source-effects");
            return {...report,localEffectValid:true,canonical:true};
        }
        const area=destination>>>24,cap=area===2?0x40000:area===3?0x8000:0;
        if(!cap)return reject("destination-not-work-ram");
        const offset=destination&(cap-1);
        if(offset+bytes>cap)return reject("destination-wraps-physical-bank");
        report.canonical=destination===area*0x1000000+offset;
        report.physical={area,offset,end:offset+bytes};
        const need=mode==="fill"?4:bytes,object=objects.get(row.sourceOwner);
        if(!object||source<object.at||source+need>object.at+object.bytes)
            return reject("source-object-out-of-range");
        if(mode==="fill"&&(row.owners.length!==1||row.owners[0].offset!==0||row.owners[0].bytes!==4))
            return reject("fill-needs-one-source-word-owner");
        let end=0;
        for(const o of [...row.owners].sort((a,b)=>a.offset-b.offset)){
            if(o.descriptor!==row.id||o.sourceOwner!==row.sourceOwner||o.mode!==mode)
                return reject("foreign-owner");
            if(!Number.isSafeInteger(o.offset)||!Number.isSafeInteger(o.bytes)||o.bytes<1||
                o.offset<0||o.offset+o.bytes>need||o.address!==source+o.offset)
                return reject("owner-offset-range");
            if(o.offset!==end)return reject(o.offset<end?"overlapping-source-offset":"missing-source-offset");
            end+=o.bytes;
        }
        if(end!==need)return reject("missing-source-offset");
        return {...report,localEffectValid:true,distinctSourceWords:need/4,writeWords:count};
    });
    const active=rowReports.filter(r=>r.localEffectValid&&r.physical),overwrites=[];
    for(let i=0;i<active.length;i++)for(let j=0;j<i;j++){
        const prev=active[j],next=active[i],a=prev.physical,b=next.physical;
        const start=Math.max(a.offset,b.offset),end=Math.min(a.end,b.end);
        if(a.area===b.area&&start<end)overwrites.push({first:prev.id,later:next.id,
            area:b.area,offset:start,bytes:end-start,mirror:!prev.canonical||!next.canonical});
    }
    return {scope:"fixture-only ordered copy/fill effects, no scheduler or runtime action",rows:rowReports,
        overwrites,closed:active.length>0&&rowReports.every(r=>r.localEffectValid&&r.canonical)&&!overwrites.length};
};
