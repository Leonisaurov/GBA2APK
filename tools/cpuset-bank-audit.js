"use strict";
const find=require("./halfword-candidates"),{translateARM,translateThumb}=require("./arm.js");
const ROM=0x08000000,IWRAM=0x03000000,VECTOR=0x03007ffc;
const signed=(n,b)=>(n<<(32-b))>>(32-b);

// Prove that every path in a small, in-bank control-flow graph stays in
// that graph forever. Do not infer this from padding, names, or a single
// backward branch. Calls, memory, indirect transfers and unknown opcodes
// are deliberately outside this proof.
function closedLocalLoop(rom,start,end,entry,thumb){
    const pending=[[entry,thumb]],seen=new Set();
    while(pending.length){
        const [pc,t]=pending.pop(),key=pc*2+Number(t),width=t?2:4;
        if(seen.has(key))continue;
        if(seen.size===64||pc<start||pc+width>end||(pc&(width-1)))return false;
        seen.add(key);
        if(t){
            const op=rom.readUInt16LE(pc);
            if((op&0xf800)===0xe000)pending.push([pc+4+2*signed(op&2047,11),t]);
            else if((op&0xf000)===0xd000&&((op>>>8)&15)<14)
                pending.push([pc+4+2*signed(op&255,8),t],[pc+2,t]);
            else if(op===0x4778)pending.push([(pc+4)&~3,false]);
            else if(op===0x46ff)pending.push([pc+4,true]); // MOV PC,PC keeps Thumb and the halfword phase
            else if(op<0x4000||op===0x46c0)pending.push([pc+2,t]);
            else return false;
        }else{
            const op=rom.readUInt32LE(pc),cond=op>>>28;
            // Exact ARM no-op or unpredicated BX of the +8 pipeline PC.
            // Neither changes registers (except PC) or the instruction set.
            if(op===0xe1a00000){pending.push([pc+4,false]);continue;}
            if(op===0xe12fff1f){pending.push([pc+8,false]);continue;}
            // B but not BL, in a valid ARMv4T condition.
            if(cond>=15||(op&0x0f000000)!==0x0a000000)return false;
            pending.push([pc+8+4*signed(op&0xffffff,24),t]);
            if(cond!==14)pending.push([pc+4,t]);
        }
    }
    return true;
}

// Bound a Thumb CpuSet producer without a title, hash or fixed source address.
function inspect(rom,p){
    const h=a=>rom.readUInt16LE(a),w=a=>rom.readUInt32LE(a);
    if(p<0xcc||p+4>rom.length)return null;
    const hi=h(p),lo=h(p+2);
    if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return null;
    // Three exact producer forms have the same R0' = R0 & ~1 relation.
    // Preserve their original flags and R1 writes; only prove the source
    // argument. R1/R2 are still established by their following literals.
    const clear0=h(p-10),clear1=h(p-8),clear2=h(p-6);
    if(!(clear0===0x2102&&clear1===0x4249&&clear2===0x4008|| // NEG mask
         clear0===0x2101&&clear1===0x4388&&clear2===0x46c0|| // BICS R0,R1
         clear0===0x0840&&clear1===0x0040&&clear2===0x46c0)) // LSRS/LSLS R0,#1
        return null;
    const wrapper=p+4+(signed(hi&2047,11)<<12)+2*(lo&2047);
    if(wrapper<0xc0||wrapper+4>rom.length||h(wrapper)!==0xdf0b||h(wrapper+2)!==0x4770)return null;
    const literal=(site,reg)=>{
        const op=h(site),at=((site+4)&~3)+(op&255)*4;
        return (op&0xff00)===(0x4800|(reg<<8))&&at>=p+4&&at+4<=rom.length?
            {at,value:w(at)}:null;
    };
    const a=literal(p-12,0),b=literal(p-4,1),c=literal(p-2,2);
    if(!a||!b||!c||!(a.value&1)||(c.value&0xfbf00000)!==0)return null;
    // CpuSet counts transfers, not bytes; keep the exact width in the
    // installed-bank receipt. Restrict both widths to aligned code banks.
    const source=a.value&~1,dest=b.value,control=c.value,bytes=(control&0xfffff)*(control&0x04000000?4:2),end=source-ROM+bytes;
    // Canonical RAM only. Do not accept a mirror or a copy crossing
    // either physical bank boundary (or the IWRAM BIOS vector).
    const ewram=dest>=0x02000000&&dest+bytes<=0x02040000;
    // Keep newly supported halfword installs clear of the upper IWRAM
    // area used by the stock BIOS stack and IRQ machinery.
    const iwram=dest>=IWRAM&&dest+bytes<=(control&0x04000000?VECTOR:0x03007e00);
    if(((source|dest)&3)||source<ROM+0xc0||!bytes||bytes>0x2000||end>rom.length||
        !(ewram||iwram))return null;
    const overlaps=(start,stop)=>source-ROM<stop&&end>start;
    if(overlaps(p-12,p+4)||overlaps(wrapper,wrapper+4)||[a,b,c].some(x=>overlaps(x.at,x.at+4)))return null;
    return {source,dest,bytes,control,call:ROM+p,link:ROM+p+5,wrapper:ROM+wrapper};
}

