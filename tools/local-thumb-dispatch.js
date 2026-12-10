"use strict";
const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,HEX=n=>"0x"+(n>>>0).toString(16);

// The two halves of Thumb BL need not be adjacent. Keep a limited,
// explicitly connected producer path; raw 0xf8xx words are not proofs.
exports.splitThumbLink=function(rom,site,seen){
    const h=p=>rom.readUInt16LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    if(!fit(site,2))return null;
    const terminal=h(site),branch=(terminal&0xf800)===0xe000;
    const suffix=branch?site+4+((terminal<<21)>>20):site;
    if(!fit(suffix,2)||(h(suffix)&0xf800)!==0xf800)return null;
    let producer=site-2;
    while(producer>=site-8&&fit(producer,2)&&seen.has(ROM+producer)&&h(producer)===0x46c0)producer-=2;
    if(producer<site-8||!fit(producer,2)||!seen.has(ROM+producer))return null;
    const op=h(producer);
    if(!branch&&producer===site-2||(op&0xf800)!==0xf000||
        branch&&suffix>=producer&&suffix<=site)return null;
    const link=ROM+producer+4+((op<<21)>>9),offset=link-ROM+2*(h(suffix)&2047);
    if(!fit(offset,2)||offset>=producer&&offset<=site||offset===suffix)return null;
    return {producer:ROM+producer,suffix:ROM+suffix,target:(ROM+offset)|1,form:branch?"direct-branch":"linear"};
};

// Some Thumb code calls a literal address via LR, after preparing call
// arguments. Only admit an unbroken register-only suffix. This proves
// the target, not arbitrary computed LR or an alternate entry at BL low.
exports.literalThumbLink=function(rom,site,seen){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    if(!fit(site,2)||(h(site)&0xf800)!==0xf800)return null;
    const argumentPools=[];
    const touches=(p,n,lo,hi)=>p<hi&&p+n>lo;
    for(let p=site-2;p>=site-18&&fit(p,2)&&seen.has(ROM+p);p-=2){
        const op=h(p);
        if((op&0xff87)===0x4686){
            if(p===site-2||!fit(p-2,2)||!seen.has(ROM+p-2))return null;
            const reg=op>>>3&15,load=h(p-2);
            if(reg>=8||(load&0xff00)!==(0x4800|(reg<<8)))return null;
            const slot=((p+2)&~3)+4*(load&255);
            if(!fit(slot,4)||touches(slot,4,p-2,site+2))return null;
            const link=w(slot);
            if(link&1)return null; // prove only original Thumb state with an even LR base
            const q=link-ROM+2*(h(site)&2047);
            if(!fit(q,2)||touches(q,2,p-2,site+2)||touches(q,2,slot,slot+4)||
                argumentPools.some(at=>touches(q,2,at,at+4)))return null;
            return {producer:ROM+p-2,suffix:ROM+site,target:(ROM+q)|1,form:"literal-args"};
        }
        // Low-reg MOV/ADD (immediate or register) and a bounded PC
        // literal read can prepare arguments, but cannot write LR/PC.
        if((op&0xf800)===0x4800){
            const slot=((p+4)&~3)+4*(op&255);
            if(!fit(slot,4)||touches(slot,4,p,site+2))return null;
            argumentPools.push(slot);
        }else if((op&0xf800)!==0x2000&&(op&0xf800)!==0x3000&&(op&0xfe00)!==0x1800)return null;
    }
    return null;
};

// Thumb-1 libgcc case ABI: LR points to the table, r0 selects a
// case, and the helper adjusts LR itself before returning with BX.
exports.gccHelper=function(rom,start){
    if(start<0xc0||(start&1)||start+18>rom.length)return null;
    // GCC libgcc/config/arm/lib1funcs.S: __gnu_thumb1_case_si.
    // This variant reads a signed byte displacement from an aligned word,
    // with the destination in r0, not the compact helpers' r1.
    const word=[0xb403,0x4671,0x3102,0x0889,0x0080,0x0089,0x5808,0x1840,0x4686,0xbc03,0x46f7];
    if(start+word.length*2<=rom.length&&word.every((op,i)=>{
        const v=rom.readUInt16LE(start+2*i);
        return v===op||i===2&&v===0x1c89||i===7&&v===0x1808;
    }))return {start:ROM+start,end:ROM+start+word.length*2,load:ROM+start+12,scale:2,signed:true,word:true};
    const first=rom.readUInt16LE(start),scale=first===0xb403?1:0;
    const sig=scale?[0xb403,0x4671,0x0849,0x0040,0x0049,0,0x0049,0x448e,0xbc03,0x4770]:
        [0xb402,0x4671,0x0849,0x0049,0,0x0049,0x448e,0xbc02,0x4770];
    const at=4+scale;
    if(start+2*sig.length>rom.length)return null;
    for(let i=0;i<sig.length;i++)if(i!==at&&rom.readUInt16LE(start+2*i)!==sig[i])return null;
    const op=rom.readUInt16LE(start+2*at),signed=scale?0x5e09:0x5609;
    return op===signed||op===(scale?0x5a09:0x5c09)?
        {start:ROM+start,end:ROM+start+2*sig.length,load:ROM+start+2*at,scale,signed:op===signed}:null;
};

exports.gccHelperCall=function(rom,p,helper){
    if(p<0xc4||(p&1)||p+4>rom.length)return null;
    const h=x=>rom.readUInt16LE(x),first=h(p),second=h(p+2);
    if((first&0xf800)!==0xf000||(second&0xf800)!==0xf800)return null;
    const helperStart=helper.start-ROM,helperEnd=helper.end-ROM;
    if(p+4+((first<<21)>>9)+2*(second&2047)!==helperStart)return null;
    const prior=h(p-2);
    let guard=p-4, fallback;
    if((prior&0xff00)===0xd800){
        fallback=p+2+((prior<<24)>>23);
    }else if(helper.scale===1&&p>=0xc6&&h(p-4)===0xd900&&(prior&0xf800)===0xe000){
        // CMP R0,#limit; BLS directly to BL (PC is already p);
        // the other successor takes an unconditional branch to default.
        guard=p-6;
        fallback=p+2+((prior<<21)>>20);
    }else return null;
    const cmp=h(guard);
    if((cmp&0xff00)!==0x2800)return null;
    const count=(cmp&255)+1,link=p+4,table=helper.word?(link+3)&~3:link,
        step=1<<helper.scale,end=table+count*step;
    const forbidden=target=>target<0xc0||target+2>rom.length||(target&1)||
        (target>=guard&&target<end)||(target>=helperStart&&target<helperEnd);
    if(count<2||count>64||end>rom.length||forbidden(fallback)||
        (helper.scale!==1&&fallback<end)||(helperStart<end&&helperEnd>guard))return null;
    const targets=[],values=[];
    for(let i=0;i<count;i++){
        let v=helper.word?rom.readInt32LE(table+4*i):helper.scale?h(table+2*i):rom.readUInt8(table+i);
        const range=helper.scale?65536:256;
        if(!helper.word&&helper.signed&&v>=range/2)v-=range;
        const target=table+(helper.word?v:2*v);
        if(forbidden(target))return null;
        values.push(v);targets.push(ROM+target);
    }
    return {link:ROM+link+1,table:ROM+table,targets,values,scale:helper.scale,...(helper.word?{word:true}:{})};
};
function relative(rom,p){
    if(p<0xc8||p+8>rom.length)return null;
    const h=at=>rom.readUInt16LE(at),load=h(p),kind=load&0xfe00;
    if(kind!==0x5c00&&kind!==0x5a00)return null;
    const scale=kind===0x5c00?0:1,rd=load&7,base=(load>>>3)&7,
        shift=h(p-4),adr=h(p-2),cmp=h(p-8),hi=h(p-6),sum=h(p+4);
    if(base===rd||((load>>>6)&7)!==rd||(shift&0xffc7)!==((scale<<6)|rd)||
        (adr&0xff00)!==(0xa000|(base<<8))||(cmp&0xff00)!==(0x2800|(((shift>>>3)&7)<<8))||
        (hi&0xff00)!==0xd800||h(p+2)!==(0x0040|(rd<<3)|rd)||
        (sum!==(0x1800|(base<<6)|(rd<<3)|rd)&&sum!==(0x1800|(rd<<6)|(base<<3)|rd))||
        h(p+6)!==(0x4687|(rd<<3)))return null;
    const count=(cmp&255)+1,table=((p+2)&~3)+(adr&255)*4,next=p+8,
        fallback=p-2+((hi<<24)>>23),end=table+(count<<scale);
    if(count<2||count>64||table<next||table-((next+3)&~3)>8||
        end+2>rom.length||fallback<end||fallback+2>rom.length)return null;
    for(let at=next;at<table;at+=2)if(h(at)!==0&&h(at)!==0x46c0)return null;
    const targets=[],values=[];
    for(let at=table;at<end;at+=1<<scale){
        const offset=scale?h(at):rom.readUInt8(at),target=table+2*offset;
        if(target<end||target+2>rom.length||target-end>0x8000)return null;
        targets.push(ROM+target);values.push(offset);
    }
    return {rd,baseReg:base,table:ROM+table,targets,values,scale,movOffset:6,fallback:ROM+fallback};
}

