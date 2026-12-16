"use strict";
// GNU crt0's Thumb word loop, reached from the ROM ARM startup branch.
// Produce only call-site-owned read plans; the original stores, flags,
// loop, writeback, and zero-size path are deliberately not replaced.
const find=require("./halfword-candidates");
const {keyRepeatStartupRecords,packedKeyRepeatStartupRecords}=require("./crt-resource-audit");
const ROM=0x08000000, MAX_BYTES=4096;
function describe(rom){
    const plans=[],fit=(p,n)=>Number.isInteger(p)&&p>=0&&p+n<=rom.length;
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p);
    const seq=(p,ops)=>fit(p,ops.length*2)&&ops.every((v,i)=>h(p+i*2)===v);
    const armB=p=>fit(p,4)&&(w(p)>>>24)===0xea?p+8+((w(p)<<8)>>6):-1;
    const bl=p=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+((h(p+2)&2047)<<1);
    };
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const first=armB(0),arm=armB(first),t=arm+0x28;
    const loop=bl(t+0x42),clear=bl(t+0x24),variant=loop-t;
    if(arm<0||!fit(arm,0x28)||w(arm)!==0xe3a00301||w(arm+4)!==0xe5800208||
        w(arm+8)!==0xe3a00012||w(arm+12)!==0xe129f000||(w(arm+16)>>>12)!==0xe59fd||
        w(arm+20)!==0xe3a0001f||w(arm+24)!==0xe129f000||(w(arm+28)>>>12)!==0xe59fd||
        w(arm+32)!==0xe28f0001||w(arm+36)!==0xe12fff10)return plans;
    if(![0x92,0x94].includes(variant)||clear!==loop-20)return plans;
    let initializer=null,mainEntry=null;
    if(variant===0x94){
        // The extra halfword is real code, not padding: require the
        // linked heap publication, common BX veneer, and reset footer.
        const tail=t+0x68,stub=clear+18,poolEnd=loop+20;
        const heapPtr=lit(tail,1),heapEnd=lit(tail+2,0),constructors=lit(tail+6,3),main=lit(tail+16,3);
        const codeRef=a=>a&&a.at>=poolEnd&&((a.value&1)||!(a.value&3))&&
            (a.value&~1)-ROM>=poolEnd&&fit((a.value&~1)-ROM,(a.value&1)?2:4);
        if(!heapPtr||!heapEnd||heapPtr.at<poolEnd||heapEnd.at<poolEnd||
           (heapPtr.value&3)||heapPtr.value<0x03000000||heapPtr.value>=0x03007ffc||
           (heapEnd.value&3)||heapEnd.value<0x02000000||heapEnd.value>0x02040000||
           !codeRef(constructors)||!codeRef(main)||constructors.value===main.value||
           !seq(tail+4,[0x6008])||bl(tail+8)!==stub||
           !seq(tail+12,[0x2000,0x2100])||
           bl(tail+18)!==stub||!seq(tail+22,[0xdf00]))return plans;
        initializer=constructors.value;
        mainEntry=main.value;
    }
    if(!lit(t,0)||!lit(t+0x10,3)||!lit(t+0x28,0)||!lit(t+0x2a,1)||!lit(t+0x32,0)||!lit(t+0x34,1)||
        !seq(t+2,[0x0140,0xd20b,0x4678,0x0140,0xd30d,0x2202,0x0612])||
        !seq(t+0x12,[0x1a9b,0x1c16,0x0091])||bl(t+0x18)!==loop+2||
        !seq(t+0x1c,[0x4730,0x2140,0x0309,0x01c8])||bl(t+0x24)!==clear||
        !seq(t+0x2c,[0x1a09])||bl(t+0x2e)!==clear||
        !seq(t+0x36,[0x1a09])||bl(t+0x38)!==clear||
        !seq(clear,[0x2203,0x1889,0x4391,0xd003,0x2200,0xc004,0x3904,0xd1fc,0x4770,0x4718])||
        !seq(loop,[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]))return plans;
    if(!lit(t+0x50,2)||!lit(t+0x52,1)||!seq(t+0x54,[0x1a53,0xd002])||
        !lit(t+0x58,2)||bl(t+0x5a)!==loop+2)return plans;
    // Prove all three fixed-layout linker-initializer callers before
    // admitting any. The separate conditional size-taking call is not
    // lowered here and continues to fail closed for cartridge bytes.
    for(const [offset,section] of [[0x3c,"data"],[0x46,"iwram"],[0x5e,"ewram"]]){
        const p=t+offset,a=lit(p,1),b=lit(p+2,2),e=lit(p+4,4);
        if(bl(p+6)!==loop||!a||!b||!e||[a,b,e].some(x=>x.at<loop+20))return [];
        const src=a.value,dst=b.value,end=e.value,n=end-dst;
        if(((src|dst|end)&3)||n<0||
            ![[0x02000000,0x02040000],[0x03000000,0x03008000]].some(([lo,hi])=>dst>=lo&&end<=hi)||
            src-ROM<loop+20||!fit(src-ROM,n))return [];
        if(variant===0x94){
            if(section==="iwram"&&dst>>>24!==3||section==="ewram"&&dst>>>24!==2||dst>>>24===3&&end>0x03007ffc)
                return [];
            if(n&&plans.some(a=>a.bytes&&(src<a.src+a.bytes&&a.src<src+n||dst<a.end&&a.dst<end)))
                return [];
        }
        plans.push({site:ROM+loop+10,link:ROM+p+11,src,dst,end,bytes:n,section,
            initializer,mainEntry,layout:variant===0x92?"legacy":"devkitarm-heap-and-constructors"});
    }
    return plans;
}
// Full newlib malloc's av_ uses two bookkeeping words followed by
// 128 fd/bk pairs. Authenticate the allocator's Thumb unlink consumer
// and all the initial cells, then regenerate the pointers arithmetically.
// This never recognizes an arbitrary array of address-looking values.
function newlibBins(rom,plan){
    const op=[0x18fb,0x001a,0x685c,0x3a08,0x4294,0xd100,null,0x2203,
        0x6863,0x68a1,0x4393,0x68e2,0x60ca,0x6091,0x2101,0x18e3,0x685a];
    const h=p=>rom.readUInt16LE(p);
    const bytes=1032,out=new Map();
    let scanned=0;
    for(const p of find(rom,0xffff,0x18fb,0xc2,plan.src-ROM-32)){
        if(++scanned>4096)return [];
        if((h(p-2)&0xff00)!==0x4f00||!op.every((word,i)=>word===null
            ?(h(p+2*i)&0xf800)===0xe000:h(p+2*i)===word))continue;
        const pool=((p+2)&~3)+4*(h(p-2)&255);
        const skip=p+16+((h(p+12)&2047)<<1);
        if(skip<=p+34||skip>=plan.src-ROM||pool+4>rom.length)continue;
        const dst=rom.readUInt32LE(pool),src=plan.src+dst-plan.dst;
        if((dst&3)||dst<plan.dst||dst+bytes>plan.end||p+34>plan.src-ROM||pool+4>plan.src-ROM)continue;
        let valid=true;
        for(let i=0;i<bytes/4;i++){
            if(rom.readUInt32LE(src-ROM+4*i)!==(i<2?0:dst+8*((i-2)>>1))){
                valid=false;break;
            }
        }
        if(valid)out.set(dst,{site:plan.site,link:plan.link,src,dst,end:dst+bytes,
            copyEnd:plan.end,kind:"newlibMallocBins"});
        if(out.size>1)return []; // No multiple-owner guess on one initializer.
    }
    return [...out.values()];
}
// Known alternate Newlib Thumb allocator roles. Neither proof depends
// on the other succeeding. Each consumes a closed GNU CRT data row.
function alternateNewlibOwners(rom,row,{header=false,bins=false}={}){
    const out=[];
    if(!header&&!bins||!row||row.section!=="data"||
        ![row.src,row.dst,row.end,row.bytes].every(Number.isInteger)||
        ((row.src|row.dst|row.end)&3)||row.dst<0x03000000||row.end>0x03007f00||
        row.bytes<8||row.end-row.dst!==row.bytes)return out;
    const limit=row.src-ROM,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    if(limit<0xc0||limit>0x200000||row.bytes>rom.length-limit)return out;
    const fit=(p,n)=>p>=0xc0&&p+n<=limit;
    const seq=(p,a)=>fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x);
    const lit=(p,r)=>{
        if(!fit(p,2)||h(p)>>>8!==(0x48|r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const br=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const cb=(p,c)=>fit(p,2)&&h(p)>>>8===(0xd0|c)?p+4+((h(p)<<24)>>23):-1;
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const off=dst=>row.src+dst-row.dst-ROM;
    const owns=(dst,size)=>dst!==null&&!(dst&3)&&dst>=row.dst&&size<=row.end-dst;
    const make=(dst,size,kind)=>({site:row.site,link:row.link,src:ROM+off(dst),dst,
        end:dst+size,copyEnd:row.end,kind});
    const hits=op=>typeof rom.matchHalfwords==="function"?rom.matchHalfwords(0xffff,op,0xc0,limit-1):
        (function*(){for(let p=0xc0;p+2<=limit;p+=2)if(h(p)===op)yield p;})();
    const addOwner=(list,dst)=>{list.push(dst);return list.length===1;};
    const overlapsWord=(word,base)=>word===base||word===base+4;
    if(header){
        const grows=[],thresholds=[];
        let scanned=0,valid=true;
        for(const k of hits(0x9200)){
            if(++scanned>1024){valid=false;break;}
            const p=k-4,base=lit(p,2),aux=lit(p+2,3);
            if(!owns(base,8)||aux===null||aux===base||!seq(k,[0x9200,0x681b,0x6812,0x18e3,0x3201,0xd100])||
                !seq(br(p+16),[0x3310,0x469a])||br(br(p+16)+4)!==p+28||
                lit(p+18,2)!==4096+15||
                !seq(p+20,[0x189b,0x0b1b,0x031b,0x469a,0x4651,0x4648]))continue;
            const grow=bl(p+32);
            const heap=lit(grow,2),bound=lit(grow+10,3);
            const wordInRam=x=>x!==null&&!(x&3)&&
                (x>=0x02000000&&x<=0x0203fffc||x>=0x03000000&&x<=0x03007efc);
            if(!seq(grow,[null,0x4684,0x6810,0x2800,0xd010,null,0x681b,0x2b00,0xd00a,
                0x1841,0x4299,0xd801,0x6011,0x4770,0x230c,0x4662,0x2001,0x6013,0x4240,0xe7f8])||
                !wordInRam(heap)||!wordInRam(bound)||heap===bound||
                overlapsWord(heap,base)||overlapsWord(bound,base))continue;
            // One exact successful grow-to-install path, with distinct
            // spills at SP+0 (base pointer) and SP+4 (accounting pointer).
            if(!seq(p+36,[0x4680,0x1c43,0xd100])||!fit(br(p+42),2)||
                !seq(p+44,[0x465b,0x18fb,0x4283,0xd900])||!fit(br(p+52),2)||
                lit(p+54,2)===base||lit(p+54,2)===null||
                !seq(p+56,[0x6811,0x4451,0x9201,0x6011,0x4283,0xd100])||!fit(br(p+68),2)||
                !seq(p+70,[0x9a00,0x6812,0x3201,0xd100]))continue;
            const writer=br(p+78);
            if(!seq(writer,[0x4642,0x9b00,0x601a])||br(writer+6)!==p+90)continue;
            grows.push({base,grow,aux});
            if(grows.length>1){valid=false;break;}
        }
        if(valid&&grows.length===1){
            const {base,grow,aux}=grows[0];scanned=0;
            for(const k of hits(0x4293)){
                if(++scanned>2048){valid=false;break;}
                const p=k-6;
                if(lit(p,3)!==base+4||!seq(p+2,[0x681b,0x6081,0x4293])||
                    !fit(p+8,14)||cb(p+8,8)!==br(p+20)||!fit(br(p+20),2)||
                    !seq(p+12,[0x4640,0x6819]))continue;
                const pad=lit(p+10,3),trim=bl(p+16);
                if(pad!==aux||pad===base||pad===base+4||
                   !seq(trim,[0xb5f0,0x46c6,0xb500,0x4688,0x0006])||bl(trim+10)<0||
                   lit(trim+14,7)!==base+8||
                   !seq(trim+16,[0x68bb,0x685d,0x2303,0x439d])||lit(trim+24,3)!==4096-17||
                   !seq(trim+26,[0x18ec,0x4643,0x1ae4,0x2380,0x0b24,0x3c01,0x0324,0x015b,
                        0x429c,0xdb07,0x2100,0x0030])||bl(trim+50)!==grow)continue;
                if(!addOwner(thresholds,base)){valid=false;break;}
            }
            // Only the canonical declared Newlib defaults. Threshold is
            // not taken from the ROM as an arbitrary tunable numeric word.
            if(valid&&thresholds.length===1&&w(off(base))===0xffffffff&&w(off(base)+4)===128*1024)
                out.push(make(base,8,"newlibAllocatorHeader"));
        }
    }
    if(bins){
        const eligible=[];
        let scanned=0,valid=true;
        for(const k of hits(0x18eb)){
            if(++scanned>1024){valid=false;break;}
            const p=k-2,base=lit(p,5),n=1032;
            if(!owns(base,n)||(base&7)||!seq(p-6,[0x2410,0x2318,0x2102])||
                !seq(k,[0x18eb,0x001a,0x685f,0x3a08,0x4297,0xd100])||
                !seq(p+16,[0x2203,0x687b,0x68b9,0x4393,0x68fa,0x60ca,0x6091]))continue;
            const alternate=br(p+14);
            if(!seq(alternate,[0x68df,0x3102,0x42bb,0xd100])||
                !seq(br(alternate+8),[0x002a,0x692f,0x3208,0x4297,0xd100])||
                br(alternate+10)!==p+16)continue;
            let exact=true;
            for(let i=0;i<258;++i)if(w(off(base)+4*i)!==(i<2?0:base+8*((i-2)>>1))){exact=false;break;}
            if(exact&&!addOwner(eligible,base)){valid=false;break;}
        }
        if(valid&&eligible.length===1){
            const plan=make(eligible[0],1032,"newlibMallocBins");
            if(!out.some(x=>x.dst<plan.end&&plan.dst<x.end))out.push(plan);
        }
    }
    return out;
}
// Experimental single mutable gain initializer. The default is untouched.
// Prove the exact aligned first word, both known literal uses, the setter's
// clamp + store and a 28x gain consumer. Derive the value from the setter,
// then require that the CRT initializer equals it; don't preserve ROM bytes.
function scalarGainWord(rom,data){
    if(!data||data.section!=="data"||data.layout!=="devkitarm-heap-and-constructors"||
        !Number.isInteger(data.bytes)||data.bytes<4||data.bytes!==data.end-data.dst||
        ((data.dst|data.src)&3)||data.dst<0x03000000||data.end>0x03007f00||
        data.src-ROM<0xc0||data.src-ROM+data.bytes>rom.length)return null;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const lit=(p,reg)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(reg<<8)))return -1;
        const q=((p+4)&~3)+(h(p)&255)*4;
        return fit(q,4)&&w(q)===data.dst?q:-1;
    };
    const seq=(p,ops)=>fit(p,2*ops.length)&&ops.every((v,i)=>h(p+2*i)===v);
    const bl=(p)=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+((h(p+2)&2047)<<1);
    };
    const a=(data.link&~1)-ROM-10;
    const startCell=lit(a+2,2),clearCell=lit(a-18,1),srcAt=data.src-ROM;
    if(startCell<0||clearCell<0)return null;
    const candidates=[];
    const codeEnd=Math.min(srcAt,rom.length);
    let probes=0;
    for(const p of find(rom,0xffff,0xb510,0xc0,codeEnd-30)){
        if(++probes>4096)return null;
        const writerCell=lit(p+2,2);
        if(writerCell<0||(h(p+4)&0xff00)!==0x2800)continue;
        const cap=h(p+4)&255;
        // Bound the domain and require the same cap at the clamp and gain.
        if(cap<1||cap>100||w(srcAt)!==cap||
            !seq(p+6,[0xdd06,0x2000|cap,0x6010])||
            !seq(p+16,[0xbc10,0xbc01,0x4700,0x43c3,0x17db,0x4018,0xe7f5]))continue;
        const reader=bl(p+12),readerCell=lit(reader,3);
        if(readerCell<0||!fit(reader,24)||reader+24>codeEnd||!seq(reader+2,[0x681b,0xb5f0,0x2b00])||
            (h(reader+8)&0xff00)!==0xdd00||
            !seq(reader+10,[0x00d8,0x1ac0,0x0080,0x0001,0x3900|cap,0x2800|cap])||
            (h(reader+22)&0xff00)!==0xdd00)continue;
        candidates.push({p,reader,writerCell,readerCell,cap});
        if(candidates.length>1)return null;
    }
    if(candidates.length!==1)return null;
    const {p,reader,writerCell,readerCell,cap}=candidates[0];
    const allowed=new Set([a+2,a-18,p+2,reader]);
    const cells=new Set([startCell,clearCell,writerCell,readerCell]);
    // Refuse additional direct references or interior addresses. This is
    // bounded pre-data evidence, not a whole-program alias claim.
    for(const q of find(rom,0xf800,0x4800,0xc0,codeEnd-1)){
        const cell=((q+4)&~3)+(h(q)&255)*4;
        if(!fit(cell,4))continue;
        const addr=w(cell);
        if(addr>=data.dst&&addr<data.dst+4&&(!allowed.has(q)||!cells.has(cell)))return null;
    }
    for(let q=0xc0;q+4<=codeEnd;q+=4){
        const addr=w(q);
        if(addr>=data.dst&&addr<data.dst+4&&!cells.has(q))return null;
    }
    return {site:data.site,link:data.link,src:data.src,dst:data.dst,end:data.dst+4,
        copyEnd:data.end,kind:"boundedMutableGain",cap};
}
// Optional initializer only. Later dynamic writes, selectors, and palette
// values are left to the original guest. Proving the title path says
// nothing about the other arm's allowed index domain.
function paletteSentinelWord(rom,data){
    if(!data||data.section!=="data"||data.layout!=="devkitarm-heap-and-constructors"||
        ![data.src,data.dst,data.end,data.bytes].every(Number.isInteger)||data.bytes<4||
        data.bytes!==data.end-data.dst||((data.src|data.dst|data.end)&3)||
        data.dst<0x03000000||data.end>0x03007f00||data.src-ROM<0xc0||
        data.bytes>rom.length-(data.src-ROM))return null;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),limit=data.src-ROM;
    const fit=(p,n)=>p>=0xc0&&p+n<=limit;
    const seq=(p,a)=>fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const lit=p=>{
        if(!fit(p,2)||(h(p)&0xf800)!==0x4800)return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{reg:(h(p)>>>8)&7,value:w(at)}:null;
    };
    const branch=(p,cond)=>{
        if(!fit(p,2))return -1;
        const x=h(p);
        if(cond===null)return (x&0xf800)===0xe000?p+4+((x<<21)>>20):-1;
        return x>>>8===(0xd0|cond)?p+4+((x<<24)>>23):-1;
    };
    const call=p=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    };
    const ldr=(to,base)=>0x6800|(base<<3)|to;
    const str=(from,base)=>0x6000|(base<<3)|from;
    const ldrh=(to,base)=>0x8800|(base<<3)|to;
    const strh=(from,base)=>0x8000|(base<<3)|from;
    function sink(p,color){
        const out=lit(p);
        if(out?.value===0x05000000&&out.reg!==color&&seq(p+2,[strh(color,out.reg),0x4770]))return true;
        if(!fit(p,8)||(h(p)&0xf8ff)!==0x20a0)return false;
        const base=(h(p)>>>8)&7;
        return base!==color&&seq(p+2,[0x04c0|(base<<3)|base,strh(color,base),0x4770]);
    }
    function titleEdge(p,color,contrast){
        if(p<0)return false;
        if(contrast===undefined){
            const c=lit(p);
            return c?.reg===color&&c.value<0x8000&&sink(p+2,color);
        }
        // Contrast has two paths within the sentinel arm: zero color
        // for nonzero contrast, otherwise read one independent ROM color.
        if(!seq(p,[0x2000|(color<<8),0x2800|(contrast<<8)]))return false;
        const target=branch(p+4,1),c=lit(p+6);
        return c?.reg===color&&c.value>=ROM+0xc0&&!(c.value&1)&&
            c.value-ROM+2<=rom.length&&seq(p+8,[ldrh(color,color)])&&
            branch(p+10,null)===target&&sink(target,color);
    }
    const readers=new Map();
    let seen=0;
    for(const p of find(rom,0xf800,0x4800,0xc0,limit-12)){
        if(++seen>16384)return null;
        const entry=lit(p),slot=entry?.value;
        if(slot===undefined||(slot&3)||slot<data.dst||slot+4>data.end)continue;
        // Match an exact LDR path, then ADD #1 setting flags and BEQ.
        let load=p+2,contrast;
        const contrastInit=lit(load);
        if(contrastInit){
            const c=contrastInit.value;
            if(contrastInit.reg===entry.reg||c<0x03000000||c>=0x03007f00||
                c>=slot&&c<slot+4)continue;
            contrast=contrastInit.reg;load+=2;
        }
        const reg=h(load)&7;
        if(h(load)!==ldr(reg,entry.reg))continue;
        let q=load+2;
        if(contrast!==undefined){
            if(reg===contrast||!seq(q,[0x7800|(contrast<<3)|contrast]))continue;
            q+=2;
        }
        if((h(q)&0xfff8)!==(0x1c40|(reg<<3)))continue;
        const target=branch(q+2,0);
        if(!titleEdge(target,reg,contrast))continue;
        readers.set(p,slot);
        if(readers.size>1)return null;
    }
    if(readers.size!==1)return null;
    const [[reader,slot]]=readers;
    const src=data.src+slot-data.dst;
    if(w(src-ROM)!==0xffffffff)return null;
    let resetSites=0;
    seen=0;
    for(const p of find(rom,0xf8ff,0x2001,0xc0,limit-10)){
        if(++seen>8192)return null;
        const reg=(h(p)>>>8)&7;
        for(const [lp,neg,store,next] of [[p-2,p+2,p+4,p+6],[p+2,p+4,p+6,p+8]]){
            const owner=lit(lp);
            if(owner?.value!==slot||owner.reg===reg||
                !seq(neg,[0x4240|(reg<<3)|reg,str(reg,owner.reg)])||
                branch(next,null)!==reader&&call(next)!==reader)continue;
            if(++resetSites>1)return null;
        }
    }
    if(resetSites!==1)return null;
    return {site:data.site,link:data.link,src,dst:slot,end:slot+4,
        copyEnd:data.end,kind:"paletteTitleSentinel"};
}
// A closed .data record with a consecutive Thumb consumer witness at
// main entry. Each LDR of an interior RAM reference must be followed by
// its word dereference. The shared base stays live and all pointees and
// unowned cells must be zero. Retain arithmetic relationships, not ROM bytes.
function zeroRecordWithRamReferences(rom,data,rows){
    if(data.bytes<8||data.bytes>MAX_BYTES||!(data.mainEntry&1))return null;
    const pc=data.mainEntry-ROM-1;
    const sourceLimit=Math.min(...rows.filter(r=>r.bytes).map(r=>r.src-ROM));
    if(pc<0xc0||pc+6>sourceLimit)return null;
    const load=rom.readUInt16LE(pc);
    if((load&0xf800)!==0x4800)return null; // LDR low base, [PC,#imm]
    const base=(load>>>8)&7,literal=((pc+4)&~3)+4*(load&255);
    if(literal<pc+8||literal+4>sourceLimit)return null;
    const array=rom.readUInt32LE(literal);
    if((array&3)||array<data.dst||array>=data.end)return null;
    const cells=new Map(),start=data.src-ROM;
    for(let pos=pc+2;cells.size<4&&pos+4<=literal;pos+=4){
        const read=rom.readUInt16LE(pos),deref=rom.readUInt16LE(pos+2);
        if((read&0xf800)!==0x6800||((read>>>3)&7)!==base)break;
        const ref=read&7;
        if(ref===base||(deref&0xffc0)!==0x6800||((deref>>>3)&7)!==ref||
           (deref&7)===ref||(deref&7)===base)break;
        const cell=array+4*((read>>>6)&31)-data.dst;
        if(cell<0||cell>=data.bytes||cells.has(cell))break;
        const target=rom.readUInt32LE(start+cell)-data.dst;
        if((target&3)||target<0||target>=data.bytes||target===cell)break;
        cells.set(cell,target);
    }
    if(!cells.size||[...cells.values()].some(target=>cells.has(target)))return null;
    for(let i=0;i<data.bytes;i+=4)
        if(!cells.has(i)&&rom.readUInt32LE(start+i)!==0)return null;
    const plan={site:data.site,link:data.link,src:data.src,dst:data.dst,end:data.end,
        copyEnd:data.end};
    const entries=[...cells].map(([cell,targetDelta])=>({cellWord:cell/4,targetDelta}));
    return entries.length===1?{...plan,kind:"zeroRecordRamReference",...entries[0]}
        :{...plan,kind:"zeroRecordRamReferences",entries};
}
// A bounded, initially nonzero index for an otherwise zeroed word table.
// Match the entry's own unsigned comparison and actual scaled load from
// that table. A comparison by itself is not evidence of table ownership.
function zeroTableWithInitialIndex(rom,data,rows){
    if(data.bytes<8||data.bytes>MAX_BYTES||!(data.mainEntry&1))return null;
    const pc=data.mainEntry-ROM-1,read16=i=>rom.readUInt16LE(i);
    const sourceLimit=Math.min(...rows.filter(r=>r.bytes).map(r=>r.src-ROM));
    if(pc<0xc0||pc+12>sourceLimit)return null;
    const baseLoad=read16(pc);
    if((baseLoad&0xf800)!==0x4800)return null;
    const base=(baseLoad>>>8)&7,literal=((pc+4)&~3)+(baseLoad&255)*4;
    if(literal<pc+16||literal+4>sourceLimit)return null;
    const table=rom.readUInt32LE(literal),read=read16(pc+2),reg=read&7;
    if((read&0xf800)!==0x6800||((read>>>3)&7)!==base||reg===base||
       (table&3)||table<data.dst||table>=data.end)return null;
    const cmp=read16(pc+4),bound=cmp&255,branch=read16(pc+6);
    if((cmp&0xff00)!==(0x2800|(reg<<8))||bound===0||
       (branch&0xff00)!==0xd800||(branch&0x80))return null; // BHI, forward only
    const fail=pc+10+(branch&255)*2;
    if(fail<pc+12||fail+2>literal)return null;
    const scale=read16(pc+8),offset=scale&7,lookup=read16(pc+10);
    if((scale&0xfff8)!==(0x0080|(reg<<3))||offset===base||
       (lookup&0xfff8)!==(0x5800|(offset<<6)|(base<<3)))return null;
    const tableEnd=table+4*(bound+1),cell=table+4*((read>>>6)&31);
    if(tableEnd>data.end||cell<tableEnd||cell>=data.end)return null;
    const start=data.src-ROM,cellByte=cell-data.dst,value=rom.readUInt32LE(start+cellByte);
    if(value===0||value>bound)return null;
    for(let i=0;i<data.bytes;i+=4)
        if(i!==cellByte&&rom.readUInt32LE(start+i)!==0)return null;
    return {site:data.site,link:data.link,src:data.src,dst:data.dst,end:data.end,
        copyEnd:data.end,kind:"zeroTableInitialIndex",cellWord:cellByte/4,value};
}
// The entire verified .data row is read as ordered halfwords and written
// to one real BG or OBJ palette bank, before any base register changes.
// Retain 5-bit RGB components instead of an opaque word/table fallback.
function startupPaletteRecord(rom,data,rows){
    if(data.bytes<4||data.bytes>32||data.bytes%4||!(data.mainEntry&1))return null;
    const pc=data.mainEntry-ROM-1,read16=i=>rom.readUInt16LE(i),n=data.bytes/2;
    const end=pc+4+4*n;
    const sourceLimit=Math.min(...rows.filter(r=>r.bytes).map(r=>r.src-ROM));
    if(pc<0xc0||end>sourceLimit)return null;
    const literal=(at)=>{
        const ins=read16(at);
        if((ins&0xf800)!==0x4800)return null;
        const pos=((at+4)&~3)+4*(ins&255);
        if(pos<end||pos+4>sourceLimit)return null;
        return {reg:(ins>>>8)&7,value:rom.readUInt32LE(pos)};
    };
    const src=literal(pc),dst=literal(pc+2);
    if(!src||!dst||src.reg===dst.reg||src.value!==data.dst||
       (dst.value&1)||dst.value<0x05000000||dst.value>=0x05000400)return null;
    const bankEnd=dst.value<0x05000200?0x05000200:0x05000400;
    if(dst.value+data.bytes>bankEnd)return null;
    const colors=[];
    for(let i=0;i<n;i++){
        const read=read16(pc+4+i*4),write=read16(pc+6+i*4),reg=read&7;
        if(read!==(0x8800|(i<<6)|(src.reg<<3)|reg)||
           write!==(0x8000|(i<<6)|(dst.reg<<3)|reg)||
           reg===src.reg||reg===dst.reg)return null;
        const color=read16(data.src-ROM+i*2);
        if(color&0x8000)return null;
        colors.push([color&31,(color>>>5)&31,(color>>>10)&31]);
    }
    return {site:data.site,link:data.link,src:data.src,dst:data.dst,end:data.end,
        copyEnd:data.end,kind:"startupPaletteRecord",colors};
}
function collect(rom,{experimentalScalarGain=false,experimentalPaletteSentinel=false,
    experimentalOversizeLegacy=false,experimentalToncPacked=false,
    experimentalNewlibHeader=false,experimentalNewlibBins=false}={}){
    const rows=describe(rom);
    // Discovering an exact linker copy does not classify its contents.
    // Do not route the newer linker layout into legacy raw-word lowering.
    // The allocator slice is generated from its separately proved schema.
    const newer=rows.some(r=>r.layout!=="legacy");
    const oversize=rows.some(r=>r.bytes>MAX_BYTES);
    // An oversized legacy bundle may use exactly the same typed owners.
    // Optional fallback never expands the raw-word limit or forwards other
    // bytes. Refuse overlapping claims rather than choosing a row order.
    if(newer||experimentalOversizeLegacy&&oversize){
        const live=rows.filter(r=>r.bytes);
        if(!newer&&live.some((r,i)=>live.slice(0,i).some(p=>
            r.src<p.src+p.bytes&&p.src<r.src+r.bytes||r.dst<p.end&&p.dst<r.end)))return [];
        const data=rows.find(r=>r.section==="data"&&r.bytes);
        if(!data)return [];
        // An all-zero .data row is a fill, not a generic cartridge word
        // source. Do not bless a partly classified row: one nonzero byte
        // requires its own typed owner. Never admit .iwram/.ewram code
        // rows on the strength of zeros in their payload.
        if(newer&&data.bytes<=MAX_BYTES){
            const at=data.src-ROM;
            let zero=true;
            for(let i=0;i<data.bytes;i+=4){
                if(rom.readUInt32LE(at+i)!==0){zero=false;break;}
            }
            if(zero)return [{site:data.site,link:data.link,src:data.src,dst:data.dst,
                end:data.end,copyEnd:data.end,kind:"zeroDataFill"}];
            const reference=zeroRecordWithRamReferences(rom,data,rows);
            if(reference)return [reference];
            const index=zeroTableWithInitialIndex(rom,data,rows);
            if(index)return [index];
            const palette=startupPaletteRecord(rom,data,rows);
            if(palette)return [palette];
        }
        const plans=newlibBins(rom,data);
        if(experimentalNewlibHeader||experimentalNewlibBins)
            for(const q of alternateNewlibOwners(rom,data,{header:experimentalNewlibHeader,bins:experimentalNewlibBins}))
                if(!plans.some(p=>p.dst<q.end&&q.dst<p.end))plans.push(q);
        const gain=experimentalScalarGain?scalarGainWord(rom,data):null;
        if(gain)plans.push(gain);
        const sentinel=experimentalPaletteSentinel?paletteSentinelWord(rom,data):null;
        if(sentinel)plans.push(sentinel);
        const row={source:data.src,destination:data.dst,bytes:data.bytes};
        const repeat=keyRepeatStartupRecords(rom,row,true);
        if(experimentalToncPacked)
            for(const dst of packedKeyRepeatStartupRecords(rom,row))repeat.add(dst);
        for(const dst of repeat){
            const src=data.src+dst-data.dst,at=src-ROM;
            // Canonical libtonc defaults only. Runtime reads and setter
            // writes are unchanged, including after pause/save/restore.
            if(rom.readUInt32LE(at)!==0x03ff0000||rom.readUInt32LE(at+4)!==0x001e3c3c||
                plans.some(p=>dst<p.end&&p.dst<dst+8))continue;
            plans.push({site:data.site,link:data.link,src,dst,end:dst+8,copyEnd:data.end,kind:"toncRepeat"});
        }
        return plans;
    }
    if(oversize)return [];
    return rows.filter(r=>r.bytes).map(({site,link,src,dst,end,bytes})=>
        ({site,link,src,dst,end,words:Array.from({length:bytes/4},(_,k)=>rom.readUInt32LE(src-ROM+4*k))}));
}
function guard(plans){
    return plans.map((p,i)=>
      `if(R[14]==${p.link}&&R[4]==${p.copyEnd??p.end}&&R[2]>=${p.dst}&&R[2]<${p.end}&&((R[2]-${p.dst})&3)==0&&R[3]==${p.copyEnd??p.end}-R[2]&&R[1]==${p.src}+(R[2]-${p.dst})){R[0]=NativeGnuCrtWords.word${i}((R[2]-${p.dst})>>>2);R[1]+=4;}else `).join("");
}
function emitJava(dir,plans){
    const fs=require("node:fs"),path=require("node:path");
    const methods=plans.map((p,i)=>p.kind==="zeroDataFill"
        ?`static int word${i}(int index){
if(index<0||index>=${(p.end-p.dst)/4})throw new IllegalStateException("Inicializador cero GNU CRT fuera de rango");
return 0;}`
        :p.kind==="zeroRecordRamReference"
        ?`static int word${i}(int index){
if(index<0||index>=${(p.end-p.dst)/4})throw new IllegalStateException("Referencia GNU CRT fuera de rango");
return index==${p.cellWord}?${p.dst}+${p.targetDelta}:0;}`
        :p.kind==="zeroRecordRamReferences"
        ?`static int word${i}(int index){
if(index<0||index>=${(p.end-p.dst)/4})throw new IllegalStateException("Referencias GNU CRT fuera de rango");
${p.entries.map(({cellWord,targetDelta})=>`if(index==${cellWord})return ${p.dst}+${targetDelta};`).join("\n")}
return 0;}`
        :p.kind==="zeroTableInitialIndex"
        ?`static int word${i}(int index){
if(index<0||index>=${(p.end-p.dst)/4})throw new IllegalStateException("Índice GNU CRT fuera de rango");
return index==${p.cellWord}?${p.value}:0;}`
        :p.kind==="startupPaletteRecord"
        ?`static int word${i}(int index){
${p.colors.reduce((lines,c,k,list)=>k%2?lines:
    lines.concat(`if(index==${k/2})return (${c[0]}|${c[1]}<<5|${c[2]}<<10)|((${list[k+1][0]}|${list[k+1][1]}<<5|${list[k+1][2]}<<10)<<16);`),[]).join("\n")}
throw new IllegalStateException("Paleta GNU CRT fuera de rango");}`
        :p.kind==="newlibMallocBins"
        ?`static int word${i}(int index){
if(index<0||index>=258)throw new IllegalStateException("Newlib malloc bin fuera de rango");
return index<2?0:${p.dst}+8*((index-2)>>>1);}`
        :p.kind==="boundedMutableGain"
        ?`static int word${i}(int index){
if(index!=0)throw new IllegalStateException("Ganancia mutable fuera de rango");
return ${p.cap};}`
        :p.kind==="paletteTitleSentinel"
        ?`static int word${i}(int index){
if(index!=0)throw new IllegalStateException("Selector de paleta fuera de rango");
return -1;}`
        :p.kind==="newlibAllocatorHeader"
        ?`static int word${i}(int index){
if(index==0)return -1;
if(index==1)return 128*1024;
throw new IllegalStateException("Cabecera Newlib fuera de rango");}`
        :p.kind==="toncRepeat"
        ?`static int word${i}(int index){
if(index==0)return 0x03ff0000;
if(index==1)return 0x001e3c3c;
throw new IllegalStateException("Tonc keypad repeat fuera de rango");}`
        :`static int word${i}(int index){switch(index){
${p.words.map((v,k)=>`case ${k}:return 0x${v.toString(16)};`).join("\n")}
default:throw new IllegalStateException("GNU CRT word fuera de rango");}}`).join("\n");
    fs.writeFileSync(path.join(dir,"NativeGnuCrtWords.java"),`package com.gba2apk.game;
final class NativeGnuCrtWords {
${methods}
}
`);
}
module.exports={describe,collect,guard,emitJava,scalarGainWord,paletteSentinelWord,alternateNewlibOwners};