function classify(rom,bank,details=false){
    const thumbEntry=bank.thumbEntry!==false,closedLoops=new Map(),nonReturningCalls=[];
    const start=bank.source-ROM,end=start+bank.bytes,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const roots=bank.entryPoints||[bank.dest|Number(thumbEntry)],queue=[],seen=new Map(),code=new Set(),literal=new Set(),
        entries=new Set(),stateChanges=new Set(),findings=new Set(),links=new Map(),unresolved=new Set(),
        instructions=[],literals=new Set(),stackReturns=new Set(),incoming=new Map(),origins=new Map(),externalTargets=new Set(),guardedCalls=[],displacements=new Set(),
        incomingKeys=new Map(),framedReturns=new Map(),exceptionReturns=[];
    let originKey=null;
    function mayReturnAfterCall(pc,target,thumb){
        const key=target*2+Number(thumb);
        if(!closedLoops.has(key))closedLoops.set(key,closedLocalLoop(rom,start,end,target,thumb));
        if(!closedLoops.get(key))return true;
        nonReturningCalls.push({site:bank.dest+pc-start,target:bank.dest+target-start,isa:thumb?"Thumb":"ARM"});
        return false;
    }
    function edge(p,thumb,prev=null,entry=true,via="edge"){
        if(p<start||p+(thumb?2:4)>end||(p&(thumb?1:3))){
            findings.add("destino fuera del banco");return;
        }
        if(bank.clippedText){
            const {base,bytes,calls}=bank.clippedText,off=p-start;
            const veneer=calls.find(c=>thumb?off===c.veneer:off===c.veneer+4||off===c.veneer+8);
            if(!veneer&&!(thumb&&off>=base&&off<base+bytes)){
                unresolved.add((bank.dest+off)|Number(thumb));return;
            }
            if(veneer){
                const need=thumb?2*(start+veneer.site)+1:off===veneer.veneer+4?
                    2*(start+veneer.veneer)+1:2*(start+veneer.veneer+4);
                if(originKey!==need){findings.add("entrada alternativa a puente de texto");return;}
            }else if((h(p)&0xf800)===0xf000&&!calls.some(c=>c.site===off)){
                findings.add("llamada no tipada en prefijo de texto");return;
            }
        }
        if(bank.partialVblank){
            const {base,boundaries,ownerCall,setupCall,queueLoop,audio,auxAudio,sceneCall}=bank.partialVblank,local=p-start-base;
            const allowed=thumb?((local>=0&&local<(audio?0x12a:queueLoop?0x120:0xc2))||
                    (audio&&local>=0x154&&local<0x1ae)||(local>=0x1ae&&local<(audio?0x1d2:setupCall?0x1ce:0x1c8))||
                    local===ownerCall?.veneer||local===setupCall?.veneer)
                :setupCall&&[4,8].some(delta=>local===setupCall.veneer+delta);
            if(audio&&local===audio.veneer&&audio.sites.some(site=>originKey===2*(start+base+site)+1))return;
            if(auxAudio&&bank.dest+p-start+1===auxAudio.entry&&originKey===2*(start+base+0x18a)+1)return;
            if(!allowed||boundaries.includes(local)){
                unresolved.add((bank.dest+p-start)|Number(thumb));
                return;
            }
            if(local===ownerCall?.veneer&&originKey!==2*(start+base+ownerCall.site)+1&&
                !(sceneCall&&originKey===2*(start+base+sceneCall.site)+1)){
                findings.add("entrada alternativa al callback VBlank");return;
            }
            if(setupCall){
                const v=setupCall.veneer, need=local===v?2*(start+base+setupCall.site)+1:
                    local===v+4?2*(start+base+v)+1:local===v+8?2*(start+base+v+4):null;
                if(need!==null&&originKey!==need){findings.add("entrada alternativa a puente VBlank");return;}
            }
            // Reaching another instruction inside this bounded prefix is
            // fine, but no unknown branch/BL is copied into the frontier.
            if(thumb&&(h(p)&0xf800)===0xf000&&local!==ownerCall?.site&&local!==sceneCall?.site&&local!==setupCall?.site&&!audio?.sites.includes(local)&&!(auxAudio&&local===0x18a)){findings.add("llamada no tipada en prefijo VBlank");return;}
        }
        if(bank.auxAudio&&p-start===bank.auxAudio.veneer&&
            (!thumb||!bank.auxAudio.sites.some(site=>originKey===2*(start+site)+1))){
            findings.add("entrada alternativa a callback de audio");return;
        }
        if(entry)entries.add((bank.dest+p-start)|Number(thumb));
        queue.push({p,thumb,prev,via,originKey});
    }
    function pool(p){
        if(p<start||p+4>end||(p&3)){findings.add("literal fuera del banco");return;}
        literals.add(p-start);
        for(let i=0;i<4;i++){
            if(code.has(p+i))findings.add("código se solapa con literal");
            literal.add(p+i);
        }
    }
    function thumbLiteralTarget(p,rm,prev,keepThumb=false){
        if(rm>=13||prev!==p-2||((start^bank.dest)&3)!==0)return null;
        let producer=prev,source=rm,adjust=0;
        const copy=h(prev),lowCopy=rm<8&&(copy&0xffc7)===rm,
            adjusted=keepThumb&&rm<8&&(copy&0xf700)===(0x3000|(rm<<8))&&(copy&255)!==0;
        if(adjusted){
            // A Thumb MOV PC can consume an owned pointer adjusted in
            // place. Retain the flag-setting ADDS/SUBS and the live load;
            // a second entry into the arithmetic invalidates the proof.
            producer-=2;
            if(producer<start||origins.get(prev*2+1)?.size!==1||
                !origins.get(prev*2+1).has(producer))return null;
            adjust=(copy&0x0800)?-(copy&255):copy&255;
        }else if(rm>=8||lowCopy){
            // Thumb LSLS #0 copies all 32 bits into a low register while
            // updating the real NZ flags. Leave the instruction in Java.
            const dst=(copy&7)|(copy>>>4&8);
            source=(copy>>>3)&15;producer-=2;
            if(producer<start||(!lowCopy&&(copy&0xff00)!==0x4600)||dst!==rm||source>=8||
                origins.get(prev*2+1)?.size!==1||!origins.get(prev*2+1).has(producer))return null;
        }
        if((h(producer)&0xff00)!==(0x4800|(source<<8)))return null;
        const at=((producer+4)&~3)+4*(h(producer)&255);
        if(at<start||at+4>end)return null;
        const value=(w(at)+adjust)>>>0,thumb=keepThumb||!!(value&1),width=thumb?2:4,address=(value&~1)>>>0,
            target=start+address-bank.dest;
        if((address&(width-1))!==0)return null;
        if(target<start||target+width>end){
            // Only a direct, adjacent low-register LDR/BX may tail into
            // ROM. MOV PC stays Thumb and is deliberately not widened.
            const off=address-ROM;
            if(keepThumb||producer!==prev||rm>=8||
                off<0xc0||off+width>rom.length||off<end&&off+width>start||
                at<p+2&&at+4>producer)return null;
            const word=thumb?h(off):w(off);
            if(thumb?(word===0xffff||translateThumb(word,address,off+4<=rom.length?h(off+2):null)===null):
                (word>>>28===15||translateARM(word,address)===null))return null;
            return {value,thumb,producer,external:true};
        }
        if(target<at+4&&target+width>at||
            (producer!==prev&&(at<p+2&&at+4>producer||target<p+2&&target+width>producer)))return null;
        return {value,target,thumb,producer};
    }
    function thumbAdrWordTarget(p,rm,prev){
        if(rm>=8||prev!==p-2||p-4<start||((start^bank.dest)&3)!==0||
            origins.get(prev*2+1)?.size!==1||!origins.get(prev*2+1).has(p-4))return null;
        const load=h(prev),rn=(load>>>3)&7,adr=h(p-4);
        if((load&0xf807)!==(0x6800|rm)||rn===rm||
            (adr&0xff00)!==(0xa000|(rn<<8)))return null;
        // Thumb ADR establishes an aligned table base; the native LDR
        // uses one specific word, whose contents remain live.
        const base=(p&~3)+4*(adr&255),at=base+4*(load>>>6&31);
        if(base<start||at+4>end||at<p+2&&at+4>p-4)return null;
        const value=w(at),thumb=!!(value&1),width=thumb?2:4,
            address=(value&~1)>>>0,target=start+address-bank.dest;
        if((address&(width-1))||target<start||target+width>end||
            target<at+4&&target+width>at||target<p+2&&target+width>p-4)return null;
        return {value,target,thumb,at,producer:p-4};
    }
    function thumbAdrIndexTarget(p,rm,prev){
        if(rm>=8||prev!==p-2||p-6<start||((start^bank.dest)&3)!==0)return null;
        const load=h(prev),rn=(load>>>3)&7,ri=(load>>>6)&7;
        if((load&0xfe07)!==(0x5800|rm)||rn===rm||ri===rm||rn===ri)return null;
        const adrCode=0xa000|(rn<<8);
        // Track the adjacent, unconditional producers in their actual order.
        // ADR may precede or follow scaling; LSLS must read the exact MOVS
        // definition, and not clobber the unrelated table base.
        let producer=p-6,adrAt=-1,indexAt=-1,byteIndex=-1;
        const a=h(producer),b=h(producer+2),movCode=0x2000|(ri<<8);
        if((a&0xff00)===adrCode&&(b&0xff00)===movCode){adrAt=producer;indexAt=producer+2;}
        else if((b&0xff00)===adrCode&&(a&0xff00)===movCode){adrAt=producer+2;indexAt=producer;}
        if(adrAt>=0)byteIndex=h(indexAt)&255;
        else{
            producer-=2;
            if(producer<start)return null;
            let scaleAt=-1,source=-1,shift=0;
            for(let pos=producer;pos<prev;pos+=2){
                const op=h(pos);
                if((op&0xff00)===adrCode&&adrAt<0)adrAt=pos;
                else if((op&0xf800)===0x2000&&indexAt<0)indexAt=pos;
                else if((op&0xf807)===ri&&scaleAt<0){
                    scaleAt=pos;source=op>>>3&7;shift=op>>>6&31;
                }else return null;
            }
            if(adrAt<0||indexAt<0||scaleAt<0||indexAt>=scaleAt||source===rn||source===rm||
                ((h(indexAt)>>>8)&7)!==source||shift===0)return null;
            // Do not accept a wrapped index even if hardware would land on
            // an owned word. Prove the unwrapped byte extent.
            byteIndex=(h(indexAt)&255)*2**shift;
        }
        for(let node=producer+2;node<=prev;node+=2){
            const incoming=origins.get(node*2+1);
            if(incoming?.size!==1||!incoming.has(node-2))return null;
        }
        const base=((adrAt+4)&~3)+4*(h(adrAt)&255),at=base+byteIndex;
        if(base<start||at+4>end||(at&3)||at<p+2&&at+4>producer)return null;
        const value=w(at),thumb=!!(value&1),width=thumb?2:4,
            address=(value&~1)>>>0,target=start+address-bank.dest;
        if((address&(width-1))||target<start||target+width>end||
            target<at+4&&target+width>at||target<p+2&&target+width>producer)return null;
        return {value,target,thumb,at,producer};
    }
    function thumbPicLiteralTarget(p,rm,prev){
        if(rm>=8||prev!==p-2||p-4<start||((start^bank.dest)&3)!==0||
            h(prev)!==(0x4478|rm)||(h(p-4)&0xff00)!==(0x4800|(rm<<8))||
            origins.get(prev*2+1)?.size!==1||!origins.get(prev*2+1).has(p-4))return null;
        const at=(p&~3)+4*(h(p-4)&255);
        if(at<start||at+4>end||(at<p+2&&at+4>p-4))return null;
        // High-register ADD reads the live architectural Thumb PC+4,
        // including bit 1; only the preceding literal LDR aligns its base.
        const delta=w(at)|0;
        if(Math.abs(delta)>bank.bytes)return null;
        const value=(bank.dest+prev-start+4+delta)>>>0,thumb=!!(value&1),width=thumb?2:4,
            address=(value&~1)>>>0,target=start+address-bank.dest;
        if((address&(width-1))||target<start||target+width>end||
            target<at+4&&target+width>at||target<p+2&&target+width>p-4)return null;
        return {value,target,thumb,at,producer:p-4};
    }
    function thumbAdrTarget(p,rm,prev,keepThumb=false){
        if(rm>=13||(!keepThumb&&rm<8)||prev!==p-2||prev<start||
            ((start^bank.dest)&3)!==0)return null;
        const before=(node,from)=>origins.get(node*2+1)?.size===1&&origins.get(node*2+1).has(from);
        let adr=prev,src=rm,tag=0;
        if(rm>=8){
            const alias=h(prev);
            src=(alias>>>3)&15;adr-=2;
            if(adr<start||src>=8||alias!==(0x4680|(src<<3)|(rm&7))||!before(prev,adr))return null;
        }
        const op=h(adr),adjustment=op&3;
        if((op&0xfffc)===(0x3000|(src<<8))&&adjustment&&(keepThumb||(adjustment&1))){
            tag=adjustment;
            if(adr-2<start||!before(adr,adr-2))return null;
            adr-=2;
        }
        if((h(adr)&0xff00)!==(0xa000|(src<<8)))return null;
        const target=((adr+4)&~3)+4*(h(adr)&255)+(tag&2),thumb=keepThumb||!!tag,width=thumb?2:4;
        if(target<p+2||target+width>end)return null;
        return {adr,target,thumb,value:bank.dest+target-start+(tag&1)};
    }
    function thumbLocalLiteralDisplacement(p,rm,prev){
        if(rm>=13||prev!==p-2||((start^bank.dest)&3)!==0)return null;
        let producer=prev,source=rm;
        if(rm>=8){
            // A high-register ADD PC can consume a live literal through
            // the ordinary flag-neutral MOV of a low register. No link
            // may enter the MOV without having executed that exact load.
            const copy=h(prev);
            source=(copy>>>3)&15;producer-=2;
            if(source>=8||copy!==(0x4680|(source<<3)|(rm&7))||producer<start||
                origins.get(prev*2+1)?.size!==1||!origins.get(prev*2+1).has(producer))return null;
        }
        if((h(producer)&0xff00)!==(0x4800|(source<<8)))return null;
        const at=((producer+4)&~3)+4*(h(producer)&255);
        if(at<start||at+4>end||at<p+2&&at+4>producer)return null;
        const value=w(at),pc=bank.dest+p-start+4,
            address=((pc+value)&~1)>>>0,target=start+address-bank.dest;
        if(target<start||target+2>end||target<at+4&&target+2>at||
            target<p+2&&target+2>producer)return null;
        return {value,target,at,producer};
    }
    function armLocalLiteralTarget(p,rm,producer,resolve=value=>value){
        if(rm>=13||((producer&0xff7ff000)>>>0)!==((0xe51f0000|(rm<<12))>>>0))return null;
        const at=p+4+((producer&0x800000)?1:-1)*(producer&4095);
        return armLocalWordTarget(at,resolve);
    }
    function armLocalWordTarget(at,resolve=value=>value){
        if(at<start||at+4>end||(at&3))return null;
        const value=resolve(w(at));
        if(value===null)return null;
        const thumb=!!(value&1),width=thumb?2:4,addr=(value&~1)>>>0,
            target=start+addr-bank.dest;
        if((addr&(width-1))||target<start||target+width>end||target<at+4&&target+width>at)return null;
        return {at,target,value,thumb};
    }
    function thumbLeafReturn(p,rm,prev){
        if(!bank.entryPoints||rm>=8||prev!==p-2||p-4<start||h(p-2)!==(0xbc00|(1<<rm)))return false;
        const restore=h(p-4),mask=restore&255;
        if((restore&0xff00)!==0xbc00||!mask||(mask&(1<<rm)))return false;
        const candidates=roots.filter(r=>r&1).map(r=>start+(r&~1)-bank.dest).filter(q=>q<=p-4&&p-q<=128);
        if(!candidates.length)return false;
        const begin=Math.max(...candidates);
        if(h(begin)!==(0xb500|mask))return false;
        let linkWord=0;
        for(let bits=mask;bits;bits&=bits-1)linkWord++;
        for(let q=begin+2;q<p-4;q+=2){
            const op=h(q);
            // With this flat frame SP never changes before the restore.
            // PUSH places LR after its low registers; STR SP-relative to
            // that word invalidates the return proof, like the CFG path.
            if((op&0xf800)===0x9000&&(op&255)===linkWord)return false;
            if((op&0xf600)===0xb400||(op&0xff00)===0xb000||(op&0xf800)>=0xf000||
                (op&0xfc00)===0x4400||(op&0xff00)===0xdf00) return false;
            const cond=(op&0xf000)===0xd000&&((op>>>8)&15)<14,branch=(op&0xf800)===0xe000;
            if(cond||branch){
                const t=q+4+2*signed(op&(cond?255:2047),cond?8:11);
                if(t<begin+2||t>p-4)return false;
            }
        }
        // The flat proof has the same entry precondition as a deeper
        // frame. Validate it after all CFG predecessors are collected:
        // a separately discovered root or branch can bypass PUSH.
        const frame=new Set();
        for(let q=begin+2;q<=p;q+=2)frame.add(2*q+1);
        framedReturns.set(2*p+1,{entry:2*begin+1,frame});
        return true;
    }
    // Follow the saved-link frame through ordinary Thumb-1 control flow,
    // not just an adjacent POP. Linker/compiler prologues may save high
    // registers in a second PUSH and restore them in different registers.
    function thumbFramedReturn(p,rm,prev){
        if(!bank.entryPoints||rm>=8||prev!==p-2||p-4<start||h(p-2)!==(0xbc00|(1<<rm)))return false;
        const candidates=roots.filter(r=>r&1).map(r=>start+(r&~1)-bank.dest)
            .filter(q=>q<p-4&&p-q<=0x1800&&(h(q)&0xff00)===0xb500);
        for(const root of candidates){
            const popcount=v=>{let n=0;for(;v;v&=v-1)n++;return n;};
            const seen=new Map(),work=[[root+2,4*(1+popcount(h(root)&255))]];
            let reached=false,invalid=false;
            for(let i=0;i<work.length&&!invalid&&i<1024;i++){
                const [at,depth]=work[i];
                if(bank.clippedText?.frameBounds){
                    const {base,bytes}=bank.clippedText;
                    // The same edge is deliberately unsupported by edge().
                    // It cannot serve as evidence for a balanced return.
                    if(at<start+base||at>=start+base+bytes)continue;
                }
                if(at===p-2){if(depth!==4)invalid=true;else reached=true;continue;}
                if(at===p||at<root+2||at+2>end||(at&1)||depth<4||depth>0x2000){invalid=true;break;}
                if(seen.has(at)){if(seen.get(at)!==depth)invalid=true;continue;}
                seen.set(at,depth);
                const op=h(at),form=op&0xf800,put=(q,d=depth)=>work.push([q,d]);
                if(op===0xb400||op===0xbc00){invalid=true;break;} // special PC transfer, not a stack no-op
                if((op&0xfe00)===0xb400){put(at+2,depth+4*popcount(op&511));continue;}
                if((op&0xff00)===0xbc00){
                    const d=depth-4*popcount(op&255);
                    // Another balanced POP; BX exit does not flow into
                    // the selected return site.
                    if(d===0&&at+4<=end&&[1,2,4,8,16,32,64,128].some(mask=>
                        (op&255)===mask&&h(at+2)===(0x4700|((31-Math.clz32(mask))<<3))))continue;
                    put(at+2,d);continue;
                }
                if((op&0xff00)===0xbd00)continue;
                if((op&0xff00)===0xb000){put(at+2,depth+((op&128)?4:-4)*(op&127));continue;}
                if(form===0x9000&&(op&255)*4===depth-4){invalid=true;break;}
                if((op&0xfc00)===0x4400){
                    const kind=(op>>>8)&3,rd=(op&7)|(op>>>4&8);
                    if(kind===3||(rd===15&&kind!==1))continue;
                    if(rd===13&&kind!==1){invalid=true;break;}
                }
                if(form===0xe000){put(at+4+2*signed(op&2047,11));continue;}
                if((op&0xf000)===0xd000&&(op&0x0f00)<0x0e00){put(at+4+2*signed(op&255,8));put(at+2);continue;}
                if(form===0xf000){
                    if(at+4>end||(h(at+2)&0xf800)!==0xf800){invalid=true;break;}
                    put(at+4);continue;
                }
                if(form===0xf800||translateThumb(op,ROM+at,null)===null){invalid=true;break;}
                put(at+2);
            }
            if(reached&&!invalid&&work.length<=1024){
                const frame=new Set([...seen.keys(),p-2,p].map(q=>2*q+1));
                framedReturns.set(2*p+1,{entry:2*root+1,frame});
                return true;
            }
        }
        return false;
    }
    function registeredCall(p){
        // This consumer selects a callback from an IRQ mask table. A matched
        // registration for another table is not a proof for this dispatcher.
        if(!bank.irqRegistrations?.length||p-0x84<start||p+8>end)return null;
        const entry=p-0x84;
        if(!roots.includes(bank.dest+entry-start))return null;
        const load=w(entry+0x28),literal=entry+0x30+((load&0x800000)?1:-1)*(load&4095);
        if(((load&0xff7ff000)>>>0)!==0xe51f2000||literal<start||literal+4>end||(literal&3))return null;
        const table=w(literal);
        const selector=[0xe5920004,0xe3500000,0x0a000003,0xe0100001,0x1a000005,0xe2822008,0xeafffff8];
        const call=[0xe5922000,0xe3520000,0x0afffff8,0xe10f1000,0xe3c110df,0xe381101f,
            0xe129f001,0xe1c300b2,0xe52de004,0xe28fe000,0xe12fff12,0xe49de004];
        if(!selector.every((v,i)=>w(entry+0x30+4*i)===v)||!call.every((v,i)=>w(entry+0x5c+4*i)===v))return null;
        // Every instruction after selecting a non-null target is straight
        // line, apart from the guarded exit on null.
        for(let at=entry+0x60;at<=p;at+=4){
            const from=origins.get(at*2);
            if(!from||from.size!==1||!from.has(at-4))return null;
        }
        const targets=[...new Set(bank.irqRegistrations.filter(r=>r.table===table).map(r=>r.target))]
            .sort((a,b)=>a-b);
        return targets.length&&targets.length<=32?targets:null;
    }
    for(const address of roots)edge(start+(address&~1)-bank.dest,!!(address&1),null,true,"root");
    for(let cursor=0;cursor<queue.length;cursor++){
        const {p,thumb,prev,via,originKey:from}=queue[cursor],key=p*2+Number(thumb);
        originKey=key;
        if(!incomingKeys.has(key))incomingKeys.set(key,new Set());
        incomingKeys.get(key).add(from);
        if(!origins.has(key))origins.set(key,new Set());
        origins.get(key).add(prev);
        if(details){
            if(!incoming.has(key))incoming.set(key,new Set());
            incoming.get(key).add(via);
        }
        if(seen.has(key)){
            if(links.has(key)&&links.get(key)!==prev)findings.add("transferencia alcanzable sin definición contigua");
            continue;
        }
        seen.set(key,true);
        const instr=thumb?h(p):w(p);
        const pair=thumb&&(instr&0xf800)===0xf000&&p+4<=end&&(h(p+2)&0xf800)===0xf800;
        const width=thumb&&!pair?2:4;
        const translated=thumb?translateThumb(instr,ROM+p,pair?h(p+2):null):translateARM(instr,ROM+p);
        if(translated===null||p+width>end){findings.add("opcode no traducido");continue;}
        instructions.push({offset:p-start,thumb,width});
        for(let j=0;j<width;j++){
            if(code.has(p+j)||literal.has(p+j))findings.add("intervalos de código incompatibles");
            code.add(p+j);
        }
        let next=true;
        if(thumb){
            if(pair){
                const target=p+4+(signed(instr&2047,11)<<12)+2*(h(p+2)&2047);
                edge(target,true);
                if(mayReturnAfterCall(p,target,true))edge(p+4,true);
                next=false;
            }else if((instr&0xf800)===0xe000){
                edge(p+4+2*signed(instr&2047,11),true);next=false;
            }else if((instr&0xf000)===0xd000&&((instr>>8)&15)<14){
                edge(p+4+2*signed(instr&255,8),true);
            }else if((instr&0xff87)===0x4700){
                const rm=(instr>>>3)&15,pic=thumbPicLiteralTarget(p,rm,prev),
                    table=thumbAdrIndexTarget(p,rm,prev)||thumbAdrWordTarget(p,rm,prev),
                    localLiteral=table||pic||thumbLiteralTarget(p,rm,prev),
                    highAdr=thumbAdrTarget(p,rm,prev);
                if(rm===15){
                    edge((p+4)&~3,false);stateChanges.add(bank.dest+p-start);
                }else if(rm<13&&prev===p-2&&h(prev)===(0x4678|(rm&7)|((rm&8)<<4))){
                    // MOV Rm,PC reads the producer's architectural Thumb PC.
                    // BX below uses that even pointer and enters ARM. Keep
                    // both live operations and refuse a later bypass of MOV.
                    const live=bank.dest+prev-start+4,target=start+(live&~3)-bank.dest;
                    if(target<p+2){
                        findings.add("control Thumb apunta a su propio puente");
                    }else{
                        links.set(key,prev);edge(target,false);stateChanges.add(bank.dest+p-start);
                        guardedCalls.push({offset:p-start,reg:rm,target:live});
                    }
                }else if(rm<8&&prev===p-2&&(h(prev)&0xff00)===(0xa000|(rm<<8))){
                    const t=((prev+4)&~3)+4*(h(prev)&255);
                    links.set(key,prev);edge(t,false);stateChanges.add(bank.dest+p-start);
                }else if(rm<8&&prev===p-2&&p-4>=start&&
                    ((start^bank.dest)&3)===0&&
                    (h(p-4)&0xff00)===(0xa000|(rm<<8))&&
                    (h(prev)===(0x3001|(rm<<8)) || h(prev)===(0x3003|(rm<<8)))&&
                    origins.get(prev*2+1)?.size===1&&origins.get(prev*2+1).has(p-4)){
                    // ADR uses the live (relocated) word phase. ADD tags
                    // the pointer for Thumb, and optionally selects +2.
                    // The guest still executes both producers and BX.
                    const t=(p&~3)+4*(h(p-4)&255)+(h(prev)&2);
                    links.set(prev*2+1,p-4);links.set(key,prev);edge(t,true);
                }else if(highAdr){
                    // The relocated ADR and its optional tag update stay
                    // live. BX uses the real alias value and selects ISA.
                    for(let node=highAdr.adr+2;node<=prev;node+=2)links.set(node*2+1,node-2);
                    links.set(key,prev);
                    edge(highAdr.target,highAdr.thumb);
                    if(!highAdr.thumb)stateChanges.add(bank.dest+p-start);
                    guardedCalls.push({offset:p-start,reg:rm,target:highAdr.value});
                }else if(localLiteral){
                    // A variable RAM literal is not a runtime guarantee:
                    // keep the guest load and guard the live BX register.
                    for(let node=localLiteral.producer+2;node<=prev;node+=2)links.set(node*2+1,node-2);
                    if(pic)displacements.add(pic.at-start);
                    if(table)pool(table.at);
                    links.set(key,prev);
                    if(localLiteral.external)externalTargets.add(localLiteral.value);
                    else edge(localLiteral.target,localLiteral.thumb);
                    if(!localLiteral.thumb)stateChanges.add(bank.dest+p-start);
                    guardedCalls.push({offset:p-start,reg:rm,target:localLiteral.value});
                }else if(rm===3&&bank.partialVblank?.ownerCall&&
                    p-start===bank.partialVblank.base+bank.partialVblank.ownerCall.veneer&&
                    (from===2*(start+bank.partialVblank.base+bank.partialVblank.ownerCall.site)+1||
                    bank.partialVblank.sceneCall&&from===2*(start+bank.partialVblank.base+bank.partialVblank.sceneCall.site)+1)){
                    // Keep the guest BL/BX and its actual Thumb LR. Only the
                    // published owner's exact callback can use this veneer.
                    const {target}=bank.partialVblank.ownerCall;
                    externalTargets.add(target);
                    const {base,ownerCall,sceneCall}=bank.partialVblank;
                    if(sceneCall){
                        for(const destination of sceneCall.targets)externalTargets.add(destination);
                        const link=site=>(bank.dest+base+site+4)|1;
                        guardedCalls.push({offset:p-start,reg:3,origins:[
                            {link:link(ownerCall.site),targets:[target]},
                            {link:link(sceneCall.site),targets:sceneCall.targets}]});
                    }else guardedCalls.push({offset:p-start,reg:3,target});
                }else if(rm===0&&bank.partialVblank?.audio&&prev===p-2&&
                    p-start===bank.partialVblank.base+bank.partialVblank.audio.returnBx&&h(prev)===0xbc01){
                    // The validated Thumb epilogue uses real POP/BX;
                    // never substitute the linked PC or synthesize a return.
                    links.set(key,prev);
                }else if(rm===3&&bank.auxAudio&&p-start===bank.auxAudio.veneer){
                    const {target}=bank.auxAudio;
                    externalTargets.add(target);guardedCalls.push({offset:p-start,reg:3,target});
                }else if(rm<13&&prev===p-2&&h(prev)===(0x4670|(rm&7)|((rm&8)<<4))){
                    // MOV Rm,LR; BX Rm is the same live return as BX LR,
                    // but only when no other incoming edge skips MOV.
                    links.set(key,prev);
                }else if(thumbLeafReturn(p,rm,prev)||thumbFramedReturn(p,rm,prev)){
                    links.set(key,prev);
                }else if(rm!==14){
                    const target=(bank.dest+p-start)|1;
                    findings.add("BX indirecto sin destino probado");unresolved.add(target);
                    // A scoped epilogue is dispatched by the translated BX,
                    // never by speculative extra entries from the copied bytes.
                    if(rm<8&&prev===p-2&&h(prev)===(0xbc00|(1<<rm))&&p-10>=start&&
                        [0x4680,0x4689,0x4692,0x469b].every((x,i)=>h(p-10+2*i)===x)){
                        stackReturns.add(target);links.set(key,prev);
                    }
                }
                next=false;
            }else if((instr&0xffc7)===0x4487&&prev===p-2&&
                (h(prev)&0xff00)===(0x2000|((instr>>>3)&7)<<8)){
                // An adjacent MOVS fixes ADD PC's displacement. Keep the
                // producer, NZ flags and ADD itself; only add its exact
                // Thumb entry. Another incoming edge invalidates this.
                links.set(key,prev);
                edge(p+4+(h(prev)&0xfe),true);next=false;
            }else if((instr&0xffc7)===0x4487&&prev===p-2&&p-4>=start&&
                (h(prev)&0xf807)===((instr>>>3)&7)&&((h(prev)>>>6)&31)<8&&
                (h(p-4)&0xff00)===(0x2000|((h(prev)>>>3)&7)<<8)&&
                origins.get(prev*2+1)?.size===1&&origins.get(prev*2+1).has(p-4)){
                // MOVS; LSLS immediate; ADD PC. Require both predecessors:
                // discovering an additional entry later must reject the bank.
                // ADD reads the translated instruction's live PC+4; no ROM
                // data or flags are substituted for the real instructions.
                const delta=(h(p-4)&255)<<((h(prev)>>>6)&31);
                links.set(prev*2+1,p-4);links.set(key,prev);
                edge(p+4+(delta&~1),true);next=false;
            }else if((instr&0xffc7)===0x4487&&prev===p-2&&p-4>=start&&
                (h(prev)&0xffc7)===(0x4240|((instr>>>3)&7))&&
                (h(p-4)&0xff00)===(0x2000|((h(prev)>>>3)&7)<<8)&&
                origins.get(prev*2+1)?.size===1&&origins.get(prev*2+1).has(p-4)){
                // MOVS; NEGS; ADD PC: ARMv4T uses PC+4 and clears only
                // bit 0 of the sum. Keep both flag-setting instructions.
                const delta=-(h(p-4)&255),target=p+4+(delta&~1),rm=(instr>>>3)&7;
                if(target>=start&&target+2<=end&&(target+2<=p-4||target>=p+2)){
                    links.set(prev*2+1,p-4);links.set(key,prev);edge(target,true);
                    guardedCalls.push({offset:p-start,reg:rm,targets:[delta>>>0]});
                }else{
                    findings.add("desplazamiento Thumb copiado fuera de límite");
                    unresolved.add(bank.dest+p-start+1);
                }
                next=false;
            }else if((instr&0xffc7)===0x4487&&prev===p-2&&p-4>=start&&
                (h(prev)&0xf700)===(0x3000|((instr>>>3)&7)<<8)&&
                (h(p-4)&0xff00)===(0x2000|((instr>>>3)&7)<<8)&&
                origins.get(prev*2+1)?.size===1&&origins.get(prev*2+1).has(p-4)){
                // MOVS immediate; ADDS/SUBS immediate; ADD PC. Preserve
                // both live flag-setting operations and admit only the exact
                // computed displacement at the Thumb PC+4 consumer.
                const a=h(p-4)&255,b=h(prev)&255;
                const delta=a+((h(prev)&0x0800)?-b:b),target=p+4+(delta&~1),rm=(instr>>>3)&7;
                if(target>=start&&target+2<=end&&(target+2<=p-4||target>=p+2)){
                    links.set(prev*2+1,p-4);links.set(key,prev);edge(target,true);
                    guardedCalls.push({offset:p-start,reg:rm,targets:[delta>>>0]});
                }else{
                    findings.add("desplazamiento Thumb copiado fuera de límite");
                    unresolved.add(bank.dest+p-start+1);
                }
                next=false;
            }else if((instr&0xff87)===0x4487){
                const rm=(instr>>>3)&15,local=thumbLocalLiteralDisplacement(p,rm,prev);
                if(local){
                    // The RAM load stays live; only the two displacements
                    // that produce the same Thumb halfword are admissible.
                    const delta=(local.value&~1)>>>0;
                    displacements.add(local.at-start);
                    if(local.producer!==prev)links.set(prev*2+1,local.producer);
                    links.set(key,prev);edge(local.target,true);
                    guardedCalls.push({offset:p-start,reg:rm,targets:[delta,(delta|1)>>>0]});
                }else findings.add("control Thumb indirecto");
                next=false;
            }else if((instr&0xff87)===0x4687&&instr!==0x46ff){
                const rm=(instr>>>3)&15,local=thumbLiteralTarget(p,rm,prev,true),
                    adr=thumbAdrTarget(p,rm,prev,true);
                if(adr){
                    // A relocated ADR forms an absolute Thumb byte address.
                    // MOV PC ignores bit 0 without exchanging instruction
                    // sets, unlike BX; preserve the MOV and any adjustment.
                    for(let node=adr.adr+2;node<=prev;node+=2)links.set(node*2+1,node-2);
                    links.set(key,prev);edge(adr.target,true);
                    const addr=adr.value&~1;
                    guardedCalls.push({offset:p-start,reg:rm,targets:[addr,(addr|1)>>>0]});
                }else if(local){
                    // Unlike BX, MOV PC ignores bit 0 and never switches ISA.
                    // Keep the live RAM load and permit only the same address.
                    const addr=local.value&~1;
                    if(local.producer!==prev)links.set(prev*2+1,local.producer);
                    links.set(key,prev);edge(local.target,true);
                    guardedCalls.push({offset:p-start,reg:rm,targets:[addr,addr|1]});
                }else findings.add("control Thumb indirecto");
                next=false;
            }else if(instr===0x46ff){
                // MOV PC,PC reads architectural Thumb PC (+4). Unlike
                // BX PC, it keeps Thumb state and bit 1 of the fetch.
                edge(p+4,true);next=false;
            }else if((instr&0xff00)===0xbd00)next=false;
            else if((instr&0xf800)===0x4800)pool(((p+4)&~3)+4*(instr&255));
            else if((instr&0xff87)===0x4687||
                    (instr&0xf8ff)===0xc800||instr===0xbc00||(instr&0xf800)===0xf800){
                findings.add("control Thumb indirecto");
                if((instr&0xf8ff)===0xc800)unresolved.add((bank.dest+p-start)|1);
                next=false;
            }
        }else{
            const cond=instr>>>28;
            if(cond===15){
                // ARMv4T NV never executes. It cannot name a copied
                // bank entry, a live literal, or an indirect frontier.
            }else if((instr&0x0e000000)===0x0a000000){
                const target=p+8+4*signed(instr&0xffffff,24);
                edge(target,false,null,true,(instr&0x01000000)?"call":"branch");
                if((instr&0x01000000)&&mayReturnAfterCall(p,target,false))edge(p+4,false);
                next=cond!==14;
            }else if((instr&0x0ffffff0)===0x012fff10){
                const rm=instr&15,adr=prev===p-4?w(prev):0,kind=(adr&0xfff00000)>>>0;
                // Prove a canonical local bank transfer before trying the
                // external veneer cases, independently of ARM predication.
                const aliasSource=adr&15;
                const literalAlias=rm<13&&aliasSource<13&&aliasSource!==rm&&p-8>=start&&
                    adr===((0xe1a00000|(rm<<12)|aliasSource)>>>0)&&
                    origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8);
                // Linker stubs may retag or adjust a loaded pointer with
                // an S-clear immediate ADD/SUB before exchanging modes.
                // Both live operations remain; only the result may feed BX.
                const adjustSource=adr>>>16&15,adjustOp=(adr&0xfff00000)>>>0,
                    byte=adr&255,rotate=(adr>>>8&15)*2,
                    amount=((byte>>>rotate)|(byte<<((32-rotate)&31)))>>>0,
                    arithmetic=(adjustOp===0xe2800000||adjustOp===0xe2400000)&&
                        rm<13&&adjustSource<13&&(adr>>>12&15)===rm&&p-8>=start&&
                        amount>0&&amount<=bank.bytes&&
                        origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8);
                // Ordinary interworking stubs may explicitly set or
                // clear only the ISA tag in a live pointer before BX.
                const setTag=adjustOp===0xe3800000,clearTag=adjustOp===0xe3c00000,
                    tagAdjust=(setTag||clearTag)&&amount===1&&rm<13&&adjustSource<13&&
                        (adr>>>12&15)===rm&&p-8>=start&&origins.get(prev*2)?.size===1&&
                        origins.get(prev*2).has(p-8);
                const adjust=(adjustOp===0xe2800000?1:-1)*amount,
                    relativeSource=adr&15,op=(adr&0xfffffff0)>>>0,
                    relAdd=op===((0xe08f0000|(rm<<12))>>>0),
                    relSub=op===((0xe04f0000|(rm<<12))>>>0),
                    relative=rm<13&&relativeSource<13&&p-8>=start&&(relAdd||relSub)&&
                        origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8);
                // Position-independent veneers use a signed table delta
                // and the actual relocated ARM architectural PC (+8).
                const adjusted=arithmetic?armLocalLiteralTarget(p-4,adjustSource,w(p-8),
                    value=>(value+adjust)>>>0):tagAdjust?armLocalLiteralTarget(p-4,adjustSource,w(p-8),
                        value=>(setTag?value|1:value&~1)>>>0):relative?armLocalLiteralTarget(p-4,relativeSource,w(p-8),value=>{
                        const delta=value|0;
                        return Math.abs(delta)<=bank.bytes?
                            (bank.dest+prev-start+8+(relAdd?delta:-delta))>>>0:null;
                    }):null;
                const adjustedLocal=adjusted&&(adjusted.at+4<=p-8||adjusted.at>=p+4)&&
                    (adjusted.target+(adjusted.thumb?2:4)<=p-8||adjusted.target>=p+4);
                // An ordinary LDR can select a word of an ADR-backed
                // local table. Its address and tag must not be mistaken for
                // an immediate displacement or a direct literal LDR.
                const rn=(adr>>>16)&15;
                let table=null;
                if(rm<13&&rn<13&&rn!==rm&&prev===p-4&&p-8>=start&&
                    ((adr&0xff7ff000)>>>0)===((0xe5100000|(rn<<16)|(rm<<12))>>>0)&&
                    origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8)){
                    const def=w(p-8),op=(def&0xfffff000)>>>0,
                        add=op===((0xe28f0000|(rn<<12))>>>0),sub=op===((0xe24f0000|(rn<<12))>>>0);
                    if(add||sub){
                        const n=(def>>>8&15)*2,b=def&255,imm=((b>>>n)|(b<<((32-n)&31)))>>>0,
                            base=p+(add?imm:-imm),at=base+((adr&0x00800000)?1:-1)*(adr&4095);
                        const word=base>=start&&base<end&&!(base&3)&&(at+4<=p-8||at>=p+4)
                            ?armLocalWordTarget(at):null;
                        if(word&&(word.target+(word.thumb?2:4)<=p-8||word.target>=p+4))table=word;
                    }
                }
                const localLiteral=table||(adjustedLocal?adjusted:literalAlias?armLocalLiteralTarget(p-4,aliasSource,w(p-8))
                    :armLocalLiteralTarget(p,rm,adr));
                if(rm===15){
                    edge(p+8,false,null,true,"branch");
                }else if((cond===14||rm<13)&&((adr>>>16)&15)===15&&((adr>>>12)&15)===rm&&
                   (kind===0xe2800000||kind===0xe2400000)){
                    // ADR is unconditional even if BX is predicated.
                    // Keep the ARM fall-through and the predecessor proof.
                    const byte=adr&255,rotate=((adr>>>8)&15)*2,
                        delta=((byte>>>rotate)|(byte<<(32-rotate)))>>>0,
                        target=prev+8+(kind===0xe2800000?delta:-delta),intoThumb=(target&1)!==0;
                    links.set(key,prev);edge(target&~1,intoThumb);
                    if(intoThumb)stateChanges.add(bank.dest+p-start);
                }else if(localLiteral){
                    // The slot is mutable. Validate the live register only
                    // on the predicate's taken path, before changing PC/T.
                    if(literalAlias||adjustedLocal||table)links.set(prev*2,p-8);
                    if(relative&&adjustedLocal)displacements.add(localLiteral.at-start);
                    links.set(key,prev);pool(localLiteral.at);
                    edge(localLiteral.target,localLiteral.thumb);
                    guardedCalls.push({offset:p-start,reg:rm,target:localLiteral.value,
                        ...(cond===14?{}:{condition:cond})});
                    if(localLiteral.thumb)stateChanges.add(bank.dest+p-start);
                }else if(cond===14&&bank.entryPoints&&rm<13&&adr===0xe1a0e00f&&p-12>=start&&
                    ((w(p-8)&0xffff0000)>>>0)===0xe92d0000&&(w(p-8)&(1<<14))&&
                    ((w(p-12)&0xff7ff000)>>>0)===((0xe51f0000|(rm<<12))>>>0)&&
                    origins.has((p-8)*2)&&origins.get((p-8)*2).size===1&&origins.get((p-8)*2).has(p-12)&&
                    origins.has((p-4)*2)&&origins.get((p-4)*2).size===1&&origins.get((p-4)*2).has(p-8)){
                    const load=w(p-12),at=p-4+((load&0x800000)?1:-1)*(load&4095);
                    const target=at>=start&&at+4<=end&&!(at&3)?w(at):0;
                    if(target<ROM+0xc0||target-ROM+4>rom.length||(target&1)===0&&(target&3)){
                        findings.add("llamada ARM externa inválida");unresolved.add(bank.dest+p-start);
                    }else{
                        for(const [address,prior] of [[p-8,p-12],[p-4,p-8],[p,p-4]])links.set(address*2,prior);
                        pool(at);externalTargets.add(target);edge(p+4,false,null,true,"call-return");
                    }
                }else if(cond===14&&bank.entryPoints&&rm<13&&adr===0xe28fe000&&p-12>=start&&p+8<=end&&
                    w(p-8)===0xe52de004&&w(p+4)===0xe49de004&&
                    ((w(p-12)&0xff7ff000)>>>0)===((0xe51f0000|(rm<<12))>>>0)&&
                    origins.get((p-8)*2)?.size===1&&origins.get((p-8)*2).has(p-12)&&
                    origins.get((p-4)*2)?.size===1&&origins.get((p-4)*2).has(p-8)){
                    // Save LR with STR, form the link with ADD rather than
                    // MOV, then reload LR after the called routine returns.
                    const load=w(p-12),at=p-4+((load&0x800000)?1:-1)*(load&4095);
                    const target=at>=start&&at+4<=end&&!(at&3)?w(at):0,addr=(target&~1)>>>0;
                    if(addr<ROM+0xc0||addr-ROM+((target&1)?2:4)>rom.length||!(target&1)&&(addr&3)||
                        addr>=bank.source&&addr<bank.source+bank.bytes){
                        findings.add("llamada ARM externa inválida");unresolved.add(bank.dest+p-start);
                    }else{
                        for(const [address,prior] of [[p-8,p-12],[p-4,p-8],[p,p-4]])links.set(address*2,prior);
                        pool(at);externalTargets.add(target);guardedCalls.push({offset:p-start,reg:rm,target});
                        edge(p+4,false,null,true,"call-return");
                    }
                }else if(cond===14&&bank.entryPoints&&rm<13&&
                    ((adr&0xff7ff000)>>>0)===((0xe51f0000|(rm<<12))>>>0)){
                    // A copied linker veneer can tail-branch back to ROM.
                    // The preceding unconditional word load must dominate
                    // BX; a direct entry at BX invalidates that proof.
                    const at=p+4+((adr&0x800000)?1:-1)*(adr&4095);
                    const target=at>=start&&at+4<=end&&!(at&3)?w(at):0,addr=(target&~1)>>>0;
                    if(addr<ROM+0xc0||addr-ROM+((target&1)?2:4)>rom.length||
                        (!(target&1)&&(addr&3))||addr>=bank.source&&addr<bank.source+bank.bytes){
                        findings.add("salto ARM externo inválido");unresolved.add(bank.dest+p-start);
                    }else{
                        links.set(key,prev);pool(at);externalTargets.add(target);
                        guardedCalls.push({offset:p-start,reg:rm,target});
                        if(target&1)stateChanges.add(bank.dest+p-start);
                    }
                }else if(bank.irqEntry===bank.dest+p-start-88&&roots.includes(bank.irqEntry)&&
                    instr===0xe12fff13&&adr===0xe1a0e00f&&origins.get(key)?.size===1){
                    // Exact CRT-owned IRQ dispatcher. Preserve the live
                    // callback and ordinary AOT dispatch (unknown PC fails).
                    // Only the statically established return PC is added.
                    links.set(key,prev);unresolved.add(bank.dest+p-start);
                    edge(p+4,false,null,true,"irq-callback-return");
                }else if(rm!==14){
                    const targets=(instr===0xe12fff12&&prev===p-4)?registeredCall(p):null;
                    if(targets){
                        for(let at=p-0x24;at<=p;at+=4)links.set(at*2,at-4);
                        for(const target of targets)externalTargets.add(target);
                        guardedCalls.push({offset:p-start,reg:2,targets});
                        edge(p+4,false,null,true,"registered-call-return");
                    }else{
                        findings.add("BX indirecto sin destino probado");unresolved.add(bank.dest+p-start);
                    }
                }
                next=cond!==14;
            }else if((instr&0x0f7f0000)===0x051f0000){
                const at=p+8+((instr&0x800000)?1:-1)*(instr&4095);
                pool(at);
                if((instr>>>12&15)===15){
                    const target=at>=start&&at+4<=end&&!(at&3)?w(at):0;
                    // Unlike BX, loading PC on ARM7TDMI does not switch ISA.
                    // Prove a canonical aligned local target and leave the
                    // actual RAM word and condition to the native transfer.
                    const local=start+target-bank.dest;
                    if(!(target&3)&&local>=start&&local+4<=end&&local!==at){
                        edge(local,false);
                        guardedCalls.push({offset:p-start,literalOffset:at-start,target,
                            ...(cond===14?{}:{condition:cond})});
                    }else if(cond<14&&target>=ROM+0xc0&&!(target&3)&&target-ROM+4<=rom.length&&
                        !(target>=bank.source&&target<bank.source+bank.bytes)&&
                        w(target-ROM)>>>28!==15&&translateARM(w(target-ROM),target)!==null){
                        // Predicated direct ARM LDR PC always stays ARM.
                        // Keep both the rooted fall-through and guarded
                        // taken edge. The exact live RAM word is authoritative.
                        externalTargets.add(target);
                        guardedCalls.push({offset:p-start,literalOffset:at-start,target,condition:cond,directRomPc:true});
                    }else if(cond===14&&bank.entryPoints&&target>=ROM+0xc0&&!(target&3)&&target-ROM+4<=rom.length&&
                        !(target>=bank.source&&target<bank.source+bank.bytes)){
                        externalTargets.add(target);
                        guardedCalls.push({offset:p-start,literalOffset:at-start,target});
                    }else{
                        findings.add("lectura ARM indirecta al PC");
                        unresolved.add(bank.dest+p-start);
                    }
                    next=cond!==14;
                }
            }else if(cond<15&&(instr&0x0f7ff070)===0x071ff000){
                // LDR{cc} PC,[PC,±Rm,LSL #imm]. The architectural PC
                // supplies the relocated base; the adjacent unconditional
                // MOV and the runtime index guard establish the same lane.
                const rm=instr&15,producer=prev===p-4&&prev>=start?w(prev):0;
                let admitted=false;
                if(rm<13&&(producer&0xfffff000)>>>0===((0xe3a00000|(rm<<12))>>>0)){
                    const rotation=(producer>>>8&15)*2,imm=producer&255,
                        value=((imm>>>rotation)|(imm<<((32-rotation)&31)))>>>0,
                        magnitude=(value<<((instr>>>7)&31))>>>0,
                        at=p+8+((instr&0x00800000)?magnitude:-magnitude);
                    if(magnitude<=bank.bytes&&at>=start&&at+4<=end&&!(at&3)&&
                        (at+4<=prev||at>=p+4)){
                        const target=w(at),site=start+target-bank.dest;
                        if(!(target&3)&&site>=start&&site+4<=end&&site!==at&&
                            (site+4<=prev||site>=p+4)){
                            links.set(key,prev);pool(at);edge(site,false);
                            guardedCalls.push({offset:p-start,reg:rm,baseAddress:value,
                                literalOffset:at-start,target,...(cond===14?{}:{condition:cond})});
                            admitted=true;
                        }
                    }
                }
                if(!admitted){
                    findings.add("lectura ARM indirecta al PC");
                    unresolved.add(bank.dest+p-start);
                }
                next=cond!==14;
            }else if(cond<15&&(instr&0x0f70f070)===0x0710f000){
                // LDR{cc} PC,[Rn,±Rm,LSL #imm]. Both independent
                // operands must have unconditional adjacent producers.
                // Either source order is valid, but neither may be bypassed.
                const rn=(instr>>>16)&15,rm=instr&15,
                    before=prev===p-4&&p-8>=start&&origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8);
                let admitted=false;
                if(before&&rn<13&&rm<13&&rn!==rm){
                    const one=w(p-8),two=w(prev),mov=op=>(op&0xfffff000)>>>0===((0xe3a00000|(rm<<12))>>>0),
                        indexAt=mov(one)?p-8:prev,adrAt=indexAt===prev?p-8:prev,
                        indexOp=indexAt===prev?two:one,adrOp=adrAt===prev?two:one,
                        adrClass=(adrOp&0xfffff000)>>>0,add=adrClass===((0xe28f0000|(rn<<12))>>>0),
                        sub=adrClass===((0xe24f0000|(rn<<12))>>>0),
                        decode=op=>{const byte=op&255,n=(op>>>8&15)*2;return ((byte>>>n)|(byte<<((32-n)&31)))>>>0;};
                    if(mov(indexOp)&&(add||sub)){
                        const base=adrAt+8+(add?1:-1)*decode(adrOp),index=decode(indexOp),
                            magnitude=(index<<((instr>>>7)&31))>>>0,
                            at=base+((instr&0x00800000)?magnitude:-magnitude);
                        if(magnitude<=bank.bytes&&base>=start&&base<end&&at>=start&&at+4<=end&&
                            !((base|at)&3)&&(at+4<=p-8||at>=p+4)){
                            const target=w(at),site=start+target-bank.dest;
                            if(!(target&3)&&site>=start&&site+4<=end&&site!==at&&
                                (site+4<=p-8||site>=p+4)){
                                links.set(prev*2,p-8);links.set(key,prev);pool(at);edge(site,false);
                                guardedCalls.push({offset:p-start,reg:rn,baseAddress:bank.dest+base-start,
                                    indexReg:rm,indexValue:index,literalOffset:at-start,target,
                                    ...(cond===14?{}:{condition:cond})});
                                admitted=true;
                            }
                        }
                    }
                }
                if(!admitted){
                    findings.add("lectura ARM indirecta al PC");
                    unresolved.add(bank.dest+p-start);
                }
                next=cond!==14;
            }else if((instr&0x0c10f000)===0x0410f000){
                // ADR [; MOV alias or ADD/SUB immediate]; LDR{cc} PC,[Rn,#±imm]: one
                // local live word, no writeback or register indexing.
                const rn=(instr>>>16)&15;
                let admitted=false,producer=p-4,rd=rn,adjust=0;
                const imm=word=>{
                    const byte=word&255,rotate=(word>>>8&15)*2;
                    return ((byte>>>rotate)|(byte<<((32-rotate)&31)))>>>0;
                };
                if(prev===p-4&&p-8>=start){
                    const copy=w(prev),source=copy&15,alu=(copy&0xfff00000)>>>0;
                    if(source<13&&((copy&0xfffffff0)>>>0)===((0xe1a00000|(rn<<12))>>>0)){
                        producer-=4;rd=source;
                    }else if((alu===0xe2800000||alu===0xe2400000)&&
                        (copy>>>12&15)===rn&&(copy>>>16&15)<13){
                        producer-=4;rd=copy>>>16&15;
                        adjust=(alu===0xe2800000?1:-1)*imm(copy);
                    }
                }
                const prior=prev===p-4&&producer>=start?w(producer):0,alu=(prior&0xfff00000)>>>0;
                if(rn<13&&(instr&0x0f70f000)===0x0510f000&&
                    ((prior>>>16)&15)===15&&((prior>>>12)&15)===rd&&
                    (alu===0xe2800000||alu===0xe2400000)&&
                    (producer===prev||origins.get(prev*2)?.size===1&&origins.get(prev*2).has(producer))){
                    const initial=producer+8+(alu===0xe2800000?1:-1)*imm(prior),
                        base=initial+adjust,at=base+((instr&0x00800000)?1:-1)*(instr&4095);
                    if(initial>=start&&initial<end&&!(initial&3)&&
                        base>=start&&base<end&&at>=start&&at+4<=end&&((at|base)&3)===0&&
                        (at+4<=producer||at>=p+4)){
                        const target=w(at),site=start+target-bank.dest;
                        if(!(target&3)&&site>=start&&site+4<=end&&site!==at&&
                            (site+4<=producer||site>=p+4)){
                            if(producer!==prev)links.set(prev*2,producer);
                            links.set(key,prev);pool(at);edge(site,false);
                            guardedCalls.push({offset:p-start,reg:rn,baseAddress:bank.dest+base-start,
                                literalOffset:at-start,target,...(cond===14?{}:{condition:cond})});
                            admitted=true;
                        }
                    }
                }
                if(!admitted){
                    findings.add("lectura ARM indirecta al PC");
                    unresolved.add(bank.dest+p-start);
                }
                next=cond!==14;
            }else if(cond<15&&(instr&0x0e1ff070)===0x000ff000&&
                ((instr>>>21&15)===2||(instr>>>21&15)===4)&&(instr&15)<13&&prev===p-4&&
                ((w(prev)&0xff7ff000)>>>0)===((0xe51f0000|((instr&15)<<12))>>>0)){
                // A32 uses the relocated instruction's PC+8; the live
                // displacement literal may be shifted by immediate LSL.
                // Other shifter families, notably carry-fed RRX, are out.
                const rm=instr&15,load=w(prev),slot=p+4+((load&0x00800000)?1:-1)*(load&4095);
                let admitted=false;
                if(slot>=start&&slot+4<=end&&!(slot&3)&&(slot+4<=prev||slot>=p+4)){
                    const raw=w(slot),delta=(raw|0)*2**((instr>>>7)&31),
                        target=p+8+((instr>>>21&15)===4?delta:-delta);
                    if(Math.abs(delta)<=bank.bytes&&!(target&3)&&target>=start&&target+4<=end&&
                        (target+4<=slot||target>=slot+4)&&(target+4<=prev||target>=p+4)){
                        links.set(key,prev);pool(slot);displacements.add(slot-start);edge(target,false);
                        guardedCalls.push({offset:p-start,reg:rm,target:raw,...(cond===14?{}:{condition:cond})});
                        admitted=true;
                    }
                }
                if(!admitted)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if(cond<15&&(instr&0x0e1ff090)===0x000ff010&&
                ((instr>>>21&15)===2||(instr>>>21&15)===4)){
                // A register shift advances the architectural A32 PC
                // operand by one cycle. Both operands must be independently
                // proved MOV-immediate producers, with no interior entry.
                const rm=instr&15,rs=instr>>>8&15;
                let admitted=false;
                if(rm<13&&rs<13&&rm!==rs&&prev===p-4&&p-8>=start&&
                    origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8)){
                    const first=w(p-8),last=w(prev),mov=(word,reg)=>(word&0xfffff000)>>>0===((0xe3a00000|(reg<<12))>>>0),
                        decode=word=>{const byte=word&255,n=(word>>>8&15)*2;return ((byte>>>n)|(byte<<((32-n)&31)))>>>0;};
                    const inOrder=mov(first,rm)&&mov(last,rs);
                    if(inOrder||mov(first,rs)&&mov(last,rm)){
                        const value=decode(inOrder?first:last),count=decode(inOrder?last:first),
                            shift=count&255,kind=instr>>>5&3,rotate=shift&31,
                            delta=kind===0?(shift>=32?0:(value|0)*2**shift):
                                !shift?value|0:kind===1?(shift>=32?0:value>>>shift):
                                kind===2?(value|0)>>Math.min(31,shift):
                                ((value>>>rotate)|(value<<((32-rotate)&31))),
                            target=p+12+((instr>>>21&15)===4?delta:-delta);
                        if(Math.abs(delta)<=bank.bytes&&!(target&3)&&target>=start&&target+4<=end&&
                            (target+4<=p-8||target>=p+4)){
                            links.set(prev*2,p-8);links.set(key,prev);edge(target,false);
                            guardedCalls.push({offset:p-start,reg:rm,target:value,shiftReg:rs,shiftValue:count,
                                ...(cond===14?{}:{condition:cond})});
                            admitted=true;
                        }
                    }
                }
                if(!admitted)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if(cond<15&&(instr&0x0e1ffff0)===0x000ff060&&
                ((instr>>>21&15)===2||(instr>>>21&15)===4)){
                // RRX depends on the live C flag. Prove clear carry from
                // the contiguous unconditional MOV/CMP pair and require
                // that carry again at the consuming conditional transfer.
                const rm=instr&15,move=prev===p-4&&p-8>=start?w(p-8):0,cmp=w(p-4);
                let admitted=false;
                if(rm<13&&(move&0xfffff000)>>>0===((0xe3a00000|(rm<<12))>>>0)&&
                    (cmp&0xfffff000)>>>0===((0xe3500000|(rm<<16))>>>0)&&
                    origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8)){
                    const decode=word=>{const byte=word&255,n=(word>>>8&15)*2;return ((byte>>>n)|(byte<<((32-n)&31)))>>>0;};
                    const value=decode(move),limit=decode(cmp),delta=value>>>1,
                        target=p+8+((instr>>>21&15)===4?delta:-delta);
                    if(value<limit&&delta<=bank.bytes&&!(target&3)&&target>=start&&target+4<=end&&
                        (target+4<=p-8||target>=p+4)){
                        links.set(prev*2,p-8);links.set(key,prev);edge(target,false);
                        guardedCalls.push({offset:p-start,reg:rm,target:value,carryClear:true,
                            ...(cond===14?{}:{condition:cond})});
                        admitted=true;
                    }
                }
                if(!admitted)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if((instr&0x0e1ff010)===0x000ff000&&((instr>>>21&15)===2||(instr>>>21&15)===4)&&
                (instr&15)<13&&prev===p-4&&
                (w(prev)&0xfffff000)===((0xe3a00000|((instr&15)<<12))|0)){
                // Only immediate shifts on the copied MOV constant.
                // RRX consumes live carry, so it is not proved here.
                const producer=w(prev),byte=producer&255,rotate=(producer>>>8&15)*2,
                    literal=((byte>>>rotate)|(byte<<((32-rotate)&31)))>>>0,
                    shift=instr>>>7&31,kind=instr>>>5&3;
                if(kind===3&&!shift){
                    findings.add("control ARM indirecto");
                }else{
                    const delta=kind===0?(literal<<shift)>>>0:
                        kind===1?(shift?literal>>>shift:0):
                        kind===2?literal>>(shift||31):
                        ((literal>>>shift)|(literal<<(32-shift)))>>>0;
                    links.set(key,prev);
                    if(Math.abs(delta)>bank.bytes+8)findings.add("desplazamiento ARM fuera del banco");
                    else edge(p+8+((instr>>>21&15)===4?delta:-delta),false);
                }
                next=cond!==14;
            }else if(cond<15&&(instr&0x0e1ff000)===0x020ff000&&
                ((instr>>>21&15)===5||(instr>>>21&15)===6)){
                // ADC/SBC use C as a whole-word add/subtract input. A
                // contiguous unconditional CMP of an immediate-defined
                // register proves C without presuming anything about
                // unrelated flags or replacing the guest instruction.
                const move=prev===p-4&&p-8>=start?w(p-8):0,cmp=w(p-4),rm=(move>>>12)&15;
                let admitted=false;
                if(rm<13&&(move&0xfffff000)>>>0===((0xe3a00000|(rm<<12))>>>0)&&
                    (cmp&0xfffff000)>>>0===((0xe3500000|(rm<<16))>>>0)&&
                    origins.get(prev*2)?.size===1&&origins.get(prev*2).has(p-8)){
                    const decode=word=>{const byte=word&255,n=(word>>>8&15)*2;return ((byte>>>n)|(byte<<((32-n)&31)))>>>0;};
                    const value=decode(move),carry=value>=decode(cmp),imm=decode(instr),
                        target=p+8+((instr>>>21&15)===5?imm+Number(carry):-imm-Number(!carry));
                    if(!(target&3)&&target>=start&&target+4<=end&&(target+4<=p-8||target>=p+4)){
                        links.set(prev*2,p-8);links.set(key,prev);edge(target,false);
                        guardedCalls.push({offset:p-start,reg:rm,target:value,carryExpected:carry,
                            ...(cond===14?{}:{condition:cond})});
                        admitted=true;
                    }
                }
                if(!admitted)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if((instr&0x0e1ff000)===0x020ff000&&
                       ((instr>>>21&15)===2||(instr>>>21&15)===4)){
                // Immediate ADD/SUB of architectural PC with S clear
                // predicts a position inside this copy, not a ROM address.
                // The real instruction still controls predicate and result.
                const byte=instr&255,rotate=(instr>>>8&15)*2,
                    delta=((byte>>>rotate)|(byte<<((32-rotate)&31)))>>>0;
                const target=p+8+((instr>>>21&15)===4?delta:-delta);
                edge(target,false);next=cond!==14;
            }else if(cond<15&&(instr&0x0e10f000)===0x0200f000&&
                [1,12,14].includes((instr>>>21)&15)){
                // A bounded owned ADR base can be masked with S-clear
                // EOR/ORR/BIC into PC. The exact live pointer, ARM mode
                // and consumer predicate remain authoritative.
                const rn=instr>>>16&15,adr=prev===p-4?w(prev):0,op=(adr&0xfffff000)>>>0,
                    add=op===((0xe28f0000|(rn<<12))>>>0),sub=op===((0xe24f0000|(rn<<12))>>>0);
                let admitted=false;
                if(rn<13&&(add||sub)){
                    const decode=word=>{const byte=word&255,n=(word>>>8&15)*2;return ((byte>>>n)|(byte<<((32-n)&31)))>>>0;};
                    const base=(bank.dest+p-start+4+(add?1:-1)*decode(adr))>>>0,
                        mask=decode(instr),op2=(instr>>>21)&15,
                        value=(op2===1?base^mask:op2===12?base|mask:base&~mask)>>>0,
                        target=start+value-bank.dest;
                    if(base>=bank.dest&&base<bank.dest+bank.bytes&&!(value&3)&&
                        target>=start&&target+4<=end&&(target+4<=prev||target>=p+4)){
                        links.set(key,prev);edge(target,false);
                        guardedCalls.push({offset:p-start,reg:rn,target:base,
                            ...(cond===14?{}:{condition:cond})});
                        admitted=true;
                    }
                }
                if(!admitted)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if((instr&0x0e10f000)===0x0200f000&&
                ((instr>>>21&15)===2||(instr>>>21&15)===4)){
                // An unconditional ADR followed by a second immediate
                // ADD/SUB can form a PC-relative ARM jump in two pieces.
                // Keep both actual instructions and the consumer predicate.
                const rn=instr>>>16&15,prior=prev===p-4?w(prev):0,
                    op=(prior>>>21)&15,decode=word=>{
                        const n=(word>>>8&15)*2,b=word&255;
                        return ((b>>>n)|(b<<((32-n)&31)))>>>0;
                    };
                let admitted=false;
                if(rn<13&&((prior&0xfe1ff000)>>>0)===((0xe20f0000|rn<<12)>>>0)&&
                    (op===2||op===4)){
                    const base=(bank.dest+prev-start+8+(op===4?1:-1)*decode(prior))>>>0,
                        address=(base+((instr>>>21&15)===4?1:-1)*decode(instr))>>>0,
                        target=start+address-bank.dest;
                    if(!(base&3)&&base>=bank.dest&&base<bank.dest+bank.bytes&&
                        !(address&3)&&target>=start&&target+4<=end&&
                        (target+4<=prev||target>=p+4)){
                        links.set(key,prev);edge(target,false);
                        guardedCalls.push({offset:p-start,reg:rn,target:base,
                            ...(cond===14?{}:{condition:cond})});
                        admitted=true;
                    }
                }
                if(!admitted)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if((instr&0x0c000000)===0&&((instr>>>12)&15)===15&&
                     ![8,9,10,11].includes((instr>>>21)&15)){
                const op=instr&0x0fffffff,ret=op===0x01a0f00e;
                if(op===0x01a0f00f){
                    // MOV PC,PC with S clear reads the relocated +8 PC
                    // and preserves ARM. Keep the false predicate edge.
                    edge(p+8,false,null,true,"branch");
                }else if((op&0x0ffffff0)===0x01a0f000&&(op&15)<13&&prev===p-4){
                    const reg=op&15,copy=w(prev);
                    let loadAt=prev,loadReg=reg;
                    if(p-8>=start&&(copy&15)<13&&
                        ((copy&0xfffffff0)>>>0)===((0xe1a00000|(reg<<12))>>>0)){
                        loadAt=p-8;loadReg=copy&15;
                    }
                    const producer=w(loadAt);
                    // Unlike BX, ARM MOV PC through a local literal keeps
                    // ARM even if the live word has its low tag set. An
                    // optional MOV alias must have its own unique producer.
                    const at=loadAt+8+((producer&0x800000)?1:-1)*(producer&4095);
                    const value=at>=start&&at+4<=end&&!(at&3)?w(at):0,
                        addr=value&~3,target=start+addr-bank.dest;
                    const adrClass=(copy&0xfffff000)>>>0;
                    const adrAdd=adrClass===((0xe28f0000|(reg<<12))>>>0),
                        adrSub=adrClass===((0xe24f0000|(reg<<12))>>>0);
                    if(adrAdd||adrSub){
                        // Adjacent unconditional ADR from the relocated
                        // architectural PC, consumed by MOVEQ or its other
                        // S-clear ARM predicates. It cannot change ISA.
                        const byte=copy&255,rot=(copy>>>8&15)*2,
                            imm=((byte>>>rot)|(byte<<((32-rot)&31)))>>>0,
                            dest=((bank.dest+prev-start+8)+(adrAdd?imm:-imm))>>>0,
                            offset=dest-bank.dest,landing=start+offset;
                        if(!(dest&3)&&offset>=0&&dest+4<=bank.dest+bank.bytes&&
                            (landing+4<=prev||landing>=p+4)){
                            links.set(key,prev);edge(landing,false);
                            guardedCalls.push({offset:p-start,reg,target:dest,
                                ...(cond===14?{}:{condition:cond})});
                        }else findings.add("control ARM indirecto");
                    }else if(((producer&0xff7ff000)>>>0)===((0xe51f0000|(loadReg<<12))>>>0)&&
                        (loadAt===prev||origins.get(prev*2)?.size===1&&origins.get(prev*2).has(loadAt))&&
                        !(value&2)&&target>=start&&target+4<=end&&
                        (at+4<=loadAt||at>=p+4)&&(target+4<=loadAt||target>=p+4)&&
                        (target+4<=at||target>=at+4)){
                        if(loadAt!==prev)links.set(prev*2,loadAt);
                        links.set(key,prev);pool(at);edge(target,false);
                        guardedCalls.push({offset:p-start,reg,targets:[addr,addr|1],
                            ...(cond===14?{}:{condition:cond})});
                    }else findings.add("control ARM indirecto");
                }else if(!ret)findings.add("control ARM indirecto");
                next=cond!==14;
            }else if((instr&0x0e100000)===0x08100000&&((instr&0x8000)||!(instr&65535))){
                // A syntactically ordinary stack epilogue can restore
                // the ISA from SPSR. Report this separate frontier; do
                // not infer a target mode from the loaded PC bit zero.
                if((instr&0x00408000)===0x00408000)exceptionReturns.push({
                    site:bank.dest+p-start,condition:cond,baseReg:(instr>>>16)&15,
                    writeback:!!(instr&0x00200000),registerMask:instr&0xffff,
                    modeSource:"SPSR",targetSource:"memory",proof:"unproved"});
                // The highest lane of an owned LDM with PC is the
                // destination. Earlier ordinary register lanes stay live.
                // Do not admit writes to SP/LR, SPSR restore or writeback.
                const rn=(instr>>>16)&15,adr=prev===p-4?w(prev):0,alu=(adr&0xfff00000)>>>0,
                    mask=instr&0xffff,loads=[];
                for(let r=0;r<13;r++)if(mask&(1<<r))loads.push(r);
                let admitted=false;
                if(rn<13&&(instr&0x0060e000)===0x8000&&!(mask&(1<<rn))&&
                    (alu===0xe2800000||alu===0xe2400000)&&(adr>>>16&15)===15&&(adr>>>12&15)===rn){
                    const byte=adr&255,rot=(adr>>>8&15)*2,
                        imm=((byte>>>rot)|(byte<<((32-rot)&31)))>>>0,
                        base=p+4+(alu===0xe2800000?imm:-imm),pre=!!(instr&0x01000000),up=!!(instr&0x00800000),
                        first=up?base+(pre?4:0):base-4*(loads.length+(pre?1:0)),
                        at=first+4*loads.length;
                    if(base>=start&&base<end&&first>=start&&at+4<=end&&((base|first)&3)===0&&
                        (at+4<=prev||first>=p+4)){
                        const target=w(at),site=start+target-bank.dest;
                        if(!(target&3)&&site>=start&&site+4<=end&&(site+4<=first||site>=at+4)&&
                            (site+4<=prev||site>=p+4)){
                            links.set(key,prev);
                            for(let lane=first;lane<=at;lane+=4)pool(lane);
                            edge(site,false);
                            guardedCalls.push({offset:p-start,reg:rn,baseAddress:bank.dest+base-start,
                                literalOffset:at-start,target,...(loads.length?{loadRegisters:loads}:{}),
                                ...(cond===14?{}:{condition:cond})});
                            admitted=true;
                        }
                    }
                }
                // Empty LDM also fetches a PC from memory. Unlike the
                // ordinary LDM SP!,{...,PC} form, don't assume a return.
                if(!admitted&&(!(instr&65535)||rn!==13)){
                    findings.add("control ARM indirecto");
                    unresolved.add(bank.dest+p-start);
                }
                next=cond!==14;
            }
        }
        if(next)edge(p+width,thumb,p,false);
    }
    for(const [key,{entry,frame}] of framedReturns){
        for(const node of frame){
            if([...incomingKeys.get(node)??[]].some(from=>from!==entry&&!frame.has(from))){
                findings.add("entrada al interior de un marco Thumb");
                unresolved.add((bank.dest+((key-1)/2)-start)|1);
                break;
            }
        }
    }
    const classified=code.size+Array.from(literal).filter(p=>!code.has(p)).length;
    return {reachableCodeBytes:code.size,literalBytes:literal.size,unclassifiedBytes:bank.bytes-classified,
        entries:Array.from(entries),stateChanges:Array.from(stateChanges),findings:Array.from(findings),unresolved:Array.from(unresolved),exceptionReturns,
        nonReturningCalls,
        ...(details?{instructions,literals:Array.from(literals),displacements:Array.from(displacements),stackReturns:Array.from(stackReturns),externalTargets:Array.from(externalTargets),guardedCalls,
            callOnlyArm:instructions.filter(i=>!i.thumb&&incoming.get((start+i.offset)*2).size===1&&
                incoming.get((start+i.offset)*2).has("call")).map(i=>i.offset)}:{}),
        scope:"solo diagnóstico; no instala código ni datos"};
}
function audit(rom){
    if(rom.length<0xf0)return [];
    const results=[];
    for(const p of find(rom,0xf800,0xf000,0xcc,rom.length-3)){
        const bank=inspect(rom,p);
        if(bank)results.push({...bank,...classify(rom,bank)});
        if(results.length>=64)break;
    }
    return results;
}
module.exports={inspect,classify,audit};
module.exports.installable=function(rom){
    const plans=[];
    for(const b of audit(rom)){
        if(b.findings.some(f=>f!=="BX indirecto sin destino probado")||b.unclassifiedBytes<0)continue;
        const d=classify(rom,b,true);
        if(d.findings.some(f=>f!=="BX indirecto sin destino probado")||
           d.unresolved.some(x=>!d.stackReturns.includes(x)))continue;
        const at=b.source-ROM,values=d.literals.map(p=>rom.readUInt32LE(at+p));
        function typed(v){
            if(v>=ROM&&v-ROM<rom.length||v>=0x02000000&&v<0x02040000||
               v>=IWRAM&&v<VECTOR||v>=0x04000000&&v<0x04000400||v<=65535)return true;
            for(let k=0;k<32;k+=8){const c=(v>>>k)&255;if(c<32||c>126)return false;}
            return true;
        }
        // A signed displacement is typed by its exact pool offset and proved
        // in-bank successor, not by widening the value whitelist for other literals.
        if(values.some((v,i)=>!typed(v)&&!d.displacements.includes(d.literals[i])))continue;
        const spans=[];
        for(const ins of d.instructions.slice().sort((a,b)=>a.offset-b.offset)){
            if(spans.length&&spans[spans.length-1]===ins.offset)spans[spans.length-1]+=ins.width;
            else spans.push(ins.offset,ins.offset+ins.width);
        }
        plans.push({...b,instructions:d.instructions,literals:d.literals,values,spans,
            externalTargets:d.externalTargets,guardedCalls:d.guardedCalls});
        if(plans.length>8)return [];
    }
    return plans;
};

module.exports.emit=function(dir,plans){
    const fs=require("node:fs"),path=require("node:path"),hex=v=>"0x"+(v>>>0).toString(16);
    const lines=["package com.gba2apk.game;","final class NativeCpuSetBank {"];
    for(const [i,p] of plans.entries()){
        lines.push(`static boolean copy${i}(Game g){`,
            `if(g.R[14]!=${hex(p.link)}||g.R[0]!=${hex(p.source)}||g.R[1]!=${hex(p.dest)}||g.R[2]!=${hex(p.control)})return false;`,
            ...(p.control&0x04000000?[]:["if(!g.canInstallCpuSetHalfwords())return false;"]),
            `g.installCpuSetBank(${hex(p.source)},${hex(p.dest)},${hex(p.control)},${p.bytes},new int[]{${p.spans.join(",")}},new int[]{${p.literals.join(",")}},new int[]{${p.values.map(hex).join(",")}});`,
            "return true;}");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeCpuSetBank.java"),lines.join("\n")+"\n",{flag:"wx"});
};
if(require.main===module){
    const fs=require("node:fs");
    if(process.argv.length!==4)throw Error("Uso: node tools/cpuset-bank-audit.js entrada.gba informe.json");
    fs.writeFileSync(process.argv[3],JSON.stringify(audit(fs.readFileSync(process.argv[2])),null,2)+"\n",{flag:"wx"});
}

// The seven packed-event LDRB operations have distinct roles even when
// their encodings are identical. Require the installed ARM row driver's
// owner context, saved row pointer, channel/mask checks and local arms as
// well as each exact load. Relative positions are within this routine,
// never absolute ROM/RAM positions or a title-specific entry.
function maxmodEventSites(rom,banks){
    const signatures=[
        [0x00,[0xe92d4ff0,0xe3a07001,0xe3a0e000,0xe3a08028,0xe5903014,0xe5d34001,
            0xe59f310c,0xe5901024,0xe5936000,0xe59f3104,0xe5d0c018,0xe5831004,0xe59f30fc,
            0xe1a0c2ac,0xe00cc007,0xe5d35000,0xe38cc010]],
        [0x44,[0xe1a09001,0xe4d92001,0xe212307f,0x0a00002e,0xe2433001,0xe20330ff,0xe1550003,
            0x9a00002f,0xe18ee317,0xe0236398,0xe3120080,0x15d12001,0x15c32001,0xe5d3a001,0x12819002]],
        [0x80,[0xe21a2001,0x0a000007,0xe4d92001,0xe35200fe,0x03a02080,0x0a000003,0xe35200ff,
            0x15c32016,0x03a02040,0x13a02000,0xe31a0002,0x01a01009,0x0a000009,0xe3520000,
            0xe2891001,0x1a000006,0xe5d99000,0xe1540009]],
        [0xdc,[0xe31a0004,0x14d19001,0x15c39003,0xe31a0008,0x0a000004,0xe5d19000,0xe5c39004,
            0xe5d19001,0xe5c39005,0xe2811002,0xe182222a,0xe5c32008,0xeaffffcc,0xe5809024]],
    ];
    const roles=[
        [0x48,"control",9,0,2,1,14],[0x70,"mask",1,1,2,0,1],[0x88,"note",9,0,2,1,14],
        [0xc0,"instrument",9,0,9,0,14],[0xe0,"volume",1,0,9,1,1],[0xf0,"effect",1,0,9,0,14],
        [0xf8,"parameter",1,1,9,0,14],
    ];
    const result=[];
    for(const bank of banks){
        const {source,dest,bytes}=bank,start=source-ROM;
        if(!Number.isInteger(bytes)||start<0xc0||start+bytes>rom.length||
            ((source|dest)&3)||dest<IWRAM||dest+bytes>VECTOR)continue;
        const thumb=new Set(),arm=new Set();
        for(const ins of bank.instructions??[]){
            if(ins.thumb)thumb.add(ins.offset);
            else if(ins.width===4)arm.add(ins.offset);
        }
        for(const entry of arm){
            if((entry&3)||entry<0||entry+0x118>bytes||
                rom.readUInt32LE(start+entry)!==0xe92d4ff0)continue;
            const shape=signatures.every(([at,ops])=>ops.every((word,i)=>{
                const off=entry+at+4*i;
                return arm.has(off)&&!thumb.has(off)&&rom.readUInt32LE(start+off)===word;
            }));
            if(!shape)continue;
            for(const [at,field,pointerReg,delta,destination,writeback,condition] of roles){
                const offset=entry+at,romAddress=source+offset,address=dest+offset;
                result.push({address,romAddress,bankSource:source,bankDest:dest,offset,
                    field,pointerReg,delta,destination,writeback,condition});
            }
            if(result.length>32)return [];
        }
    }
    return result;
}
module.exports.maxmodEventSites=maxmodEventSites;