// A local Thumb switch can index halfwords using a biased PC twice:
// first the data address, then a relative code address. The first
// landing closes its inline table; a real case resets the selector byte.
function pcBiasedHalfword(rom,p){
    if(p<0xca||p+8>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),load=h(p),rd=load&7,ls=0x0040|(rd<<3)|rd;
    if((load&0xf83f)!==(0x8800|(rd<<3)|rd)||h(p-2)!==(0x4478|rd)||
        h(p+2)!==ls||h(p+4)!==(0x4487|(rd<<3)))return null;
    const shift=p-(h(p-4)===0x46c0?6:4),zero=h(shift-2),reg=(zero>>>8)&7,
        byte=h(shift-4),owner=(byte>>>3)&7,field=(byte>>>6)&31;
    if(h(shift)!==ls||(zero&0xf8ff)!==0x2000||reg===rd||reg===owner||rd===owner||
        (byte&0xf807)!==(0x7800|rd))return null;
    const next=p+6,bias=p+2,table=bias+2*((load>>>6)&31),landingBias=p+8;
    if(table<next||table-next>6||table+4>rom.length)return null;
    for(let a=next;a<table;a+=2)if(h(a)!==0&&h(a)!==0x46c0)return null;
    let end=rom.length,at=table;
    const targets=[],values=[];
    for(;at<end&&values.length<16;at+=2){
        if(at+2>rom.length)return null;
        const v=h(at),target=landingBias+2*v;
        if(target<at+2||target+2>rom.length||target-table>0x1000)return null;
        end=Math.min(end,target);
        values.push(v);targets.push(ROM+target);
    }
    if(at!==end||values.length<2)return null;
    function resets(target){
        const reset=0x7000|(field<<6)|(owner<<3)|reg;
        for(let q=target-ROM,i=0;i<4&&q+2<=rom.length;i++,q+=2){
            const op=h(q),d=(op>>>8)&7;
            if(op===reset)return true;
            if((op&0xf800)===0x2000&&d!==owner&&d!==reg)continue;
            if((op&0xf800)===0x7000)continue;
            return false;
        }
        return false;
    }
    if(!targets.some(resets))return null;
    return {rd,table:ROM+table,targets,values,scale:1,movOffset:4,indexBias:ROM+bias,fallback:null};
}

// Bounded relative entries with independent address and branch PC bases.
// The serialized entries are data only: the original shift and ADD-to-PC
// still retire. The Java load uses the live effective address, so entry
// into the middle of the sequence does not inherit the precheck's index.
function boundedPcRelative(rom,p){
    if(p<0xc8||(p&1)||p+6>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),load=h(p),kind=load&0xf800,rd=load&7;
    if(kind!==0x7800&&kind!==0x8800||((load>>>3)&7)!==rd||
       h(p-2)!==(0x4478|rd)||h(p+2)!==(0x0040|(rd<<3)|rd)||
       h(p+4)!==(0x4487|(rd<<3)))return null;
    const scale=kind===0x8800?1:0,width=1<<scale,offset=((load>>>6)&31)*width;
    let q=p-4;
    if(scale){
        if(h(q)!==(0x0040|(rd<<3)|rd))return null;
        q-=2;
    }
    // Skip a bounded number of straight-line instructions which cannot
    // change the selector. MOVS may change flags only after the branch.
    for(let skipped=0;q>=0xc2&&skipped<4;skipped++){
        const op=h(q);
        if(op===0x46c0||((op&0xf800)===0x2000&&((op>>>8)&7)!==rd))q-=2;
        else break;
    }
    if(q<0xc2||(h(q)&0xff00)!==0xd800||(h(q-2)&0xff00)!==(0x2800|(rd<<8)))return null;
    const count=(h(q-2)&255)+1,fallback=q+4+((h(q)<<24)>>23);
    const indexBias=p+2,origin=p+8,table=indexBias+offset,next=p+6,end=table+count*width;
    if(count<2||count>64||table<next||table-next>6||(table&(width-1))||
        end>rom.length||fallback<end||fallback+2>rom.length)return null;
    for(let pad=next;pad+2<=table;pad+=2)if(h(pad)!==0&&h(pad)!==0x46c0)return null;
    const values=[],targets=[];
    for(let at=table;at<end;at+=width){
        const value=scale?h(at):rom.readUInt8(at),target=origin+2*value;
        if(target<end||target+2>rom.length||target-end>0x1000||(h(target)&0xf800)===0xf800)return null;
        values.push(value);targets.push(ROM+target);
    }
    return {rd,table:ROM+table,targets,values,scale,indexBias:ROM+indexBias,
        movOffset:4,fallback:ROM+fallback,unprovedTransferEntry:true,loadOffset:offset};
}

// Some GCC switches put the default continuation before the later
// case bodies. Keep the old immediate fence for ordinary tables; for the
// alternate layout require an explicit default case, a matched function
// frame, and a bounded control-flow path from every case back to its join
// or the same frame epilogue. A nearby decodable address is not enough.
function reconvergingAbsolute(rom,cmp,p,fallback,targets,pool,table,end){
    const h=q=>rom.readUInt16LE(q),fit=(q,n)=>q>=0xc0&&q+n<=rom.length,
        eq=(q,...ops)=>fit(q,ops.length*2)&&ops.every((v,i)=>h(q+2*i)===v);
    if(fallback>p+0x100||!targets.includes(ROM+fallback))return false;
    let frame=0;
    const savedHigh=new Set([0x46de,0x4657,0x464e,0x4645]);
    function splitFrame(q){
        const saved=new Set();
        for(let r=q+2;r<=Math.min(q+18,cmp-2);r+=2){
            const op=h(r);
            if(op===0xb5e0){
                if(saved.size!==savedHigh.size)return 0;
                for(let s=r+2;s<=Math.min(r+20,cmp-2);s+=2){
                    const x=h(s),form=x&0xf800;
                    if((x&0xff80)===0xb080)return x&127;
                    // Straight-line low-REG setup can read literals/RAM or
                    // publish an output before reserving locals. These forms
                    // do not branch or write SP or LR as registers.
                    if(((x&0xffc0)===0x4640&&(x&0x0038)<0x0028)||form===0||form===0x4800||form===0x5800||form===0x6000||form===0x6800)continue;
                    return 0;
                }
                return 0;
            }
            if(savedHigh.has(op)){if(saved.has(op))return 0;saved.add(op);continue;}
            // Only read/arithmetic into scratch regs or move to an
            // already saved high register before the second push.
            if((op&0xf800)===0x4800&&((op>>>8)&7)<5||
               (op&0xf800)===0x6800&&(op&7)<5||
               (op&0xf800)===0x2000&&((op>>>8)&7)<5||
               op===0x4698&&saved.has(0x4645))continue;
            return 0;
        }
        return 0;
    }
    for(let q=cmp-14;q>=Math.max(0xc0,cmp-0x1000);q-=2){
        if(h(q)!==0xb5f0)continue;
        frame=splitFrame(q);
        if(frame)break;
    }
    if(!frame)return false;
    let exit=-1;
    for(let q=p+4;q<=Math.min(rom.length-18,p+0x800);q+=2){
        if(!eq(q,0xb000|frame,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0))continue;
        const r=[0,1,2,3].find(r=>eq(q+14,0xbc00|1<<r,0x4700|r<<3));
        if(r===undefined||exit>=0)return false;
        exit=q;
    }
    if(exit<0)return false;
    const limit=p+0x800;
    const data=(q,width)=>q<pool+4&&q+width>pool||q<end&&q+width>table;
    if(targets.some(t=>t-ROM>limit)||data(exit,18))return false;
    const join=start=>{
        const todo=[start],seen=new Set();
        let joined=false;
        for(let i=0;i<todo.length;i++){
            const q=todo[i];
            // A case may reach its join and still have a different edge into
            // its table. This is known data, not a speculative code seed.
            if(data(q,2))return false;
            if(q<p+4||q>limit||seen.has(q)||!fit(q,2))continue;
            if(q===exit||q===fallback){joined=true;continue;}
            if(seen.size>=1536)return false;
            seen.add(q);
            const op=h(q),top=op&0xf800;
            if(top===0xe000){todo.push(q+4+((op<<21)>>20));continue;}
            if((op&0xf000)===0xd000){
                if((op&0x0f00)<0x0e00)todo.push(q+4+((op<<24)>>23),q+2);
                continue;
            }
            if(top===0xf000){
                if(fit(q,4)&&(h(q+2)&0xf800)===0xf800){
                    const callee=q+4+((op<<21)>>9)+2*(h(q+2)&2047);
                    if(data(q,4)||data(callee,2))return false;
                    todo.push(q+4);
                }
                continue;
            }
            if(top===0xf800||(op&0xff00)===0x4700||(op&0xfd87)===0x4487||
                (op&0xff00)===0xbd00||(op&0xfe00)===0xb400||
                (op&0xff00)===0xbc00||op===0||op===0xffff)continue;
            todo.push(q+2);
        }
        return joined;
    };
    return [...new Set(targets)].every(t=>join(t-ROM));
}

