"use strict";

// Cross-check one exact stock emitter form against the original Thumb BL
// bytes. No reachability or admission: a block can have speculative ingress.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {readDetachedDispatch}=require("./check-detached-dispatch-delta");
const BASE=0x08000000,hex=n=>"0x"+n.toString(16).padStart(8,"0");
const caseLine=/^\s*case (0x[0-9a-f]{1,8}): (f\d+)\(g\); return \d+;\s*$/i;
const method=/^static void (f\d+)\(Game g\) \{ int\[\] R = g\.R;$/;
// Do not infer a call from separate assignments, comments or merged effects.
const paired=/^\s*R\[14\] = (0x[0-9a-f]{1,8}); R\[15\] = (0x[0-9a-f]{1,8}); if\(g\.endBlock\(\)\)return;\s*$/i;
function summarize(rom,javaDir,audit=null){
    if(!Buffer.isBuffer(rom)||rom.length<0xc4||rom.length>0x02000000)throw Error("invalid GBA ROM");
    const verified=readDetachedDispatch(javaDir);
    if(verified.hash!==crypto.createHash("sha256").update(rom).digest("hex"))throw Error("ROM differs from detached Program");
    if(audit!==null&&(audit.version!==1||audit.completeGameProven!==false||
        audit.translatedBlocks!==verified.keys.size))throw Error("incompatible static audit");
    const receipts=new Map(),record=(e,reason)=>{
        if(!e||![e.from,e.site,e.target].every(Number.isSafeInteger))return;
        if(!["budget-truncated","decoder-rejected","discarded"].includes(reason))return;
        const id=[e.from,e.site,e.target].join(":");
        if(!receipts.has(id))receipts.set(id,new Set());
        receipts.get(id).add(reason);
    };
    for(const e of audit?.coverage?.directBudgetFrontier?.examples??[])record(e,"budget-truncated");
    for(const e of audit?.coverage?.missingRoutes?.examples??[])record(e,e?.reason);
    const rows=[],pending={retained:0,"budget-truncated":0,"decoder-rejected":0,discarded:0,
        "audit-sample-conflict":0,"unsampled-or-unclassified":0};
    let originalPairs=0,unmatchedEffects=0;
    const available=(p,n)=>p>=BASE+0xc0&&p<=BASE+rom.length-n;
    for(const filename of fs.readdirSync(javaDir).filter(s=>/^JavaBlock\d+\.java$/.test(s))){
        const methods=new Map();
        let key;
        for(const line of fs.readFileSync(path.join(javaDir,filename),"utf8").split(/\r?\n/)){
            const dispatch=caseLine.exec(line);
            if(dispatch){methods.set(dispatch[2],Number(dispatch[1]));continue;}
            const begin=method.exec(line);
            if(begin){key=methods.get(begin[1]);continue;}
            if(line==="}"){key=undefined;continue;}
            const call=paired.exec(line);
            if(!(key&1)||!call||!available(key-1,2))continue;
            const lr=Number(call[1]),pc=Number(call[2]),site=lr-5;
            // Verify a legal Thumb call *at that byte*, not just at some
            // pointer in the original cart or with a guessed mode bit.
            if(!(lr&1)||(site&1)||site<key-1||site-(key-1)>800||!available(site,4)){
                unmatchedEffects++;continue;
            }
            const hi=rom.readUInt16LE(site-BASE),lo=rom.readUInt16LE(site-BASE+2);
            const dest=site+4+(((hi&2047)<<21>>21)*4096)+2*(lo&2047);
            if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||dest!==pc||!available(dest,2)){
                unmatchedEffects++;continue;
            }
            originalPairs++;
            const target=dest+1;
            const matches=receipts.get([key,site,target].join(":"));
            const status=verified.keys.has(target)?"retained":matches?.size===1?[...matches][0]:
                matches?.size>1?"audit-sample-conflict":"unsampled-or-unclassified";
            pending[status]++;
            if(status!=="retained")rows.push({from:hex(key),site:hex(site),target:hex(target),status});
        }
    }
    rows.sort((a,b)=>a.from.localeCompare(b.from)||a.site.localeCompare(b.site));
    return {scope:"Exact emitted Thumb BL pair shape only; no runtime, reachability, or full decision log",
        auditSamplesProvided:audit!==null, auditPairedByCallerOnly:audit!==null, originalPairs,unmatchedEffects,
        counts:pending,missingExamples:rows.slice(0,64),missingExamplesTruncated:rows.length>64};
}
if(require.main===module){
    try{
        const [cart,javaDir,audit,...extra]=process.argv.slice(2);
        if(!cart||!javaDir||extra.length)throw Error("usage: node tools/audit-emitted-thumb-calls.js ROM JAVA_DIR [AUDIT.json]");
        const data=audit?JSON.parse(fs.readFileSync(audit,"utf8")):null;
        process.stdout.write(JSON.stringify(summarize(fs.readFileSync(cart),javaDir,data),null,2)+"\n");
    }catch(e){console.error(e.message);process.exitCode=2;}
}
module.exports={summarize};
