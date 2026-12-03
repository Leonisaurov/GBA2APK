"use strict";

// BUILD-TIME experiment. No generated runtime decoder. This restricted subset
// is deliberately separate from the production Thumb instruction classifier.
const u32=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
const range=(span,lo,hi)=>Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&hi>lo&&hi<=span;
const within=(regions,lo,hi)=>regions.some(([l,h])=>lo>=l&&hi<=h);
const overlaps=(a,b,c,d)=>a<d&&c<b;

const provedLeaves=new WeakSet(),provedFrames=new WeakSet();
function proveLeafThumb(code,spec){return prove(code,spec,false);}
function proveFramedThumb(code,spec){return prove(code,spec,true);}
function prove(code, spec, framed){
    if(!Buffer.isBuffer(code)||!spec||!u32(spec.start)||!u32(spec.entry)||!(spec.entry&1)||
       (spec.start&1)||(spec.entry&~1)!==spec.start||!u32(spec.schedulerEdge)||
       spec.start>0x7fff0000||spec.schedulerEdge>0x7fffffff||
       !Number.isInteger(spec.objectSize)||spec.objectSize<1||spec.objectSize>256||
       code.length<2||code.length>128||(code.length&1)||
       !Array.isArray(spec.reads)||!Array.isArray(spec.writes)||!Array.isArray(spec.conflicts)||
       !Array.isArray(spec.publicKeys))return null;
    const alias=x=>!Array.isArray(x)||x.length!==2||!range(spec.objectSize,...x);
    if(spec.reads.some(alias)||spec.writes.some(alias))return null;
    const end=spec.start+code.length;
    if((spec.schedulerEdge&~1)>=spec.start&&(spec.schedulerEdge&~1)<end)return null;
    if(spec.publicKeys.some(k=>!u32(k)||((k&~1)>=spec.start&&(k&~1)<end)))return null;
    if(spec.conflicts.some(r=>!Array.isArray(r)||r.length!==2||!u32(r[0])||!u32(r[1])||
        r[0]>=r[1]||overlaps(r[0],r[1],spec.start,end)))return null;

    const done=spec.start+code.length-6;
    if(framed&&(code.length<8||code.readUInt16LE(0)!==0xb530||
                code.readUInt16LE(code.length-6)!==0xbc30||
                code.readUInt16LE(code.length-4)!==0xbc01||
                code.readUInt16LE(code.length-2)!==0x4700||
                !Array.isArray(spec.callees)))return null;
    const seen=new Map(),covered=new Set(),calls=[];

    let invalid=false;
    function visit(pc,sp=0) {
        if(invalid)return;
        if(seen.has(pc)){if(seen.get(pc).spIn!==sp)invalid=true;return;}
        if(pc<spec.start||pc+2>end||(pc&1)){invalid=true;return;}
        const x=code.readUInt16LE(pc-spec.start),op=x>>>11;
        if(covered.has(pc)){invalid=true;return;}
        let edges=[],mem=null,kind=null,width=2,newSp=sp;
        const advance=()=>edges.push(pc+2);
        const branch=to=>{
            if(to<=pc||(framed&&to>done)){invalid=true;return;}
            edges.push(to);
        };
        const reg=rd=>rd>=1&&rd<=3;
        if(framed&&pc===spec.start&&x===0xb530&&sp===0){
            kind="save-frame";newSp=-12;advance();
        }else if(framed&&pc===done&&x===0xbc30&&sp===-12){
            kind="restore-r4r5";newSp=-4;advance();
        }else if(framed&&pc===done+2&&x===0xbc01&&sp===-4){
            kind="restore-link-r0";newSp=0;advance();
        }else if(framed&&pc===done+4&&x===0x4700&&sp===0){
            kind="return-saved-r0";
        }else if(!framed&&x===0x4770){kind="return-lr";}
        else if(framed&&op===30&&pc+4<=done&&sp===-12){
            const suffix=code.readUInt16LE(pc+2-spec.start);
            if((suffix>>>11)!==31||covered.has(pc+2)||seen.has(pc+2)){invalid=true;return;}
            const delta=((x<<21>>21)<<12)+(suffix&0x7ff)*2;
            const target=(pc+4+delta)|1;
            const callee=spec.callees.find(c=>c?.entry===target&&provedLeaves.has(c));
            if(!callee||callee.objectSize!==spec.objectSize||
               overlaps(callee.sites[0].pc,callee.sites.at(-1).pc+2,spec.start,end)||
               callee.sites.some(s=>s.mem&&!within(s.kind==="read"?spec.reads:spec.writes,s.mem.at,s.mem.at+s.mem.width))){
                invalid=true;return;
            }
            kind="call-proved-leaf";width=4;edges.push(pc+4);
            calls.push(Object.freeze({pc,entry:target,continuation:(pc+4)|1,spDelta:sp,
                returns:Object.freeze(callee.sites.filter(s=>s.kind==="return-lr").map(s=>s.pc|1))}));
        }
        else if(op===4||op===5||op===6||op===7){ // MOV/CMP/ADD/SUB imm
            if(!reg((x>>>8)&7)){invalid=true;return;}
            kind="scalar";advance();
        }else if(op>=12&&op<=17){ // STR/LDR word, byte, or halfword immediate
            const rd=x&7,base=(x>>>3)&7,width=op<=13?4:op<=15?1:2;
            const at=((x>>>6)&31)*width;
            if(base!==0||!reg(rd)||!within(op&1?spec.reads:spec.writes,at,at+width)){invalid=true;return;}
            kind=(op&1)?"read":"write";mem=Object.freeze({at,width});advance();
        }else if((x>>>12)===13&&((x>>>8)&15)<14){
            kind="conditional";advance();
            branch(pc+4+((x<<24>>24)*2));
        }else if(op===28){
            kind="branch";branch(pc+4+((x<<21>>21)*2));
        }else{invalid=true;return;} // calls, IRQ/control, pools/data, and unknowns
        covered.add(pc);
        if(width===4)covered.add(pc+2);
        seen.set(pc,Object.freeze({pc,kind,edges:Object.freeze(edges),mem,spIn:sp}));
        for(const edge of edges)visit(edge,newSp);
    }
    visit(spec.start);
    // Every byte must be explained. In particular padding/literals after a return
    // cannot be promoted to callable code by a broad entry range.
    if(invalid||2*covered.size!==code.length||
       ![...seen.values()].some(x=>x.kind===(framed?"return-saved-r0":"return-lr")))return null;
    const plan=Object.freeze({entry:spec.entry,edge:spec.schedulerEdge,objectSize:spec.objectSize,
        sites:Object.freeze([...seen.values()].sort((a,b)=>a.pc-b.pc)),calls:Object.freeze(calls)});
    (framed?provedFrames:provedLeaves).add(plan);
    return plan;
}
module.exports={proveLeafThumb,proveFramedThumb,isProvedFrame:p=>provedFrames.has(p)};