// A resident literal can point to a separate absolute address table.
// The unsigned bound and explicit local default close it; MOV PC (not
// BX) consumes even addresses without leaving Thumb state on ARM7TDMI.
function indexedAbsolute(rom,p){
    if(p<0xca||p+4>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),fit=(q,n)=>q>=0xc0&&q+n<=rom.length;
    const load=h(p),rd=load&7,base=(load>>>3)&7,ix=(load>>>6)&7;
    if(ix===base||h(p+2)!==(0x4687|(rd<<3)))return null;
    const loadFirst=(h(p-4)&0xff00)===(0x4800|(base<<8));
    const literalAt=p-(loadFirst?4:2),ld=h(literalAt),shift=h(p-(loadFirst?2:4)),selector=shift>>>3&7;
    if((ld&0xff00)!==(0x4800|(base<<8))||(shift&0xffc7)!==(0x0080|ix)||
       loadFirst&&base===selector)return null;
    const skip=h(p-6),direct=(skip&0xff00)===0xd800,cmpAt=p-(direct?8:10),cmp=h(cmpAt);
    if((cmp&0xff00)!==(0x2800|(selector<<8))||
       !direct&&(h(p-8)!==0xd900||(skip&0xf800)!==0xe000))return null;
    const n=(cmp&255)+1,fallback=p-2+(direct?((skip<<24)>>23):((skip<<21)>>20)),
        pool=((literalAt+4)&~3)+4*(ld&255);
    if(n<2||n>64||fallback<p+4||fallback>p+0x800||!fit(fallback,2)||pool<p+4||!fit(pool,4))return null;
    const baseValue=w(pool),table=baseValue-ROM,end=table+4*n;
    if((table&3)||!fit(table,4*n)||table<fallback+2&&end>cmpAt||table<pool+4&&end>pool||
       fallback<pool+4&&fallback+2>pool)return null;
    const targets=[];
    for(let i=0;i<n;i++){
        const target=w(table+4*i),off=target-ROM;
        if((off&1)||off<p+4||off>p+0x800||!fit(off,2)||
           off<pool+4&&off+2>pool||off<end&&off+2>table)return null;
        const edge=h(off);
        if((edge&0xf800)===0xf800||edge===0||edge===0xffff)return null;
        targets.push(target);
    }
    if(new Set(targets).size<2||targets.some(t=>t-ROM>fallback)&&
        (!direct||!reconvergingAbsolute(rom,cmpAt,p,fallback,targets,pool,table,end)))return null;
    return {rd,...(rd===ix?{}:{indexReg:ix}),baseReg:base,table:baseValue,targets,values:targets,scale:2,movOffset:2,fallback:ROM+fallback};
}

// A compiler may form an absolute word-table base with ADR rather than
// a pointer literal. Admit a bounded resident table after the dispatch,
// either inline (all destinations after it) or after the local default.
// The original ADR, shifts, guard and MOV PC all execute unmodified.
function indexedPcAddressAbsolute(rom,p){
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),fit=(q,n)=>q>=0xc0&&q+n<=Math.min(rom.length,0x02000000);
    if(!fit(p-8,12)||(p&1))return null;
    const op=h(p),rd=op&7,base=op>>>3&7,ix=op>>>6&7,
        isAdr=op=>(op&0xff00)===(0xa000|base<<8),
        addressFirst=isAdr(h(p-4)),adrAt=p-(addressFirst?4:2),
        adr=h(adrAt),shift=h(p-(addressFirst?2:4)),input=shift>>>3&7;
    if((op&0xfe00)!==0x5800||base===ix||!isAdr(adr)||(shift&0xffc7)!==(0x0080|ix)||
        addressFirst&&base===input||h(p+2)!==(0x4687|rd<<3))return null;
    const br=h(p-6),direct=(br&0xff00)===0xd800,guard=p-(direct?8:10);
    if(!fit(guard,2)||(h(guard)&0xff00)!==(0x2800|input<<8)||
        !direct&&(h(p-8)!==0xd900||(br&0xf800)!==0xe000))return null;
    const count=(h(guard)&255)+1,table=((adrAt+4)&~3)+4*(adr&255),
        end=table+4*count,next=p+4,
        fallback=p-2+(direct?((br<<24)>>23):((br<<21)>>20));
    if(count<2||count>64||table<next||!fit(table,4*count)||
        fallback<next||fallback>p+0x7fe||!fit(fallback,2))return null;
    const inline=table===((next+3)&~3)&&fallback>=end;
    if(inline&&table!==next&&h(next)!==0&&h(next)!==0x46c0)return null;
    if(!inline&&table<fallback+2)return null;
    const targets=[];
    for(let at=table;at<end;at+=4){
        const target=w(at),q=target-ROM;
        if(q&1||q<(inline?end:next)||q>fallback||!fit(q,2)||
            h(q)===0||h(q)===0xffff||(h(q)&0xf800)===0xf800)return null;
        targets.push(target);
    }
    if(new Set(targets).size<2)return null;
    return {rd,indexReg:ix,baseReg:base,table:ROM+table,targets,values:targets,
        scale:2,movOffset:2,fallback:ROM+fallback,originalReadOnMiss:true,
        unprovedTransferEntry:true,verifiedIndexedCartRead:true};
}

// LSL #2; CMP; BHI default (or BLS over an explicit default B);
// LDR literal; LDR word [base,index]; MOV PC. Keep the unsigned branch
// and use the original selector or the actual shifted byte displacement.
function scaledBeforeBoundAbsolute(rom,p){
    if(p<0xca||p+4>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),fit=(q,n)=>q>=0xc0&&q+n<=rom.length;
    const op=h(p),rd=op&7,base=op>>>3&7,ix=op>>>6&7,
        skip=h(p-4),direct=(skip&0xff00)===0xd800,guard=p-(direct?8:10),
        lsl=h(guard),input=lsl>>>3&7,cmp=h(guard+2),checked=cmp>>>8&7,
        ld=h(p-2);
    if((op&0xf800)!==0x5800||base===ix||(lsl&0xffc7)!==(0x0080|ix)||
        (cmp&0xf800)!==0x2800||(checked!==ix&&checked!==input)||
        !direct&&(h(p-6)!==0xd900||(skip&0xf800)!==0xe000)||
        (ld&0xff00)!==(0x4800|base<<8)||h(p+2)!==(0x4687|rd<<3))return null;
    const count=(checked===ix?(cmp&255)>>>2:cmp&255)+1,
        fallback=p+(direct?((skip<<24)>>23):((skip<<21)>>20)),pool=((p+2)&~3)+4*(ld&255);
    if(count<2||count>64||fallback<p+4||fallback>p+0x800||!fit(fallback,2)||
        pool<p+4||!fit(pool,4)||fallback>=pool&&fallback<pool+4)return null;
    const table=w(pool)-ROM,end=table+4*count;
    if((table&3)||!fit(table,4*count)||table<p+4&&end>guard||
       table<pool+4&&end>pool||table<fallback+2&&end>fallback)return null;
    const targets=[];
    for(let at=table;at<end;at+=4){
        const target=w(at),off=target-ROM;
        if((off&1)||off<p+4||off>fallback||!fit(off,2)||
           off<end&&off+2>table||off<pool+4&&off+2>pool||
           h(off)===0||h(off)===0xffff||(h(off)&0xf800)===0xf800)return null;
        targets.push(target);
    }
    if(new Set(targets).size<2)return null;
    return {rd,...(rd===ix?{}:{indexReg:ix}),baseReg:base,table:ROM+table,targets,values:targets,
        scale:2,movOffset:2,fallback:ROM+fallback,scaledBeforeBound:checked===ix?"shifted":"original",
        // An adjacency proof does not close alternate entries to the reader.
        ...(direct?{unprovedTransferEntry:true,originalReadOnMiss:true}:{})};
}

