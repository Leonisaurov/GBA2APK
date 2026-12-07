"use strict";

// Reconcile two independent proofs provided by the caller: a closed reset/CFG
// inventory of code + literal lanes and a trusted data layout bound to these
// exact ROM bytes. This does not authenticate who produced the data layout.
// Never construct dataLayout from the source pointer of the copy being proved.
const {createHash}=require("node:crypto");
const {buildLedger}=require("./typed-immutable-rom-ledger");
const B=0x08000000, HEADER=0xc0, LIMIT=0x1000;
const integer=Number.isSafeInteger;
function inspect(rom,{rootedSpans,dataLayout}={}){
    const fail=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<HEADER+16||rom.length>LIMIT||rom[0xb2]!==0x96||
        !Array.isArray(rootedSpans)||rootedSpans.length<2||rootedSpans.length>256||
        !dataLayout||!Array.isArray(dataLayout.ranges)||!dataLayout.ranges.length||
        dataLayout.ranges.length>32)return fail("input");
    const image=createHash("sha256").update(rom).digest("hex");
    if(dataLayout.romSha256!==image)return fail("image-mismatch");
    const marked=new Uint8Array(rom.length), ids=new Set();
    const byStart=new Map(),protectedSpans=[],claims=[];
    let arm=0,thumb=0;
    function occupy(start,bytes,align,role){
        if(!integer(start)||!integer(bytes)||start<B+HEADER||bytes<=0||
            start%align||bytes%align||bytes> B+rom.length-start)return false;
        for(let q=start-B;q<start-B+bytes;q++)if(marked[q])return false;
        marked.fill(role,start-B,start-B+bytes);
        return true;
    }
    for(const s of rootedSpans){
        const {start,bytes,kind}=s??{};
        const align=kind==="arm"||kind==="literal"?4:kind==="thumb"?2:0;
        if(!align||!occupy(start,bytes,align,1))return fail("rooted-span-conflict");
        if(kind==="arm")arm++;
        if(kind==="thumb")thumb++;
        protectedSpans.push(Object.freeze({start,bytes}));
    }
    if(!arm||!thumb)return fail("incomplete-rooted-inventory");
    for(const s of dataLayout.ranges){
        const {start,bytes,id,hexBytes}=s??{};
        if(typeof id!=="string"||!/^[a-z][a-z0-9_-]{0,63}$/.test(id)||ids.has(id)||
            s.kind!=="initialized-data"||!occupy(start,bytes,4,2))return fail("data-span-conflict");
        // Range and bytes must both come from the independent layout (for
        // example an original linker's loadable .data artifact).
        if(typeof hexBytes!=="string"||hexBytes.length!==2*bytes||!/^[a-f0-9]+$/.test(hexBytes))
            return fail("data-evidence-shape");
        const evidence=Buffer.from(hexBytes,"hex");
        if(!rom.subarray(start-B,start-B+bytes).equals(evidence))return fail("data-evidence-mismatch");
        ids.add(id);
        const cells=[];
        for(let address=start;address<start+bytes;address+=4)
            cells.push({address,width:4,value:evidence.readUInt32LE(address-start)});
        claims.push({id,owner:id,type:"immutable-copy-source",start,bytes,cells});
        byStart.set(start,Object.freeze({start,end:start+bytes,id}));
    }
    for(let q=HEADER;q<rom.length;q++)if(!marked[q]&&rom[q]!==0xff)return fail("unclassified-payload");
    const ledger=buildLedger(rom,{claims,protectedSpans});
    return Object.freeze({
        status:"roles-checked",admission:false,romSha256:image,ledger,
        protectedSpans:Object.freeze(protectedSpans),
        ownerForRange({start,end,kind}={}){
            const r=byStart.get(start);
            return kind==="initialized-data"&&r!==undefined&&r.end===end?r.id:null;
        },
        owns({start,end,kind}={}){
            const r=byStart.get(start);
            return kind==="initialized-data"&&r!==undefined&&r.end===end;
        }
    });
}
module.exports={inspect};