// Opt-in adapters: no new translation root or external private call, and
// no claim of retained-owner discovery.
function scopedEmitterPlan(rom,blocks,spec,translate) {
    const base=0x08000000,max=base+rom.length;
    const tagged=k=>u32(k)&&(k&1)&&k>=base+0xc1&&k<max;
    const get16=pc=>pc>=base&&pc+2<=max?rom.readUInt16LE(pc-base):-1;
    const addr=k=>k&~1;
    if(!spec||(spec.fifoDeadline!==undefined&&typeof spec.fifoDeadline!=="boolean")||!tagged(spec.entry)||!tagged(spec.caller)||!tagged(spec.scheduler)||
       new Set([spec.entry,spec.caller,spec.scheduler]).size!==3||
       !Number.isInteger(spec.bytes)||spec.bytes<2||spec.bytes>128||(spec.bytes&1)||
       addr(spec.entry)+spec.bytes>max||!Number.isInteger(spec.rowSize)||
       spec.rowSize<4||spec.rowSize>256||!u32(spec.row)||(spec.row&3)||
       spec.row<0x02000000||spec.row+spec.rowSize>0x02040000)return null;
    const sch=addr(spec.scheduler),caller=addr(spec.caller),entry=addr(spec.entry);
    const load=get16(sch),branch=get16(sch+2),hi=get16(caller),lo=get16(caller+2);
    if((load&0xf83f)!==0x6801||branch!==0x4708||
       (hi>>>11)!==30||(lo>>>11)!==31||
       caller+4+((hi<<21>>21)<<12)+(lo&0x7ff)*2!==sch)return null;
    const slot=((load>>>6)&31)*4;
    if(slot+4>spec.rowSize)return null;
    if(spec.framed!==undefined&&typeof spec.framed!=="boolean")return null;
    if(!spec.framed&&(spec.denyEdge!==undefined||spec.callLeaf!==undefined))return null;
    const r=blocks.find(b=>b.key===spec.entry),s=blocks.find(b=>b.key===spec.scheduler),c=blocks.find(b=>b.key===spec.caller);
    if(!r||!s||!c||!blocks.some(b=>b.key===((caller+4)|1))||
       !c.succs.some(e=>e.thumb&&e.addr===sch)||
       r.aliasOf!==undefined||s.aliasOf!==undefined||c.aliasOf!==undefined||
       (!spec.framed&&r.succs.length)||s.succs.length)return null;
    const leaf=spec.callLeaf;
    if(leaf!==undefined&&(!leaf||!tagged(leaf.entry)||!Number.isInteger(leaf.bytes)||
       leaf.bytes<2||leaf.bytes>128||(leaf.bytes&1)||addr(leaf.entry)+leaf.bytes>max||
       overlaps(addr(leaf.entry),addr(leaf.entry)+leaf.bytes,entry,entry+spec.bytes)||
       overlaps(addr(leaf.entry),addr(leaf.entry)+leaf.bytes,sch,sch+4)||
       overlaps(addr(leaf.entry),addr(leaf.entry)+leaf.bytes,caller,caller+4)))return null;
    const leafInside=pc=>leaf!==undefined&&pc>=addr(leaf.entry)&&pc<addr(leaf.entry)+leaf.bytes;
    const inside=pc=>pc>=entry&&pc<entry+spec.bytes||leafInside(pc);
    const leafBlock=leaf===undefined?null:blocks.find(b=>b.key===leaf.entry);
    if(leaf!==undefined&&(!leafBlock||leafBlock.succs.length||
       blocks.filter(b=>leafInside(addr(b.key))).length!==1))return null;
    const privateBlocks=blocks.filter(b=>spec.framed?inside(addr(b.key)):b===r);
    if(privateBlocks.some(b=>!(b.key&1)||b.aliasOf!==undefined))return null;
    const others=blocks.filter(b=>!privateBlocks.includes(b));
    if(others.some(b=>b.succs.some(e=>inside(e.addr))||b.lines.some(l=>{
        const here=/^\s*\/\* 0x([0-9a-f]+):/i.exec(l);
        return here&&inside(parseInt(here[1],16));
    })))return null;
    const common={schedulerEdge:spec.scheduler,objectSize:spec.rowSize,reads:spec.reads,writes:spec.writes,
        publicKeys:others.map(b=>b.key),conflicts:[[sch,sch+4],[caller,caller+4]]};
    const slotWrite=site=>site.kind==="write"&&overlaps(site.mem.at,site.mem.at+site.mem.width,slot,slot+4);
    const leafProof=leaf&&proveLeafThumb(rom.subarray(addr(leaf.entry)-base,addr(leaf.entry)-base+leaf.bytes),
                                      {...common,start:addr(leaf.entry),entry:leaf.entry});
    if(leaf&&(!leafProof||leafProof.sites.some(site=>site.kind==="conditional"||site.kind==="branch"||
       slotWrite(site))))return null;
    const proof=(spec.framed?proveFramedThumb:proveLeafThumb)(rom.subarray(entry-base,entry-base+spec.bytes),
        {...common,start:entry,entry:spec.entry,callees:leafProof?[leafProof]:[]});
    if(!proof||proof.calls.length!==(leafProof?1:0)||
       proof.sites.some(site=>(!spec.framed&&(site.kind==="conditional"||site.kind==="branch"))||slotWrite(site)))return null;
    // Extract the exact canonical lowering; allow no extra guards, special
    // resource actions or structural rewrites in any proved block.
    function exact(b,sites,firstOverride){
        const lines=b.lines.filter(line=>line.trim()).map(line=>line.trim());
        return lines.length===2*sites.length&&sites.every((pc,i)=>{
            const op=i===0&&firstOverride!==undefined?firstOverride:translate(get16(pc),pc,(get16(pc)>>>11)===30?get16(pc+2):null);
            return op!==null&&lines[2*i].startsWith("/* 0x"+pc.toString(16)+": ")&&
                lines[2*i+1]===op.replace(/goto gba_dispatch;/g,"return;");
        });
    }
    if(!exact(s,[sch,sch+2])||!exact(c,[caller]))return null;
    let writerKey=0;
    if(spec.writer!==undefined){
        // This experiment certifies only a contiguous literal-store-branch
        // writer whose next dispatch is the callback's already proved caller.
        // It is not the retained owner/task/resident-write discovery contract.
        writerKey=spec.writer;
        if(!spec.framed||!leafProof||!tagged(writerKey))return null;
        const w=addr(writerKey),lit=get16(w),store=get16(w+2),jump=get16(w+4);
        const pool=((w+4)&~3)+(lit&255)*4;
        const writer=blocks.find(b=>b.key===writerKey);
        if(!writer||writer.aliasOf!==undefined||inside(w)||inside(w+2)||inside(w+4)||
           (lit&0xff00)!==0x4900||store!==(0x6001|(slot<<4))||(jump&0xf800)!==0xe000||
           w+8+((jump<<21>>21)*2)!==caller||pool<w+6||pool+4>max||
           inside(pool)||inside(pool+2)||rom.readUInt32LE(pool-base)!==spec.entry||
           writer.succs.length!==1||writer.succs[0].addr!==caller||!writer.succs[0].thumb||
           !exact(writer,[w,w+2,w+4],`R[1] = 0x${spec.entry.toString(16)}u;`))return null;
    }
    if(leafBlock&&!exact(leafBlock,leafProof.sites.map(x=>x.pc)))return null;
    const ordinaryCall=proof.calls[0];
    let frameBlocks=null;
    if(spec.framed){
        const sites=new Map(proof.sites.map(x=>[x.pc,x])), visited=new Set();
        const frameOnly=privateBlocks.filter(b=>b!==leafBlock);
        const pcMap=new Map(frameOnly.map(b=>[addr(b.key),b]));
        if(pcMap.size!==frameOnly.length||pcMap.size<2)return null;
        const requested=spec.denyEdge;
        if(requested!==undefined&&(!Array.isArray(requested)||requested.length!==2||
               requested.some(k=>!tagged(k)||!pcMap.has(addr(k)))))return null;
        let rejected=false;
        frameBlocks=[];
        for(const b of frameOnly){
            const lines=b.lines.filter(line=>line.trim()).map(line=>line.trim());
            const begin=addr(b.key), picks=[], outgoing=new Set();
            let k=0,at=begin,ends=false,innerLink=0,innerTarget=0;
            while(k+1<lines.length){
                const site=sites.get(at);
                if(!site||visited.has(at)||(at!==begin&&pcMap.has(at)))return null;
                const code=translate(get16(at),at,site.kind==="call-proved-leaf"?get16(at+2):null);
                if(code===null||!lines[k].startsWith("/* 0x"+at.toString(16)+": ")||
                    lines[k+1]!==code.replace(/goto gba_dispatch;/g,"return;"))return null;
                k+=2;visited.add(at);picks.push(site);
                if(site.kind==="return-saved-r0"){ends=true;break;}
                if(site.kind==="call-proved-leaf"){
                    // The caller block ends exactly at the ordinary BL. Keep
                    // its model-declared continuation private, but do not mint
                    // it until the separately checked BX LR actually retires.
                    if(at!==ordinaryCall.pc||!pcMap.has(addr(ordinaryCall.continuation)))return null;
                    innerLink=ordinaryCall.continuation;innerTarget=ordinaryCall.entry;
                    outgoing.add(addr(ordinaryCall.entry));break;
                }
                if(site.kind==="branch"){outgoing.add(site.edges[0]);break;}
                if(site.kind==="conditional")outgoing.add(site.edges[1]);
                at=site.edges[0];
            }
            if(!picks.length||picks[0].spIn!==(b===r?0:-12))return null;
            const last=picks.at(-1);
            if(!ends&&!innerLink&&last.kind!=="branch"){
                if(k+1!==lines.length||
                    lines[k].replace(/\s+/g,"")!==`R[15]=0x${at.toString(16)}u;`)return null;
                k++;outgoing.add(at);
            }
            if((ordinaryCall&&outgoing.has(addr(ordinaryCall.continuation)))||k!==lines.length||(!ends&&picks.some(x=>x.kind.startsWith("restore-")))||
                (ends&&outgoing.size!==0)||[...outgoing].some(to=>to!==addr(innerTarget)&&(!pcMap.has(to)||to<=begin))||
                b.succs.some(e=>!e.thumb||(!outgoing.has(e.addr)&&(!innerLink||e.addr!==addr(innerLink)))))return null;
            const next=[...outgoing].map(pc=>pc|1).filter(to=>{
                if(requested&&b.key===requested[0]&&to===requested[1]){rejected=true;return false;}
                return true;
            });
            if(!ends&&!next.length)return null;
            frameBlocks.push(Object.freeze({key:b.key,ends,next:Object.freeze(next),innerLink,innerTarget}));
        }
        if(visited.size!==sites.size||(requested&&!rejected))return null;
        if(leafBlock)frameBlocks.push(Object.freeze({key:leaf.entry,ends:false,leafReturn:ordinaryCall.continuation,
                    next:Object.freeze([ordinaryCall.continuation])}));
        frameBlocks=Object.freeze(frameBlocks);
    }else if(!exact(r,proof.sites.map(x=>x.pc)))return null;
    return Object.freeze({entry:spec.entry,scheduler:spec.scheduler,caller:spec.caller,row:spec.row,
        rowSize:spec.rowSize,slot,link:(caller+4)|1,fifoDeadline:spec.fifoDeadline===true,frameBlocks,writerKey});
}
module.exports.scopedEmitterPlan=scopedEmitterPlan;