// Switch base restored from a high register; targets share a local join.
function retainedAbsolute(rom,p){
    if(p<0xce||p+4>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),fit=(q,n)=>q>=0xc0&&q+n<=rom.length;
    const inst=h(p),rd=inst&7,base=(inst>>>3)&7,ix=(inst>>>6)&7,
        restore=h(p-4),high=(restore>>>3)&15,shift=h(p-2),sel=(shift>>>3)&7;
    if(base===ix||ix===sel||base===sel||high<8||high>11||restore!==(0x4600|high<<3|base)||
        h(p+2)!==(0x4687|rd<<3)||(shift&0xffc7)!==(0x0080|ix)||
        h(p-8)!==0xd900||(h(p-6)&0xf800)!==0xe000||
        (h(p-10)&0xff00)!==(0x2800|sel<<8))return null;
    const n=(h(p-10)&255)+1,fall=p-2+((h(p-6)<<21)>>20);
    if(n<2||n>32||!fit(fall,2)||fall<p+4||fall>p+512)return null;
    let table=-1,pool=-1;
    for(let q=p-14;q>=Math.max(0xc0,p-96);q-=2){
        const ld=h(q),r=(ld>>>8)&7,at=((q+4)&~3)+4*(ld&255);
        if((ld&0xf800)!==0x4800||h(q+2)!==(0x4680|(r<<3)|(high&7))||at<=fall||!fit(at,4))continue;
        const target=w(at)-ROM;
        if((target&3)||!fit(target,4*n)||target<p+512&&target+4*n>p-96||
            target<at+4&&target+4*n>at)continue;
        if(table>=0)return null;
        table=target;pool=at;
    }
    if(table<0)return null;
    const targets=Array.from({length:n},(_,i)=>w(table+4*i)-ROM);
    const valid=q=>!(q&1)&&q>=p+4&&q<=p+512&&fit(q,2)&&!(q>=pool&&q<pool+4);
    if(!targets.includes(fall)||new Set(targets).size<2||targets.some(q=>!valid(q)||
        h(q)===0||h(q)===0xffff||(h(q)&0xf800)===0xf800))return null;
    const edge=q=>{
        const op=h(q),top=op&0xf800;
        if(top===0xe000)return [q+4+((op<<21)>>20)];
        if((op&0xf000)===0xd000)return (op&0x0f00)<0x0e00?[q+4+((op<<24)>>23),q+2]:[];
        if(top===0xf000)return valid(q+2)&&(h(q+2)&0xf800)===0xf800?[q+4]:[];
        if(top>=0xf800||(op&0xff00)===0x4700||(op&0xfd87)===0x4487||(op&0xff00)===0xbd00||
            (op&0xfe00)===0xb400||(op&0xff00)===0xbc00||op===0||op===0xffff)return [];
        return [q+2];
    };
    let join=-1;
    for(let q=fall;q<fall+24&&valid(q);){
        const next=edge(q);
        if((h(q)&0xf800)===0xe000){join=next[0];break;}
        if(next.length!==1||next[0]<=q)break;
        q=next[0];
    }
    if(!valid(join)||join>=fall||targets.includes(join))return null;
    function reaches(start){
        const seen=new Set(),todo=[start];
        for(let i=0;i<todo.length;i++){
            const q=todo[i];
            if(q===join)return true;
            if(!valid(q)||seen.has(q)||seen.size>=256)continue;
            seen.add(q);todo.push(...edge(q));
        }
        return false;
    }
    if(![...new Set(targets)].every(reaches))return null;
    const values=targets.map(q=>ROM+q);
    return {rd,indexReg:ix,baseReg:base,highBaseReg:high,selectorReg:sel,table:ROM+table,
        targets:values,values,scale:2,movOffset:2,fallback:ROM+fall,originalReadOnMiss:true};
}

// A switch can recover a resident table from its own stack frame. The
// publication is structural evidence of the candidate, not a claim of
// dominance: verify the recovered base at the actual load.
function stackTableAbsolute(rom,p){
    if(p<0xce||p+4>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),fit=(q,n)=>q>=0xc0&&q+n<=rom.length;
    const inst=h(p),dst=inst&7,base=(inst>>>3)&7,index=(inst>>>6)&7;
    if((inst&0xfe00)!==0x5800||base===index||h(p+2)!==(0x4687|dst<<3))return null;
    const a=h(p-4),b=h(p-2);
    const isLoad=x=>(x&0xff00)===(0x9800|(base<<8));
    const sl=isLoad(a)?b:isLoad(b)?a:-1,slSource=(sl>>>3)&7;
    const slPattern=(sl&0xffc7)===(0x0080|index);
    if(!slPattern||slSource===base||isLoad(a)===isLoad(b))return null;
    const slot=(isLoad(a)?a:b)&255,hi=h(p-6),split=p>=0xca&&(hi&0xf800)===0xe000&&h(p-8)===0xd900;
    const first=p-(split?10:8),cmp=h(first),limit=split?0x500:0x400;
    if((cmp&0xff00)!==(0x2800|(slSource<<8))||
       (split?slSource===index:(hi&0xff00)!==0xd800))return null;
    const count=(cmp&255)+1,fall=p-2+(split?((hi<<21)>>20):((hi<<24)>>23));
    if(count<2||count>32||(fall>=first&&fall<p+4)||fall<p-0x100||fall>p+limit||!fit(fall,2))return null;
    let table=-1,pool=-1;
    for(let q=p-12;q>=Math.max(0xc0,p-384);q-=2){
        const load=h(q),r=(load>>>8)&7;
        if((load&0xf800)!==0x4800||h(q+2)!==(0x9000|r<<8|slot))continue;
        const literal=((q+4)&~3)+4*(load&255);
        if(literal<p+4||!fit(literal,4))continue;
        const addr=w(literal)-ROM;
        if(!fit(addr,count*4)||(addr&3)||addr<=p+limit&&addr+count*4>p-384||
           addr<literal+4&&addr+count*4>literal)continue;
        if(table>=0&&table!==addr)return null;
        table=addr;pool=literal;
    }
    if(table<0)return null;
    const targets=[];
    for(let i=0;i<count;i++){
        const v=w(table+4*i),off=v-ROM;
        if((off&1)||(off<p+4&&off!==fall)||off>p+limit||!fit(off,2)||off>=pool&&off<pool+4)return null;
        const edge=h(off);
        if((edge&0xf800)===0xf800||edge===0||edge===0xffff)return null;
        targets.push(v);
    }
    if(new Set(targets).size<2)return null;
    return {rd:dst,indexReg:index,baseReg:base,table:ROM+table,targets,values:targets,
        scale:2,movOffset:2,fallback:ROM+fall,...(split?{stackOffset:slot*4,selectorReg:slSource}:{}),originalReadOnMiss:true};
}

// Bounded inline absolute words with corroborating local selector publishers.
function inlinePublishedAbsolute(rom,p){
    if(p<0xc8||p+16>rom.length)return null;
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),load=h(p),dest=load&7,
        ix=(load>>>6)&7,base=(load>>>3)&7,select=h(p-8),state=(select>>>3)&7,field=(select>>>6)&31,
        imm=h(p-6),side=(imm>>>8)&7,adr=h(p-2),sp=h(p+4),spReg=(sp>>>8)&7;
    if(base!==dest||base===ix||state===base||state===ix||state===side||side===ix||side===base||
        (select&0xf807)!==(0x7800|ix)||(imm&0xf800)!==0x2000||
        h(p-4)!==(0x0080|(ix<<3)|ix)||(adr&0xff00)!==(0xa000|(base<<8))||
        h(p+2)!==((side<<3)|ix)||(sp&0xf800)!==0x9800||spReg===dest||spReg===state||spReg===ix||
        h(p+6)!==(0x4687|(dest<<3)))return null;
    const after=p+8,table=((p+2)&~3)+4*(adr&255);
    if(table<after||table-after>6||table+8>rom.length)return null;
    for(let q=after;q<table;q+=2)if(h(q)!==0&&h(q)!==0x46c0)return null;
    let end=rom.length,at=table;
    const targets=[],values=[];
    for(;at<end&&values.length<16;at+=4){
        if(at+4>rom.length)return null;
        const raw=w(at),q=(raw&~1)-ROM;
        if(!(raw&1)||q<at+4||q-table>0x400||q+2>rom.length||
            h(q)===0||h(q)===0xffff||(h(q)&0xf800)===0xf800)return null;
        end=Math.min(end,q);targets.push(ROM+q);values.push(raw);
    }
    if(at!==end||values.length<2||new Set(targets).size<2)return null;
    const published=new Set();
    for(const target of targets){
        let q=target-ROM,value=-1,reg=-1;
        for(let n=0;n<5&&q>=end&&q-table<=0x400&&q+2<=rom.length;n++,q+=2){
            const op=h(q);
            if((op&0xf800)===0x2000){
                reg=(op>>>8)&7;value=op&255;if(reg===state)break;
            }else if((op&0xf800)===0x7000){
                if(reg>=0&&op===(0x7000|(field<<6)|(state<<3)|reg)){
                    if(value>=values.length)return null;
                    published.add(value);break;
                }
                if(((op>>>3)&7)!==state||((op>>>6)&31)===field)break;
            }else if((op&0xf800)===0xe000){
                const to=q+4+((op<<21)>>20);if(to<=q)break;
                q=to-2;
            }else break;
        }
    }
    if(published.size<2)return null;
    return {rd:dest,indexReg:ix,baseReg:base,table:ROM+table,targets,values,scale:2,movOffset:6,fallback:null};
}

