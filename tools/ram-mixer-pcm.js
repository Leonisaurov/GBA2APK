"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;
const hex=v=>"0x"+(v>>>0).toString(16);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// These kernels consume signed PCM8 pairs as one signed halfword. The
// generated resource is only visible at the proved signed-sample loads;
// the ordinary bus cannot read its backing cartridge addresses.
function prepare(rom,banks){
    const sites=new Map(),groups=[];
    if(!banks?.length)return {sites,groups};
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length,
        eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v),
        r=(op,s)=>op>>>s&7;
    const literal=(p,reg)=>{
        if(!ok(p,2)||(h(p)&0xf800)!==0x4800||(reg!==undefined&&r(h(p),8)!==reg))return null;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return ok(slot,4)?{reg:r(h(p),8),slot,value:w(slot)}:null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const armSites=new Map();
    for(const bank of banks){
        const instructions=new Set(bank.instructions.filter(ins=>!ins.thumb&&ins.width===4).map(ins=>ins.offset));
        for(const off of instructions)for(const accumulate of [false,true]){
            const begin=bank.source-ROM+off,head=accumulate?4:3,words=head+25;
            if(!ok(begin,4*words)||off+4*words>bank.bytes||w(begin)!==0xe92d0ff0||
                (w(begin+4)&0xfffff000)>>>0!==0xe59f5000||w(begin+8)!==0xe1a08003||
                accumulate&&w(begin+12)!==0xe8911e00)continue;
            if(!Array.from({length:words},(_,i)=>instructions.has(off+4*i)).every(Boolean))continue;
            const mask=begin+12+(w(begin+4)&4095);
            if(!ok(mask,4)||mask<begin+4*words||mask+4>bank.source-ROM+bank.bytes||w(mask)!==4095)continue;
            const reads=[];
            for(let lane=0;lane<4;lane++){
                const at=begin+4*(head+5*lane),acc=lane+9;
                if(w(at)!==0xe0d060f2||w(at+4)!==0xe0057446||w(at+8)!==0xe1a06c06||
                    w(at+12)!==0xe1876446||w(at+16)!==
                       (accumulate?0xe0200296+((acc<<16)|(acc<<12)):0xe0000296+(acc<<16)))break;
                reads.push(at-begin+off);
            }
            const tail=begin+4*(head+20),back=accumulate?0x1affffe7:0x1affffe8;
            if(reads.length!==4||w(tail)!==0xe8a11e00||w(tail+4)!==0xe2588004||
                w(tail+8)!==back||w(tail+12)!==0xe8bd0ff0||w(tail+16)!==0xe12fff1e)continue;
            const address=bank.dest+off;
            if(!armSites.has(address))armSites.set(address,{bank,reads,accumulate,mask});
            else armSites.set(address,null);
        }
    }
    if(!armSites.size)return {sites,groups};
    function relay(call){
        const p=bl(call);
        if((p&3)||!eq(p,[0x4778,0xe7fd])||!ok(p,12)||w(p+4)!==0xe51ff004)return null;
        const kernel=armSites.get(w(p+8));
        return kernel?{...kernel,relay:p}:null;
    }
    const consumers=[];
    for(const p of find(rom,0xffff,0x6821,HEADER+52,rom.length-59)){
        // The same voice fields bound source and phase before each call.
        // Match the dataflow with both exits linked to real relocated code.
        if(!eq(p-52,[0xb5f0,0xaf03,0xb083,0x9301,0x000c,0x0005,0x2024,0x5c28,0x0081])||
            !eq(p-32,[0x9102,0x5840,0x6861,0x68a6,0x1980,0x0a00,0x68bb,0x4281,0xd804,
                0x7e20,0x2800,0xd024,0x68e0,0x0046,0x3524,0x0a30,0x6821,0x1808,
                0x2114,0x5e61,0x1109,0x9101,0x2b00,0xd007])||
            !eq(p+18,[0x9b02,0x58cb,0x0011,0x9a01])||!eq(p+30,[0xe006])||
            !eq(p+34,[0x9b02,0x58cb,0x0011,0x9a01])||!eq(p+46,[0x7828,0x0080]))continue;
        const short=relay(p+26),full=relay(p+42),
            refs=[literal(p-34,0),literal(p+16,1),literal(p+32,1)];
        if(!short||!full||short.accumulate||!full.accumulate||short.bank!==full.bank||
            refs.some(ref=>!ref))continue;
        consumers.push({start:p-52,short,full,refs});
        if(consumers.length>8)return {sites:new Map(),groups:[]};
    }
    if(!consumers.length)return {sites,groups};
    const write=(op,format,field,base,src)=>op===(format|(field<<6)|(base<<3)|src);
    const store=(op,field,base,src)=>write(op,0x6000,field/4,base,src);
    const half=(op,field,base,src)=>write(op,0x8000,field/2,base,src);
    const byte=(op,field,base,src)=>write(op,0x7000,field,base,src);
    const spLoad=(op,reg)=>(op&0xff00)===(0x9800|(reg<<8));
    const wordField=(op,field,base)=>(op&0xfff8)===(0x6000|((field/4)<<6)|(base<<3));
    const samples=new Map(),invalid=new Set();
    function admit(sample,count,start,end,delta=0){
        if(!sample||!count)return;
        const from=sample.value-ROM,n=count.value;
        if((sample.value&3)||n<8||n>0x20000||(n&1)||n<=delta||!ok(from,n)||
            [[start,end-start],[sample.slot,4],[count.slot,4]].some(([a,l])=>overlap(from,n,a,l))||
            consumers.some(c=>[[c.start,104],[c.short.relay,12],[c.full.relay,12],
            [c.short.bank.source-ROM,c.short.bank.bytes],...c.refs.map(ref=>[ref.slot,4])]
                .some(([a,l])=>overlap(from,n,a,l))))return;
        if(samples.has(from)&&(samples.get(from).bytes!==n||samples.get(from).length!==n-delta)){samples.delete(from);invalid.add(from);}
        else if(!invalid.has(from))samples.set(from,{address:sample.value,bytes:n,length:n-delta});
    }
    const candidates=find(rom,0xffc0,0x6000,HEADER+28,rom.length-30);
    for(const p of candidates){
        const op=h(p),base=r(op,3),value=r(op,0),sample=base!==value?literal(p-2,value):null;
        if(!sample)continue;
        // Inlined initializers store length, phase, gain and sample on the
        // same descriptor. Count and sample may be separated by an indexed
        // owner increment; prove its register roles instead of absolute PCs.
        const compact=(h(p-16)&0xffc0)===0x1f80;
        const sizeStore=p-(compact?14:20);
        if(ok(sizeStore-14,16)){
            const rs=r(h(sizeStore),0),count=literal(sizeStore-(compact?4:2),rs);
            const q=p-12,ls=h(q),ix=r(ls,0),stack=r(h(q+2),8),
                item=r(h(q+4),0),encodedLoad=0x5800|(ix<<6)|(stack<<3)|item;
            const owners=ok(q,10)&&(ls&0xffc0)===0x0080&&(h(q+2)&0xf800)===0xa800&&
                ix!==stack&&item!==ix&&item!==stack&&[ix,stack,item].every(reg=>reg!==base)&&
                h(q+4)===encodedLoad&&h(q+6)===(0x1c40|(item<<3)|item)&&
                h(q+8)===(0x5000|(ix<<6)|(stack<<3)|item);
            const gainAt=compact?sizeStore-10:sizeStore+2,gain=r(h(gainAt),8),
                init=compact?sizeStore-16:sizeStore-8;
            if(owners&&count&&store(h(sizeStore),4,base,rs)&&rs!==base&&gain!==base&&
                spLoad(h(gainAt),gain)&&(h(gainAt+2)&0xff00)===(0x3800|(gain<<8))&&
                half(h(gainAt+4),20,base,gain)&&ok(init,6)&&
                wordField(h(init),16,base)&&wordField(h(init+2),12,base)&&wordField(h(init+4),8,base)&&
                (!compact||h(sizeStore-2)===(0x1f80|(rs<<3)|rs)))
                admit(sample,count,init,p+2,compact?6:0);
        }
        // A second compiler schedule writes the pointer first, then
        // commits flags, length, phase and loop start with different
        // temporary registers; all stores still target that same object.
        const count=literal(p+2,value),flag=r(h(p+4),8);
        if(count&&flag!==base&&flag!==value&&h(p+4)===(0x2001|(flag<<8))&&byte(h(p+6),28,base,flag)&&
            literal(p+8,flag)&&store(h(p+10),24,base,flag)&&h(p+12)===(0x2000|(flag<<8))&&
            half(h(p+14),22,base,flag)&&store(h(p+16),4,base,value)&&store(h(p+18),8,base,flag)&&
            store(h(p+20),12,base,flag)&&spLoad(h(p+22),value)&&store(h(p+24),16,base,value))
            admit(sample,count,p-2,p+26);
    }
    const ordered=[...samples.values()].sort((a,b)=>a.address-b.address),
        valid=ordered.filter((s,i)=>ordered.every((t,j)=>i===j||!overlap(s.address,s.length,t.address,t.length)));
    if(!valid.length||valid.length>32||valid.reduce((n,s)=>n+s.bytes,0)>0x60000)return {sites,groups};
    groups.push(valid);
    for(const c of consumers)for(const k of [c.short,c.full])for(const off of k.reads)
        sites.set(`${k.bank.source}:${k.bank.dest}:${off}`,"R[6]=NativeRamMixerPcm.read0(g,R[0],R[4]); R[0]+=2;");
    return {sites,groups};
}

