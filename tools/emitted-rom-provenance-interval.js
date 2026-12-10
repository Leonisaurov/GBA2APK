"use strict";
// Diagnostic only. Caller supplies independently authenticated decoder sites
// and edge receipts; a pointer-scan label does not confer or remove ancestry.
// Unsupported transfers, absent/malformed evidence, or open rooted successors
// are indeterminate, never proof that an overlapped interval is safe.
const ROM=0x08000000,overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const sign=(x,n)=>x<<(32-n)>>(32-n);
function graphInventory(rom,{blocks,roots,edges}={}){
    const fail=reason=>({status:"indeterminate",reason,refuse:true});
    if(!Buffer.isBuffer(rom)||!Array.isArray(blocks)||!blocks.length||blocks.length>2048||
        !Array.isArray(roots)||roots.length!==1||!Array.isArray(edges)||edges.length>4096)return fail("shape");
    const end=ROM+Math.min(rom.length,0x02000000),fit=(p,n)=>Number.isSafeInteger(p)&&Number.isSafeInteger(n)&&
        p>=ROM&&n>0&&p<=end-n,h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    if(!fit(ROM,4))return fail("bounds");
    const map=new Map(),lookup=new Map();let total=0;
    for(const b of blocks){
        if(!b||!Number.isSafeInteger(b.key)||b.key>=end||map.has(b.key)||!Array.isArray(b.sites)||!b.sites.length||
            b.provenance!=="emitted-decoder-sites"||(total+=b.sites.length)>8192)return fail("block-shape");
        const thumb=Boolean(b.key&1);
        let cursor=b.key&~1;
        if(cursor<ROM+0xc0||(!thumb&&(cursor&3)))return fail("entry-alignment");
        for(const site of b.sites){
            if(!site||site.pc!==cursor||!fit(site.pc,site.width)||
                (thumb?site.width!==2&&site.width!==4:site.width!==4))return fail("instruction-interval");
            if(thumb){
                const op=h(site.pc);
                if((op&0xf800)===0xf800||
                   (site.width===4?((op&0xf800)!==0xf000||(h(site.pc+2)&0xf800)!==0xf800):
                       (op&0xf800)===0xf000))return fail("thumb-width");
            }
            cursor+=site.width;
        }
        map.set(b.key,b);lookup.set(b.key,[]);
    }
    const root=roots[0],boot=w(ROM);
    if(!root||root.provenance!=="authenticated-rom-header"||(boot>>>24)!==0xea||
        root.key!==ROM+8+4*sign(boot&0xffffff,24)||!map.has(root.key))return fail("root");
    for(const e of edges){
        if(!e||e.provenance!=="authenticated-native-edge"||!map.has(e.from)||
            !Number.isSafeInteger(e.to)||!Number.isSafeInteger(e.site)||
            !["encoded","fallthrough","return-candidate","literal-bx","split"].includes(e.kind))
            return fail("edge-shape");
        const out=lookup.get(e.from);
        if(out.some(x=>x.to===e.to&&x.kind===e.kind))return fail("ambiguous-edge");
        out.push(e);
    }
    function linear(pc,thumb){
        if(thumb){
            const op=h(pc);
            // A bounded ordinary non-PC subset. Thumb empty LDM/STM is
            // deliberately excluded; bitwise decoding it as nop is unsafe.
            return op<0x4400||op===0x46c0||op>=0x4800&&op<0xb000||
                (op&0xff00)===0xb000||(op&0xfe00)===0xb400||(op&0xff00)===0xbc00&&!!(op&255)||
                (op&0xf000)===0xc000&&!!(op&255);
        }
        const op=w(pc);
        return op===0xe1a00000||op>>>28<15&&(op>>>12&15)!==15&&
            (((op&0x0fef0000)>>>0)===0x03a00000||((op&0x0f7f0000)>>>0)===0x051f0000);
    }
    // Original-byte PC-relative word loads, independent of whether a
    // consumer branches on the value. A predicated ARM read is possible,
    // not guaranteed. Other encodings, mirrors and unaligned cases are not
    // covered by this report.
    function literalRead(pc,width,thumb){
        let start;
        if(thumb){
            if(width!==2)return null;
            const op=h(pc);
            if((op&0xf800)!==0x4800)return null;
            start=((pc+4)&~3)+4*(op&255);
        }else{
            const op=w(pc);
            if(op>>>28===15||(op>>>12&15)===15||(op&0x0f7f0000)!==0x051f0000)return null;
            const offset=op&4095;
            start=pc+8+(op&0x00800000?offset:-offset);
        }
        return (start&3)===0&&fit(start,4)?{loadSite:pc,start,bytes:4,mode:thumb?"thumb":"arm"}:null;
    }
    function rootedPrefixLength(b){
        const thumb=Boolean(b.key&1),unit=thumb?2:4;
        // An authenticated entry reaches the first site. A following site
        // is rooted only across an independently decoded linear predecessor.
        // The opaque site itself may be reached, but not whatever the
        // supplied inventory happens to list after it.
        for(let i=0;i+1<b.sites.length;i++){
            const s=b.sites[i];
            if(s.width!==unit||!linear(s.pc,thumb))return i+1;
        }
        return b.sites.length;
    }
    const rootedLiteralLoads=new Map();
    function routes(b){
        const thumb=Boolean(b.key&1),body=b.sites,last=body[body.length-1],pc=last.pc,after=pc+last.width;
        const edges=[],add=(to,kind)=>edges.push({to,site:pc,kind});
        if(thumb){
            const op=h(pc),cond=op>>>8&15;
            if(last.width===4){
                add((pc+4+(sign(op&2047,11)<<12)+2*(h(pc+2)&2047))|1,"encoded");
                add(after|1,"return-candidate");
            }else if((op&0xf800)===0xe000)add((pc+4+2*sign(op&2047,11))|1,"encoded");
            else if((op&0xf000)===0xd000&&cond<14){
                add((pc+4+2*sign(op&255,8))|1,"encoded");add(after|1,"fallthrough");
            }else if(linear(pc,true))add(after|1,"split");
            else return null;
        }else{
            const op=w(pc),cond=op>>>28;
            if(cond<15&&(op&0x0e000000)===0x0a000000){
                add(pc+8+4*sign(op&0xffffff,24),"encoded");
                if(op&0x01000000)add(after,"return-candidate");
                if(cond!==14)add(after,"fallthrough");
            }else if(body.length>=2&&((op&0xfffffff0)>>>0)===0xe12fff10){
                const at=pc-4,load=w(at),reg=op&15;
                if(reg>=13||((load&0xfffff000)>>>0)!==(0xe59f0000|(reg<<12))>>>0)return null;
                const pool=at+8+(load&4095);
                if(!fit(pool,4)||(pool&3)||body.some(s=>overlap(s.pc,s.width,pool,4)))return null;
                const raw=w(pool);
                if(!(raw&1)&&(raw&3))return null;
                rootedLiteralLoads.set(at,{loadSite:at,start:pool,bytes:4});
                add(raw,"literal-bx");
            }else if(linear(pc,false))add(after,"split");
            else return null;
        }
        return edges;
    }
    const rooted=new Map(),todo=[root.key],unknown=[];
    for(let i=0;i<todo.length;i++){
        const k=todo[i];
        if(rooted.has(k))continue;
        const b=map.get(k);
        if(!b){unknown.push({key:k,reason:"missing-decoded-entry"});continue;}
        const count=rootedPrefixLength(b);
        rooted.set(k,count);
        const claimed=lookup.get(k),native=count===b.sites.length?routes(b):null;
        if(!native){unknown.push({key:k,reason:"unsupported-rooted-transfer"});continue;}
        if(claimed.some(x=>!native.some(n=>n.kind===x.kind&&n.site===x.site&&n.to===x.to)))
            return fail("native-edge-mismatch");
        for(const n of native){
            if(n.kind==="return-candidate"){
                unknown.push({key:k,target:n.to,reason:"unproved-call-continuation"});
                continue;
            }
            if(!claimed.some(x=>n.kind===x.kind&&n.site===x.site&&n.to===x.to))
                unknown.push({key:k,target:n.to,reason:"missing-rooted-edge"});
            else todo.push(n.to);
        }
    }
    const rootedSites=[],unrootedSites=[],rootedLiteralReads=new Map();
    for(const b of blocks)for(let i=0;i<b.sites.length;i++){
        const s=b.sites[i],authenticated=i<(rooted.get(b.key)??0);
        if(authenticated&&(b.key&1)&&s.width===4&&rooted.has((s.pc+2)|1))
            return fail("rooted-branch-to-bl-suffix");
        if(authenticated){
            const read=literalRead(s.pc,s.width,Boolean(b.key&1));
            if(read)rootedLiteralReads.set(s.pc|(b.key&1),read);
        }
        (authenticated?rootedSites:unrootedSites).push({key:b.key,pc:s.pc,width:s.width});
    }
    // A candidate continuation reached by a separate encoded edge is
    // covered structurally, although the call's return is not proved.
    return {rootedSites,unrootedSites,rootedLiteralLoads:[...rootedLiteralLoads.values()],rootedLiteralReads:[...rootedLiteralReads.values()],unknown:unknown.filter(x=>
        x.reason!=="unproved-call-continuation"||!rooted.has(x.target)),fit};
}
function classify(inventory,start,bytes){
    if(!inventory.fit)return inventory;
    if(!inventory.fit(start,bytes))return {status:"indeterminate",reason:"bounds",refuse:true};
    const at=s=>overlap(s.pc,s.width,start,bytes);
    const proven=inventory.rootedSites.filter(at),speculative=inventory.unrootedSites.filter(at);
    const {unknown}=inventory;
    const status=proven.length?"trusted-overlap":unknown.length?"indeterminate":
        speculative.length?"only-unrooted-overlap":"no-emitted-overlap";
    return {status,refuse:true,proven,speculative,unknown};
}
function inspect(rom,opts={}){
    return classify(graphInventory(rom,opts),opts.start,opts.bytes);
}