// Two selectors in the same framed draw corridor share five resident
// jump targets. The late cases all call the same helper with the same
// stack-owned receiver, and branch back to the common default/join.
// Prove both tables together; neither an even pointer nor adjacency
// alone makes the data executable.
function pairedDrawAbsolute(rom,p){
    const h=q=>rom.readUInt16LE(q),w=q=>rom.readUInt32LE(q),
        fit=(q,n)=>q>=0xc0&&q+n<=rom.length,
        eq=(q,...ops)=>fit(q,2*ops.length)&&ops.every((op,j)=>h(q+2*j)===op),
        overlap=(p,n,q,m)=>p<q+m&&q<p+n;
    const cond=(at,c)=>fit(at,2)&&(h(at)&0xff00)===(0xd000|c<<8)?at+4+((h(at)<<24)>>23):-1;
    const b=at=>fit(at,2)&&(h(at)&0xf800)===0xe000?at+4+((h(at)<<21)>>20):-1;
    const bl=at=>fit(at,4)&&(h(at)&0xf800)===0xf000&&(h(at+2)&0xf800)===0xf800?
        at+4+((h(at)<<21)>>9)+2*(h(at+2)&2047):-1;
    function lit(p,reg){
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|reg<<8))return null;
        const pool=((p+4)&~3)+4*(h(p)&255);
        return fit(pool,4)?{pool,value:w(pool)}:null;
    }
    function pair(a){
        const j=a+32,fall=cond(a-6,8);
        if(!fit(a-10,46)||(h(a-10)&0xff00)!==0x9b00||!eq(a-8,0x2b04)||
            fall<j+4||fall>j+0x100||fall!==cond(j-6,8)||!fit(fall,2)||
            !eq(a-2,0x009b,0x58d3,0x469f,0x4643,0x681a,0x23a6,0x011b,0x58d3,0x2b04)||
            cond(j-16,1)!==fall||!eq(j-12,0x681b,0x3b01,0x2b04)||!eq(j-2,0x009b,0x58d3,0x469f))return null;
        const left=lit(a-4,2),right=lit(j-4,2),selector=lit(j-14,3);
        if(!left||!right||!selector||(selector.value&3)||selector.value<0x03000000||selector.value>0x03007ffc)return null;
        const tiles=[left,right].map(x=>x.value-ROM),stack=4*(h(a-10)&255);
        if((tiles[0]&3)||tiles[1]!==tiles[0]+20||!fit(tiles[0],40)||
            overlap(tiles[0],40,a-10,fall-a+12)||
            [left,right,selector].some(x=>overlap(x.pool,4,a-10,fall-a+2)||overlap(x.pool,4,tiles[0],40)))return null;
        const targets=Array.from({length:5},(_,i)=>w(tiles[0]+4*i));
        if(targets.some((x,i)=>x!==w(tiles[1]+4*i))||new Set(targets).size!==5||targets[0]-ROM+8!==fall)return null;
        const first=targets[0]-ROM,helper=bl(first+4),receiver=h(first+2);
        if((receiver&0xff00)!==0x9800||((receiver&255)*4)===stack||!fit(helper,2)||
            (h(helper)&0xfe00)!==0xb400)return null;
        if(!targets.every((t,i)=>{
            const q=t-ROM,source=lit(q,1);
            if((q&1)||q<j+4||q>j+0x800||!source||!fit(source.value-ROM,1)||
                !eq(q+2,receiver)||bl(q+4)!==helper||
                [left,right,selector,source].some(m=>overlap(m.pool,4,q,i===0?8:10))||
                overlap(tiles[0],40,q,i===0?8:10)||overlap(tiles[0],40,source.pool,4))return false;
            return i===0||q>fall&&b(q+8)===fall;
        }))return null;
        const info=a===p?{selectorStack:stack}:{selectorWord:selector.value};
        return {rd:3,baseReg:2,table:ROM+(a===p?tiles[0]:tiles[1]),targets,values:targets,scale:2,
            movOffset:2,fallback:ROM+fall,originalReadOnMiss:true,...info};
    }
    return pair(p)??pair(p-32);
}

exports.inspectScaledBeforeBound=scaledBeforeBoundAbsolute;
exports.inspectIndexedPcAddress=indexedPcAddressAbsolute;
exports.inspectBoundedPcRelative=boundedPcRelative;

// Owns only the partition of data before the switch table, never a
// new executable entry. The caller supplies independently established
// literal accesses for this exact transfer. Re-decode them here so an
// adjacent slot, fabricated offset, or partial word cannot be admitted.
function partitionOwnedPrefix(h,p,cmp,next,pool,selector,receipt){
    const aligned=(next+3)&~3,loads=receipt?.loads;
    if(cmp<0xc4||!Array.isArray(loads)||loads.length<1||loads.length>8||
       (h(cmp-4)&0xffc7)!==(0x0600|selector)||
       h(cmp-2)!==(0x0e00|(selector<<3)|selector))return null;
    const slots=new Set(),code=new Set(),pad=x=>x===0||x===0x46c0;
    for(const access of loads){
        if(!access)return null;
        const {site,slot}=access;
        if(!Number.isInteger(site)||!Number.isInteger(slot)||(site&1)||(slot&3)||
           site<Math.max(0xc0,p-128)||site>=cmp-4||slot<aligned||slot+4>pool||
           code.has(site)||slots.has(slot))return null;
        const load=h(site);
        if((load&0xf800)!==0x4800||((site+4)&~3)+4*(load&255)!==slot||
           pad(h(slot))&&pad(h(slot+2)))return null;
        slots.add(slot);code.add(site);
    }
    if(pool-aligned-4*slots.size>8)return null;
    for(let at=next;at<pool;at+=2)if(!slots.has(at&~3)&&!pad(h(at)))return null;
    return slots;
}

