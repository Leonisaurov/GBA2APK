"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,MIN=0xc0,HEX=n=>"0x"+(n>>>0).toString(16),
    LOAD=0xe5900000,MASK=0xfff00fff;
function imm(op){
    const shift=2*((op>>>8)&15),b=op&255;
    return (b>>>shift)|(b<<(32-shift));
}
function baseAt(read,p,rd){
    let value=0;
    for(let n=0;n<4&&p>=MIN;n++,p-=4){
        const op=read(p),form=(op&0xfffff000)>>>0;
        if(form===(0xe3a00000|(rd<<12))>>>0)return ((value|imm(op))>>>0)-ROM;
        if(form!==(0xe3800000|(rd<<16)|(rd<<12))>>>0)return -1;
        value|=imm(op);
    }
    return -1;
}
function noWrite(op,rd){
    if((op&0xfffffff0)>>>0===0xe128f000)return (op&15)!==15; // MSR CPSR_f, Rm
    if(op>>>28===15)return false;
    const dest=(op>>>12)&15,src=(op>>>16)&15;
    if((op&0x0ff0f000)===0x03500000)return true; // CMP immediate
    if(dest===rd||dest>=13)return false;
    if((op&0x0fff0fff)===0x010f0000)return true; // MRS Rd, CPSR
    if(src===15)return false;
    return (op&0x0fff0000)===0x03a00000||(op&0x0ff00000)===0x03800000||
        ((op&0x0fff0ff0)===0x01a00000&&(op&15)!==15);
}
function thumbKeeps(half,reg){
    if((half&0xfc00)===0x4000)return (half&7)!==reg;       // basic ALU
    if((half&0xf800)===0x2000)return ((half>>>8)&7)!==reg; // MOVS immediate
    if(half<0x2000)return (half&7)!==reg;                  // shift or add/sub
    if((half&0xff00)===0x4600)return ((half&7)|((half>>>4)&8))<13&&
        ((half&7)|((half>>>4)&8))!==reg;                   // MOV high/low, not PC/SP
    if((half&0xf000)===0x5000||(half&0xe000)===0x6000||(half&0xf000)===0x8000)
        return (half&7)!==reg;                           // load/store low registers
    if((half&0xff00)===0xb400||(half&0xff00)===0xbc00)
        return reg>=8||(half&(1<<reg))===0;               // stack data, not PC
    return false;
}
function veneerContinuation(rom,read,targets,load,bx,rd,first){
    // ARM selects a bounded Thumb veneer carrying its explicit
    // continuation in another register. Keep BX semantics unchanged.
    const live=targets.filter(t=>t!==null);
    if(live.length<2||live.some(t=>!(t&1)))return null;
    for(let reg=0;reg<13;reg++){
        if(reg===rd)continue;
        let at=-1;
        for(let p=bx-4;p>load;p-=4){
            at=baseAt(read,p,reg);
            if(at>=0||!noWrite(read(p),reg))break;
        }
        if(at<first)continue;
        const normalized=at&~1,width=at&1?2:4;
        if(normalized+width>rom.length||(normalized&(width-1))||normalized-first>2048)continue;
        if(live.every(t=>{
            const start=(t&~1)-ROM;
            for(let p=start;p<start+12&&p+2<=rom.length;p+=2){
                const op=rom.readUInt16LE(p);
                if(op===(0x4700|(reg<<3)))return p>start;
                if(!thumbKeeps(op,reg))return false;
            }
            return false;
        }))return ROM+at;
    }
    return null;
}
function inspect(rom,p){
    const read=s=>rom.readUInt32LE(s),load=read(p);
    const rd=(load>>>12)&15;
    if(p<MIN+8||rd>=13||load!==(LOAD|(rd<<16)|(rd<<12))>>>0)return null;
    const add=read(p-4),index=add&15;
    if(index===rd||index>=13||add!==(0xe0800100|(rd<<16)|(rd<<12)|index)>>>0)return null;
    let base=baseAt(read,p-8,rd),grouped=false;
    if(base<0&&p>=MIN+16){
        const mask=read(p-8),step=read(p-12);
        if((mask&0xfff0ffff)>>>0===(0xe200001f|(index<<12))>>>0&&
            step===(0xe0800000|(rd<<16)|(rd<<12)|index)>>>0){
            base=baseAt(read,p-16,rd);
            grouped=base>=0;
        }
    }
    if(base<p+8||base+8>rom.length)return null;
    let bx=p+4;
    for(;bx<=p+64&&bx+4<=rom.length;bx+=4){
        const op=read(bx);
        if(op===(0xe12fff10|rd)>>>0)break;
        if(!noWrite(op,rd))return null;
    }
    // Inline table begins immediately after the unconditional transfer and
    // ends at the first case. Refuse unrelated tables or targets in the pool.
    if(bx>p+64||bx+4!==base)return null;
    const first=(read(base)&~1)-ROM,count=(first-base)/4;
    if(!Number.isInteger(count)||count<2||count>64||first+2>rom.length)return null;
    const targets=[];
    for(let offset=base;offset<first;offset+=4){
        const key=read(offset),at=(key&~1)-ROM,size=key&1?2:4;
        if(grouped&&key===0xffffffff){targets.push(null);continue;}
        if(at<first||at+size>rom.length||at-first>2048||(at&(size-1)))return null;
        targets.push(key);
    }
    return {site:ROM+p,bx:ROM+bx,rd,index,base:ROM+base,targets,grouped,
        continuation:veneerContinuation(rom,read,targets,p,bx,rd,first)};
}
function pcLiteral(rom,p,rd){
    if(p<MIN||p+4>rom.length)return null;
    const op=rom.readUInt32LE(p);
    if((op&0xff7ff000)>>>0!==(0xe51f0000|(rd<<12))>>>0)return null;
    const at=p+8+(op&0x800000?1:-1)*(op&4095);
    return at>=MIN&&at+4<=rom.length&&!(at&3)?rom.readUInt32LE(at):null;
}
function sameRamWord(a){return a!==null&&!(a&3)&&((a>=0x02000000&&a<0x02040000)||(a>=0x03000000&&a<0x03008000));}
function outlined(rom,p){
    // ARM4: scale slot; resolve literal table; add; load target; MOV to PC.
    // A separate, identifiable publisher and direct caller must agree on
    // the selector's RAM field. Never infer length by scanning pointers.
    const w=q=>rom.readUInt32LE(q),op=w(p),dst=(op>>>12)&15,addr=(op>>>16)&15;
    if(dst>=13||addr>=13||dst===addr||p<MIN+12||
        op!==(0xe5900000|(addr<<16)|(dst<<12))>>>0||
        w(p-12)!==(0xe1a00100|(dst<<12)|dst)>>>0||
        w(p-4)!==(0xe0800000|(addr<<16)|(addr<<12)|dst)>>>0||
        w(p+4)!==(0xe1a0f000|dst)>>>0)return null;
    const base=pcLiteral(rom,p-8,addr)-ROM,entry=p-12;
    if(base<=p+4||(base&3)||base+8>rom.length)return null;
    let field=null,caller=-1;
    for(let q=Math.max(MIN,entry-4096);q<entry;q+=4){
        const b=w(q+8);
        if((b>>>24)!==0xeb||q+16+((b<<8)>>6)!==entry)continue;
        const r=(w(q+4)>>>16)&15,val=pcLiteral(rom,q,r);
        if(r>=13||r===dst||!sameRamWord(val)||
            w(q+4)!==(0xe5900000|(r<<16)|(dst<<12))>>>0)continue;
        if(field!==null&&field!==val)return null;
        field=val;caller=q;
    }
    if(field===null)return null;
    const slots=new Set(),reset=new Set();
    let publisher=null;
    for(let q=Math.max(MIN,caller-64);q+28<=entry;q+=4){
        // Short direct publisher: select a remap word via byte cursor, derive
        // selector field from the cursor word, then store the chosen slot byte.
        const lit=w(q),ptr=(lit>>>12)&15,key=(w(q+8)>>>12)&15,
            state=(w(q+4)>>>12)&15,value=(w(q+20)>>>12)&15,cur=pcLiteral(rom,q+4,state),
            remap=pcLiteral(rom,q,ptr)-ROM;
        if(ptr<13&&key<13&&state<13&&value<13&&ptr!==key&&ptr!==state&&state!==key&&state!==value&&
            sameRamWord(cur)&&cur>field&&cur-field<=255&&
            w(q+8)===(0xe5d00000|(state<<16)|(key<<12))>>>0&&
            w(q+12)===(0xe2400000|(state<<16)|(state<<12)|(cur-field))>>>0&&
            w(q+16)===(0xe0800100|(ptr<<16)|(ptr<<12)|key)>>>0&&
            w(q+20)===(0xe5900000|(ptr<<16)|(value<<12))>>>0&&
            ((w(q+24)&0xffff0000)>>>0===0xe3a00000)&&
            ((w(q+24)>>>12)&15)<13&&
            ((w(q+24)>>>12)&15)!==value&&((w(q+24)>>>12)&15)!==state&&
            w(q+28)===(0xe5c00000|(state<<16)|(value<<12))>>>0&&
            remap>=MIN&&remap<base&&(remap&3)===0&&(base-remap)<=64){
            // The same cursor has a signed decrement/clamp-to-zero and
            // increment/clamp-to-N producer. Condition flags must match.
            const count=(base-remap)/4;
            if(count<2||!cursorClamp(rom,q+32,entry,cur,count-1))continue;
            if(publisher!==null)return null;
            publisher={site:ROM+q+20,map:remap,extent:count,field,ptr,key,state,value,slots:[]};
        }
        // Independent reset publisher: exact literal field, a harmless
        // immediate to another register, then immediate selector and STRB.
        const litReg=(lit>>>12)&15,first=w(q+4),second=w(q+8),n=(second>>>12)&15;
        if(litReg<13&&n<13&&n!==litReg&&sameRamWord(pcLiteral(rom,q,litReg))&&
            pcLiteral(rom,q,litReg)===field&&(first&0xffff0000)>>>0===0xe3a00000&&
            ((first>>>12)&15)<13&&((first>>>12)&15)!==litReg&&
            (second&0xffff0f00)>>>0===0xe3a00000&&
            w(q+12)===(0xe5c00000|(litReg<<16)|(n<<12))>>>0&&(second&255)<32)reset.add(second&255);
    }
    if(publisher===null||reset.size!==1)return null;
    const {map,extent}=publisher;
    for(let i=0;i<extent;i++){
        const index=w(map+4*i);
        if(index>=32||slots.has(index))return null;
        slots.add(index);publisher.slots.push(index);
    }
    for(const index of reset)slots.add(index);
    let count=0;
    for(const index of slots)if(index>=count)count=index+1;
    if(base+4*count>rom.length)return null;
    const targets=new Array(count).fill(null);
    for(const index of slots){
        const target=w(base+4*index),at=target-ROM;
        if(at<MIN||at+4>rom.length||(at&3)||(at>=map&&at<base+4*count))return null;
        targets[index]=target;
    }
    return {site:ROM+p,bx:ROM+p+4,rd:dst,index:dst,addr,base:ROM+base,targets,scaled:true,continuation:null,publisher};
}
function cursorClamp(rom,start,end,cur,max){
    const w=q=>rom.readUInt32LE(q);
    for(let q=start;q+56<end&&q<start+128;q+=4){
        const ptr=(w(q)>>>12)&15,idx=(w(q+4)>>>12)&15;
        if(ptr>=13||idx>=13||ptr===idx||pcLiteral(rom,q,ptr)!==cur||
            w(q+4)!==(0xe5d00000|(ptr<<16)|(idx<<12))>>>0)continue;
        const sub=(0xe2500001|(idx<<16)|(idx<<12))>>>0,add=(0xe2800001|(idx<<16)|(idx<<12))>>>0;
        const low=(0x43a00000|(idx<<12))>>>0,cmp=(0xe3500000|(idx<<16)|max)>>>0,high=(0xc3a00000|(idx<<12)|max)>>>0,
            store=(0xe5c00000|(ptr<<16)|(idx<<12))>>>0;
        if(w(q+8)!==(0xe1a00000|((w(q+8)>>>12)&15)<<12|idx)>>>0||
            ((w(q+8)>>>12)&15)===ptr||((w(q+8)>>>12)&15)>=13||
            (w(q+12)&0xfff0f000)>>>0!==0xe3100000||w(q+16)!==0x0a000002||
            w(q+20)!==sub||w(q+24)!==low||
            (w(q+28)&0xffff0000)>>>0!==0x53a00000||((w(q+28)>>>12)&15)>=13||
            ((w(q+28)>>>12)&15)===idx||((w(q+28)>>>12)&15)===ptr||
            (w(q+32)&0xfff0f000)>>>0!==0xe3100000||w(q+36)!==0x0a000003||
            w(q+40)!==add||w(q+44)!==cmp||w(q+48)!==high||
            (w(q+52)&0xffff0000)>>>0!==0xd3a00000||((w(q+52)>>>12)&15)>=13||
            ((w(q+52)>>>12)&15)===idx||((w(q+52)>>>12)&15)===ptr||
            w(q+56)!==store)continue;
        return true;
    }
    return false;
}
exports.find=function(rom){
    const plans=[];
    if(rom.length<MIN+32)return plans;
    const candidates=typeof rom.matchMaskedWords==="function"?
        rom.matchMaskedWords(MASK,LOAD,MIN+8,rom.length-7,524288):[];
    if(typeof rom.matchMaskedWords!=="function")for(let p=MIN+8;p+8<=rom.length;p+=4){
        if((rom.readUInt32LE(p)&MASK)>>>0!==LOAD)continue;
        if(candidates.length>=524288)return [];
        candidates.push(p);
    }
    for(const p of candidates){
        const plan=inspect(rom,p)||outlined(rom,p);
        if(!plan)continue;
        if(plans.length>=64)return [];
        plans.push(plan);
    }
    return plans;
};
exports.emit=function(dir,plans,switches=[]){
    const out=["package com.gba2apk.game;","final class NativeLocalArmDispatch {"];
    plans.forEach((p,i)=>{
        out.push(`static void target${i}(Game g){`);
        if(p.scaled)out.push(`int offset=g.R[${p.index}],slot=offset>>>2;`,
            `if((offset&3)!=0||slot>=${p.targets.length}||g.R[${p.addr}]!=${HEX(p.base)}+offset){`);
        else if(p.grouped)out.push(`int delta=g.R[${p.rd}]-${HEX(p.base)},slot=delta>>>2,part=g.R[${p.index}];`,
            `if((delta&3)!=0||slot>=${p.targets.length}||part<0||part>31||slot<part){`);
        else out.push(`int slot=g.R[${p.index}];`,
            `if(slot<0||slot>=${p.targets.length}||g.R[${p.rd}]!=${HEX(p.base)}+(slot<<2)){`);
        out.push('g.unsupported("selector fuera de la tabla de destinos ARM");return;}','switch(slot){');
        p.targets.forEach((target,n)=>{if(target!==null)out.push(`case ${n}:g.R[${p.rd}]=${HEX(target)};return;`);});
        out.push('default:g.unsupported("destino de salto no traducido");}}');
        if(p.publisher){
            const c=p.publisher;
            out.push(`static void select${i}(Game g){int slot=g.R[${c.key}],addr=g.R[${c.ptr}];`,
                `if(slot<0||slot>=${c.slots.length}||addr!=${HEX(ROM+c.map)}+slot*4||g.R[${c.state}]!=${HEX(c.field)}){`,
                'g.unsupported("fila fuera del selector de destinos ARM");return;}',
                `g.R[${c.value}]=SELECT${i}[slot];}`,
                `private static final int[] SELECT${i}={${c.slots.join(",")}};`);
        }
    });
    switches.forEach((p,i)=>{
        if(p.alternate||p.thumbInteriorVeneers?.size)return;
        out.push(`static int switchRow${i}(int i){switch(i){`);
        p.entries.forEach((value,j)=>out.push(`case ${j}:return ${HEX(value)};`));
        out.push('default:throw new IllegalStateException("fila de salto ARM no traducida");}}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeLocalArmDispatch.java"),out.join("\n")+"\n",{flag:"wx"});
};

// Exact bounded ARM register-offset switch loads. Discovering these targets
// does not resolve incoming indirect edges or classify unreferenced words.
function armCmpImmediate(op){
    if((op&0xfff0f000)>>>0!==0xe3500000)return null;
    const index=(op>>>16)&15,count=(imm(op)>>>0)+1;
    return index<13&&count>=2&&count<=64?{index,count}:null;
}
function branchDst(at,op){return at+8+((op<<8)>>6);}
function armSwitchBase(rom,at,rd){
    const w=rom.readUInt32LE(at),form=(w&0xfffff000)>>>0;
    if(form===(0xe28f0000|(rd<<12))>>>0||form===(0xe24f0000|(rd<<12))>>>0)
        return {offset:at+8+(form&0x00400000?-1:1)*imm(w),literal:null};
    if(((w&0xff7ff000)>>>0)!==((0xe51f0000|(rd<<12))>>>0))return null;
    const p=at+8+((w&0x00800000)?1:-1)*(w&4095);
    if((p&3)||p<MIN||p+4>rom.length)return null;
    return {offset:rom.readUInt32LE(p)-ROM,literal:p};
}
const ARM_SWITCH_LOAD=0xfff00070;
function armSwitchAt(rom,load){
    const w=i=>rom.readUInt32LE(i),ins=w(load),mode=(ins&ARM_SWITCH_LOAD)>>>0,
        byte=mode===0xe7d00000,baseReg=(ins>>>16)&15,index=ins&15,rd=(ins>>>12)&15,
        scale=(ins>>>7)&31;
    if((!byte&&mode!==0xe7900000)||baseReg>=13||index>=13||baseReg===index||
        (byte?rd>=13||scale>3:rd!==15||scale<2||scale>4))return null;
    let transfer=load,shift=0;
    if(byte){
        transfer+=4;
        if(transfer+4>rom.length)return null;
        const next=w(transfer);
        if(((next&0xfffff07f)>>>0)!==((0xe08ff000|rd)>>>0))return null;
        shift=(next>>>7)&31;
        if(shift<2||shift>4)return null;
    }
    function range(cmp,bounds){
        // Prove the comparison is the reaching NZCV producer, before any
        // admitted side effects. Either HI branches outside the corridor or
        // a single HI default assignment and BXHI terminate exactly that path.
        let at=cmp+4,defaultAt=null;
        if(((w(at)&0xff000000)>>>0)===0x8a000000){defaultAt=branchDst(at,w(at));at+=4;}
        else {
            if(at+8>load||((w(at)&0xfffff000)>>>0)!==0x83e00000||w(at+4)!==0x812fff1e)return null;
            at+=8;
        }
        if(at>load)return null;
        let producer=null,start=cmp;
        for(let q=at;q<load;q+=4){
            const word=w(q),base=armSwitchBase(rom,q,baseReg);
            if(base){if(producer)return null;producer=base;continue;}
            // MOV or MOVS of an immediate after the decision is harmless to
            // the already established index bound, but keep its real flags.
            const dest=(word>>>12)&15;
            if(((word&0xffef0000)>>>0)!==0xe3a00000||dest>=13||dest===index||dest===baseReg)return null;
        }
        if(!producer&&cmp>=MIN+4){
            producer=armSwitchBase(rom,cmp-4,baseReg);
            if(producer)start=cmp-4;
            // A normalized index may be built just before the CMP; the
            // comparison, not SUB flags, owns the unsigned range on the edge.
            const norm=w(cmp-4),src=(norm>>>16)&15;
            if(!producer&&cmp>=MIN+8&&src<13&&
                ((norm&0xfff0f000)>>>0)===((0xe2400000|(index<<12))>>>0)){
                producer=armSwitchBase(rom,cmp-8,baseReg);
                if(producer)start=cmp-8;
            }
        }
        if(!producer)return null;
        const {offset:table,literal}=producer,width=byte?1:4,
            end=table+((bounds.count-1)<<scale)+width,limit=transfer+4;
        const overlap=(a,b,c,d)=>a<d&&c<b;
        if(table<MIN||end>rom.length||(!byte&&(table&3))||
            overlap(table,end,start,limit)||
            (literal!==null&&(overlap(literal,literal+4,table,end)||overlap(literal,literal+4,start,limit))))return null;
        const entry=[],targets=[],{translateARM}=require("./arm.js");
        function code(at){
            return at>=MIN&&at+4<=rom.length&&!(at&3)&&
                !overlap(at,at+4,table,end)&&!overlap(at,at+4,start,limit)&&
                (literal===null||!overlap(at,at+4,literal,literal+4))&&
                w(at)!==0&&w(at)!==0xffffffff&&translateARM(w(at),ROM+at)!==null;
        }
        if(defaultAt!==null&&!code(defaultAt))return null;
        for(let i=0;i<bounds.count;i++){
            const q=table+(i<<scale),v=byte?rom.readUInt8(q):w(q),
                target=byte?transfer+8+(v<<shift):v-ROM;
            if(!code(target))return null;
            entry.push(v);targets.push(ROM+target);
        }
        return {byte,site:ROM+load,transfer:ROM+transfer,table:ROM+table,start:ROM+start,
            index,baseReg,rd,scale,shift,entries:entry,targets};
    }
    for(let cmp=load-8;cmp>=Math.max(MIN,load-24);cmp-=4){
        const bounds=armCmpImmediate(w(cmp));
        if(bounds&&bounds.index===index){
            const proof=range(cmp,bounds);
            if(proof)return proof;
        }
    }
    return null;
}
const ARM_SWITCH_SCAN_LIMIT=524288;
function boundedVisit(rom,mask,value,consume){
    // No bridge cap parameter: its old array contract conflates overflow
    // and an empty result. The uncapped API provides lazy bounded pages.
    let count=0;
    if(typeof rom.matchMaskedWords==="function"){
        let iterator=null;
        try{
            const source=rom.matchMaskedWords(mask,value,MIN,rom.length-3);
            if(!source||Array.isArray(source))return "arm-switch-paging-unavailable";
            iterator=source[Symbol.iterator]();
            let prior=MIN-4;
            for(;;){
                const item=iterator.next();
                if(item.done===true)return null;
                if(item.done!==false)return "invalid-paged-result";
                const p=item.value;
                if(!Number.isInteger(p)||p<=prior||(p&3)||p<MIN||p+4>rom.length||
                    ((rom.readUInt32LE(p)&mask)>>>0)!==value)return "invalid-paged-offset";
                prior=p;
                if(++count>ARM_SWITCH_SCAN_LIMIT)return "arm-switch-match-cap";
                if(consume(p)===false)return "arm-switch-plan-cap";
            }
        }catch(_){return "arm-switch-paging-unavailable";}
        finally{if(iterator&&typeof iterator.return==="function"){
            try{iterator.return();}catch(_){}
        }}
    }
    for(let p=MIN;p+4<=rom.length;p+=4){
        if((rom.readUInt32LE(p)&mask)>>>0!==value)continue;
        if(++count>ARM_SWITCH_SCAN_LIMIT)return "arm-switch-match-cap";
        if(consume(p)===false)return "arm-switch-plan-cap";
    }
    return null;
}
function findBoundedSwitches(rom){
    const plans=[];
    const unavailable=reason=>{
        const result=[];
        result.unavailable=reason;
        return result;
    };
    if(rom.length<MIN+4)return plans;
    for(const value of [0xe7d00000,0xe7900000]){
        const reason=boundedVisit(rom,ARM_SWITCH_LOAD,value,p=>{
            const q=armSwitchAt(rom,p);
            if(q){if(plans.length>=64)return false;plans.push(q);}
            return true;
        });
        if(reason)return unavailable(reason);
    }
    if(!plans.length)return plans;
    // Direct jumps into the interior bypass proofs. Unknown indirect
    // entrances are not marked resolved; they still face an exact address
    // and row guard. A direct unproved entry to the whole range remains valid.
    const reason=boundedVisit(rom,0x0e000000,0x0a000000,p=>{
        const op=rom.readUInt32LE(p);
        if(op>>>28===15)return true;
        const at=ROM+p,target=ROM+branchDst(p,op);
        for(const q of plans)if(target>q.start&&target<=q.transfer&&
            (at<q.start||at>q.transfer))q.alternate=true;
        return true;
    });
    return reason?unavailable(reason):plans;
}
function guardBoundedSwitch(plan,i,original){
    const {index,baseReg,table,rd,byte}=plan;
    const allowed=`R[${index}]>=0&&R[${index}]<${plan.entries.length}&&R[${baseReg}]==${HEX(table)}`;
    const read=`NativeLocalArmDispatch.switchRow${i}(R[${index}])`;
    const effectiveAddress=`R[${baseReg}]+(R[${index}]<<${plan.scale})`;
    return `if(${allowed}){${byte?`R[${rd}]=g.readProvedCartByte(${effectiveAddress},${read});`:
        plan.signedWord?`R[${rd}]=g.readProvedCartWord(${effectiveAddress},${read});`:
        `R[15]=g.readProvedCartWord(${effectiveAddress},${read})&~0x3;goto gba_dispatch;`}}else{${original}}`;
}
exports.inspectBoundedSwitchAt=armSwitchAt;
exports.findBoundedSwitches=findBoundedSwitches;
exports.guardBoundedSwitch=guardBoundedSwitch;