// Labels are caller declarations, not proof of the data's type or producer.
// Compare all physical spans using a single shared code evidence inventory.
// Overlapping declared claims remain visible even when the graph is open.
function inspectTypedClaims(rom,opts={}){
    const reject=reason=>({status:"indeterminate",reason,admission:false});
    const claims=opts.claims;
    if(!Array.isArray(claims)||!claims.length||claims.length>128)return reject("claim-budget-or-shape");
    const ids=new Set();
    const label=s=>typeof s==="string"&&/^[A-Za-z0-9._:-]{1,80}$/.test(s);
    const end=ROM+Math.min(Buffer.isBuffer(rom)?rom.length:0,0x02000000);
    for(const c of claims){
        if(!c||!label(c.id)||!label(c.owner)||!label(c.type)||ids.has(c.id)||
            !Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.bytes)||
            c.start<ROM+0xc0||c.bytes<1||c.start>end-c.bytes)return reject("claim-bounds-or-shape");
        ids.add(c.id);
    }
    const inventory=graphInventory(rom,opts);
    const conflicts=new Map(claims.map(c=>[c.id,[]]));
    for(let i=0;i<claims.length;i++)for(let j=i+1;j<claims.length;j++){
        const a=claims[i],b=claims[j];
        if(!overlap(a.start,a.bytes,b.start,b.bytes))continue;
        const start=Math.max(a.start,b.start),bytes=Math.min(a.start+a.bytes,b.start+b.bytes)-start;
        const kind=a.owner!==b.owner?"owner-conflict":a.type!==b.type?"type-conflict":"same-owner-type-overlap";
        conflicts.get(a.id).push({with:b.id,kind,start,bytes});
        conflicts.get(b.id).push({with:a.id,kind,start,bytes});
    }
    return {
        status:!inventory.fit||inventory.unknown.length?"indeterminate":"closed-within-model",
        reason:inventory.reason??null,
        openEdges:inventory.unknown?.length??null,
        openExamples:inventory.unknown?.slice(0,24)??[],
        claims:claims.map(c=>{
            const evidence=classify(inventory,c.start,c.bytes);
            const literals=inventory.rootedLiteralLoads?.filter(l=>overlap(l.start,l.bytes,c.start,c.bytes));
            const reads=inventory.rootedLiteralReads?.filter(l=>overlap(l.start,l.bytes,c.start,c.bytes));
            return {id:c.id,owner:c.owner,type:c.type,start:c.start,bytes:c.bytes,
                declaredOverlaps:conflicts.get(c.id),codeStatus:evidence.status,
                rootedCodeSites:evidence.proven?.length??null,
                rootedLiteralReads:reads?.length??null,
                rootedLiteralReadExamples:reads?.slice(0,8)??[],
                rootedBranchOperandReads:literals?.length??null,
                rootedBranchOperandExamples:literals?.slice(0,8)??[],
                unrootedCodeSites:evidence.speculative?.length??null,
                rootedExamples:evidence.proven?.slice(0,8)??[],
                unrootedExamples:evidence.speculative?.slice(0,8)??[]};
        }),
        admission:false
    };
}
module.exports={inspect,inspectTypedClaims};