// Two independently used WRAM constants before an inline Thumb switch:
// a pointer-cell load feeding a byte store through its live object pointer,
// and a direct byte selector. Only classify their two literal slots; the
// live dereference, store, compare and MOV PC are still original code.
function objectPublishBytePrefix(h,w,cmp,next,pool,selector){
    if(cmp<0xce)return null;
    const selectorAt=cmp-4,ld=h(selectorAt),r=ld>>>8&7,byte=h(cmp-2);
    const slot=(at,op)=>((at+4)&~3)+4*(op&255),aligned=(next+3)&~3;
    const selectorSlot=slot(selectorAt,ld),field=byte>>>6&31;
    const wram=(addr,width)=>addr>=0x02000000&&addr<=0x02040000-width||
        addr>=0x03000000&&addr<=0x03008000-width;
    if((ld&0xf800)!==0x4800||(byte&0xf83f)!==(0x7800|r<<3|selector)||
        selectorSlot<aligned||selectorSlot+4>pool)return null;
    const state=w(selectorSlot);
    if(!wram(state,field+1))return null;
    const matches=[];
    for(let p=selectorAt-8,skip=0;p>=0xc0&&skip<=3;p-=2,skip++){
        const load=h(p),base=load>>>8&7,read=h(p+2),obj=read&7,add=h(p+4),store=h(p+6),
            source=store&7,offset=add&255,writeField=store>>>6&31,ptrSlot=slot(p,load);
        if((load&0xf800)===0x4800&&read===(0x6800|base<<3|obj)&&
            (add&0xff00)===(0x3000|obj<<8)&&offset>0&&
            store===(0x7000|writeField<<6|obj<<3|source)&&source!==base&&source!==obj&&
            ptrSlot>=aligned&&ptrSlot+4<=pool&&ptrSlot!==selectorSlot){
            const ptr=w(ptrSlot);
            if(!(ptr&3)&&wram(ptr,4)&&(state+field<ptr||state+field>=ptr+4))
                matches.push([ptrSlot,selectorSlot]);
        }
        if(skip===3||p<0xc2)break;
        const gap=h(p+6);
        // These straight-line low-register ALU forms cannot branch, modify
        // memory, or consume a third pool slot. CMP replaces their flags.
        if((gap&0xf800)!==0x2000&&(gap&0xffc0)!==0x1c00&&(gap&0xffc0)!==0x4040)break;
    }
    return matches.length===1?matches[0]:null;
}
exports.inspect=function(rom,p,receipt){
    if(p<0xc6||(p&1)||p+4>rom.length)return null;
    const h=at=>rom.readUInt16LE(at),w=at=>rom.readUInt32LE(at);
    if((h(p)&0xf800)===0x5800)return indexedAbsolute(rom,p)??indexedPcAddressAbsolute(rom,p)??scaledBeforeBoundAbsolute(rom,p)??retainedAbsolute(rom,p)??stackTableAbsolute(rom,p)??pairedDrawAbsolute(rom,p)??inlinePublishedAbsolute(rom,p)??relative(rom,p);
    if((h(p)&0xf800)===0x7800)return boundedPcRelative(rom,p);
    if((h(p)&0xf800)===0x8800)return boundedPcRelative(rom,p)??pcBiasedHalfword(rom,p);
    const shift=h(p-6),literal=h(p-4),sum=h(p-2),rd=shift&7;
    const form=literal&0xf800,adr=form===0xa000;
    if((shift&0xffc0)!==0x0080||(form!==0x4800&&!adr))return null;
    const base=(literal>>>8)&7;
    if(base===rd||
       (sum!==(0x1800|(base<<6)|(rd<<3)|rd)&&sum!==(0x1800|(rd<<6)|(base<<3)|rd))||
       h(p)!==(0x6800|(rd<<3)|rd)||h(p+2)!==(0x4687|(rd<<3)))return null;
    const pool=(p&~3)+4*(literal&255),next=p+4;
    if(pool<next||pool+(adr?8:12)>rom.length)return null;
    const extended=pool-((next+3)&~3)>8;
    const selector=(shift>>>3)&7;
    let cmpAt=-1,fallback=null;
    if(p>=0xca&&(h(p-8)&0xff00)===0xd800&&(h(p-10)&0xff00)===(0x2800|(selector<<8))){
        cmpAt=p-10;fallback=p-4+((h(p-8)<<24)>>23);
    }else if(p>=0xcc&&(h(p-8)&0xf800)===0xe000&&h(p-10)===0xd900&&
        (h(p-12)&0xff00)===(0x2800|(selector<<8))){
        cmpAt=p-12;fallback=p-4+((h(p-8)<<21)>>20);
    }
    const owned=extended&&!adr&&fallback!==null?partitionOwnedPrefix(h,p,cmpAt,next,pool,selector,receipt):null;
    if(extended&&!owned)return null;
    // LDRB-based switches may place a second, proven RAM literal alongside
    // the table pointer. Permit exactly its controlled word, not arbitrary
    // bytes in the local constant pool.
    let prefixLiteral=-1,rowLiteral=-1;
    // Signed workspace bytes frequently carry an explicit zero index:
    // LDR base; MOV offset,#0; LDRSB selector,[base,offset]; keep base.
    if(cmpAt>=0xc8){
        const a=cmpAt-8,l=h(a),b=(l>>>8)&7,z=h(a+2),r=(z>>>8)&7,
            keep=h(a+6),poolAt=((a+4)&~3)+4*(l&255);
        if((l&0xf800)===0x4800&&(z&0xf8ff)===0x2000&&r!==b&&
            h(a+4)===(0x5600|r<<6|b<<3|selector)&&
            (keep&0xfff8)===(0x1c00|b<<3)&&(keep&7)!==selector&&
            poolAt>=next&&poolAt+4<=pool){
            const addr=w(poolAt);
            if(addr>=0x02000000&&addr<0x02040000||addr>=0x03000000&&addr<0x03008000)
                prefixLiteral=poolAt;
        }
    }
    for(const save of [0,2]){
        const a=cmpAt-save-4;
        if(cmpAt<0||a<0xc0)continue;
        const producer=h(a),load=h(a+2),reg=(producer>>>8)&7,offset=(load>>>6)&31;
        const slot=((a+4)&~3)+4*(producer&255);
        if(save){
            const preserve=h(a+4);
            if((preserve&0xffc0)!==0x1c00||((preserve>>>3)&7)!==reg||(preserve&7)===selector||
                reg===selector)continue; // ADD low register,#0 copies the RAM base.
        }
        if((producer&0xf800)===0x4800&&(load&0xf800)===0x7800&&((load>>>3)&7)===reg&&
            (load&7)===selector&&slot>=next&&slot+4<=pool){
            const ptr=w(slot),effective=ptr+offset;
            if(ptr>=0x02000000&&effective<0x02040000||ptr>=0x03000000&&effective<0x03008000){
                prefixLiteral=slot;break;
            }
        }
    }
    // Some switches use a one-based unsigned byte from a ROM-literal
    // WRAM record, subtract its first enum value, then guard the range.
    // The original LDRB, subtract, compare and default branch stay live.
    if(prefixLiteral<0&&cmpAt>=0xc6){
        const a=cmpAt-6,producer=h(a),load=h(a+2),subtract=h(a+4),reg=(producer>>>8)&7,
            offset=(load>>>6)&31,slot=((a+4)&~3)+4*(producer&255);
        if((producer&0xf800)===0x4800&&(load&0xf800)===0x7800&&((load>>>3)&7)===reg&&
            (load&7)===selector&&(subtract&0xff00)===(0x3800|(selector<<8))&&(subtract&255)>0&&
            slot>=next&&slot+4<=pool){
            const ptr=w(slot),last=ptr+offset;
            if((ptr>=0x02000000&&last<0x02040000)||(ptr>=0x03000000&&last<0x03008000))prefixLiteral=slot;
        }
    }
    // A local switch over a signed halfword in a dynamic work RAM row:
    // LDR base literal; ADD row,base,index; MOV offset,#0; LDRSH index.
    // Only identify the separate RAM-base pool word. The live RAM read is
    // untouched and the table still uses the effective address at the load.
    let signedRowPrefix=false;
    if(prefixLiteral<0&&cmpAt>=0xc8&&fallback!==null){
        const q=cmpAt-8,load=h(q),add=h(q+2),mov=h(q+4),read=h(q+6),
            base=(load>>>8)&7,row=add&7,x=(add>>>3)&7,y=(add>>>6)&7,z=(mov>>>8)&7,
            at=((q+4)&~3)+4*(load&255);
        if((load&0xf800)===0x4800&&(add&0xfe00)===0x1800&&x!==y&&
            (x===base||y===base)&&row!==z&&(mov&0xf8ff)===0x2000&&
            read===(0x5e00|(z<<6)|(row<<3)|selector)&&at>=next&&at+4<=pool){
            const ptr=w(at);
            if(!(ptr&1)&&(ptr>=0x02000000&&ptr<=0x0203fffe||ptr>=0x03000000&&ptr<=0x03007ffe)){
                prefixLiteral=at;signedRowPrefix=true;
            }
        }
    }
    // A compact indexed row variant takes one live signed halfword.
    // Admit its isolated WRAM base literal, not the mutable row value.
    if(prefixLiteral<0&&cmpAt>=0xc0+20&&fallback!==null&&h(cmpAt+2)===0xd900&&
        (h(cmpAt+4)&0xf800)===0xe000){
        const q=cmpAt-20,push=h(q),narrow=h(q+2),ux=h(q+4),
            scale=h(q+6),times5=h(q+8),times40=h(q+10),ldr=h(q+12),rowAdd=h(q+14),
            mov=h(q+16),read=h(q+18);
        const temp=narrow&7,idx=ux&7,scaled=scale&7,off=times40&7,base=(ldr>>>8)&7,
            row=rowAdd&7,offsetReg=(mov>>>8)&7,field=mov&255,
            at=((q+16)&~3)+4*(ldr&255);
        const sum=(ins,x,y,d)=>x!==y&&(ins===(0x1800|x<<6|y<<3|d)||ins===(0x1800|y<<6|x<<3|d));
        if((push&0xff00)===0xb500&&row>=4&&(push&(1<<row))&&
            [temp,idx,scaled,off,base,offsetReg,selector].every(r=>r<4)&&
            narrow===(0x0600|temp)&&ux===(0x0e00|temp<<3|idx)&&
            scale===(0x0080|idx<<3|scaled)&&sum(times5,idx,scaled,scaled)&&
            times40===(0x00c0|scaled<<3|off)&&(ldr&0xf800)===0x4800&&sum(rowAdd,base,off,row)&&
            (mov&0xf800)===0x2000&&field<40&&!(field&1)&&
            read===(0x5e00|offsetReg<<6|row<<3|selector)&&at>=next&&at+4<=pool){
            const ptr=w(at),end=ptr+40*256;
            if((ptr&3)===0&&(ptr>=0x02000000&&end<=0x02040000||ptr>=0x03000000&&end<=0x03007ffc)){
                prefixLiteral=at;signedRowPrefix=true;
            }
        }
    }
    // A separated 40-byte row derivation has two live signed reads.
    // The first permits an in-place zero-to-initial update; the second,
    // not the saved value or the row base, drives the unsigned switch.
    // Classify only that independent pool word, never lower the RAM path.
    if(prefixLiteral<0&&cmpAt>=0xc0+42&&fallback!==null&&h(cmpAt+2)===0xd900&&
        (h(cmpAt+4)&0xf800)===0xe000){
        const q=cmpAt-42,push=h(q),inMask=h(q+2),ux=h(q+4),
            lsl=h(q+6),mulAdd=h(q+8),times8=h(q+10),load=h(q+12),add=h(q+14),
            saveA=h(q+16),saveB=h(q+20),oldOffset=h(q+24),keep=h(q+28),
            seed=h(q+34),newOffset=h(q+38);
        const norm=inMask&7,index=ux&7,scaled=lsl&7,off=times8&7,base=(load>>>8)&7,row=add&7,
            left=saveA&7,right=saveB&7,old=(oldOffset>>>8)&7,saved=keep&7,newReg=(newOffset>>>8)&7;
        const sum=(ins,x,y,d)=>x!==y&&(ins===(0x1800|x<<6|y<<3|d)||ins===(0x1800|y<<6|x<<3|d));
        const wordAt=((q+16)&~3)+4*(load&255);
        const field=oldOffset&255;
        if((push&0xff00)===0xb500&&[row,index,left,right].every(r=>r>=4&&(push&(1<<r)))&&
            new Set([row,index,left,right]).size===4&&
            (inMask&0xffc0)===0x0600&&ux===(0x0e00|norm<<3|index)&&
            lsl===(0x0080|index<<3|scaled)&&sum(mulAdd,scaled,index,scaled)&&
            times8===(0x00c0|scaled<<3|off)&&off!==base&&(load&0xf800)===0x4800&&sum(add,off,base,row)&&
            saveA===(0x1c00|row<<3|left)&&h(q+18)===(0x3000|left<<8|12)&&
            saveB===(0x1c00|row<<3|right)&&h(q+22)===(0x3000|right<<8|14)&&
            (oldOffset&0xff00)===(0x2000|old<<8)&&field<40&&!(field&1)&&
            h(q+26)===(0x5e00|old<<6|row<<3|selector)&&keep===(0x1c00|base<<3|saved)&&
            ![row,index,left,right,selector].includes(saved)&&
            h(q+30)===(0x2800|selector<<8)&&h(q+32)===0xd101&&
            (seed&0xff00)===(0x2000|selector<<8)&&(seed&255)<=(h(cmpAt)&255)&&
            h(q+36)===(0x8000|field<<5|row<<3|selector)&&
            newOffset===(0x2000|newReg<<8|field)&&
            h(q+40)===(0x5e00|newReg<<6|row<<3|selector)&&
            ![norm,scaled,off,base,old,saved,newReg,selector].some(r=>r>=4)&&
            old!==base&&selector!==base&&newReg!==selector&&wordAt>=next&&wordAt+4<=pool){
            const ptr=w(wordAt),end=ptr+40*256;
            if((ptr&3)===0&&(ptr>=0x02000000&&end<=0x02040000||ptr>=0x03000000&&end<=0x03007ffc)){
                prefixLiteral=wordAt;signedRowPrefix=true;
            }
        }
    }
    // Another GCC layout keeps a separate RAM status pointer in this pool.
    // Prove its indexed flag check, including the common default branch,
    // before allowing the unrelated literal to sit beside the table.
    if(prefixLiteral<0&&cmpAt>=0xd2&&fallback!==null){
        const a=cmpAt-18,producer=h(a),reg=(producer>>>8)&7,shift=h(a+2),index=shift&7,
            add=h(a+4),address=add&7,load=h(a+6),flag=load&7,preserve=h(a+10),sub=h(a+16);
        const slot=((a+4)&~3)+4*(producer&255),branch=h(a+14);
        if((producer&0xf800)===0x4800&&(shift&0xffc0)===0x0080&&reg!==index&&
            (add===(0x1800|(reg<<6)|(index<<3)|address)||
                add===(0x1800|(index<<6)|(reg<<3)|address))&&
            (load&0xfff8)===(0x7800|(address<<3))&&flag!==reg&&address!==reg&&
            h(a+8)===(0x07c0|(flag<<3)|flag)&&(preserve&0xfff8)===(0x1c00|(reg<<3))&&
            (preserve&7)!==flag&&(preserve&7)!==((sub>>>3)&7)&&
            h(a+12)===(0x2800|(flag<<8))&&(branch&0xff00)===0xd000&&
            a+18+((branch<<24)>>23)===fallback&&(sub&0xffc7)===(0x1e40|selector)&&
            slot>=next&&slot+4<=pool){
            const ptr=w(slot);
            if(ptr>=0x02000000&&ptr+16<=0x02040000||ptr>=0x03000000&&ptr+16<=0x03008000)
                prefixLiteral=slot;
        }
    }
    if(prefixLiteral<0&&cmpAt>=0xca)for(const save of [0,2]){
        const q=cmpAt-10-save;
        if(q<0xc0)continue;
        const load=h(q),mov=h(q+2),lsl=h(q+4),add=h(q+6),byte=h(q+8),
            base=(load>>>8)&7,idx=(mov>>>8)&7,dst=add&7,c=(add>>>3)&7,d=(add>>>6)&7,
            shift=(lsl>>>6)&31,slot=((q+4)&~3)+4*(load&255);
        if(save){
            const copy=h(q+10);
            if((copy&0xfff8)!==(0x1c00|(base<<3))||(copy&7)===selector||
                base===selector||base===dst)continue;
        }
        if((load&0xf800)===0x4800&&(mov&0xf800)===0x2000&&idx!==base&&
            (lsl&0xf83f)===(idx<<3|idx)&&shift<=6&&(add&0xfe00)===0x1800&&
            (c===base&&d===idx||c===idx&&d===base)&&byte===(0x7800|(dst<<3)|selector)){
            if(slot>=next&&slot+4<=pool){
                const root=w(slot),addr=root+((mov&255)<<shift);
                if(root>=0x02000000&&addr<0x02040000||root>=0x03000000&&addr<0x03008000){
                    prefixLiteral=slot;
                    // Another local literal can be shared with an adjacent
                    // 40-byte record calculation (index * 5 * 8 + RAM base).
                    // Require the complete calculation and a distinct slot.
                    if(q>=0xca){
                        const a=h(q-10),b=h(q-8),c=h(q-6),d=h(q-4),e=h(q-2);
                        const scaled=a&7,from=(a>>>3)&7,rowOffset=c&7,r=(d>>>8)&7,out=e&7;
                        const at=((q-4+4)&~3)+4*(d&255);
                        if((a&0xffc0)===0x0080&&scaled!==from&&r!==rowOffset&&
                            (b===(0x1800|(from<<6)|(scaled<<3)|scaled)||
                             b===(0x1800|(scaled<<6)|(from<<3)|scaled))&&
                            c===(0x00c0|(scaled<<3)|rowOffset)&&(d&0xf800)===0x4800&&
                            (e===(0x1800|(r<<6)|(rowOffset<<3)|out)||
                             e===(0x1800|(rowOffset<<6)|(r<<3)|out))&&at>=next&&at+4<=pool&&at!==slot){
                            const row=w(at);
                            if((row&3)===0&&(row>=0x02000000&&row+40<=0x02040000||
                                row>=0x03000000&&row+40<=0x03008000))rowLiteral=at;
                        }
                    }
                    break;
                }
            }
        }
    }
    // The index may be a byte of a mutable workspace object. Prove
    // both local pool words through the actual LDR/dereference/add/LDRB
    // sequence; neither pool word is admitted merely because it is nearby.
    if(prefixLiteral<0&&cmpAt>=0xca){
        const a=cmpAt-10,first=h(a),deref=h(a+2),second=h(a+4),add=h(a+6),byte=h(a+8),
            r=(first>>>8)&7,ptr=deref&7,s=(second>>>8)&7,d=add&7,
            x=(add>>>3)&7,y=(add>>>6)&7;
        const addr=((a+4)&~3)+4*(first&255),offs=((a+8)&~3)+4*(second&255);
        if((first&0xf800)===0x4800&&(second&0xf800)===0x4800&&ptr!==s&&
            (deref&0xfff8)===(0x6800|(r<<3))&&(add&0xfe00)===0x1800&&
            (x===ptr&&y===s||x===s&&y===ptr)&&
            (byte&0xf83f)===(0x7800|(d<<3)|selector)&&addr!==offs&&
            addr>=next&&addr+4<=pool&&offs>=next&&offs+4<=pool){
            const slot=w(addr),disp=w(offs);
            if((slot&3)===0&&disp+((byte>>>6)&31)<=0xffff&&
                (slot>=0x02000000&&slot<=0x0203fffc||slot>=0x03000000&&slot<=0x03007ffc)){
                prefixLiteral=addr;rowLiteral=offs;
            }
        }
    }
    let objectPublishPrefix=false;
    if(cmpAt>=0xc0&&fallback!==null&&!adr){
        const slots=objectPublishBytePrefix(h,w,cmpAt,next,pool,selector);
        if(slots&&rowLiteral<0&&(prefixLiteral<0||prefixLiteral===slots[1])){
            [prefixLiteral,rowLiteral]=slots;
            objectPublishPrefix=true;
        }
    }
    // Arithmetic immediately before a bounded switch can use a second local
    // constant. Accept only a proven sign-subtraction literal, with the
    // equivalent shift width fixed by its direct consumer.
    if(prefixLiteral<0&&cmpAt>=0xc6)for(let q=cmpAt-6;q>=Math.max(0xc0,cmpAt-28);q-=2){
        const load=h(q),addition=h(q+2),extraction=h(q+4),r=(load>>>8)&7,d=addition&7,
            x=(addition>>>3)&7,y=(addition>>>6)&7,shift=(extraction>>>6)&31,
            slot=((q+4)&~3)+4*(load&255);
        if((load&0xf800)!==0x4800||(addition&0xfe00)!==0x1800||x===y||x!==r&&y!==r||
            (extraction&0xf800)!==0x0800||((extraction>>>3)&7)!==d||shift<8||shift>24||
            slot<next||slot+4>pool)continue;
        if(w(slot)!==((-(1<<shift))>>>0))continue;
        prefixLiteral=slot;break;
    }
    // A framed routine may preserve and clear one WRAM field before
    // switching on its already normalized argument. The bounded case
    // table is unchanged; prove the one extra, aligned pool word via both
    // of its same-field accesses and the called record initializer.
    if(prefixLiteral<0&&cmpAt>=0xd2&&fallback!==null){
        const q=cmpAt-12,begin=q-6,head=h(begin),load=h(q),baseReg=(load>>>8)&7,
            fieldRead=h(q+2),keep=fieldRead&7,zeroOp=h(q+4),zero=(zeroOp>>>8)&7,
            field=(fieldRead>>>6)&31,slot=((q+4)&~3)+4*(load&255),hi=h(q+8),lo=h(q+10);
        if(selector>=4&&keep>=4&&selector!==keep&&(head&0xff00)===0xb500&&
            (head&((1<<selector)|(1<<keep)))===((1<<selector)|(1<<keep))&&
            h(begin+2)===0x0600&&h(begin+4)===(0x0e00|selector)&&
            (load&0xf800)===0x4800&&baseReg!==zero&&baseReg!==keep&&baseReg!==selector&&
            (fieldRead&0xf838)===(0x6800|(baseReg<<3))&&field>0&&
            (zeroOp&0xf8ff)===0x2000&&zero!==selector&&zero!==keep&&
            h(q+6)===(0x6000|(field<<6)|(baseReg<<3)|zero)&&
            (hi&0xf800)===0xf000&&(lo&0xf800)===0xf800&&slot>=next&&slot+4<=pool){
            const addr=w(slot),callee=q+12+((hi<<21)>>9)+2*(lo&2047);
            if(!(addr&3)&&(addr>=0x02000000&&addr+4*field+4<=0x02040000||
                addr>=0x03000000&&addr+4*field+4<=0x03008000)&&
                callee>=0xc0&&callee+20<=rom.length&&(h(callee)&0xff00)===0xb500&&
                (h(callee+2)&0xff00)===0x4b00&&(h(callee+4)&0xff00)===0x4800&&
                (h(callee+6)&0xff00)===0x4a00&&
                [0x8811,0x6800,0x1840,0x6018,0x8850,0x8098].every((op,i)=>h(callee+8+2*i)===op))
                prefixLiteral=slot;
        }
    }
    for(let at=next;at<pool;at+=2)
        if(!owned?.has(at&~3)&&at!==prefixLiteral&&at!==prefixLiteral+2&&at!==rowLiteral&&at!==rowLiteral+2&&
            h(at)!==0&&h(at)!==0x46c0)return null;
    const table=pool+(adr?0:4);
    if(!adr&&w(pool)!==ROM+table)return null;
    const n=cmpAt>=0?(h(cmpAt)&255)+1:(w(table)-ROM-table)/4;
    const end=table+4*n;
    // The proved CMP immediate bounds the complete 8-bit index domain.
    // An otherwise unguarded structural table still uses the smaller cap.
    if(!Number.isInteger(n)||n<2||n>(cmpAt>=0?256:64)||end+2>rom.length)return null;
    if(fallback!==null&&(fallback<end||fallback+2>rom.length||fallback-end>0x8000))return null;
    const targets=[];
    for(let at=table;at<end;at+=4){
        const target=w(at)-ROM;
        if(target<0xc0||(target&1)||target+2>rom.length||target-end>0x8000)return null;
        if(target<end){
            // A bounded switch may reuse a small preceding return-value
            // stub. Allow only MOV immediate; B to an in-range executable
            // position beyond the table, not arbitrary backward data.
            if(cmpAt<0||target<cmpAt-96||target+4>cmpAt||(h(target)&0xf800)!==0x2000||
                (h(target+2)&0xf800)!==0xe000)return null;
            const dest=target+6+((h(target+2)<<21)>>20);
            if(dest<end||dest+2>rom.length||dest-end>0x8000)return null;
        }
        targets.push(ROM+target);
    }
    if(objectPublishPrefix&&(Math.min(...targets)!==ROM+end||new Set(targets).size<2||
        targets.some(t=>{const at=t-ROM,edge=h(at);return edge===0||edge===0xffff||(edge&0xf800)===0xf800;})))
        return null;
    return {rd,table:ROM+table,targets,fallback:fallback===null?null:ROM+fallback,
        ...(signedRowPrefix||owned||objectPublishPrefix?{unprovedTransferEntry:true,effectiveReadOnMiss:true}:{})};
};