function emit(dir,rom,groups){
    const out=["package com.gba2apk.game;","final class NativeRamMixerPcm {"];
    for(const [id,list] of groups.entries()){
        out.push(`static int read${id}(Game g,int p,int descriptor){`,
            "if ((p&1)==0&&(descriptor&3)==0&&(descriptor>=0x02000000&&descriptor<=0x02040000-8||",
            "                                     descriptor>=0x03000000&&descriptor<=0x03008000-8)){");
        for(const [i,s] of list.entries()){
            out.push(`if(p>=${hex(s.address)}&&p<${hex(s.address+s.bytes)}&&g.rw(descriptor)==${hex(s.address)}&&g.rw(descriptor+4)==${s.length})return P${id}_${i}[(p-${hex(s.address)})>>>10].charAt(((p-${hex(s.address)})&1023)>>>1)<<16>>16;`);
        }
        out.push("}return g.ldrsh(p);}");
        for(const [i,s] of list.entries()){
            out.push(`private static final String[] P${id}_${i}={`);
            for(let off=0;off<s.bytes;off+=1024){
                const chunk=[];
                for(let at=off;at<Math.min(off+1024,s.bytes);at+=2)
                    chunk.push("\\u"+rom.readUInt16LE(s.address-ROM+at).toString(16).padStart(4,"0"));
                // Escape Java line terminators, quotes and backslashes;
                // never emit physical newline or syntax from sample values.
                const escaped=chunk.map(x=>x==="\\u000a"?"\\n":x==="\\u000d"?"\\r":
                    x==="\\u0022"?'\\"':x==="\\u005c"?"\\\\":x).join("");
                out.push(`"${escaped}",`);
            }
            out.push("};");
        }
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeRamMixerPcm.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