const owner=i=>"B"+(i>>>5);
exports.owner=owner;
exports.emit=function(dir,plans,helpers=[]){
    const out=["package com.gba2apk.game;","final class NativeLocalThumbDispatch {"];
    plans.forEach((p,i)=>{
        // Keep the Java constant pool and per-class source size bounded
        // without dropping later, independently proved switch sites.
        if((i&31)===0)out.push(`static final class ${owner(i)} {`);
        const shift=p.values?p.scale:2,mask=(1<<shift)-1;
        const baseGuard=p.baseReg===undefined?"":`g.R[${p.baseReg}]!=${HEX(p.table)}||`;
        const retained=p.highBaseReg===undefined?"":`g.R[${p.highBaseReg}]!=${HEX(p.table)}||g.R[${p.selectorReg}]!=(delta>>>2)||`;
        const stack=p.stackOffset===undefined?"":`g.R[${p.selectorReg}]!=(delta>>>2)||(g.R[13]&3)!=0||`+
            `!((g.R[13]>=0x02000000&&g.R[13]<=0x02040000-${p.stackOffset+4})||(g.R[13]>=0x03000000&&g.R[13]<=0x03008000-${p.stackOffset+4}))||g.copyStackWord(${p.stackOffset})!=${HEX(p.table)}||`;
        const selector=p.selectorStack!==undefined?`(g.R[13]&3)!=0||`+
            `!((g.R[13]>=0x02000000&&g.R[13]<=0x02040000-${p.selectorStack+4})||(g.R[13]>=0x03000000&&g.R[13]<=0x03008000-${p.selectorStack+4}))||`+
            `g.copyStackWord(${p.selectorStack})!=(delta>>>2)||`:p.selectorWord!==undefined?
            `g.rw(${HEX(p.selectorWord)})!=((delta>>>2)+1)||`:"";
        out.push(`static void target${i}(Game g){int delta=g.R[${p.indexReg??p.rd}]${p.indexBias!==undefined?"-"+HEX(p.indexBias):p.values?"":"-"+HEX(p.table)};`,
            `if(${baseGuard}${retained}${stack}${selector}delta<0${mask?`||(delta&${mask})!=0`:""}||delta>=${p.targets.length<<shift}){`,
            p.loadOffset!==undefined
                ?`g.R[${p.rd}]=g.${p.scale?"ldrh":"rb"}(g.R[${p.rd}]+${p.loadOffset});return;}`
                :p.effectiveReadOnMiss
                ?`g.R[${p.rd}]=g.rw(g.R[${p.rd}]);return;}`
                :p.originalReadOnMiss
                ?`g.R[${p.rd}]=g.rw(g.R[${p.baseReg}]+delta);return;}`
                :'g.unsupported("selector fuera de la tabla de destinos Thumb");return;}',
            `switch(delta>>>${shift}){`);
        (p.values||p.targets).forEach((target,n)=>{
            const value=p.loadOffset===undefined?HEX(target):
                `g.${p.scale?"readProvedCartHalf":"readProvedCartByte"}(g.R[${p.rd}]+${p.loadOffset},${HEX(target)})`;
            out.push(`case ${n}:g.R[${p.rd}]=${p.effectiveReadOnMiss?
                `g.readProvedCartWord(g.R[${p.rd}],${value})`:p.verifiedIndexedCartRead?`g.readProvedCartWord(g.R[${p.baseReg}]+delta,${value})`:value};return;`);
        });
        out.push('default:throw new AssertionError("selector Thumb");}}');
        if((i&31)===31||i+1===plans.length)out.push("}");
    });
    helpers.forEach((h,i)=>{
        out.push(`static void helper${i}(Game g){switch(g.R[14]){`);
        for(const c of h.calls.values()){
            out.push(`case ${HEX(c.link)}:if(g.R[1]==${HEX(c.table)})switch(g.R[0]){`);
            c.values.forEach((v,n)=>out.push(`case ${n<<c.scale}:g.R[${c.word?0:1}]=${v};return;`));
            out.push("default:break;}break;");
        }
        out.push('default:break;}g.unsupported("selector fuera del helper de destinos Thumb");}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeLocalThumbDispatch.java"),out.join("\n")+"\n",{flag:"wx"});
};
