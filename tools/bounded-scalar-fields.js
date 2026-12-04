"use strict";

// A small forward proof, reset at every basic block. A candidate must keep
// the provenance of an explicitly loaded literal pointer; an arbitrary
// register or a computed code address does not make ROM data readable.
module.exports=function boundedScalarFields(rom){
    const ROM=0x08000000,fit=(off,n)=>off>=0xc0&&off+n<=rom.length;
    const u32=n=>n>>>0;
    const make=(value,pointer=false,depth=0)=>({value:u32(value),pointer,depth});
    const hex=v=>"0x"+u32(v).toString(16)+"u";
    const rotated=op=>{const b=op&255,s=(op>>>8&15)*2;return u32((b>>>s)|(b<<(32-s)));};
    return function block(){
        const facts=Array(15).fill(null),scratch=new Map();
        const invalidate=()=>{facts.fill(null);scratch.clear();};
        const set=(rd,val)=>{
            if(rd===13)scratch.clear();
            if(rd<15)facts[rd]=val;else invalidate();
        };
        const copy=(rd,rs,delta=0)=>{
            const f=facts[rs];
            set(rd,f&&f.depth<8&&Math.abs(delta)<=255?make(f.value+delta,f.pointer,f.depth+1):null);
        };
        const offsetBy=(rd,rs,ri,subtract)=>{
            const v=facts[ri];
            if(v&&!v.pointer)copy(rd,rs,subtract?-v.value:v.value);
            else if(!subtract&&facts[rs]&&!facts[rs].pointer)copy(rd,ri,facts[rs].value);
            else set(rd,null);
        };
        const literal=(rd,off)=>{
            if((off&3)||!fit(off,4)){set(rd,null);return;}
            const value=rom.readUInt32LE(off);
            set(rd,make(value,fit(value-ROM,1)));
        };
        const field=(off,rd,rn,delta,width,signed=false,idx=null)=>{
            const owner=facts[rn], index=idx===null?null:facts[idx];
            const d=idx===null?delta:index?.value;
            // Do not carry arbitrary field bytes forward as pointers.
            set(rd,null);
            if(!owner?.pointer||d===undefined||Math.abs(d)>255)return null;
            const at=u32(owner.value+d)-ROM;
            if(!fit(at,width)||(at&(width-1))||at<off+4&&at+width>off)return null;
            const raw=width===1?rom.readUInt8(at):width===2?rom.readUInt16LE(at):rom.readUInt32LE(at);
            const shift=32-8*width,v=signed?(raw<<shift)>>shift:raw;
            if(width===4&&v>0xffff)return null; // no code/asset pointers or byte blobs
            const guard=`R[${rn}]==${hex(owner.value)}`+(idx===null?"":`&&R[${idx}]==${hex(d)}`);
            return {guard,assignment:`R[${rd}]=${hex(v)};`,address:ROM+at,width};
        };
        function thumb(off,op){
            const family=op&0xf800,rd=op&7,rn=op>>>3&7;
            if(family===0x4800){literal(op>>>8&7,((off+4)&~3)+4*(op&255));return null;}
            if((op&0xffc0)===0){copy(rd,rn);return null;} // LSL #0 / MOVS
            if((op&0xff00)===0x4600){
                const dest=rd|(op>>>4&8);
                if(dest>=13)invalidate();else copy(dest,op>>>3&15);
                return null;
            }
            if((op&0xfc00)===0x1800){offsetBy(rd,rn,op>>>6&7,!!(op&0x200));return null;}
            if((op&0xf000)===0x9000){
                const r=op>>>8&7,slot=(op&255)*4;
                if(op&0x800)set(r,scratch.get(slot)??null);
                else scratch.set(slot,facts[r]);
                return null;
            }
            if(family===0x2000){set(op>>>8&7,make(op&255));return null;}
            if(family===0x3000||family===0x3800){const r=op>>>8&7;copy(r,r,(family===0x3800?-1:1)*(op&255));return null;}
            if((op&0xfc00)===0x1c00){copy(rd,rn,((op&0x200)?-1:1)*(op>>>6&7));return null;}
            const width=family===0x7800?1:family===0x8800?2:family===0x6800?4:0;
            if(width)return field(off,rd,rn,(op>>>6&31)*width,width);
            if((op&0xf000)===0x5000){
                const k=op>>>9&7, w=[0,0,0,1,4,2,1,2][k];
                if(w)return field(off,rd,rn,0,w,k===3||k===7,op>>>6&7);
            }
            invalidate();return null;
        }
        function arm(off,op){
            const rd=op>>>12&15,rn=op>>>16&15;
            if((op>>>28)!==14||rd===15){invalidate();return null;}
            // Word-aligned ARM spill/reload with no writeback. Keep the
            // slot signed and invalidate it if the stack pointer moves.
            if((op&0x0f6f0000)===0x050d0000){
                const offset=op&4095,slot=(op&0x800000)?offset:-offset;
                if((offset&3)||offset>1020){invalidate();return null;}
                if(op&0x100000)set(rd,scratch.get(slot)??null);
                else scratch.set(slot,facts[rd]);
                return null;
            }
            if((op&0x0f7f0000)===0x051f0000){literal(rd,off+8+((op&0x800000)?1:-1)*(op&4095));return null;}
            if((op&0x0fef0ff0)===0x01a00000){if(rd===13)invalidate();else copy(rd,op&15);return null;}
            if((op&0x0fef0000)===0x03a00000){set(rd,make(rotated(op)));return null;}
            const math=op&0x0fe00000;
            if(math===0x02800000||math===0x02400000){copy(rd,rn,(math===0x02400000?-1:1)*rotated(op));return null;}
            if(rn<15&&(op&0x0f300000)===0x05100000)
                return field(off,rd,rn,((op&0x800000)?1:-1)*(op&4095),op&0x400000?1:4);
            if(rn<15&&(op&0x0f700090)===0x01500090&&(op&0x60))
                return field(off,rd,rn,((op&0x800000)?1:-1)*((op>>>4&0xf0)|(op&15)),(op&0x60)===0x40?1:2,!!(op&0x40));
            invalidate();return null;
        }
        return {thumb,arm};
    };
};

// A compiler can expand a local array initializer into multiple matching
// LDM/STM pairs. Here the input is admitted as a typed catalog of C-string
// references, never as an arbitrary array of 32-bit ROM words.
module.exports.stringPointerCopies=function stringPointerCopies(rom){
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),ROM=0x08000000;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const hex=v=>"0x"+(v>>>0).toString(16)+"u",sites=new Map(),plans=[];
    const rangesOverlap=(a,n,b,m)=>a<b+m&&b<a+n;
    function move(op){
        if((op&0xff00)===0x4600){
            const dst=(op&7)|(op>>>4&8),src=op>>>3&15;
            return dst<13&&src<13?{dst,src}:null;
        }
        if((op&0xffc0)===0||(op&0xffc0)===0x1c00)return {dst:op&7,src:op>>>3&7};
        return null;
    }
    function backwards(first,reg,stack){
        let delta=0;
        for(let q=first-2;q>=Math.max(0xc0,first-384);q-=2){
            const op=h(q),m=move(op);
            if(reg<8&&(op&0xff00)===((stack?0xa800:0x4800)|reg<<8)){
                if(stack)return {base:4*(op&255)+delta,site:q};
                const pool=((q+4)&~3)+4*(op&255);
                return fit(pool,4)?{base:w(pool)-ROM+delta,pool,site:q}:null;
            }
            if(m?.dst===reg){reg=m.src;continue;}
            if(reg<8&&(op&0xff00)===(0x3000|reg<<8)&&(op&3)===0){
                delta+=op&255;if(delta>512)break;continue;
            }
            if((op&0xf800)===0xf800&&q>=0xc2&&(h(q-2)&0xf800)===0xf000){
                if(reg<4||reg>11)break;
                q-=2;continue;
            }
            // A callee-saved high alias can be installed before a
            // branch. The emitted guard still checks the actual address
            // (or the current stack and displacement) at every read.
            if(reg>=8&&reg<=11&&(op&0xf000)!==0x4000)continue;
            if(!preservesArgument(op,reg))break;
        }
        return null;
    }
    // Larger functions can keep a local stack address in a saved register
    // across a branch diamond, calls, loops and embedded literal pools.
    // Follow only the instructions in a bounded graph rooted at an
    // independently recognized entry; a linear scan cannot tell data
    // halfwords from actual assignments.
    const MAX_FRAME_SPAN=0x1000,MAX_FRAME_STEPS=0x4000;
    let longEntries=null;
    function entryPoints(){
        if(longEntries)return longEntries;
        longEntries=new Set();
        const init=require("./thumb-callback-catalog").initArrayCallbacks(rom);
        for(const t of init.targets)if(t&1)longEntries.add(t-ROM-1);
        for(const p of find(rom,0xf800,0xf000,0xc0,rom.length-3)){
            const low=h(p+2);if((low&0xf800)!==0xf800)continue;
            const q=p+4+((h(p)<<21)>>9)+2*(low&2047);
            if(fit(q,2)&&(h(q)&0xff00)===0xb500&&p!==q)longEntries.add(q);
        }
        return longEntries;
    }
    function activeFrame(entry,first){
        if((h(entry)&0xff00)!==0xb500)return null;
        let extra=false;
        for(let p=entry+2;p<first&&p<=entry+16;p+=2){
            const op=h(p),alias=move(op);
            if((op&0xff80)===0xb080&&(op&127))return {begin:p+2,bytes:4*(op&127)};
            if(!extra&&(op&0xfe00)===0xb400&&(op&255)){
                extra=true;continue;
            }
            // The saved-register prologue may copy high registers to low
            // ones (or LR) before pushing them in a second group.
            if((op&0xff00)===0x4600&&(alias?.dst<8&&alias.src>=8||
                ((op&7)|(op>>>4&8))===14&&(op>>>3&15)<13))continue;
            return null;
        }
        return null;
    }
    function longStack(first,dst,size){
        const results=[];
        for(const entry of entryPoints()){
            if(entry>=first||entry<first-MAX_FRAME_SPAN)continue;
            const frame=activeFrame(entry,first);
            if(!frame||frame.bytes<size)continue;
            const {begin,bytes}=frame,facts=new Map(),pending=[],wide=new Set(),used=new Set();
            const merge=(p,input)=>{
                if(p<begin||p>first||(p&1)||wide.has(p))return false;
                const old=facts.get(p);
                if(!old){facts.set(p,input.slice());pending.push(p);return true;}
                let changed=false;
                for(let r=0;r<13;r++)if(old[r]!==null&&old[r]!==input[r]){
                    old[r]=null;changed=true;
                }
                if(changed)pending.push(p);
                return true;
            };
            merge(begin,Array(13).fill(null));let failed=false,steps=0;
            const done=()=>{failed=true;};
            while(pending.length&&!failed){
                if(++steps>MAX_FRAME_STEPS){done();break;}
                const p=pending.pop();
                if(p===first)continue;
                used.add(p);
                const state=facts.get(p).slice(),op=h(p),fmt=op&0xf800,lo=op&7,rd=op>>>8&7,
                    rn=op>>>3&7,sub=!!(op&0x200),alias=move(op);
                // Nonnegative facts are SP-relative frame offsets; small
                // integers use -(n+1), never an alias that can authorize an
                // address on its own. Both merge only by exact agreement.
                const set=(reg,value)=>{
                    if(reg>=13){done();return;}
                    state[reg]=Number.isInteger(value)&&value>=-bytes-1&&value<=bytes?value:null;
                };
                const scalar=value=>Number.isInteger(value)&&value>=0&&value<=bytes?-value-1:null;
                const addImmediate=(fact,k)=>fact===null?null:fact<0?scalar(-fact-1+k):
                    fact+k>=0?fact+k:null;
                const combine=(left,right,minus)=>{
                    if(left===null||right===null)return null;
                    if(right>=0){
                        if(minus)return left>=0?scalar(left-right):null;
                        return left<0?addImmediate(right,-left-1):null;
                    }
                    return addImmediate(left,(-right-1)*(minus?-1:1));
                };
                const step=(q=p+2)=>{if(!merge(q,state))done();};
                if(fmt===0xf000){
                    if(p+4>first||(h(p+2)&0xf800)!==0xf800||facts.has(p+2)||used.has(p+2)){
                        done();continue;
                    }
                    wide.add(p+2);
                    const callee=p+4+((op<<21)>>9)+2*(h(p+2)&2047);
                    if(!fit(callee,2)||callee>=entry&&callee<=first){done();continue;}
                    // A returning call may clobber volatile argument facts.
                    // Nonvolatile aliases still need the live SP+offset
                    // check at each original memory read.
                    for(const r of [0,1,2,3,12])state[r]=null;
                    step(p+4);continue;
                }
                if(fmt===0xe000){step(p+4+((op<<21)>>20));continue;}
                if((op&0xf000)===0xd000&&((op>>>8)&15)<14){
                    step(p+4+((op<<24)>>23));step();continue;
                }
                if((op&0xff00)===0x4600){
                    const rawDst=lo|(op>>>4&8),rawSrc=op>>>3&15;
                    if(rawDst===14){step();continue;} // LR is not a frame fact.
                    if(rawDst===15||rawDst===13){done();continue;}
                    set(rawDst,rawSrc===13?0:alias?state[alias.src]:null);
                }else if(alias)set(alias.dst,state[alias.src]);
                else if(fmt===0xa800)set(rd,4*(op&255));
                else if(fmt===0x3000||fmt===0x3800){
                    set(rd,addImmediate(state[rd],(fmt===0x3000?1:-1)*(op&255)));
                }else if((op&0xfc00)===0x1c00){
                    set(lo,addImmediate(state[rn],(sub?-1:1)*(op>>>6&7)));
                }else if((op&0xfc00)===0x1800){
                    set(lo,combine(state[rn],state[op>>>6&7],sub));
                }else if((op&0xfc00)===0x4400){
                    const k=(op>>>8)&3,r=lo|(op>>>4&8);
                    if(k===0&&r!==14)set(r,null);
                    else if(k===3){done();continue;}
                }else if(fmt<=0x1800)set(lo,null);
                else if(fmt===0x2000)set(rd,scalar(op&255));
                else if([0x4800,0xa000].includes(fmt))set(rd,null);
                else if(fmt===0x2800){}
                else if((op&0xfc00)===0x4000){
                    if(![8,10,11].includes(op>>>6&15))set(lo,null);
                }else if((op&0xf000)===0x5000){
                    if((op>>>9&7)>=3)set(lo,null);
                }else if((op&0xe000)===0x6000||(op&0xf000)===0x8000){
                    if(op&0x0800)set(lo,null);
                }else if((op&0xf000)===0x9000){
                    if(op&0x0800)set(rd,null);
                }else if((op&0xf000)===0xc000&&(op&255)){
                    set(rd,null);
                    if(op&0x0800)for(let r=0;r<8;r++)if(op&(1<<r))set(r,null);
                }else {done();continue;} // unknown control flow or SP mutation
                step();
            }
            const base=facts.get(first)?.[dst];
            if(!failed&&base!==undefined&&base!==null&&base>=0&&(base&3)===0&&base+size<=bytes)
                results.push({base,site:entry,frame:bytes});
        }
        return results.length===1?results[0]:null;
    }
    for(const first of find(rom,0xf800,0xc800,0xc2,rom.length-3)){
        const multi=h(first),store=h(first+2),mask=multi&255,src=multi>>>8&7,dst=store>>>8&7;
        if((store&0xf8ff)!==(0xc000|mask)||src===dst||mask&(1<<src|1<<dst))continue;
        const list=m=>Array.from({length:8},(_,r)=>r).filter(r=>m&(1<<r));
        const registers=list(mask);
        if(registers.length<2||registers.length>5)continue;
        const rd=backwards(first,src,false);
        if(!rd)continue;
        const source=rd.base,sourcePool=rd.pool;
        let q=first,burstWords=0;
        const bursts=[];
        for(;bursts.length<8&&fit(q,4)&&h(q)===multi&&h(q+2)===store;q+=4){
            bursts.push({q,start:burstWords,registers});
            burstWords+=registers.length;
        }
        const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((op,i)=>h(p+2*i)===op);
        // One real compiler shape builds exactly four labels: three in
        // one LDM/STM and one scalar pair. Its framed stack and saved
        // literal provenance are stronger than a bare short burst.
        const compact=bursts.length===1&&multi===0xcb13&&store===0xc213&&
            eq(first-0x34,0xb5f0,0x464e,0x46de,0x4657,0x4645,0xb5e0,0x4680,0xb0b9)&&
            (h(first-8)>>>8)===0x4b&&eq(first-6,0xaa0c,0x4699,0x3350)&&
            eq(first+4,0x681b,0x6013,0x2300,0xae02,0x9603,0x9602,0x60b3,0x9501,0xaf0c,0x2020);
        if(!compact&&bursts.length<2||bursts.length===8&&fit(q,4)&&h(q)===multi&&h(q+2)===store)continue;
        // Some initializers end a run with a final LDM/STM of fewer
        // registers, rather than scalar LDR/STR pairs. The tail must use
        // the same advancing bases and exactly the same strict subset
        // on both sides, preserving ascending ARM register-list order.
        const copyContinuation=p=>fit(p,4)&&((h(p)&0xff00)===(0xc800|src<<8)||
            (h(p+2)&0xff00)===(0xc000|dst<<8))&&(h(p)&0xf800)===0xc800&&(h(p+2)&0xf800)===0xc000;
        const narrow=copyContinuation(q);
        if(narrow){
            const last=h(q)&255,words=list(last);
            if(bursts.length>=8||words.length<2||words.length>=registers.length||(last&~mask)||
                h(q)!==(0xc800|src<<8|last)||h(q+2)!==(0xc000|dst<<8|last)||copyContinuation(q+4))continue;
            bursts.push({q,start:burstWords,registers:words});
            burstWords+=words.length;q+=4;
        }
        const tail=[];
        while(!narrow&&fit(q,4)&&tail.length<registers.length-1){
            const load=h(q),rd=load&7,save=h(q+2),off=tail.length;
            if(load!==(0x6800|off<<6|src<<3|rd)||save!==(0x6000|off<<6|dst<<3|rd)||
                rd===dst||tail.some(t=>t.rd===src))break;
            tail.push({q,rd});q+=4;
        }
        const count=burstWords+tail.length,bytes=4*count;
        if(count<4||count>32||(source&3)||!fit(source,bytes)||
            rangesOverlap(source,bytes,sourcePool,4)||plans.length===64)continue;
        const wr=backwards(first,dst,true)??longStack(first,dst,bytes);
        if(!wr||compact&&(count!==4||wr.base!==48))continue;
        if(compact){wr.frame=4*0x39;wr.site=first-0x34;}
        const stack=wr.base,origin=Math.min(wr.site,rd.site);
        if(rangesOverlap(source,bytes,origin,q-origin))continue;
        const words=[],strings=[],distinct=new Set();
        let abbreviation=false;
        for(let i=0;i<count;i++){
            const addr=w(source+4*i),at=addr-ROM;
            let len=0,letters=0,text="";
            while(len<80&&fit(at+len,1)){
                const ch=rom.readUInt8(at+len);
                if(ch<32||ch>126)break;
                if(ch>=65&&ch<=90||ch>=97&&ch<=122)letters++;
                text+=String.fromCharCode(ch);len++;
            }
            // Admit one two-letter abbreviation only within a larger,
            // independently proved mixed-burst catalog of real labels.
            const short=narrow&&count>=8&&len===2&&letters===2&&!abbreviation;
            if((len<3&&!short)||letters<2||len===80||!fit(at,len+1)||rom.readUInt8(at+len)!==0||
                rangesOverlap(at,len+1,source,bytes)||rangesOverlap(at,len+1,origin,q-origin)||
                rangesOverlap(at,len+1,sourcePool,4))break;
            let readable=len+1;
            while((at+readable)%4!==0&&fit(at+readable,1)&&rom.readUInt8(at+readable)===0&&
                !rangesOverlap(at+readable,1,source,bytes)&&!rangesOverlap(at+readable,1,origin,q-origin)&&
                !rangesOverlap(at+readable,1,sourcePool,4))readable++;
            if(short)abbreviation=true;
            words.push(addr);strings.push({address:addr,bytes:readable,text});distinct.add(addr);
        }
        if(words.length!==count||distinct.size<(abbreviation?8:4)||
            abbreviation&&new Set(strings.map(({text})=>text)).size<8)continue;
        const emit=(at,liveWords,write,newSource="")=>{
            const live=4*liveWords,base=`R[${dst}]`,remaining=bytes-live;
            const guard=`R[${src}]==${hex(ROM+source+live)}&&${base}==R[13]+${stack+live}&&`+
                `(${base}>=0x02000000&&${base}<=0x02040000-${remaining}||${base}>=0x03000000&&${base}<=0x03008000-${remaining})`+
                (wr.frame?`&&(R[13]&3)==0&&(R[13]>=0x02000000&&R[13]<=0x02040000-${wr.frame}||R[13]>=0x03000000&&R[13]<=0x03008000-${wr.frame})`:"")+
                (compact?`&&R[9]==${hex(ROM+source-80)}`:"");
            sites.set(ROM+at,{guard,assignment:write+newSource});
        };
        for(const {q,start,registers} of bursts){
            const piece=registers.map((r,j)=>`R[${r}]=${hex(words[start+j])};`).join("");
            emit(q,start,piece,`R[${src}]+=${4*registers.length};`);
        }
        for(const [i,{q,rd}] of tail.entries()){
            emit(q,burstWords,`R[${rd}]=${hex(words[burstWords+i])};`);
        }
        plans.push({source:ROM+source,bytes,strings});
    }
    return {sites,plans};
};

// A local initializer copies two words and their terminating NUL into a
// fixed field of a heap allocation. Lift those two reads, not a generic
// cartridge memcpy or a guessed writable address.
module.exports.inlineAllocatedAscii=function inlineAllocatedAscii(rom,banks=[]){
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),ROM=0x08000000,ops=new Map(),plans=[],allocators=new Map(),uniformSites=new Map(),uniformPlans=[];
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const exact=(p,list)=>fit(p,list.length*2)&&list.every((o,i)=>h(p+2*i)===o);
    const hex=x=>"0x"+(x>>>0).toString(16)+"u";
    const load=(p,r,mov=false)=>{
        if(!fit(p,2))return null;
        const op=h(p);
        if(mov&&(op&0xff00)===(0x2000|r<<8))return {value:op&255,at:p};
        const at=((p+4)&~3)+4*(op&255);
        return (op&0xff00)===(0x4800|r<<8)&&fit(at,4)?{value:w(at),at,pool:true}:null;
    };
    const call=p=>{
        if(!fit(p,4))return null;
        const a=h(p),b=h(p+2);
        if((a&0xf800)!==0xf000||(b&0xf800)!==0xf800)return null;
        const q=p+4+((a<<21)>>9)+2*(b&2047);
        return fit(q,2)?q:null;
    };
    const move=(p,d,s)=>fit(p,2)&&[s<<3|d,0x1c00|s<<3|d,0x4600|s<<3|d].includes(h(p));
    const add=(p,d,a,b)=>fit(p,2)&&[0x1800|b<<6|a<<3|d,0x1800|a<<6|b<<3|d].includes(h(p));
    function allocator(entry){
        if(allocators.has(entry))return allocators.get(entry);
        allocators.set(entry,null);
        // Checked new-wrapper ABI: normalize zero, retry/signal on failure,
        // and return the nonzero result of the same heap allocator.
        if(!exact(entry,[0xb510,0x1e04,0xd100,0x3401,0x0020])||
            !exact(entry+14,[0x2800,0xd002,0xbc10,0xbc02,0x4708])||
            !exact(entry+28,[0x2800,0xd101])||!exact(entry+40,[0xe7ee,0x4700])||
            call(entry+24)===null||call(entry+32)===null||call(entry+36)!==entry+42)return null;
        const malloc=call(entry+10);
        if(malloc===null||!exact(malloc,[0xb510])||!exact(malloc+4,[0x0001,0x6818])||
            !exact(malloc+12,[0xbc10,0xbc02,0x4708]))return null;
        const heap=load(malloc+2,3),core=call(malloc+8);
        if(!heap||(heap.value&3)||!((heap.value>=0x02000000&&heap.value<=0x0203fffc)||
            (heap.value>=0x03000000&&heap.value<=0x03007ffc))||core===null)return null;
        // This particular small allocator uses a word-sized chunk length
        // and a signed -4 marker if aligning the returned address skipped
        // an extra word. Verify its size rounding, return geometry, fresh
        // allocation store, and the return edge carrying the size marker.
        if(!exact(core,[0xb5f7,0x2203,0x1ccb,0x4393,0x3308,0x0005,0x001f,0x2b0c,0xd234,0x270c,0x42b9,0xd833])||
            !exact(core+0x7c,[0x2b00,0xdac9,0x230c,0x602b,0x2000,0xbcfe,0xbc02,0x4708])||
            !exact(core+0x96,[0x6027,0x19e2])||
            !exact(core+0xba,[0x0020,0x2207,0x300b,0x1d23,0x4390,0x1ac2,0x4298,0xd0dd,0x1a1b,0x50a3,0xe7da])||
            !exact(core+0xfa,[0x6007,0xe7da]))return null;
        const proof={spans:[[entry,44],[malloc,18],[core,0xfe],[heap.at,4]]};
        allocators.set(entry,proof);return proof;
    }
    function allocationSize(at){
        let shift=0,sawShift=false;
        for(let q=at-2;q>=at-14&&fit(q,2);q-=2){
            const op=h(q);
            if((op&0xff00)===0x2000)return (op&255)*2**shift;
            if((op&0xf83f)===0&&!sawShift){shift=op>>>6&31;sawShift=true;continue;}
            if(!preservesArgument(op,0))return 0;
        }
        return 0;
    }
    const knownFillVeneers=new Map(),armFill=[
        0xe3510008,0xba000024,0xe2603004,0xe1b03f83,0x44c02001,0x42411001,0x24c02001,0x24c02001,
        0x22411002,0xe1a02c02,0xe1822422,0xe1822822,0xe1a03002,0xe3510040,0xba00000c,0xe92d03f0,
        0xe1a04002,0xe1a05003,0xe1a06002,0xe1a07003,0xe1a08002,0xe1a09003,0xe2511020,0xa8a003fc,
        0xcafffffc,0xe8bd03f0,0x012fff1e,0xe2811020,0xe2511008,0xa8a0000c,0xcafffffc,0x012fff1e,
        0xe2911004,0xa4802004,0x012fff1e,0xe1b01f81,0x20c020b2,0x44c02001,0xe12fff1e,0xe2511001,
        0xa4c02001,0xcafffffc,0xe12fff1e,0xe1a03001,0xe1a01002,0xe1a02003,0xe92d4001,0xebffffcf,
        0xe8bd4001,0xe12fff1e,
    ];
    function isFillVeneer(callee){
        if(knownFillVeneers.has(callee))return knownFillVeneers.get(callee);
        let proved=false;
        if(fit(callee,12)&&!(callee&3)&&w(callee)===0xe7fd4778&&w(callee+4)===0xe51ff004){
            const dest=w(callee+8)-4*(armFill.length-7);
            for(const bank of banks){
                const rel=dest-bank.dest,off=bank.source-ROM+rel;
                if(rel<0||rel+4*armFill.length>bank.bytes||!fit(off,4*armFill.length))continue;
                const code=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
                if(armFill.every((v,i)=>code.has(rel+i*4)&&w(off+i*4)===v)){proved=true;break;}
            }
        }
        knownFillVeneers.set(callee,proved);return proved;
    }
    function preservingConstructorCall(callee,heap){
        if(exact(callee,[0x4770])||isFillVeneer(callee))return true;
        // ABI-closed queue/container constructor: every call is to our
        // independently verified allocator; the saved low registers are
        // restored on its only return. No other opaque calls are accepted.
        return exact(callee,[0x2308,0xb570,0x0004,0x6043,0x2020])&&call(callee+10)===heap&&
            exact(callee+14,[0x6863,0x3b01,0x085b,0x009b,0x18c5,0x6020,0x2080,0x0080])&&call(callee+30)===heap&&
            exact(callee+34,[0x2380,0x009b,0x18c3,0x6028,0x6165,0x6265,0x60e0,0x6123,0x61e0,0x6223,
                0x60a0,0x61a0,0xbc70,0xbc01,0x4700]);
    }
    function remains(q,stop,reg,heap=null){
        // Only one proven forward path, allowing the compiler's branch
        // over a literal pool and ABI-closed returning constructor calls.
        while(q<stop){
            if(!fit(q,2))return false;
            const op=h(q);
            if((op&0xf800)===0xe000){
                const target=q+4+((op<<21)>>20);
                if(heap===null||target<=q||target>stop)return false;
                q=target;continue;
            }
            if((op&0xf800)===0xf000){
                const target=call(q);
                if(heap===null||target===null||!preservingConstructorCall(target,heap))return false;
                q+=4;continue;
            }
            if(!preservesArgument(op,reg))return false;
            q+=2;
        }
        return q===stop;
    }
    function uniform(p,src,dst,regs){
        if(uniformPlans.length>=32||!fit(p-8,16)||!exact(p+4,[0x6800|src<<3|src,0x6000|dst<<3|src]))return;
        const r=h(p-8)>>>3&7;
        if(r<4||r===src||r===dst||regs.includes(r)||!move(p-8,dst,r))return;
        const literal=load(p-6,src),a=h(p-4),b=h(p-2);
        if(!literal||(a&0xff00)!==(0x3000|dst<<8)||(b&0xff00)!==(0x3000|dst<<8))return;
        const off=(a&255)+(b&255),source=literal.value-ROM;
        if(off<16||(off&3)||(source&3)||!fit(source,16)||overlap(source,16,literal.at,4))return;
        const value=w(source);
        if(!value||value>255||[4,8,12].some(i=>w(source+i)!==value))return;
        for(let alias=p-10;alias>=Math.max(0xc0,p-0x280);alias-=2){
            if(!move(alias,r,0))continue;
            for(let c=alias-4;c>=Math.max(0xc0,alias-24);c-=2){
                const heap=call(c),size=heap===null?0:allocationSize(c);
                if(size<off+16||size>0x10000||!remains(c+4,alias,0))continue;
                const proof=allocator(heap);
                if(!proof||!remains(alias+2,p-8,r,heap)||overlap(source,16,c,p+8-c)||
                    proof.spans.some(([x,n])=>overlap(source,16,x,n)))continue;
                const whole=((size+3)&~3)+8,o=`R[${r}]`,hdr=`g.rw(${o}-4)`;
                const chunk=x=>`((${x})>=${whole}&&(${x})<=${whole+8}&&((${x})&3)==0)`;
                const live=`${o}>=0x02000008&&${o}<=0x02040000-${whole+4}&&(${o}&7)==0&&`+
                    `(${chunk(hdr)}||${hdr}==-4&&${chunk(`g.rw(${o}-8)`)})`;
                const guard=j=>`Program.NO_CARTRIDGE&&R[${src}]==${hex(literal.value+j)}&&R[${dst}]==${o}+${off+j}&&${live}`;
                uniformSites.set(ROM+p,{guard:guard(0),assignment:regs.map(rd=>`R[${rd}]=${value};`).join("")+`R[${src}]+=12;`});
                uniformSites.set(ROM+p+4,{guard:guard(12),assignment:`R[${src}]=${value};`});
                uniformPlans.push({site:ROM+p,source:literal.value,value,offset:off,size});
                return;
            }
        }
    }
    function reusedInline(p,src,dst,regs){
        const step=p-40;
        if(!fit(step,48))return false;
        const markerRead=h(p+4),temp=markerRead&7;
        if(!exact(p+4,[0x7800|src<<3|temp,0x7000|dst<<3|temp])||temp===src||temp===dst)return false;
        const obj=h(p-2)>>>3&7,kept=h(p-10)>>>3&7,sizeReg=h(step)>>>3&7;
        const lanes=[src,dst,obj,kept,sizeReg];
        if(obj<4||kept<4||sizeReg<4||new Set(lanes).size!==lanes.length||
            regs.some(x=>x===obj||x===kept||x===sizeReg)||[obj,kept,sizeReg].includes(temp)||
            !move(p-10,src,kept)||!add(p-2,dst,obj,dst))return false;
        const marker=load(p-12,kept),other=load(p-8,dst),offset=load(p-4,dst),
            total=load(step-2,sizeReg,true);
        if(!marker||!offset||!other||!total||
            !exact(p-6,[0x4680|dst<<3|1])||!move(step,0,sizeReg))return false;
        const heap=call(step+2),fill=call(step+12),fill2=call(step+24),checked=heap===null?null:allocator(heap);
        if(!checked||fill===null||fill!==fill2||
           !move(step+6,obj,0)||!move(step+8,2,sizeReg)||!exact(step+10,[0x2100])||
           !isFillVeneer(fill)&&!exact(fill,[0x2a00,0xd003,0x7001,0x3001,0x3a01,0xd1fb,0x4770]))return false;
        const interior=load(step+16,dst),count=load(step+18,2,true);
        if(!interior||!count||!count.value||!exact(step+20,[0x2100])||!add(step+22,0,obj,dst))return false;
        const size=total.value,off=offset.value,source=marker.value-ROM;
        if(size<12||size>0x10000||off+9>size||other.value>=size||interior.value+count.value>size||
            (off&3)||(source&3)||!fit(source,9)||rom.readUInt8(source+8)!==0)return false;
        let letters=0;
        for(let i=0;i<8;i++){
            const v=rom.readUInt8(source+i);
            if(v<32||v>126)return false;
            if(v>=65&&v<=90||v>=97&&v<=122)letters++;
        }
        if(letters<2||overlap(source,9,step-2,p+8-step+2)||checked.spans.some(([x,n])=>overlap(source,9,x,n))||
            [marker,other,offset,total,interior,count].some(ref=>ref.pool&&
                (overlap(source,9,ref.at,4)||overlap(ref.at,4,step-2,p+8-step+2))))return false;
        const whole=((size+3)&~3)+8,o=`R[${obj}]`,hdr=`g.rw(${o}-4)`;
        const chunk=x=>`((${x})>=${whole}&&(${x})<=${whole+8}&&((${x})&3)==0)`;
        const live=`${o}>=0x02000008&&${o}<=0x02040000-${whole+4}&&(${o}&7)==0&&`+
            `(${chunk(hdr)}||${hdr}==-4&&${chunk(`g.rw(${o}-8)`)})`;
        const guard=j=>`Program.NO_CARTRIDGE&&R[${kept}]==${hex(marker.value)}&&R[${src}]==${hex(marker.value+j)}&&R[${dst}]==${o}+${off+j}&&${live}`;
        ops.set(ROM+p,{guard:guard(0),assignment:`R[${regs[0]}]=${hex(w(source))};R[${regs[1]}]=${hex(w(source+4))};R[${src}]+=8;`});
        ops.set(ROM+p+4,{guard:guard(8),assignment:`R[${temp}]=0;`});
        plans.push({source:marker.value,site:ROM+p,offset:off,size});
        // Save the first source tail in a high register, then allocate
        // another record along the bounded migration path. The earlier
        // literal and live retained registers must agree at both reads.
        const q=p+106;
        if(plans.length<32&&src===0&&dst===3&&obj===5&&kept===6&&sizeReg===7&&
            exact(p+8,[0x9b02,0x4680,0x601d])&&call(p+14)!==null&&
            exact(p+18,[0x9b02,0x681b,0x781b,0x001a,0x3a4e,0x2400,0x2a03])&&
            fit(p+32,84)&&(h(p+32)&0xff00)===0xd900&&exact(p+34,[0x3203,0x2a02,0xd801])&&
            call(p+40)!==null&&exact(p+44,[0x2b53])&&(h(p+46)&0xff00)===0xd000&&
            p+36+((h(p+32)<<24)>>23)===p+50+((h(p+46)<<24)>>23)&&
            p+36+((h(p+32)<<24)>>23)>q+10&&
            exact(p+48,[0x0038,0x2b52,0xd101])&&call(p+54)!==null&&call(p+58)===heap&&
            exact(p+62,[0x0005,0x003a,0x0021])&&call(p+68)===fill&&
            load(p+72,3)?.value===interior.value&&exact(p+74,[0x18ef,0x2210,0x0021,0x0038])&&
            count.value===16&&interior.value+44<=size&&other.value+4<=size&&call(p+82)===fill&&
            exact(p+86,[0x464b,0x613c,0x617c,0x61bc,0x61fc,0x623c,0x50ec])&&
            load(p+100,3)?.value===off&&exact(p+102,[0x62bc,0x18eb,0xce06,0xc306,0x4642,0x7812,0x701a])&&
            !overlap(source,9,p+8,q+10-p-8)){
            const common=`Program.NO_CARTRIDGE&&R[8]==${hex(marker.value+8)}&&R[4]==0&&${live}`;
            ops.set(ROM+q,{guard:`${common}&&R[6]==${hex(marker.value)}&&R[3]==${o}+${off}`,
                assignment:`R[1]=${hex(w(source))};R[2]=${hex(w(source+4))};R[6]+=8;`});
            ops.set(ROM+q+6,{guard:`${common}&&R[6]==R[8]&&R[2]==R[8]&&R[3]==${o}+${off+8}`,assignment:"R[2]=0;"});
            plans.push({source:marker.value,site:ROM+q,offset:off,size});
        }
        return true;
    }
    for(const p of find(rom,0xf800,0xc800,0xe0,rom.length-7)){
        const a=h(p),b=h(p+2),src=a>>>8&7,dst=b>>>8&7,mask=a&255;
        if(src===dst||(b&0xf8ff)!==(0xc000|mask)||(mask&(1<<src|1<<dst)))continue;
        const regs=Array.from({length:8},(_,r)=>r).filter(r=>mask&(1<<r));
        if(regs.length===3)uniform(p,src,dst,regs);
        if(plans.length>=32&&uniformPlans.length>=32)break;
        if(plans.length>=32||regs.length!==2)continue;
        if(reusedInline(p,src,dst,regs))continue;
        if(!exact(p+4,[0x7800|src<<3|src,0x7000|dst<<3|src]))continue;
        const disp=load(p-6,dst),text=load(p-4,src);
        if(!disp||!text)continue;
        let obj=-1;
        for(let r=4;r<=7;r++)if(r!==src&&r!==dst&&!(mask&(1<<r))&&add(p-2,dst,r,dst))obj=r;
        if(obj<0)continue;
        const srcOff=text.value-ROM,offset=disp.value;
        if((srcOff&3)||(offset&3)||!fit(srcOff,9)||rom.readUInt8(srcOff+8)!==0||offset>0x10000)continue;
        let alpha=0;
        for(let i=0;i<8;i++){
            const ch=rom.readUInt8(srcOff+i);
            if(ch<32||ch>126){alpha=-100;break;}
            if(ch>=65&&ch<=90||ch>=97&&ch<=122)alpha++;
        }
        if(alpha<2)continue;

        // Identify the allocation, alias of its result, and bounded zero
        // initialization. A second write is admitted only on the same
        // helper with an exact interior constant offset and count.
        const end=p-6;let fill=call(end-4),put=end-4,second=null;
        if(fill===null)continue;
        let sizeLoad=load(put-2,2,true);
        if(!sizeLoad||!exact(put-4,[0x2100])){
            let i=-1;
            for(let r=0;r<8;r++)if(r!==obj&&r!==1&&r!==2&&add(put-2,0,obj,r))i=r;
            const start=load(put-8,i),count=load(put-6,2,true);
            if(i<0||!start||!count||!exact(put-4,[0x2100])||call(put-12)!==fill)continue;
            second={start,count};put-=12;sizeLoad=load(put-2,2,true);
        }
        if(!sizeLoad||!exact(put-4,[0x2100])||!move(put-6,obj,0))continue;
        const begin=put-12,requested=load(begin,0,true),alloc=call(put-10);
        if(alloc===null||alloc===fill||!requested||requested.value!==sizeLoad.value||
            requested.value<12||requested.value>0x10000||offset+9>requested.value)continue;
        const size=requested.value,proof=allocator(alloc);
        if(!proof||second&&(!second.count.value||second.start.value+second.count.value>size))continue;
        const refs=[disp,text,requested,sizeLoad,...(second?[second.start,second.count]:[])];
        if(overlap(srcOff,9,begin,p+8-begin)||proof.spans.some(([a,n])=>overlap(a,n,srcOff,9))||
            refs.some(r=>r.pool&&(overlap(r.at,4,srcOff,9)||overlap(r.at,4,begin,p+8-begin))))continue;
        const whole=((size+3)&~3)+8,v=`R[${obj}]`,header=`g.rw(${v}-4)`;
        // Free-list blocks can retain one or two spare words if a split
        // would leave less than the allocator's minimum 12-byte block.
        const chunk=x=>`((${x})>=${whole}&&(${x})<=${whole+8}&&((${x})&3)==0)`;
        const base=`(${v}>=0x02000008&&${v}<=0x02040000-${whole+4}&&(${v}&7)==0&&`+
            `(${chunk(header)}||${header}==-4&&${chunk(`g.rw(${v}-8)`)}))`;
        const guard=j=>`R[${src}]==${hex(text.value+j)}&&R[${dst}]==${v}+${offset+j}&&${base}`;
        ops.set(ROM+p,{guard:guard(0),assignment:
            `R[${regs[0]}]=${hex(w(srcOff))};R[${regs[1]}]=${hex(w(srcOff+4))};R[${src}]+=8;`});
        ops.set(ROM+p+4,{guard:guard(8),assignment:`R[${src}]=0;`});
        plans.push({source:text.value,site:ROM+p,offset,size});
        if(plans.length>=32&&uniformPlans.length>=32)break;
    }
    return {sites:ops,plans,uniformSites,uniformPlans};
};

// A literal handed to a verified NUL-terminated byte consumer is another
// independent source of text, even when a small ABI adapter moves an
// argument before calling strlen. Do not infer a string from its bytes alone.
module.exports.stringConsumerLiterals=function stringConsumerLiterals(rom){
    // Bounded format tokens need exact byte identity, not a Node Buffer.
    function tokenAt(offset,length){
        let text="";
        for(let i=0;i<length;i++)text+=String.fromCharCode(rom.readUInt8(offset+i));
        return text;
    }
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),ROM=0x08000000;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p);
    const lowCopy=op=>{
        if((op&0xffc0)===0||(op&0xfdc0)===0x1c00)return {rd:op&7,rs:op>>>3&7};
        return null;
    };
    const calls=new Map(),consumers=new Map(),strings=new Map();
    for(const p of find(rom,0xf8ff,0x2000,0xc0,rom.length-13)){
        const index=h(p)>>>8&7,ld=h(p+2),value=ld&7;
        if(index===0||value===0||value===index||ld!==(0x5c00|index<<6|value)||
            h(p+4)!==(0x3001|index<<8)||h(p+6)!==(0x2800|value<<8)||
            h(p+8)!==0xd1fb||h(p+10)!==(0x1e40|index<<3)||h(p+12)!==0x4770)continue;
        consumers.set(p,{argument:0,end:p+14});
        if(consumers.size===16)break;
    }
    if(!consumers.size)return [];
    for(const p of find(rom,0xf800,0xf000,0xc0,rom.length-3)){
        const lo=h(p+2);
        if((lo&0xf800)!==0xf800)continue;
        const target=p+4+((h(p)<<21)>>9)+2*(lo&2047);
        if(fit(target,2))calls.set(p,target);
    }
    const called=new Set(calls.values());
    // Thumb-1 saves a high callee register via LR because PUSH cannot
    // encode R8-R11. The nearest PUSH {lr} can therefore be the second
    // half of a frame and not the object method's called entry.
    function splitSaveEntry(inner,invoke){
        const entry=inner-4;
        if(!called.has(entry)||!fit(entry,6)||h(inner)!==0xb500)return null;
        const outer=h(entry),save=h(entry+2);
        if((outer&0xff0f)!==0xb500||!(outer&0xf0)||(save&0xffe7)!==0x46c6)return null;
        const high=8+((save>>>3)&3),lowMask=outer&0xf0;
        let frame=0;
        for(let q=inner+2;q<invoke;q+=2){
            const op=h(q);
            if(lowCopy(op))continue;
            if((op&0xff80)!==0xb080||!(op&127)||frame)return null;
            frame=op&127;
        }
        // Sequential validation is insufficient: bytes matching a
        // restore can be a literal island. Find a reachable inverse frame
        // restore after strlen using bounded local edges and call returns.
        function restoresAt(q){
            if(!fit(q,frame?12:10)||frame&&h(q)!==(0xb000|frame))return false;
            const tail=q+(frame?2:0),pop=h(tail);
            const r=[4,5,6,7].find(i=>pop===(0xbc00|1<<i)&&(lowMask&1<<i));
            if(r===undefined||h(tail+2)!==(0x4680|r<<3|(high&7))||h(tail+4)!==(0xbc00|lowMask))return false;
            const ret=h(tail+6),rr=[1,2,3].find(i=>ret===(0xbc00|1<<i));
            return rr!==undefined&&h(tail+8)===(0x4700|rr<<3);
        }
        const queued=[invoke+4],seen=new Set();
        while(queued.length){
            const q=queued.pop();
            if(q<invoke+4||q>invoke+224||!fit(q,2)||seen.has(q))continue;
            seen.add(q);
            if(restoresAt(q))return entry;
            const op=h(q),kind=op>>>8;
            if((op&0xf800)===0xe000){queued.push(q+4+((op<<21)>>20));continue;}
            if(kind>=0xd0&&kind<0xde){queued.push(q+4+((op<<24)>>23),q+2);continue;}
            if(calls.has(q)){queued.push(q+4);continue;}
            if(kind>=0xde||(op&0xff00)===0xbd00||(op&0xff00)===0x4700||
                (op&0xfd87)===0x4487)continue; // exception, POP PC, BX/BLX or high op writes PC
            queued.push(q+2);
        }
        return null;
    }
    for(const [p,target] of calls){
        if(!consumers.has(target)||consumers.get(target).argument!==0||consumers.get(target).wrapper)continue;
        let start=p-2;
        while(start>=Math.max(0xc0,p-30)&&(h(start)&0xff00)!==0xb500)start-=2;
        if(start<Math.max(0xc0,p-30))continue;
        const regs=[0,1,2,3,null,null,null,null];
        let complete=true,readjusted=false;
        for(let q=start+2;q<p;q+=2){
            const op=h(q),m=lowCopy(op);
            if(m){regs[m.rd]=regs[m.rs];if(m.rd===0)readjusted=true;continue;}
            if((op&0xff00)===0xb000)continue;
            if((op&0xf000)===0xd000&&(op&0x0f00)<0x0e00){
                const next=q+4+((op<<24)>>23);
                if(next>=p+4&&next<=p+256&&fit(next,2))continue;
                complete=false;break;
            }
            let any=false;
            for(let r=0;r<8;r++)if(preservesArgument(op,r))any=true;else regs[r]=null;
            if(!any){complete=false;break;}
        }
        if(complete&&readjusted&&regs[0]!==null&&fit(p+4,2)){
            const argument=regs[0],record={argument,end:p+4,wrapper:true};
            consumers.set(start,record);
            const split=splitSaveEntry(start,p);
            if(split!==null)consumers.set(split,record);
            // Object constructors may compute a small inline-buffer
            // pointer in a scratch register before saving their frame.
            for(let q=start-2;q>=Math.max(start-6,0xc0);q-=2){
                const op=h(q),m=lowCopy(op);
                if(!(m||(op&0xf800)===0x3000)||!preservesArgument(op,argument))break;
                if(called.has(q))consumers.set(q,record);
            }
        }
        if(consumers.size>=32)break;
    }
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((v,i)=>h(p+i*2)===v);
    // A wide callee-save frame measures its C-string prefix in R1,
    // followed by a separate, counted string object in R2. Prove both
    // uses of the saved prefix (single-byte and counted copy).
    let prefixWrappers=0;
    for(const [invoke,target] of calls){
        const p=invoke-0x16,measure=consumers.get(target);
        if(measure?.argument!==0||measure.wrapper||
            !eq(p,0xb5f0,0x464e,0x4645,0x46de,0x4657,0xb5e0,0x0016,0x0004,0xb085,0x0008,0x9103)||
            !eq(p+0x1a,0x6833,0x9302,0x2308,0x4699,0x44a1,0x464b,0x6877,0x6023,0x2300,0x6063,0x7223,
                0x183b,0x0005,0x4698,0x2b0f,0xd807)||
            !eq(p+0xa0,0xd332,0x2d00,0xd008,0x0030,0x4458,0x2d01,0xd056,0x002a,0x9903)||
            !eq(p+0xb6,0x6826,0x4653,0x4652,0x6063,0x2300,0x54b3))continue;
        const copy=calls.get(p+0xb2),one=p+0xb0+2*(h(p+0xac)&255);
        if(!eq(copy,0x4778,0xe7fd,0xf004,0xe51f)||!fit(copy,12)||
            !eq(one,0x9b03,0x781b,0x7003,0x6826,0xe7a8))continue;
        consumers.set(p,{argument:1,end:one+10,wrapper:true});
        if(++prefixWrappers===8)break;
    }
    for(const [p,target] of calls){
        // A fenced list panel compares an owned String with a cart label.
        // The wrapper measures R1, then compares exactly that many bytes.
        if(!eq(target,0xb570,0x0005,0x6846,0x0008,0x000c)||
            consumers.get(calls.get(target+10))?.argument!==0||
            !eq(target+14,0x0003,0x2000,0x429e,0xd002,0xbc70,0xbc02,0x4708,0x2e00,0xd007,0x0032,0x0021,0x6828)||
            !eq(calls.get(target+38),0xb530,0x2400,0x3901,0x42a2,0xd101,0x2000,0xe005,0x5d03,0x3401,0x5d0d,0x42ab,0xd0f6,0x1b58,0xbc30,0xbc02,0x4708)||
            !eq(target+42,0x4243,0x4158,0xe7f2,0x2001,0xe7f0)||
            !eq(p-22,0x2205,0x4641,0x0030)||calls.get(p-16)!==calls.get(target+38)||
            !eq(p-12,0x23c0,0x2800,0xd100)||!eq(p-4,0x0028,0x9903)||!eq(p+4,0x2800,0xd100))continue;
        const producer=p-0x18e;
        if(!eq(producer-6,0xad22,0x455f,0xd03f)||!fit(producer,4)||(h(producer)&0xff00)!==0x4b00||
            !eq(producer+2,0x9303)||!eq(producer+6,0x9304)||!eq(producer+10,0x46a1,0x4698,0x465c,0x68b9,0x680b))continue;
        let overwritten=false;
        for(let q=producer+4;q<p;q+=2)if((h(q)&0xf8ff)===0x9003){overwritten=true;break;}
        if(overwritten)continue;
        const pool=((producer+4)&~3)+4*(h(producer)&255);
        if(!fit(pool,4)||pool>=producer-6&&pool<p+4)continue;
        const address=rom.readUInt32LE(pool),off=address-ROM;
        let text="";
        for(let j=0;j<=64&&fit(off+j,1);j++){
            const c=rom.readUInt8(off+j);
            if(c===0){
                const intersects=(u,v)=>off<v&&u<off+j+1;
                if(j&&!intersects(producer-6,p+4)&&!intersects(pool,pool+4)&&!intersects(target,target+52))
                    strings.set(address,{address,bytes:j+1,text});
                break;
            }
            if(c<32||c>126)break;
            text+=String.fromCharCode(c);
        }
    }
    const formatCore=target=>eq(target,0xb408,0xb404,0x46ec,0xb4f0,0x4644,0x464d,0x4656,0xb570,0x46e2,0x780c,0x3101,
        0x2c25,0xd00b,0x7004,0x3001,0x2c00,0xd1f7)&&
        eq(target+0x32,0x2500,0x2620,0x46a8,0x46b1,0x780c,0x3101,0x2c64,0xd01f,0x2c73,0xd012);
    for(const [p,target] of calls){
        const entry=p-14,producer=entry+2;
        if(!formatCore(target)||!eq(entry,0xb5f0)||!fit(producer,2)||(h(producer)&0xff00)!==0x4b00||
            !eq(entry+4,0xb0a3,0x000a,0x0004,0x0019,0xa812)||
            !eq(p+4,0xad02,0xa812,0x9500)||consumers.get(calls.get(p+10))?.argument!==0||
            !eq(p+14,0xab12,0x181a,0xa912,0x2300,0x4668)||!calls.has(p+24))continue;
        const pool=((producer+4)&~3)+4*(h(producer)&255);
        if(!fit(pool,4)||pool>=entry&&pool<p+28)continue;
        const address=rom.readUInt32LE(pool),off=address-ROM;
        if(fit(off,3)&&!(off<p+28&&entry<off+3||off<pool+4&&pool<off+3)&&
            rom.readUInt8(off)===0x25&&rom.readUInt8(off+1)===0x64&&rom.readUInt8(off+2)===0&&strings.size<512)
            strings.set(address,{address,bytes:3,text:"%d"});
    }
    for(const [p,target] of calls){
        if(!formatCore(target)||!eq(p-12,0xaf02,0x9100,0x464b,0x4642,0x0029,0x0038)||
            !eq(p+4,0x0026,0x2300,0x3608,0x0038,0x6026,0x6063,0x7223,0x4698)||
            consumers.get(calls.get(p+20))?.argument!==0||!eq(p+24,0x0005,0x280f,0xd81d))continue;
        const forms=[[p-14,5,"%02d:%02d.%02d"]];
        const other=p+0x54;
        if(eq(other-6,0x464b,0x0038)&&calls.get(other)===target&&eq(other+4,0xe7d4))
            forms.push([other-2,1,"%02d:%02d"]);
        for(const [producer,r,text] of forms){
            if(!fit(producer,2)||(h(producer)&0xff00)!==(0x4800|r<<8))continue;
            const pool=((producer+4)&~3)+4*(h(producer)&255);
            if(!fit(pool,4)||pool>=p-14&&pool<p+28||pool>=other-6&&pool<other+6)continue;
            const address=rom.readUInt32LE(pool),off=address-ROM,n=text.length+1;
            if(!fit(off,n)||off<other+6&&p-14<off+n||off<pool+4&&pool<off+n)continue;
            if(tokenAt(off,n)===text+"\x00"&&strings.size<512)
                strings.set(address,{address,bytes:n,text});
        }
    }
    for(const [p,target] of calls){
        // A formatted list row keeps its template in a stack slot across
        // render calls. Keep the exact token string, not the label table.
        if(!formatCore(target)||
            !eq(p-16,0x9305,0x2301,0x469c,0x44e3,0x465a,0x9909,0x0023,0x9804)||
            !eq(p+4,0x6b3b,0x4699,0x4653,0x9804,0x602b)||consumers.get(calls.get(p+14))?.argument!==0)continue;
        const producer=p-0xdc;
        if(!eq(producer-8,0x4663,0x9307,0x2300,0x469b)||!fit(producer,4)||(h(producer)&0xff00)!==0x4b00||
            !eq(producer+2,0x9309,0xab13,0x9304,0xab24,0x469a,0xab18,0x9306))continue;
        if(Array.from({length:(p-producer-4)/2},(_,j)=>h(producer+4+j*2)).some(op=>(op&0xf8ff)===0x9009))continue;
        const pool=((producer+4)&~3)+4*(h(producer)&255);
        if(!fit(pool,4)||pool>=producer-8&&pool<p+4)continue;
        const address=rom.readUInt32LE(pool),off=address-ROM;
        if(!fit(off,13)||off<p+4&&producer-8<off+13||off<pool+4&&pool<off+13||
            off<target+0x46&&target<off+13)continue;
        const match=/^%d\. %\.(?:[1-9]|1[0-6])s\x00/.exec(tokenAt(off,13));
        if(match&&strings.size<512)strings.set(address,{address,bytes:match[0].length,text:match[0].slice(0,-1)});
    }
    for(const [p,target] of calls){
        const consumer=consumers.get(target);
        if(!consumer)continue;
        let reg=consumer.argument,literal=null;
        for(let q=p-2;q>=Math.max(0xc0,p-24);q-=2){
            const op=h(q),m=lowCopy(op);
            if(m&&m.rd===reg){reg=m.rs;continue;}
            if((op&0xff00)===(0x4800|reg<<8)){literal=((q+4)&~3)+4*(op&255);break;}
            if(!preservesArgument(op,reg))break;
        }
        if(literal===null||!fit(literal,4)||literal>=p-24&&literal<p+4)continue;
        const address=rom.readUInt32LE(literal),at=address-ROM;
        if(strings.has(address)||!fit(at,1))continue;
        let len=0,text="";
        while(len<256&&fit(at+len,1)){
            const ch=rom.readUInt8(at+len);
            if(ch<32||ch>126){if(![9,10,13].includes(ch))break;}
            text+=String.fromCharCode(ch);len++;
        }
        if(!len||len===256||!fit(at,len+1)||rom.readUInt8(at+len)!==0)continue;
        const intersects=(q,end)=>at<end&&q<at+len+1;
        if(intersects(p-24,p+4)||intersects(target,consumer.end)||intersects(literal,literal+4))continue;
        strings.set(address,{address,bytes:len+1,text});
        if(strings.size===512)break;
    }
    return [...strings.values()];
};

// Compact selectors can independently link a small descriptor to the same renderer.
function compactTileSelector(rom,p,renderer){
    const {preservesArgument}=require("./sprite-layout"),ROM=0x08000000,
        fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p);
    if(!fit(p-14,30)||h(p)!==0x5a08)return null;
    const eq=(at,ops)=>fit(at,2*ops.length)&&ops.every((v,i)=>h(at+2*i)===v);
    if((h(p-14)&0xff00)!==0x9800||(h(p-12)&0xff00)!==0x9a00||h(p-10)!==0x1c54||
        (h(p-8)&0xff00)!==0x9900||h(p-6)!==0x9100||
        h(p-4)!==0x0040||(h(p-2)&0xff00)!==0x4900||
        h(p+2)!==0x9001||(h(p+4)&0xff00)!==0xa900||h(p+6)!==0x3108||
        (h(p+8)&0xff00)!==0x9800||(h(p+10)&0xff00)!==0x9b00||
        !fit(p+12,4)||(h(p+12)&0xf800)!==0xf000||(h(p+14)&0xf800)!==0xf800||
        p+16+((h(p+12)<<21)>>9)+2*(h(p+14)&2047)!==renderer)return null;
    let checked=false;
    for(let q=p+16;q<=p+0xf0&&fit(q,4);q+=2){
        if(!eq(q-2,[0x1c48,0x2803,0xd901]))continue;
        const start=q+8;
        for(let at=start;at<=start+48&&fit(at,2);at+=2){
            const op=h(at);
            if((op&0xf800)===0xe000){
                if(at+4+((op<<21)>>20)===p-12)checked=true;
                break;
            }
            if(!preservesArgument(op,0))break;
        }
        if(checked)break;
    }
    if(!checked)return null;
    const pool=((p+2)&~3)+4*(h(p-2)&255),indexes=fit(pool,4)?rom.readUInt32LE(pool):0,base=indexes-ROM;
    if(!fit(base,8)||(base&1)||base<p+16&&base+8>p-14||
        base<pool+4&&base+8>pool||h(base)!==0)return null;
    const flags=h(base+2)&0xfc00;
    if(!flags||![1,2,3].every(i=>h(base+2*i)===(flags|i)))return null;
    return {indexes,pool};
}
// A caller may independently forward a packed atlas index and its
// descriptor from different stack slots. The descriptor itself must
// prove the index count, layout, and payload before the long frame is used.
function spilledAtlasSelector(rom,call){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    for(const len of [12,14]){
        const p=call-len;
        if(!fit(p-8,12+len))continue;
        const extra=h(p+10),third=extra===0x0022||len===12&&(extra&0xffe7)===0x0023;
        if(h(p)!==0x5a08||
            (h(p-8)&0xf800)!==0x9800||h(p-6)!==(0x9000|(h(p-8)&0x700))||
            ![0x0040,0x0048].includes(h(p-4))||(h(p-2)&0xff00)!==0x4900||h(p+2)!==0x9001||
            (h(p+4)&0xff00)!==0xa900||h(p+6)!==0x3108||(h(p+8)&0xff00)!==0x9800||
            !third||(len===14&&h(p+12)!==0x0033))continue;
        const pool=((p+2)&~3)+4*(h(p-2)&255);
        if(!fit(pool,4)||pool<p+len+4&&pool+4>p-8)continue;
        return {indexes:w(pool),pool,linear:true};
    }
    return null;
}
function largeDescriptorFrame(rom,at,slot){
    const fit=(q,n)=>q>=0xc0&&q+n<=rom.length,h=q=>rom.readUInt16LE(q);
    for(let q=at-6;q>=Math.max(0xc0,at-0x8000);q-=2){
        if((h(q)&0xff00)!==0xb500)continue;
        if(h(q+2)!==0xaf03||(h(q+4)&0xf800)!==0x4800)return null;
        const reg=(h(q+4)>>>8)&7;
        if(h(q+6)!==(0x4485|(reg<<3)))return null;
        const ref=((q+8)&~3)+4*(h(q+4)&255);
        if(!fit(ref,4)||ref<q+8&&ref+4>q)return null;
        const bytes=-(rom.readUInt32LE(ref)|0);
        if(bytes<1024||bytes>0x4000||(bytes&3)||4*slot+4>bytes)return null;
        return {start:q,ref};
    }
    return null;
}

// Tagged byte slices passed as the first stack argument. Admission requires
// a caller that builds the address from a literal and hands it to a consumer
// that compares the tag and reads the two slice words. Payload remains opaque.
module.exports.taggedSliceDescriptors=function taggedSliceDescriptors(rom){
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),ROM=0x08000000;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const rangesOverlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const candidates=new Map(),fields=new Map(),descriptors=new Set(),plans=[];
    const bits=n=>{let count=0;for(;n;n&=n-1)count++;return count;};
    const reg=(op,s)=>op>>>s&7;
    for(const p of find(rom,0xff00,0xb500,0xc0,rom.length-14)){
        const frame=h(p+2),alloc=h(p+4);
        if((frame&0xf800)!==0xa800||(alloc&0xff80)!==0xb080||!(alloc&127))continue;
        const saveBytes=4*(1+bits(h(p)&255)),anchor=4*(frame&255);
        if(saveBytes<12||anchor>saveBytes||saveBytes-anchor>124)continue;
        let tagSite=null,tagReg,desc,comparison=false,spill=null,tagSlot=null;
        for(let q=p+6;q<=p+16&&fit(q,4);q+=2){
            const incoming=h(q),low=h(q+2);
            if((incoming&0xfff8)!==(0x6800|(saveBytes-anchor)<<4|reg(frame,8)<<3))continue;
            desc=reg(incoming,0);
            if((low&0xfff8)!==(0x7a00|desc<<3)||reg(low,0)===desc)continue;
            tagSite=q+2;tagReg=reg(low,0);break;
        }
        if(tagSite===null)continue;
        let liveTag=true;
        for(let q=tagSite+2;q<=tagSite+64&&fit(q,4);q+=2){
            const op=h(q);
            if(liveTag&&(op&0xffc0)===0x4280&&(reg(op,0)===tagReg||reg(op,3)===tagReg)&&
                reg(op,0)!==reg(op,3)&&(h(q+2)&0xf000)===0xd000&&((h(q+2)>>>8)&15)<14)
                comparison=true;
            if((op&0xff00)===(0x9000|desc<<8)){spill=op&255;break;}
            if(liveTag&&(op&0xff00)===(0x9000|tagReg<<8))tagSlot=op&255;
            const flow=(op&0xe000)===0xe000||(op&0xf000)===0xd000;
            if(!flow&&!preservesArgument(op,desc))break;
            if(!flow&&!preservesArgument(op,tagReg))liveTag=false;
        }
        if(!comparison||spill===null||4*spill>=4*(alloc&127))continue;
        let pairSite=null,baseReg,pairRegs,pairSlots;
        for(let q=tagSite+6;q<=tagSite+1024&&fit(q,26);q+=2){
            const reload=h(q),pair=h(q+2),base=reg(reload,8),mask=pair&255;
            if((reload&0xf8ff)!==(0x9800|spill)||(pair&0xff00)!==(0xc800|base<<8)||
                bits(mask)!==2||mask&(1<<base))continue;
            // Both fields must independently flow into local storage.
            let stored=0,live=mask;const slots=new Map();
            for(let i=q+4;i<=q+24;i+=2){
                const op=h(i);
                if((op&0xf800)===0x9000&&(op&255)<(alloc&127)&&(live&(1<<reg(op,8)))){
                    stored|=1<<reg(op,8);
                    if(!slots.has(reg(op,8)))slots.set(reg(op,8),op&255);
                }
                if(stored===mask)break;
                for(let r=0;r<8;r++)if((live&(1<<r))&&!preservesArgument(op,r))live&=~(1<<r);
            }
            if((stored&mask)!==mask)continue;
            pairSite=q+2;baseReg=base;pairRegs=[];
            for(let r=0;r<8;r++)if(mask&(1<<r))pairRegs.push(r);
            pairSlots=pairRegs.map(r=>slots.get(r));
            break;
        }
        if(pairSite!==null)candidates.set(p,{tagSite,tagReg,desc,pairSite,baseReg,pairRegs,tagSlot,pairSlots,entry:p,savedMask:h(p)&255,frameRegister:reg(frame,8),stackArgumentOffset:saveBytes-anchor});
        if(candidates.size===48)break;
    }
    if(!candidates.size)return {sites:new Map(),count:0,plans:[]};
    const append=(site,base,guard,assignment)=>{
        if(!fields.has(site))fields.set(site,new Map());
        fields.get(site).set(base,{guard,assignment});
    };
    function referencedSliceLiteral(q,slot){
        const word=q&~3;
        if(!fit(word,4))return false;
        const candidate=w(word)-ROM;
        if((candidate&3)||!fit(candidate,20))return false;
        for(let p=word-8;p>=Math.max(0xc0,word-384);p-=2){
            const op=h(p),r=reg(op,8),add=h(p+2),store=h(p+4),delta=add&255;
            if((op&0xf800)!==0x4800||((p+4)&~3)+4*(op&255)!==word||
                (add&0xff00)!==(0x3000|r<<8)||delta<8||delta>48||(delta&7)||
                (store&0xff00)!==(0x9000|r<<8)||(store&255)===slot)continue;
            return true;
        }
        return false;
    }
    const x=v=>"0x"+(v>>>0).toString(16)+"u";
    for(const call of find(rom,0xf800,0xf000,0xc0,rom.length-3)){
        const lo=h(call+2);
        if((lo&0xf800)!==0xf800)continue;
        const target=call+4+((h(call)<<21)>>9)+2*(lo&2047),consumer=candidates.get(target);
        if(!consumer)continue;
        let handoff=null,slot;
        // The closest outgoing write must copy a live caller stack slot
        // to argument zero. Do not walk backwards past a call or branch.
        for(let q=call-2;q>=Math.max(0xc2,call-36);q-=2){
            const op=h(q);
            if((op&0xe000)===0xe000||(op&0xf000)===0xd000)break;
            if((op&0xf8ff)!==0x9000)continue;
            const supplied=reg(op,8);
            for(let j=q-2;j>=Math.max(0xc0,q-8);j-=2){
                const prev=h(j);
                if((prev&0xff00)===(0x9800|supplied<<8)&&(prev&255)){
                    slot=prev&255;handoff=q;break;
                }
                if(!preservesArgument(prev,supplied))break;
            }
            break;
        }
        if(handoff===null)continue;
        const selector=compactTileSelector(rom,call-12,target)??spilledAtlasSelector(rom,call),
            frame=selector?largeDescriptorFrame(rom,handoff,slot):null,
            originalFloor=Math.max(0xc4,handoff-8192),
            floor=frame?Math.min(originalFloor,frame.start+8):originalFloor;
        for(let q=handoff-4;q>=floor;q-=2){
            const store=h(q);
            if((store&0xf8ff)!==(0x9000|slot))continue;
            const r=reg(store,8),add=h(q-2),ldr=h(q-4),delta=add&255;
            if((add&0xff00)!==(0x3000|r<<8)||(ldr&0xff00)!==(0x4800|r<<8)||
                delta<8||delta>48||(delta&7)){
                // A referenced literal can have the same low halfword
                // as a stack store. Ignore that data, not a real writer.
                if(referencedSliceLiteral(q,slot))continue;
                break;
            }
            const literal=(q&~3)+4*(ldr&255);
            if(!fit(literal,4)||rangesOverlap(literal,4,q-4,6))break;
            const record=w(literal)-ROM+delta;
            if((record&3)||!fit(record-8,20)||rangesOverlap(record-8,20,literal,4)||
                rangesOverlap(record-8,20,q-4,6)||rangesOverlap(record-8,20,target,consumer.pairSite-target+2))break;
            const indexes=w(record-8)-ROM,indexCount=w(record-4),payload=w(record)-ROM,
                length=w(record+4),tag=w(record+8);
            if((indexes&1)||indexCount<2||indexCount>1024||!fit(indexes,indexCount*2)||
                indexes+indexCount*2>record-8||(payload&3)||length<16||length>65536||(length&3)||
                !fit(payload,length)||payload+length>record-8||record-8-(payload+length)>32||
                rangesOverlap(indexes,indexCount*2,payload,length)||tag<1||tag>16)break;
            // A compact ordinal slice may have a fixed upper tag.
            // A larger atlas is only accepted if it is exactly one
            // index per packed tile, with the index data adjoining the
            // payload and only three auxiliary high bits allowed.
            const first=h(indexes), atlas=(tag===5||tag===6)&&
                length===indexCount*(1<<tag)&&(indexCount<=64||indexes+2*indexCount===payload);
            let compact=indexCount<=64&&length<=8192&&(first&255)===0&&first+indexCount<=65536,
                atlasOrdinals=atlas;
            for(let i=0;i<indexCount&&(compact||atlasOrdinals);i++){
                const value=h(indexes+2*i);
                if(value!==first+i)compact=false;
                if((value&0x0fff)!==i||(value&0x8000)!==0)atlasOrdinals=false;
            }
            const fromFar=q<originalFloor;
            const smallLinked=selector&&!selector.linear&&indexCount===4&&indexes+ROM===selector.indexes&&
                (tag===5||tag===6)&&length===4*(1<<tag);
            const linearLinked=selector?.linear&&atlasOrdinals&&indexes+ROM===selector.indexes&&indexes+2*indexCount===payload;
            if(fromFar&&(!(smallLinked||linearLinked)||rangesOverlap(payload,length,frame.start,call+4-frame.start)||
                rangesOverlap(record-8,20,frame.start,call+4-frame.start)||
                rangesOverlap(payload,length,frame.ref,4)||rangesOverlap(record-8,20,frame.ref,4)||
                rangesOverlap(payload,length,selector.pool,4)||rangesOverlap(record-8,20,selector.pool,4)))break;
            if(!compact&&!atlasOrdinals&&!smallLinked)break;
            const base=ROM+record;
            if(descriptors.size===64&&!descriptors.has(base))break;
            append(consumer.tagSite,base,`R[${consumer.desc}]==${x(base)}`,`R[${consumer.tagReg}]=${tag};`);
            const r0=consumer.pairRegs[0],r1=consumer.pairRegs[1],b=consumer.baseReg;
            append(consumer.pairSite,base,`R[${b}]==${x(base)}`,
                `R[${r0}]=${x(ROM+payload)};R[${r1}]=${length};R[${b}]+=8;`);
            descriptors.add(base);
            let plan=plans.find(p=>p.base===base&&p.consumer===consumer);
            if(!plan){
                plan={base,payload:ROM+payload,length,tag,indexes:ROM+indexes,indexCount,consumer,calls:[]};
                plans.push(plan);
            }
            if(plan.calls.length<512)plan.calls.push({call,handoff});
            break;
        }
    }
    return {sites:new Map([...fields].map(([p,choices])=>[ROM+p,[...choices.values()]])),count:descriptors.size,plans};
};

// Two linked tile-layout columns: scale and a mask of scale*32-1.
// Demand both halfword readers and their joined calculation, then lower
// only even offsets within the corroborated prefix.
module.exports.pairedTileLayoutTables=function pairedTileLayoutTables(rom){
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),ROM=0x08000000;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const s=(op,shift)=>op>>>shift&7,sites=new Map();
    const literal=p=>((p+4)&~3)+4*(h(p)&255);
    let count=0;
    for(const p of find(rom,0xffc0,0x0040,0xc0,rom.length-17)){
        const sh=h(p),index=sh&7,ldA=h(p+2),halfA=h(p+4),mul=h(p+6),ldB=h(p+8),halfB=h(p+10),
            and=h(p+12),shB=h(p+14),add=h(p+16),a=s(ldA,8),b=s(ldB,8),prod=halfA&7;
        if(s(sh,3)!==index||(ldA&0xf800)!==0x4800||(ldB&0xf800)!==0x4800||
            a===index||b===index||b===prod||prod===index||
            halfA!==(0x5a00|index<<6|a<<3|prod)||halfB!==(0x5a00|index<<6|b<<3|index)||
            (mul&0xffc7)!==(0x4340|prod)||s(mul,3)===prod||s(mul,3)===index||s(mul,3)===a||
            (and&0xffc7)!==(0x4000|index)||[prod,index,b].includes(s(and,3))||
            shB!==(0x0140|index<<3|index)||(add&0xfe00)!==0x1800||
            !(s(add,3)===prod&&s(add,6)===index||s(add,3)===index&&s(add,6)===prod))continue;
        let sourceChecked=false;
        // A layout selector is loaded from an object field and compared
        // before selecting a geometry mask. Reject a different producer
        // that overwrites the selector after the comparison.
        for(let q=p-2;q>=Math.max(0xc2,p-36);q-=2){
            const op=h(q),prev=h(q-2);
            if((op&0xff00)===(0x2800|index<<8)&&(op&255)>0&&(op&255)<=8&&
                (prev&0xf807)===(0x8800|index)&&((prev>>>6)&31)!==0&&
                (h(q+2)&0xf000)===0xd000&&((h(q+2)>>>8)&15)<14){
                sourceChecked=true;break;
            }
            if((op&0xf000)===0xd000&&((op>>>8)&15)<14)continue;
            if((op&0xf800)===0xe000&&q+4+((op<<21)>>20)<=p)continue;
            if(!preservesArgument(op,index))break;
        }
        if(!sourceChecked)continue;
        const la=literal(p+2),lb=literal(p+8);
        if(!fit(la,4)||!fit(lb,4)||la===lb)continue;
        const pa=w(la)-ROM,pb=w(lb)-ROM;
        if((pa&1)||(pb&1)||pa===pb||!fit(pa,6)||!fit(pb,6))continue;
        const alpha=[],beta=[],legal=v=>v===1||v===2||v===4||v===8;
        let bounded=false;
        for(let i=0;i<=8;i++){
            if(!fit(pa+2*i,2)||!fit(pb+2*i,2))break;
            const left=h(pa+2*i),right=h(pb+2*i);
            if(!legal(left)||right!==32*left-1){
                bounded=!legal(left)&&![31,63,127,255].includes(right);break;
            }
            if(i===8)break;
            alpha.push(left);beta.push(right);
        }
        const n=alpha.length;
        const overlaps=(addr,len,other,span)=>addr<other+span&&other<addr+len;
        if(!bounded||![2,4,8].includes(n)||new Set(alpha).size<2||overlaps(pa,2*n,pb,2*n)||
            [la,lb].some(l=>overlaps(pa,2*n,l,4)||overlaps(pb,2*n,l,4))||
            [pa,pb].some(addr=>overlaps(addr,2*n,p-36,54)))continue;
        const patch=(site,base,addr,dest,values)=>{
            const ix=`R[${index}]`;
            const str=values.slice(0,-1).map((v,i)=>`${ix}==${2*i}?${v}:`).join("")+values[n-1];
            sites.set(ROM+site,{guard:`R[${base}]==0x${(ROM+addr).toString(16)}u&&(${ix}&1)==0&&(${ix}>>>1)<${n}`,
                assignment:`R[${dest}]=${str};`});
        };
        patch(p+4,a,pa,prod,alpha);
        patch(p+10,b,pb,index,beta);
        if(++count===32)break;
    }
    return {sites,count};
};

// Indexed copies of packed 4bpp/8bpp tiles, only from a proven tagged
// slice. The original STM instructions still write to the live destination.
module.exports.taggedSliceTileCopies=function taggedSliceTileCopies(rom,slices){
    const ROM=0x08000000,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,bits=n=>{let k=0;for(;n;n&=n-1)k++;return k;};
    const reg=(op,s)=>op>>>s&7,sites=new Map(),banks=[],bodies=new Map();
    let budget=131072;
    for(const slice of slices){
        const {tag,length,payload,consumer}=slice,size=1<<tag;
        if(![5,6].includes(tag)||length%size||length>budget||consumer.tagSlot===null||
            new Set([consumer.tagSlot,...consumer.pairSlots]).size!==3)continue;
        if(!bodies.has(consumer)){
            let found=null;
            for(let p=consumer.pairSite+4;p<=consumer.pairSite+1536&&fit(p,42);p+=2){
                const mv=h(p),loadTag=h(p+2),shift=h(p+4),add=h(p+6),compare=h(p+8),branch=h(p+10),
                    ptr=mv&7,tagReg=reg(loadTag,8);
                if((mv&0xffc0)!==0||(loadTag&0xf8ff)!==(0x9800|consumer.tagSlot)||
                    ptr===tagReg||shift!==(0x4080|tagReg<<3|ptr)||
                    (add&0xfe07)!==(0x1800|ptr)||compare!==(0x2805|tagReg<<8)||
                    (branch&0xff00)!==0xd100)continue;
                const ra=reg(add,3),rb=reg(add,6),base=ra===ptr?rb:rb===ptr?ra:ptr;
                if(base===ptr||base===tagReg)continue;
                // Find the most recent write to the base, not just an
                // arbitrary nearby reload of the descriptor pointer.
                const {preservesArgument}=require("./sprite-layout");
                let loaded=false;
                for(let q=p-2;q>=Math.max(consumer.pairSite+2,p-52);q-=2){
                    const op=h(q);
                    if(op===(0x9800|base<<8|consumer.pairSlots[0])){loaded=true;break;}
                    if(!preservesArgument(op,base))break;
                }
                if(!loaded)continue;
                const other=p+14+((branch<<24)>>23),start=p+12;
                function copies(q,n){
                    if(!fit(q,4+n*4))return null;
                    const ld=h(q),dstCopy=h(q+2),temp=reg(ld,8),dst=dstCopy&7;
                    if((ld&0xf800)!==0x9800||dstCopy!==(temp<<3|dst)||dst===ptr||dst===temp) return null;
                    const out=[];
                    for(let i=0;i<n;i++){
                        const at=q+4+4*i,load=h(at),store=h(at+2),mask=load&255;
                        if((load&0xff00)!==(0xc800|ptr<<8)||store!==(0xc000|dst<<8|mask)||
                            bits(mask)!==4||mask&((1<<ptr)|(1<<dst)))return null;
                        const regs=[];
                        for(let r=0;r<8;r++)if(mask&(1<<r))regs.push(r);
                        out.push({at,ptr,dst,regs,part:16*i});
                    }
                    return out;
                }
                const short=copies(start,2),long=copies(other,4);
                if(!short||!long||other!==start+14)continue;
                const join=h(start+12);
                if((join&0xf800)!==0xe000||start+16+((join<<21)>>20)!==other+20)continue;
                found={5:short,6:long};break;
            }
            bodies.set(consumer,found);
        }
        const body=bodies.get(consumer);
        if(!body||body[tag].some(x=>(sites.get(ROM+x.at)?.length??0)>=16))continue;
        if(banks.length===128)break;
        const bank=banks.length,base=payload.toString(16),words=Array.from({length:length/4},(_,i)=>w(payload-ROM+4*i));
        for(const {at,ptr,dst,regs,part} of body[tag]){
            if(!sites.has(ROM+at))sites.set(ROM+at,[]);
            const off=`(R[${ptr}]-0x${base}u)`,to=`R[${dst}]`;
            const guard=`${off}>=0&&${off}<${length}&&(${off}&${size-1})==${part}&&(${to}&3)==0&&${to}>=0x06000000&&${to}<=0x06017ff0`;
            const assignment=regs.map((r,i)=>`R[${r}]=NativeSliceTiles.word${bank}((${off}>>>2)+${i});`).join("")+`R[${ptr}]+=16;`;
            sites.get(ROM+at).push({guard,assignment});
        }
        banks.push(words);budget-=length;
    }
    return {sites,banks,count:banks.length};
};

// Tile upload sizes by layout selector. Unlike the halfword layout pairs,
// these word counts are consumed with a separate 32/64-byte tile shift.
module.exports.tileUploadDimensions=function tileUploadDimensions(rom){
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),
        ROM=0x08000000,fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const r=(op,s)=>op>>>s&7,sites=new Map();
    let count=0;
    for(const p of find(rom,0xffc0,0x0080,0xc0+38,rom.length-17)){
        const ls=h(p),dim=ls&7,selector=r(ls,3),ld=h(p+2),table=r(ld,8),get=h(p+4),n=get&7,
            shift=h(p+6),depth=r(shift,3),scale=h(p+8),combine=h(p+14),loadVram=h(p+12),vreg=r(loadVram,8),
            tileOffset=h(p+10),target=tileOffset&7;
        if((ld&0xf800)!==0x4800||table===dim||get!==(0x5800|dim<<6|table<<3|n)||
            (shift&0xffc7)!==(0x4080|n)||depth===n||depth===table||
            (scale&0xfff8)!==(0x0040|n<<3)||
            (tileOffset&0xffc0)!==0x02c0||(loadVram&0xf800)!==0x9800||vreg===target||
            combine!==(0x4300|vreg<<3|target)||h(p-2)!==(0x2005|depth<<8)||
            (h(p-8)&0xf800)!==0xe000)continue;
        let top=null;
        for(let q=p-6;q>=p-14;q-=2){
            if(h(q)!==(0x2006|depth<<8))continue;
            const jump=h(q+2);
            if((jump&0xf800)!==0xe000||q+6+((jump<<21)>>20)!==p)continue;
            const cond=h(q-2);
            if((cond&0xff00)!==0xd300||q+2+((cond<<24)>>23)!==p-2||h(q-4)!==(0x2802|selector<<8))continue;
            for(let k=q-6;k>=q-12;k-=2){
                const op=h(k);
                if((op&0xf807)===(0x8800|selector)&&(op&0x07c0)){top=k;break;}
                if(!preservesArgument(op,selector))break;
            }
            if(top!==null)break;
        }
        if(top===null)continue;
        let vram=false;
        for(let q=top-2;q>=p-36;q-=2){
            const op=h(q),d=r(op,8);
            if((op&0xf8ff)!==(0x9000|(loadVram&255)))continue;
            vram=h(q-2)===(0x0640|d<<3|d)&&h(q-4)===(0x2003|d<<8);
            break;
        }
        if(!vram)continue;
        const literal=((p+6)&~3)+4*(ld&255);
        if(!fit(literal,4))continue;
        const at=w(literal)-ROM;
        if((at&3)||!fit(at,20))continue;
        let len=0;
        while(len<=8&&fit(at+4*len,4)&&w(at+4*len)===(len&1?64:32))len++;
        if(![4,8].includes(len)||!fit(at+4*len,4)||[32,64].includes(w(at+4*len))||
            at+4*len>p-36&&at<p+18||at+4*len>literal&&at<literal+4)continue;
        sites.set(ROM+p+4,{guard:`R[${table}]==0x${(ROM+at).toString(16)}u&&(R[${dim}]&3)==0&&(R[${dim}]>>>2)<${len}&&(R[${depth}]==5||R[${depth}]==6)`,
            assignment:`R[${n}]=(R[${dim}]&4)==0?32:64;`});
        if(++count===32)break;
    }
    return {sites,count};
};

// An atlas index (including its flags) is forwarded in stack argument
// one alongside the proven atlas in argument zero. The base may survive
// previous calls to the same renderer in a callee-saved register.
module.exports.taggedAtlasIndexLoads=function taggedAtlasIndexLoads(rom,plans){
    const {preservesArgument}=require("./sprite-layout"),find=require("./halfword-candidates"),ROM=0x08000000,
        fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const r=(op,s)=>op>>>s&7,guards=new Map(),consumerMasks=new Map(),tables=new Map(),banks=[],indexed=new Map();
    let capacity=8192;
    const fromPool=(p,op)=>{const loc=((p+4)&~3)+4*(op&255);return fit(loc,4)?w(loc):null;};
    if(!plans.length)return {sites:new Map(),banks};
    function pushGuard(indexes,indexCount,site,build){
        if(!tables.has(indexes)){
            if(indexCount>capacity)return;
            tables.set(indexes,banks.length);capacity-=indexCount;
            banks.push(Array.from({length:indexCount},(_,i)=>h(indexes-ROM+2*i)));
        }
        const bank=tables.get(indexes),at=ROM+site;
        if(!guards.has(at))guards.set(at,new Map());
        const choices=guards.get(at);
        if(choices.size>=16&&!choices.has(indexes))return;
        const spec=build(bank,Math.min(indexCount,banks[bank].length));
        if(spec)choices.set(indexes,spec);
    }
    // Work backward through a small straight-line window. Only the
    // verified renderer calls are transparent, and then only for saved
    // registers or explicit caller stack slots.
    function previousCall(p,consumer){
        const lo=h(p);
        if((lo&0xf800)!==0xf800||!fit(p-2,4))return false;
        const hi=h(p-2);
        return (hi&0xf800)===0xf000&&p+2+((hi<<21)>>9)+2*(lo&2047)===consumer.entry;
    }
    function constantChoices(p,reg,floor){
        const direct=h(p)&255,alts=new Set();
        // A common selection layout jumps around an inline literal pool:
        // CMP; Bcc right; MOVS a; B merge; [pool]; right: MOVS b; merge.
        // Require both edges to converge on the observed definition.
        for(let branch=p-2;branch>=Math.max(floor+6,p-64);branch-=2){
            const jump=h(branch),other=h(branch-2),cond=h(branch-4),cmp=h(branch-6);
            if((jump&0xf800)!==0xe000||branch+4+((jump<<21)>>20)!==p+2||
                (other&0xff00)!==(0x2000|(reg<<8))||(cond&0xf000)!==0xd000||
                (cond>>>8&15)>13||branch+((cond<<24)>>23)!==p||
                !((cmp&0xffc0)===0x4280||(cmp&0xf800)===0x2800))continue;
            let gap=branch+2;
            if(gap<p&&(gap&2)){
                if(h(gap)!==0x46c0)continue;
                gap+=2;
            }
            if(gap<p&&(p-gap)%4!==0)continue;
            alts.add(other&255);
        }
        if(alts.size!==1)return direct;
        alts.add(direct);
        return alts.size===1?direct:{choices:[...alts]};
    }
    const numbers=x=>typeof x==="number"?[x]:x?.choices??null;
    function arithmetic(x,y,fn){
        const a=numbers(x),b=numbers(y);
        if(!a||!b||a.length>1&&b.length>1)return null;
        const choices=[...new Set(a.flatMap(v=>b.map(w=>fn(v,w)>>>0)))];
        return choices.length===1?choices[0]:{choices};
    }
    function valueBefore(before,reg,consumer,floor,depth){
        if(depth>5)return null;
        for(let p=before-2;p>=floor;p-=2){
            const op=h(p),fmt=op&0xf800;
            if(previousCall(p,consumer)){
                if(!(consumer.savedMask&(1<<reg)))return null;
                p-=2;continue;
            }
            if(r(op,8)===reg){
                if(fmt===0x4800)return fromPool(p,op);
                if(fmt===0x2000)return constantChoices(p,reg,floor);
                if(fmt===0x3000){
                    const v=valueBefore(p,reg,consumer,floor,depth+1);
                    if(numbers(v))return arithmetic(v,op&255,(x,y)=>x+y);
                    return v!==null&&(op&1)===0?v:null;
                }
                if(fmt===0x9800){
                    const slot=op&255;
                    for(let q=p-2;q>=floor;q-=2){
                        const store=h(q),kind=store&0xf800;
                        if(previousCall(q,consumer)){q-=2;continue;}
                        if(kind===0x9000){
                            if((store&255)===slot)return valueBefore(q,r(store,8),consumer,floor,depth+1);
                            continue;
                        }
                        if(!preservesArgument(store,13)||kind===0x6000||kind===0x7000||
                            kind===0x8000||(store&0xf000)===0x5000&&(store>>>9&7)<3)break;
                    }
                    return null;
                }
            }
            if((op&0xfe07)===(0x1800|reg)){
                const left=valueBefore(p,r(op,3),consumer,floor,depth+1);
                const right=valueBefore(p,r(op,6),consumer,floor,depth+1);
                if(numbers(left)&&numbers(right))return arithmetic(left,right,(x,y)=>x+y);
                if(typeof left==="number"&&right?.aligned)return {atlas:left};
                if(typeof right==="number"&&left?.aligned)return {atlas:right};
                return null;
            }
            if(fmt===0&&(op&7)===reg){
                const shift=op>>>6&31,v=valueBefore(p,r(op,3),consumer,floor,depth+1);
                if(shift===0)return v;
                return numbers(v)?arithmetic(v,shift,(x,y)=>x<<y):{aligned:true};
            }
            if(!preservesArgument(op,reg))return null;
        }
        return null;
    }
    function rendererAfterStore(store){
        for(let q=store+2;q<=store+30&&fit(q,4);q+=2){
            const hi=h(q),lo=h(q+2);
            if((hi&0xf800)===0xf000&&(lo&0xf800)===0xf800)
                return q+4+((hi<<21)>>9)+2*(lo&2047);
            if((hi&0xe000)===0xe000||(hi&0xf000)===0xd000||(hi&0xf8ff)===0x9001)break;
        }
        return null;
    }
    const immediate=new Map(),entries=new Map(plans.map(plan=>[plan.consumer.entry,plan.consumer]));
    function* possibleLoads(){
        yield* find(rom,0xf800,0x8800,0xc0,rom.length-3);
        yield* find(rom,0xfe00,0x5a00,0xc0,rom.length-3);
    }
    for(const p of possibleLoads()){
        const op=h(p),dest=op&7,base=r(op,3),index=(op&0xfe00)===0x5a00?r(op,6):null;
        for(let q=p+2;q<=p+8&&fit(q,2);q+=2){
            const next=h(q);
            if(next===(0x9001|dest<<8)){
                const consumer=entries.get(rendererAfterStore(q));
                if(consumer){
                    if(!immediate.has(consumer))immediate.set(consumer,[]);
                    const sites=immediate.get(consumer);
                    if(sites.length<512){
                        const ptr=valueBefore(p,base,consumer,Math.max(0xc0,p-256),0);
                        if(ptr!==null&&!ptr.aligned)sites.push({p,base,dest,index,disp:index===null?2*(op>>>6&31):0,ptr});
                    }
                }
                break;
            }
            if(!preservesArgument(next,dest))break;
        }
    }
    for(const p of find(rom,0xfe00,0x5a00,0xc4,rom.length-5)){
        const op=h(p),base=r(op,3),index=r(op,6),dest=op&7,ld=h(p-2),sh=h(p-4);
        const fixed=(sh&0xff00)===(0x2000|index<<8)&&(sh&1)===0;
        const shifted=(sh&0xf807)===index&&[1,2,3,4].includes(sh>>>6&31);
        if(base===index||(ld&0xff00)!==(0x4800|base<<8)||!(fixed||shifted)||h(p+2)!==(0x9001|dest<<8))continue;
        const ref=fromPool(p-2,ld);
        if(ref===null)continue;
        if(!indexed.has(ref))indexed.set(ref,[]);
        const choices=indexed.get(ref);
        if(choices.length<128)choices.push({p,base,index,dest,fixed});
    }
    for(const plan of plans){
        const {consumer,indexes,indexCount}=plan;
        if(!consumerMasks.has(consumer)){
            let mask=null;
            for(let p=consumer.tagSite+2;p<=consumer.pairSite+512&&fit(p,8);p+=2){
                const incoming=h(p),copy=h(p+2),ld=h(p+4),and=h(p+6),to=copy&7;
                if((incoming&0xfff8)!==(0x6800|(consumer.stackArgumentOffset+4)<<4|consumer.frameRegister<<3)||
                    copy!==((incoming&7)<<3|to)||(ld&0xf800)!==0x4800||r(ld,8)===to||
                    and!==(0x4000|r(ld,8)<<3|to))continue;
                const v=fromPool(p+4,ld);
                if(![31,63,127,255,511,1023].includes(v))continue;
                mask=v;break;
            }
            consumerMasks.set(consumer,mask);
        }
        const mask=consumerMasks.get(consumer);
        if(mask===null||indexCount>mask+1)continue;
        for(const {call,handoff} of plan.calls){
            let read=null,baseReg,index,out;
            for(let s=call-2;s>=handoff-10&&fit(s,2);s-=2){
                const store=h(s);
                if((store&0xe000)===0xe000||(store&0xf000)===0xd000)break;
                if((store&0xf8ff)!==0x9001)continue;
                const valueReg=r(store,8);
                for(let q=s-2;q>=s-14&&fit(q,2);q-=2){
                    const op=h(q),base=r(op,3);
                    if((op&0xf807)===(0x8800|valueReg)){
                        if(base>=4&&(consumer.savedMask&(1<<base))!==0){
                            read=q;baseReg=base;out=valueReg;index=op>>>6&31;
                        }
                        break;
                    }
                    if(!preservesArgument(op,valueReg))break;
                }
                break;
            }
            if(read===null||index>=indexCount)continue;
            let anchor=false;
            for(let q=read-2;q>=Math.max(0xc2,read-256);q-=2){
                const op=h(q);
                if((op&0xff00)===(0x4800|baseReg<<8)){anchor=fromPool(q,op)===indexes;break;}
                if((op&0xf800)===0xf800&&(h(q-2)&0xf800)===0xf000){
                    const target=q+2+((h(q-2)<<21)>>9)+2*(op&2047);
                    if(target!==consumer.entry)break;
                    q-=2;continue;
                }
                if((op&0xff00)===(0x3000|baseReg<<8)&&(op&255)>0&&(op&255)<=64&&(op&1)===0)continue;
                if(!preservesArgument(op,baseReg))break;
            }
            if(!anchor)continue;
            const off=`(R[${baseReg}]-0x${indexes.toString(16)}u)`;
            pushGuard(indexes,indexCount,read,(bank,n)=>{
                const limit=2*(n-index-1);
                if(limit<0)return null;
                return {guard:`${off}>=0&&${off}<=${limit}&&(${off}&1)==0`,
                    assignment:`R[${out}]=NativeSliceTiles.index${bank}((${off}>>>1)+${index});`};
            });
        }
        for(const {p,base,dest,index,disp,ptr} of immediate.get(consumer)??[]){
            if(guards.get(ROM+p)?.has(indexes))continue; // preserve an existing moving-window proof
            const known=numbers(ptr),values=known?.filter(v=>v>=indexes&&!((v-indexes)&1)&&v-indexes+disp<2*indexCount);
            if(known?values.length===0:ptr.atlas!==indexes)continue;
            pushGuard(indexes,indexCount,p,(bank,n)=>{
                const off=`(R[${base}]-0x${indexes.toString(16)}u)`,moving=!known,
                    bound=values?.filter(v=>v-indexes+disp<2*n),
                    baseGuard=moving?`${off}>=0&&(${off}&1)==0`:
                        `(${bound.map(v=>`R[${base}]==0x${v.toString(16)}u`).join("||")})`,
                    words=moving||bound.length!==1?`(${off}>>>1)`:String((bound[0]-indexes)/2);
                if(!moving&&!bound.length)return null;
                if(index!==null){
                    const ix=`R[${index}]`;
                    return {guard:`${baseGuard}&&(${ix}&1)==0&&(${ix}>>>1)<${n}&&${words}<${n}-(${ix}>>>1)`,
                        assignment:`R[${dest}]=NativeSliceTiles.index${bank}(${words}+(${ix}>>>1));`};
                }
                return {guard:`${baseGuard}&&${words}<${n-disp/2}`,
                    assignment:`R[${dest}]=NativeSliceTiles.index${bank}(${words}+${disp/2});`};
            });
        }
        for(const {p,base,index,dest,fixed} of indexed.get(indexes)??[]){
            if(!fixed){
                let slot0=false;
                for(let q=p-6;q>=Math.max(0xc0,p-20);q-=2){
                    const op=h(q);
                    if((op&0xe000)===0xe000||(op&0xf000)===0xd000)break;
                    if((op&0xf8ff)===0x9000){slot0=true;break;}
                }
                if(!slot0)continue;
            }
            if(rendererAfterStore(p+2)!==consumer.entry)continue;
            pushGuard(indexes,indexCount,p,(bank,n)=>({
                guard:`R[${base}]==0x${indexes.toString(16)}u&&(R[${index}]&1)==0&&(R[${index}]>>>1)<${n}`,
                assignment:`R[${dest}]=NativeSliceTiles.index${bank}(R[${index}]>>>1);`
            }));
        }
    }
    // A renderer's independently authenticated index bank may be consumed
    // by a two-dimensional walk instead of an immediate-index veneer. Match
    // the actual row/column updates and the row back edge, not the asset's
    // numeric appearance or a fixed image dimension.
    function tiledRows(p,consumer,indexes,count){
        if(!fit(p-18,74)||h(p)!==0x5a30||(h(p-8)&0xff00)!==0x9800||h(p-6)!==0x9000||
            (h(p-4)&0xff00)!==0x2000||h(p-2)!==0x4348||h(p+2)!==0x9001||
            (h(p-18)&0xff00)!==0x4e00||fromPool(p-18,h(p-18))!==indexes||
            h(p+16)!==0x1c6d||h(p+18)!==0x1cb6||(h(p+22)&0xff00)!==0x2d00||
            (h(p+52)&0xff00)!==0x2900||(h(p+54)&0xff00)!==0xd900||
            p+58+((h(p+54)<<24)>>23)!==p-8||rendererAfterStore(p+2)!==consumer.entry)return null;
        const cols=h(p+22)&255,rows=(h(p+52)&255)+1,stride=h(p-4)&255;
        if(cols<2||rows<2||stride!==cols*2||cols*rows!==count)return null;
        return {cols,rows,stride};
    }
    // Compare against a caller-owned dynamic limit. The taken branch skips
    // a checked-index reporting call and the original LSL still executes.
    // The emitted guard also enforces the independently verified real bank.
    function checkedIndex(p,consumer,indexes){
        if(!fit(p-20,26)||h(p)!==0x5a20||(h(p-20)&0xff00)!==0x4c00||
           fromPool(p-20,h(p-20))!==indexes||(h(p-18)&0xff00)!==0x3000||
           !(h(p-18)&255)||(h(p-16)&0xff00)!==0x9900||(h(p-14)&0xff00)!==0x3100||
           h(p-12)!==0x4288||h(p-10)!==0xd301||(h(p-8)&0xf800)!==0xf000||
           (h(p-6)&0xf800)!==0xf800||(h(p-4)&0xf8ff)!==0x9000||
           h(p-2)!==0x0040||h(p+2)!==0x9001||rendererAfterStore(p+2)!==consumer.entry)return false;
        const fail=p-4+((h(p-8)<<21)>>9)+2*(h(p-6)&2047);
        return fit(fail,2)&&fail!==consumer.entry;
    }
    // A split row walk can use a pointer biased before a second atlas
    // so the same global row/stride survives both sides of the split.
    // Require its sibling to have a full ordinary tiledRows proof and
    // verify the shared renderer tail, bias preparation and both bounds.
    for(const p of find(rom,0xffff,0x5a20,0xc0+48,rom.length-18)){
        if(!fit(p-32,44)||(h(p-32)&0xff00)!==0x2900||(h(p-30)&0xff00)!==0xd900||
           (h(p-8)&0xff00)!==0x9800||h(p-6)!==0x9000||(h(p-4)&0xff00)!==0x2000||
           h(p-2)!==0x4348||h(p+2)!==0x9001||(h(p+4)&0xff00)!==0x4900||
           h(p+6)!==0x4469||(h(p+8)&0xff00)!==0x9800||(h(p+10)&0xf800)!==0xe000)continue;
        const sibling=p-18+((h(p-30)<<24)>>23),tail=p+14+((h(p+10)<<21)>>20);
        if(!fit(tail,6)||h(tail)!==0x002a||!fit(sibling-18,74)||tail!==sibling+10||
           (h(sibling-18)&0xff00)!==0x4e00||(h(sibling-16)&0xff00)!==0x9c00||
           h(sibling+20)!==0x1ca4)continue;
        const siblingEntry=rendererAfterStore(sibling+2),consumer=entries.get(siblingEntry);
        if(!consumer)continue;
        const stride=h(p-4)&255,first=(h(p-32)&255)+1,slot=h(sibling-16)&255;
        const previous=fromPool(sibling-18,h(sibling-18));
        if(!plans.some(a=>a.consumer.entry===siblingEntry&&a.indexes===previous&&
           tiledRows(sibling,consumer,previous,a.indexCount)?.stride===stride))continue;
        let proof=null;
        for(let q=sibling-20;q>=Math.max(0xc0,sibling-4096);q-=2){
            if(h(q)!==(0x9000|slot)||(h(q-6)&0xff00)!==0x4800||
               (h(q-4)&0xff00)!==0x4900||h(q-2)!==0x1808)continue;
            const indexes=fromPool(q-4,h(q-4)),delta=fromPool(q-6,h(q-6));
            if(delta===null||(delta|0)!==-first*stride||
               !plans.some(a=>a.consumer.entry===siblingEntry&&a.indexes===indexes&&
                    a.indexCount>stride/2&&a.indexCount%(stride/2)===0))continue;
            if(proof!==null){proof=null;break;}
            proof=indexes;
        }
        if(proof===null)continue;
        for(const a of plans)if(a.indexes===proof&&a.consumer.entry===siblingEntry&&a.indexCount%(stride/2)===0){
            const base=(proof-first*stride)>>>0,cols=stride/2,rows=a.indexCount/cols;
            const col=`(R[4]-0x${base.toString(16)}u)`;
            pushGuard(proof,a.indexCount,p,(bank,n)=>n!==a.indexCount?null:{
                guard:`${col}>=0&&${col}<${stride}&&(${col}&1)==0&&R[1]>=${first}&&R[1]<${first+rows}&&R[0]==R[1]*${stride}`,
                assignment:`R[0]=NativeSliceTiles.index${bank}((R[1]-${first})*${cols}+(${col}>>>1));`
            });
        }
    }
    const scoped=new Map();
    for(const op of [0x5a30,0x5a20])for(const p of find(rom,0xffff,op,0xd8,rom.length-3)){
        if(!fit(p+2,2)||h(p+2)!==0x9001)continue;
        const entry=rendererAfterStore(p+2);
        if(!entries.has(entry))continue;
        if(!scoped.has(entry))scoped.set(entry,[]);
        const group=scoped.get(entry);
        if(group.length<128)group.push({p,op});
    }
    for(const {consumer,indexes,indexCount} of plans){
        for(const {p,op} of scoped.get(consumer.entry)??[]){
            if(guards.get(ROM+p)?.has(indexes))continue;
            if(op===0x5a30){
                const g=tiledRows(p,consumer,indexes,indexCount);
                if(!g)continue;
                const col=`(R[6]-0x${indexes.toString(16)}u)`;
                pushGuard(indexes,indexCount,p,(bank,n)=>n!==indexCount?null:{
                    guard:`${col}>=0&&${col}<${g.stride}&&(${col}&1)==0&&R[0]>=0&&R[0]<${2*n}&&R[0]%${g.stride}==0`,
                    assignment:`R[0]=NativeSliceTiles.index${bank}((${col}+R[0])>>>1);`
                });
            }else if(checkedIndex(p,consumer,indexes)){
                pushGuard(indexes,indexCount,p,(bank,n)=>({
                    guard:`R[4]==0x${indexes.toString(16)}u&&(R[0]&1)==0&&(R[0]>>>1)<${n}`,
                    assignment:`R[0]=NativeSliceTiles.index${bank}(R[0]>>>1);`
                }));
            }
        }
    }
    for(const p of find(rom,0xffff,0x5a08,0xd0,rom.length-15)){
        const target=rendererAfterStore(p+2);
        const compact=entries.has(target)?compactTileSelector(rom,p,target):null;
        if(!compact)continue;
        const {indexes}=compact;
        pushGuard(indexes,4,p,(bank,n)=>({
            guard:`R[1]==0x${indexes.toString(16)}u&&(R[0]&1)==0&&(R[0]>>>1)<${Math.min(4,n)}`,
            assignment:`R[0]=NativeSliceTiles.index${bank}(R[0]>>>1);`
        }));
    }
    return {sites:new Map([...guards].map(([p,choices])=>[p,[...choices.values()]])),banks};
};

// ARM library copy plus its Thumb-facing wrapper. The relevant aligned
// reads are the 32-byte burst and the word tail. Scope every read to the
// verified call, including the caller's saved link and original destination.
const ARM_REFERENCE_COPY=[
    0xe3520006,0xda00002f,0xe0203001,0xe1b03f83,0x4a00002c,0x2a00001e,0xe2703004,0xe1b03f83,
    0x44d13001,0x44c03001,0x42422001,0x20d130b2,0x20c030b2,0x22422002,0xe3520020,0xba000007,
    0xe92d07f0,0xe2522020,0xa8b107f8,0xa8a007f8,0xcafffffb,0xe8bd07f0,0x012fff1e,0xe2822020,
    0xe3520004,0xba00000a,0xe2522004,0xa4913004,0xa4803004,0xcafffffb,0x012fff1e,0xe1b02f82,
    0x20d130b2,0x20c030b2,0x45d13000,0x45c03000,0xe12fff1e,0xe3100001,0x14d13001,0x14c03001,
    0x12422001,0xe2522002,0xa0d130b2,0xa0c030b2,0xcafffffb,0x012fff1e,0xe2922002,0x15d13000,
    0x15c03000,0xe12fff1e,0xe2522001,0xa4d13001,0xa4c03001,0xcafffffb,0xe12fff1e,
    0xe92d4001,0xebffffc6,0xe8bd4001,0xe12fff1e
];
module.exports.armReferenceCopyBody=()=>ARM_REFERENCE_COPY.slice();
// The small-string range constructor writes its own terminator. Its source
// is [first,last), not a C string, so retain exactly the witnessed span.
function scopedRangeStrings(rom,refs,find,armSites){
    const ROM=0x08000000,fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),
        w=p=>rom.readUInt32LE(p),eq=(p,ops)=>fit(p,ops.length*2)&&ops.every((v,i)=>h(p+i*2)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const consumers=new Map(),text=new Map();
    for(const p of find(rom,0xffff,0xb570,0xc0,rom.length-0x50)){
        if(!eq(p,[0xb570,0x0006,0x000d,0x1a54,0x2c0f,0xd80e,0x6800,0x2c01,0xd007,0x2c00,0xd112,
            0x2300,0x6074,0x5503,0xbc70,0xbc01,0x4700,0x780b,0x7003,0x6830,0xe7f5,
            0x2380,0x05db,0x429c,0xd20a,0x1c60])||
           !eq(p+0x38,[0x60b4,0x6030,0x0022,0x0029])||
           !eq(p+0x44,[0x6830,0xe7e6,0x4801])||!fit(bl(p+0x34),2)||!fit(bl(p+0x4a),2))continue;
        const reference=refs.get(bl(p+0x40));
        if(!reference?.typedBank)continue;
        consumers.set(p,reference);
        if(consumers.size>8)return [];
    }
    // A framed short-string append copies a three-character separator
    // and publishes the new length and NUL itself. The chosen literal
    // is not a generic readable C string: keep exactly the 3 characters.
    for(const p of find(rom,0xf800,0xf000,0x15c,rom.length-13)){
        const reference=refs.get(bl(p)),producer=p-0x6e;
        if(!reference?.typedBank||
            !eq(p-0x9c,[0xb5f0,0x464e,0x4657,0x4645,0x46de,0xb5e0,0xb09b,0xab0a,0x9308,0x2300,0xae08,0x7233,0x6073])||
            (h(producer)&0xff00)!==0x4b00||!eq(producer+2,[0x4699,0x4653,0x4682])||
            !eq(p-6,[0x1840,0x2203,0x4649])||!eq(p+4,[0x2200,0x4640,0x6833,0x6077,0x55da]))continue;
        const pool=((producer+4)&~3)+4*(h(producer)&255);
        if(!fit(pool,4)||pool<p+14&&pool+4>p-0x9c)continue;
        const first=w(pool)-ROM,overlap=(a,n,b,m)=>a<b+m&&b<a+n;
        if(!fit(first,4)||overlap(first,4,p-0x9c,0xaa)||overlap(first,4,pool,4)||
            overlap(first,4,reference.off,ARM_REFERENCE_COPY.length*4))continue;
        const ch=rom.readUInt8(first+1);
        if(rom.readUInt8(first)!==32||rom.readUInt8(first+2)!==32||rom.readUInt8(first+3)!==0||
            ch<=32||ch>=127||ch>=48&&ch<=57||ch>=65&&ch<=90||ch>=97&&ch<=122)continue;
        text.set(ROM+first,{address:ROM+first,bytes:3,text:" "+String.fromCharCode(ch)+" "});
        if(text.size>64)return [];
    }
    if(!consumers.size)return [...text.values()];
    // Short [begin,end) strings whose owner points an object into its
    // own stack frame. The ARM byte loop specializes only this complete
    // call chain; do not export the label as a global cartridge resource.
    const literal=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const pool=((p+4)&~3)+4*(h(p)&255);
        return fit(pool,4)?{pool,end:w(pool)}:null;
    };
    const hx=n=>"0x"+(n>>>0).toString(16);
    for(const p of find(rom,0xf800,0xf000,0xcc,rom.length-3)){
        const ctor=bl(p),ref=consumers.get(ctor);
        if(!ref||!eq(p-12,[0x465b])||!eq(p-4,[0x2300]))continue;
        const store=h(p-8),obj=store&255,derivation=h(p-6),length=(derivation>>>6)&7;
        if((store&0xff00)!==0x9300||obj<4||obj>248||h(p-2)!==(0xa800|obj)||
           (derivation&0xfe3f)!==0x1e11||length<2||length>6)continue;
        const floor=Math.max(0xc0,p-0x400),load=h(p-10);
        let end=literal(p-10,2),slot=-1,buffer=-1;
        if((load&0xff00)===0x9a00&&(load&255)<obj){
            slot=load&255;
            for(let q=p-14;q>=floor;q-=2){
                if(h(q+2)!==(0x9300|slot))continue;
                const proof=literal(q,3);
                if(!proof)continue;
                if(end){end=null;break;}
                end=proof;
            }
        }
        for(let q=p-14;q>=floor;q-=2)if(eq(q,[0xab00|obj+2,0x469b])){buffer=q;break;}
        if(!end||buffer<0)continue;
        const first=end.end-ROM-length;
        const spans=[[end.pool,4],[buffer,p+4-buffer],[ctor,0x4e],[ref.off,ARM_REFERENCE_COPY.length*4]];
        if(!fit(first,length)||spans.some(([a,n])=>first<a+n&&a<first+length))continue;
        const chars=Array.from({length},(_,i)=>rom.readUInt8(first+i));
        if(chars.some(c=>c<32||c>126)||chars.filter(c=>c>=65&&c<=90||c>=97&&c<=122).length<2)continue;
        const owner=24+4*obj,dest=owner+8,src=ROM+first,off=`(R[1]-${hx(src)})`,sp="R[13]",limit=dest+length+1;
        const guard=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${rom.length}&&g.cond(10)&&R[14]==${hx(ref.wrapper+8)}&&`+
            `(${sp}&3)==0&&((${sp}>=0x02000000&&${sp}<=${hx(0x02040000-limit)})||(${sp}>=0x03000000&&${sp}<=${hx(0x03008000-limit)}))&&`+
            `R[6]==${sp}+${owner}&&R[11]==${sp}+${dest}&&g.rw(R[6])==R[11]&&g.rw(${sp})==R[11]&&`+
            `g.rw(${sp}+4)==${hx(ROM+ctor+0x45)}&&g.rw(${sp}+20)==${hx(ROM+p+5)}&&R[4]==${length}&&R[5]==${hx(src)}&&`+
            (slot<0?"":`g.rw(${sp}+${24+4*slot})==${hx(end.end)}&&`)+
            `${off}>=0&&${off}<${length}&&R[2]==${length-1}-${off}&&R[0]==R[11]+${off}`;
        const label=JSON.stringify(String.fromCharCode(...chars));
        const site=ref.start+4*(ARM_REFERENCE_COPY.length-8);
        if(!armSites.has(site))armSites.set(site,[]);
        const cases=armSites.get(site);
        if(cases.length<16)cases.push({guard,assignment:`R[3]=${label}.charAt(${off});R[1]++;`});
    }
    // A framed dialog keeps its inline receiver in R5 and buffer in
    // callee-saved R7. Recover the two end publications and their exact
    // short-span copies without making either label a global ROM string.
    for(const p of find(rom,0xf800,0xf000,0x19c,rom.length-26)){
        const ctor=bl(p),ref=consumers.get(ctor),firstCall=p-0x26;
        if(!ref||!eq(p-0xdc,[0xad16])||!eq(p-0xd8,[0x9a0f,0x0019,0x0028,0x4698])||
            !eq(bl(p-0xd0),[0x0003,0x3308,0xb570,0x0004,0x1e0d,0x6003,0xd00c,0x0008])||!eq(p-0x72,[0x9305])||!eq(p-0x6c,[0x4643,0x3306,0x9303])||
            !eq(p-0x5e,[0xaf18])||!fit(bl(p-0x5c),2)||
            !eq(firstCall-10,[0x9a03,0x2300,0x1f91,0x0028,0x602f])||bl(firstCall)!==ctor||
            !eq(p-10,[0x9a05,0x2300,0x1f11,0x0028,0x602f])||
            !eq(firstCall+4,[0x0028,0x220c,0x210b])||!eq(p+4,[0x0028,0x2210,0x210e])||
            !fit(bl(p+10),2)||bl(firstCall+10)!==bl(p+10)||
            !eq(firstCall+14,[0x6828,0x42b8,0xd003])||!eq(p+14,[0x6828,0x42b8,0xd003]))continue;
        const start0=literal(p-0xda,3),end1=literal(p-0x74,3);
        if(!start0||!end1)continue;
        for(const [caller,from,length,slot] of [[firstCall,{end:start0.end+6,pool:start0.pool},6,3],[p,end1,4,5]]){
            const first=from.end-ROM-length,sp="R[13]",owner=112,dest=120,limit=dest+length+1;
            if(!fit(first,length)||[[p-0xdc,0xf0],[from.pool,4],[ctor,0x4e],[ref.off,ARM_REFERENCE_COPY.length*4]]
                .some(([a,n])=>first<a+n&&a<first+length))continue;
            const chars=Array.from({length},(_,i)=>rom.readUInt8(first+i));
            if(chars.some(c=>c<32||c>126)||chars.filter(c=>c>=65&&c<=90||c>=97&&c<=122).length<2)continue;
            const src=ROM+first,off=`(R[1]-${hx(src)})`,site=ref.start+4*(ARM_REFERENCE_COPY.length-8);
            const guard=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${rom.length}&&g.cond(10)&&R[14]==${hx(ref.wrapper+8)}&&`+
                `(${sp}&3)==0&&((${sp}>=0x02000000&&${sp}<=${hx(0x02040000-limit)})||(${sp}>=0x03000000&&${sp}<=${hx(0x03008000-limit)}))&&`+
                `R[6]==${sp}+${owner}&&R[7]==${sp}+${dest}&&g.rw(R[6])==R[7]&&g.rw(${sp})==R[7]&&`+
                `g.rw(${sp}+4)==${hx(ROM+ctor+0x45)}&&g.rw(${sp}+20)==${hx(ROM+caller+5)}&&R[4]==${length}&&R[5]==${hx(src)}&&`+
                `g.rw(${sp}+${24+4*slot})==${hx(from.end)}&&${off}>=0&&${off}<${length}&&R[2]==${length-1}-${off}&&R[0]==R[7]+${off}`;
            if(!armSites.has(site))armSites.set(site,[]);
            const cases=armSites.get(site),label=JSON.stringify(String.fromCharCode(...chars));
            if(cases.length<16)cases.push({guard,assignment:`R[3]=${label}.charAt(${off});R[1]++;`});
        }
    }
    // Sequential short strings share an inline temporary with an explicit
    // lifetime (construct, assign, check inline pointer, maybe release).
    // The saved caller registers prove the same owner even after the
    // constructor repurposes R4/R6. Keep the two ranges private to the byte loop.
    for(const p of find(rom,0xf800,0xf000,0x320,rom.length-36)){
        const ctor=bl(p),ref=consumers.get(ctor),peer=p-0x34;
        if(!ref||bl(peer)!==ctor||
            !eq(peer-8,[0x2300,0x1f11,0x0020,0x961a])||
            !eq(p-16,[0x238a])||!eq(p-12,[0x009b,0x1f51,0x0020,0x18ef,0x2300,0x961a]))continue;
        const frame=p-0x25e;
        if(!eq(frame,[0xb5f0,0x4645,0x4657,0x464e,0x46de,0xb5e0,0x0007])||
            !eq(frame+16,[0x4698,0x781b,0xb0a1,0x37bd,0x0005,0x37ff,0xac1a,0xae1c,0x2b00,0xd100])||
            !fit(frame+36,2)||(h(frame+36)&0xf800)!==0xe000||
            frame+40+((h(frame+36)<<21)>>20)!==peer-10)continue;
        const pair=[peer,p],assign=bl(p+8),release=bl(p+22),place=bl(p+32);
        const finish=(q,reg)=>eq(q+4,[reg,0x0021])&&eq(q+12,[0x981a,0x42b0,0xd003,0x68a1,0x3101])&&
            bl(q+8)===assign&&bl(q+22)===release&&bl(q)===ctor;
        if(!fit(assign,2)||!fit(release,2)||!fit(place,2)||!pair.every(q=>finish(q,0x0038))||
            !eq(peer+26,[0x0038,0x2258,0x2160])||!eq(p+26,[0x0038,0x2260,0x2170])||
            bl(peer+32)!==place)continue;
        const ranges=[[peer,peer-10,4],[p,p-14,5]];
        // The same frame has a second pair after a mode check. Both
        // operations assign through the same helper and destroy the same
        // local, but address the destination through high register R8.
        const a=p+0x52,b=p+0x88;
        const tail=(q,disp,sub)=>eq(q-18,[disp,0x009b,0x4698])&&
            eq(q-10,[0x2300,sub,0x0020,0x44a8,0x961a])&&finish(q,0x4640);
        const more=eq(p+36,[0x2378,0x469b,0x3b08,0x469a,0x2300,0x4699,0x3303,0x9301,
            0x4643,0x781b,0x2706,0x2b00,0xd000,0xe709])&&tail(a,0x23a5,0x1f91)&&
            tail(b,0x23c0,0x1fd1)&&eq(a+26,[0x4640,0x4652,0x2160])&&
            eq(b+26,[0x465a,0x2170,0x4640])&&bl(a+32)===place&&bl(b+32)===place;
        if(more)ranges.push([a,a-12,6],[b,b-12,7]);
        // The mode loop can return to two earlier locals in the same
        // frame. The destructor is now called directly on the stack
        // object rather than expressed as an inline pointer check.
        const c=p-0x8e,d=p-0x5e,branch=b+42,drop=bl(c+16);
        const loop=more&&eq(branch-6,[0x464b,0x2b00,0xd100])&&fit(branch,2)&&
            (h(branch)&0xf800)===0xe000&&branch+4+((h(branch)<<21)>>20)===c-20;
        if(loop&&fit(drop,2)&&bl(d+14)===drop&&bl(c)===ctor&&bl(d)===ctor&&bl(c+8)===assign&&bl(d+8)===assign&&
            eq(c-20,[0x23db,0x009b,0x4698])&&eq(c-12,[0x2300,0x1f11,0x44a8,0x0020,0x961a,0x370b])&&
            eq(c+4,[0x0021,0x4640])&&eq(c+12,[0x00ff,0x0020])&&
            eq(c+20,[0x003a,0x4640,0x2160])&&bl(c+26)===place&&
            eq(d-18,[0x23f6,0x009b,0x469c])&&eq(d-10,[0x4465,0x1f11,0x2300,0x0020,0x961a])&&
            eq(d+4,[0x0021,0x0028])&&eq(d+12,[0x0020])&&
            eq(d+18,[0x003a,0x2170,0x0028,0x3208])&&bl(d+26)===place&&eq(d+30,[0xe078]))
            ranges.push([c,c-14,4],[d,d-12,4]);
        // A nonzero early selector takes the same two-owner operations
        // before the other rendering branch.
        const e=frame+0x42,f=frame+0x76;
        if(eq(frame+40,[0x681a,0x23b6,0x005b,0x5cd3,0x4699,0x2b00,0xd100,0xe0f3])&&
            eq(e-8,[0x2300,0x1f11,0x0020,0x961a])&&finish(e,0x0038)&&
            eq(e+26,[0x0038,0x2270,0x2160])&&bl(e+32)===place&&
            eq(f-16,[0x238a])&&eq(f-12,[0x009b,0x1fd1,0x0020,0x18ef,0x2300,0x961a])&&
            finish(f,0x0038)&&eq(f+26,[0x0038,0x2278,0x2170])&&bl(f+32)===place)
            ranges.push([e,e-10,4],[f,f-14,7]);


        for(const [call,lit,length] of ranges){
            const end=literal(lit,2);
            if(!end)continue;
            const first=end.end-ROM-length,owner=128,dest=136,limit=dest+length+1;
            if(!fit(first,length)||[[frame,(more?b+44:p+36)-frame],[end.pool,4],[ctor,0x4e],[ref.off,ARM_REFERENCE_COPY.length*4]]
                .some(([a,n])=>first<a+n&&a<first+length))continue;
            const chars=Array.from({length},(_,i)=>rom.readUInt8(first+i));
            if(chars.some(c=>c<32||c>126)||chars.filter(c=>c>=65&&c<=90||c>=97&&c<=122).length<2)continue;
            const sp="R[13]",src=ROM+first,off=`(R[1]-${hx(src)})`;
            const guard=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${rom.length}&&R[14]==${hx(ref.wrapper+8)}&&`+
                `(${sp}&3)==0&&((${sp}>=0x02000000&&${sp}<=${hx(0x02040000-limit)})||(${sp}>=0x03000000&&${sp}<=${hx(0x03008000-limit)}))&&`+
                `R[6]==${sp}+${owner}&&g.rw(${sp}+8)==R[6]&&g.rw(${sp}+16)==${sp}+${dest}&&g.rw(R[6])==${sp}+${dest}&&g.rw(${sp})==${sp}+${dest}&&`+
                `g.rw(${sp}+4)==${hx(ROM+ctor+0x45)}&&g.rw(${sp}+20)==${hx(ROM+call+5)}&&R[4]==${length}&&R[5]==${hx(src)}&&R[0]==${sp}+${dest}+${off}`;

            const emit=(index,cond,cursor,value,increment)=>{
                const site=ref.start+4*index;
                if(!armSites.has(site))armSites.set(site,[]);
                const cases=armSites.get(site);
                if(cases.length<16)cases.push({guard:`${guard}&&g.cond(${cond})&&${cursor}`,
                    assignment:`R[3]=${value};${increment?`R[1]+=${increment};`:""}`});
            };
            if(length<=6||(src&1)){
                const label=JSON.stringify(String.fromCharCode(...chars));
                emit(51,10,`${off}>=0&&${off}<${length}&&R[2]==${length-1}-${off}`,`${label}.charAt(${off})`,1);
            }else if(!(src&3)){
                // At length seven an aligned source goes through one word,
                // then LSLS leaves N=C=1 and R2=0x80000000 for both tail loads.
                emit(27,10,`${off}==0&&R[2]==3`,hx(w(first)),4);
                emit(32,2,`${off}==4&&R[2]==0x80000000`,hx(h(first+4)),2);
                emit(34,4,`${off}==6&&R[2]==0x80000000`,hx(chars[6]),0);
            }else{
                // Equal parity but unequal word alignment uses the halfword
                // loop. Its final byte is read without updating R1.
                for(let j=0;j<6;j+=2)emit(42,10,`${off}==${j}&&R[2]==${5-j}`,hx(h(first+j)),2);
                emit(47,1,`${off}==6&&R[2]==1`,hx(chars[6]),0);
            }
        }
    }
    // One transient-text frame publishes two range ends before either
    // draw path. Match both writes and the independently verified range
    // constructor, so READY/GO-shaped labels retain only their six bytes.
    for(const p of find(rom,0xf800,0xf000,0x16c,rom.length-0x2f2)){
        const reference=consumers.get(bl(p));
        if(!reference||!eq(p-12,[0x2300,0x9a02])||!eq(p-6,[0xa810,0xad12,0x9510])||
            !eq(p+4,[0x4643,0x2107,0x17da,0x17fb,0x400a,0x4019,0x4442,0x19c9])||
            !eq(p-0xa0,[0x9304])||!eq(p-0x9c,[0x9302])||!fit(bl(p-0x9a),2))continue;
        const second=p+0x2dc;
        if(!eq(second-12,[0x2300,0x9a04])||!eq(second-6,[0xa810,0xae12,0x9610])||
            bl(second)!==bl(p)||!eq(second+4,[0x4643,0x2107,0x17da,0x17fb,0x400a,0x4019,0x4442,0x19c9]))continue;
        const lit=(q,r)=>{
            if(!fit(q,2)||(h(q)&0xff00)!==(0x4800|r<<8))return null;
            const pool=((q+4)&~3)+4*(h(q)&255);
            return fit(pool,4)?{pool,value:w(pool)-ROM}:null;
        };
        for(const [begin,end] of [[lit(p-8,1),lit(p-0x9e,3)],[lit(second-8,1),lit(p-0xa2,3)]]){
            if(begin===null||end===null||end.value-begin.value!==6||!fit(begin.value,6))continue;
            const first=begin.value,overlap=(a,n)=>first<a+n&&a<first+6;
            if(overlap(p-0xa2,second+20-(p-0xa2))||overlap(begin.pool,4)||overlap(end.pool,4)||
                overlap(reference.off,ARM_REFERENCE_COPY.length*4))continue;
            const chars=Array.from({length:6},(_,j)=>rom.readUInt8(first+j));
            if(chars.some(x=>x<32||x>126)||chars.filter(x=>x>=65&&x<=90||x>=97&&x<=122).length<2)continue;
            if(text.size<64)text.set(ROM+first,{address:ROM+first,bytes:6,text:String.fromCharCode(...chars)});
        }
    }
    for(const p of find(rom,0xf800,0xf000,0xd8,rom.length-3)){
        const reference=consumers.get(bl(p));
        if(!reference)continue;
        let producer=-1,length=0;
        // r2=last; r1=last-6; r0=SP; stack slot publishes inline destination.
        if(eq(p-8,[0x2300,0x1f91,0x4668,0x9500])){
            producer=p-10;length=6;
        }else if(eq(p-20,[0x6a62,0x3324,0x429a,0xd018])&&
            eq(p-10,[0x2300,0x1f51,0x4668,0xad02,0x9500])&&
            eq(p+4,[0x0020,0x30a9,0x30ff,0x4669])&&fit(bl(p+12),2)){
            producer=p-12;length=5;
        }else if(eq(p-10,[0x0011,0x2300,0x4668,0x390a,0x9500])){
            producer=p-12;length=10;
        }else if(eq(p-18,[0x0011])&&eq(p-2,[0x9500])&&eq(p-8,[0x3909,0x2300,0xad02,0x9500])){
            // Several unrelated stack/object fields are set without writing r2/r1.
            if(!eq(p-22,[0x3bff,0x469c,0x0011])||!fit(p-16,8)||
               (h(p-16)&0xff00)!==0x4b00||!eq(p-14,[0x4466,0x4668,0x50e6]))continue;
            producer=p-24;length=9;
        }
        if(!length||!fit(producer,2)||(h(producer)&0xff00)!==0x4a00)continue;
        const pool=((producer+4)&~3)+4*(h(producer)&255);
        if(!fit(pool,4)||pool>=producer&&pool<p+4)continue;
        const end=w(pool)-ROM,first=end-length;
        const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
        if(!fit(first,length)||overlap(first,length,producer,p+4-producer)||
           overlap(first,length,pool,4)||overlap(first,length,bl(p),0x54)||
           overlap(first,length,reference.off,ARM_REFERENCE_COPY.length*4))continue;
        let value="";
        for(let j=0;j<length;j++){
            const ch=rom.readUInt8(first+j);
            if(ch<32||ch>126)break;
            value+=String.fromCharCode(ch);
        }
        if(value.length!==length)continue;
        text.set(ROM+first,{address:ROM+first,bytes:length,text:value});
        if(text.size>64)return [];
    }
    return [...text.values()];
}
module.exports.scopedStringCopies=function scopedStringCopies(rom,banks){
    const find=require("./halfword-candidates"),{preservesArgument}=require("./sprite-layout"),ROM=0x08000000;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const codeSize=4*ARM_REFERENCE_COPY.length,wrapperOffset=4*(ARM_REFERENCE_COPY.length-4);
    const refs=new Map(),verified=new Map(),copies=[],strings=[],armSites=new Map();
    function body(wrapper){
        if(verified.has(wrapper))return verified.get(wrapper);
        const start=wrapper-wrapperOffset;
        let off=start-ROM,ok=(start&3)===0&&fit(off,codeSize),typedBank=false;
        if(!ok&&(start&3)===0){
            const bank=banks.find(b=>start>=b.dest&&start+codeSize<=b.dest+b.bytes);
            if(bank){
                const delta=start-bank.dest,arm=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
                off=bank.source-ROM+delta;
                ok=fit(off,codeSize)&&ARM_REFERENCE_COPY.every((_,i)=>arm.has(delta+4*i));typedBank=ok;
            }
        }
        const found=ok&&ARM_REFERENCE_COPY.every((v,i)=>w(off+4*i)===v)?{wrapper,start,off,typedBank}:null;
        verified.set(wrapper,found);return found;
    }
    function literal(p,reg){
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|reg<<8))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?{q,address:w(q)}:null;
    }
    for(const p of find(rom,0xffff,0x4778,0xc0,rom.length-11)){
        if((p&3)||![0xe7fd,0x46c0].includes(h(p+2))||w(p+4)!==0xe51ff004)continue;
        const b=body(w(p+8));
        if(b)refs.set(p,b);
    }
    if(!refs.size)return {copies,strings,armSites};
    if([...refs.values()].some(b=>b.typedBank))strings.push(...scopedRangeStrings(rom,refs,find,armSites));
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((v,i)=>h(p+i*2)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const overlaps=(x,n,y,m)=>x<y+m&&y<x+n;
    for(const p of find(rom,0xf800,0xf000,0xca,rom.length-3)){
        const lo=h(p+2);
        if((lo&0xf800)!==0xf800)continue;
        const b=refs.get(p+4+((h(p)<<21)>>9)+2*(lo&2047));
        if(!b)continue;
        const dst=h(p-2),add=h(p-4),size=h(p-6),move=h(p-8);
        // The settings branch initializes a complete fixed-width scalar
        // record before publishing its RAM fields. Neither the vtable
        // before it nor the constants after it belong to this copy.
        const from=literal(p-4,1),form=p-0x15c;
        if(b.typedBank&&from&&eq(p-14,0x6836,0x455e,0xd000)&&
            eq(p-6,0x2238)&&eq(p-2,0x0028)&&
            eq(form,0xb5f0,0x2324,0x4657,0x4682,0x46de,0x464e,0x4645,0x4453,0x469b,0x2300,
              0xb5e0,0x6a46,0xb0a7,0x9311,0x930f,0x930e,0x9310,0xac12,0xad18,0x455e,0xd100)&&
            eq(p+4,0x4653,0x681b,0x4650,0x6c1b)&&eq(bl(p+12),0x4718)&&
            eq(p+16,0x0006,0x2806,0xd100)&&eq(p+30,0x2201,0x632a,0x2200)&&
            eq(p+38,0x636a,0x681b,0x9a0f,0x606a)){
            const f=from.address-ROM;
            if(!(f&3)&&fit(f,56)&&!overlaps(f,56,form,p+44-form)&&
                !overlaps(f,56,from.q,4)&&!overlaps(f,56,b.off,codeSize)){
                const fields=Array.from({length:14},(_,j)=>w(f+4*j));
                if(fields.slice(0,3).every(v=>v===0)&&fields.slice(3,7).every(v=>v>0&&v<=32)&&
                    fields[7]>=16&&fields[7]<=1024&&fields.slice(8,13).every(v=>v===0)&&fields[13]<=1){
                    copies.push({source:from.address,returnLink:ROM+p+5,destDisp:96,wrapper:b.wrapper,start:b.start,words:fields});
                    if(copies.length===32)break;
                    continue;
                }
            }
        }
        let ref=null,delta=0,destDisp=0,bytes=0;
        if((dst&0xff00)===0xa800&&(add&0xff00)===0x3100&&(size&0xff00)===0x2200&&!(add&3)){
            bytes=size&255;delta=add&255;destDisp=4*(dst&255);
            ref=literal(p-8,1);
        }else if((dst&0xf83f)===0x0012&&(size===0x4668||(size&0xff00)===0xa800)){
            // movs r2,#base; optional stack/frame setup;
            // mov r0,sp / add r0,sp,#disp; ldr r1,...;
            // lsls r2,r2,#shift. Multiply without wrapping before bounding.
            let init=0;
            for(let q=p-8;q>=Math.max(0xc0,p-18);q-=2){
                const op=h(q);
                if((op&0xff00)===0x2200){init=op;break;}
                if((op&0xfe00)===0xb400&&(op&0x1ff))continue; // PUSH writes stack only.
                if(!preservesArgument(op,2))break;
            }
            if(!init)continue;
            bytes=(init&255)*2**(dst>>>6&31);destDisp=size===0x4668?0:4*(size&255);
            ref=literal(p-4,1);
        }
        if(bytes<24||bytes>1024||(bytes&3))continue;
        if(!ref&&(move&0xff87)===0x4601){
            const high=move>>>3&15;
            if(high<8||high>11)continue;
            for(let q=p-10;q>=Math.max(0xc2,p-208);q-=2){
                const op=h(q);
                if((op&0xfc00)!==0x4400||((op&7)|(op>>>4&8))!==high)continue;
                if((op&0xff00)===0x4600)ref=literal(q-2,op>>>3&15);
                break;
            }
        }
        if(!ref)continue;
        const source=ref.address+delta,off=source-ROM;
        const overlap=(x,n,y,m)=>x<y+m&&y<x+n;
        if((off&3)||!fit(off,bytes)||overlap(off,bytes,b.off,codeSize)||
            overlap(off,bytes,ref.q,4)||overlap(off,bytes,p-8,12))continue;
        const words=[],text=[],distinct=new Set();
        for(let i=0;i<bytes;i+=4){
            const addr=w(off+i),at=addr-ROM;let value="",letters=0;
            for(let n=0;n<80&&fit(at+n,1);n++){
                const c=rom.readUInt8(at+n);
                if(c<32||c>126)break;
                if(c>=65&&c<=90||c>=97&&c<=122)letters++;
                value+=String.fromCharCode(c);
            }
            if((value.length!==0&&(value.length<3||letters<2))||value.length===80||!fit(at,value.length+1)||
                rom.readUInt8(at+value.length)!==0||overlap(at,value.length+1,off,bytes)||
                overlap(at,value.length+1,b.off,codeSize))break;
            let readable=value.length+1;
            while((at+readable)%4!==0&&fit(at+readable,1)&&rom.readUInt8(at+readable)===0&&
                !overlap(at+readable,1,off,bytes)&&!overlap(at+readable,1,b.off,codeSize))readable++;
            words.push(addr);text.push({address:addr,bytes:readable,text:value});
            if(value.length)distinct.add(addr);
        }
        if(words.length*4!==bytes||distinct.size<4)continue;
        copies.push({source,returnLink:ROM+p+5,destDisp,wrapper:b.wrapper,start:b.start,words});
        strings.push(...text);
        if(copies.length===32)break;
    }
    return {copies,strings,armSites};
};

// Level curves are numeric binary32 values, not readable cartridge data.
// Proof identifies the original bounded Thumb load, the compact mode/state
// selector, and the RAM publication. Emit Java floats rounded back to
// the exact 32-bit result; preserve flags, original store and fallback.
module.exports.levelCurves=function levelCurves(rom){
    const find=require("./halfword-candidates"),ROM=0x08000000,sites=new Map();
    const h=p=>rom.readUInt16LE(p),fit=(p,n)=>Number.isInteger(p)&&p>=0xc0&&p+n<=rom.length,
        eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>x===null||h(p+2*i)===x);
    // The factory exposes integer ROM reads, not Node Buffer.readFloatLE.
    // Widen the binary32 value exactly to JS Number from the same word.
    const float32=p=>{
        const bits=rom.readUInt32LE(p),e=(bits>>>23)&255,f=bits&0x7fffff;
        const magnitude=e===255?(f?NaN:Infinity):(f+(e?0x800000:0))*Math.pow(2,(e||1)-150);
        return bits>>>31?-magnitude:magnitude;
    };
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?{pool:q,value:rom.readUInt32LE(q)}:null;
    };
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    const hex=x=>"0x"+x.toString(16);
    for(const p of find(rom,0xffff,0x6dda,0xe0,rom.length-9)){
        if(!eq(p-0x5a,0xb5f8,0x23a6,0x011b,0x58c3,0x0004,0x2b01,0xd017)||
            !eq(p-28,null,0x58e3,0x2b01,0xd013,null,0x58e3,0x2b00,0xd00b)||
            !eq(p-10,0x2b13,0xdc24,0x3b01,0x009b,0x18d3,0x6dda,null,0x50e2,0xbcf8,0xbc01,0x4700))continue;
        const owner=lit(p-20,3),publication=lit(p+2,3);
        if(owner===null||publication===null||owner.value>0x3ffc||publication.value>0x3ffc||
            (owner.value&3)||(publication.value&3)||owner.value===publication.value)continue;
        function row(at,origin,offset,count,lower){
            if(origin===null)return;
            const base=origin.value+offset,f=base-ROM;
            if((f&3)||!fit(f,4*count)||overlaps(f,4*count,origin.pool,4)||overlaps(f,4*count,p-0x5a,p+12-(p-0x5a)))return;
            const vals=Array.from({length:count},(_,i)=>float32(f+i*4));
            if(vals.some((v,i)=>!Number.isFinite(v)||v<0.001||v>64||i>0&&v<vals[i-1])||
                vals[0]===vals.at(-1))return;
            const root=`R[4]>=0x02000000&&R[4]<=${hex(0x02040000-owner.value-4)}||R[4]>=0x03000000&&R[4]<=${hex(0x03008000-owner.value-4)}`,
                delta=`(R[3]-${hex(origin.value)})`,idx=`(${delta}>>>2)`;
            const guard=`(R[4]&3)==0&&(${root})&&${delta}>=0&&${delta}<${count*4}&&(${delta}&3)==0&&g.rw(R[4]+${owner.value})`;
            sites.set(ROM+at,{guard:guard+(lower===0?`>=${idx}&&(${idx}==29||g.rw(R[4]+${owner.value})==${idx})`:`==${idx}+1`),
                assignment:`switch(${idx}){${vals.map((v,i)=>`case ${i}:R[2]=Float.floatToRawIntBits(${v}f);break;`).join("")}default:throw new AssertionError("level curve");}`});
        }
        row(p,lit(p-12,2),92,19,1);
        // A sibling caps the same producer against 29, then uses a second
        // curve without subtracting one. Recheck the exact cap and stride.
        const s=p-36,a=lit(s-16,3),write=lit(s+2,3);
        if(a!==null&&write!==null&&a.value===owner.value&&write.value===publication.value&&
            eq(s-14,0x58c3,null,0x2b1d,0xdd00,0x231d,0x009b,0x18d3,0x6e5a,null,0x50e2))
            row(s,lit(s-12,2),100,30,0);
        if(sites.size>48)return new Map();
    }
    return sites;
};

// Immutable five-pair displacement rows: two shape groups, two signs,
// four source orientations; never grant access to neighboring ROM data.
module.exports.kickTables=function(rom){
    const ROM=0x08000000,fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),
        w=p=>rom.readUInt32LE(p),hex=n=>"0x"+n.toString(16),find=require("./halfword-candidates"),
        sites=new Map(),sw=require("./local-thumb-dispatch").inspect;
    const eq=(p,a)=>fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const lit=(p,r)=>{if(!fit(p,2)||h(p)>>>8!==0x48+r)return null;
        const q=((p+4)&~3)+4*(h(p)&255);return fit(q,4)?{q,value:w(q)}:null;};
    const bl=p=>{if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);};
    const prefix=[null,0x58e3,0x425a,0x415a,0x4694,0x0ff2,0x0090,0x1880,0x4662,null,0x4689,
        0x00bb,0x19db,0x0092,0x00c0,0x005b,0x4462,0x181f,0x0112,0x18bf,0x189b,0x567f,0x181b,0x4499,0x46b8];
    const ownerShape=[null,0x58c3,0xb5f0,0x4657,0x464e,0x4645,0x46de,0x4698,null,0xb5e0,0x58c7,0x4643,0x0004,0x000e,0xb089];
    for(const anchor of find(rom,0xffff,0x567f,0x100,rom.length-213)){
        const p=anchor-42,shapeSlot=lit(p,3),table=lit(p+18,1),attempt=bl(p+64);
        if(!eq(p,prefix)||!shapeSlot||!table||!fit(attempt,2)||shapeSlot.value<0x20||
            shapeSlot.value>0x2000||(shapeSlot.value&3)||!eq(p+50,[0x464b,0x2701,0x57df,0x4641,0x002b,0x003a,0x0020]))continue;
        const arms=[80,114,148,182],shape=shapeSlot.value,base=table.value,off=base-ROM;
        if(!fit(off,160)||(off&1)||off<p+198&&off+160>p||[shapeSlot.q,table.q].some(q=>off<q+4&&off+160>q))continue;
        if(!arms.every((d,i)=>eq(p+d,[0x464b,0x789b+(i<<7),0x061b,0x161b,0x4698,0x2703+2*i,0x464b,0x57df])&&
            (i===3||eq(p+d+16,[0x4641,0x002b,0x003a,0x0020])&&bl(p+d+24)===attempt)))continue;
        let owner=-1;
        for(let q=p-32;q>=Math.max(0xc0,p-0x1000);q-=2){
            const at=lit(q+16,3);
            if(!at||at.value!==shape+4||!eq(q,ownerShape))continue;
            const branch=sw(rom,q+60);
            if(!branch||!branch.targets.some(v=>v>=ROM+q&&v<ROM+p))continue;
            owner=q;break;
        }
        if(owner<0||off<owner+64&&off+160>owner)continue;
        const rows=Array.from({length:16},(_,j)=>Array.from({length:10},(_,k)=>rom.readInt8(off+10*j+k)));
        if(new Set(rows.map(r=>r.join())).size<8||rows.some(r=>r[0]||r[1]||r.some(v=>Math.abs(v)>2)||
            new Set(Array.from({length:5},(_,i)=>r.slice(2*i,2*i+2).join())).size!==5))continue;
        const rb=`g.rw(R[4]+${shape+4})`,row=`(${rb}+4*(R[6]>>>31)+8*(g.rw(R[4]+${shape})==0?1:0))`,
            a=`(R[4]&3)==0&&((R[4]>=0x02000000&&R[4]<=0x02040000-${shape+8})||(R[4]>=0x03000000&&R[4]<=0x03008000-${shape+8}))`,
            guard=`Program.NO_CARTRIDGE&&${a}&&${rb}>=0&&${rb}<4`;
        function emit(d,rd,lane,extra,signed){
            const value=rows.map(r=>"\\u"+(r[lane]+0x400).toString(16).padStart(4,"0")).join("");
            sites.set(ROM+p+d,{guard:`${guard}&&${extra}`,assignment:`R[${rd}]=("${value}".charAt(${row})-0x400)${signed?"":"&255"};`});
        }
        const live=`R[9]==${hex(base)}+10*${row}&&R[3]==R[9]`;
        emit(42,7,0,`R[1]==${hex(base)}&&R[9]==R[1]&&R[3]==10*${row}&&R[7]==R[3]`,true);
        emit(54,7,1,`${live}&&R[7]==1`,true);
        arms.forEach((d,i)=>{emit(d+2,3,2+2*i,live,false);emit(d+14,7,3+2*i,`${live}&&R[7]==${3+2*i}`,true);});
        if(sites.size>40)return new Map();
    }
    return sites;
};

// A pair of cooperative periodic sprite producers consumes same-base signed
// coordinate rows. Both loop bounds and the shared consumer corroborate the
// table extent. Preserve the one unsigned read of its second lane.
module.exports.periodicCoordinatePairs=function(rom){
    const ROM=0x08000000,find=require("./halfword-candidates"),sites=new Map(),owners=new Map(),
        fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p);
    const seq=(p,a)=>fit(p,a.length*2)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!fit(p,2)||h(p)>>>8!==0x48+r)return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?{at:q,value:rom.readUInt32LE(q)}:null;
    };
    const call=p=>seq(p,[null,null])&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const p of find(rom,0xff00,0x4900,0xc4,rom.length-150)){
        if(!seq(p-4,[0x7816,null,null,0x00b6,0x1876,0x2300,0x5ef1,0x2302,0x5ef2,0x2302])||
           !seq(p+50,[0x8870,0x0100,0x8638])||
           !seq(p+76,[0x4642,0x8810,0x3001,0x8010,0x0400,0x0c00,null,null,0x8850,0x3001,0x8050])||
           (h(p+88)&0xff00)!==0x2800||(h(p+90)&0xff00)!==0xd900)continue;
        const timer=h(p+88)&255,unwrapped=p+94+((h(p+90)<<24)>>23),
            a=lit(p,1),sprite=lit(p-2,0),fn=call(p+16);
        if(timer<4||timer>10||!a||!sprite||sprite.value===a.value||!fit(sprite.value-ROM,4)||
           !fit(fn,2)||!fit(unwrapped,2)||unwrapped<=p+98)continue;
        // The primary producer's alternate path resets the same counter,
        // and its frame exits before the next routine.
        if(!seq(unwrapped,[0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700])||
           !seq(unwrapped-6,[0x2000,0x4643,0x8018]))continue;
        const matches=[];
        for(let q=unwrapped+12;q<=unwrapped+0x100&&fit(q-22,42);q+=2){
            if(!seq(q-22,[0x8861,0x78a2,0x1d08,0x8060,0x0400,0x0c00,0x2800|timer,0xd901,
                    0x1e08|((timer-3)<<6),0x8060,null,null,0x0092,0x1852,0x2300,0x5ed1,0x2302,0x5ed2,0x2303])||
                call(q+16)!==fn)continue;
            const b=lit(q,1),peer=lit(q-2,0);
            if(!b||b.value!==a.value||!peer||peer.value===a.value||!fit(peer.value-ROM,4))continue;
            matches.push({q,b,peer});
        }
        if(matches.length!==1)continue;
        const {q,b,peer}=matches[0],off=a.value-ROM,count=timer+1,end=off+4*count;
        if((off&3)||!fit(off,4*count)||off<q+20&&end>p-4||[a,b,sprite,peer].some(x=>off<x.at+4&&end>x.at)||
           [sprite,peer].some(x=>x.value>=a.value&&x.value<a.value+4*count))continue;
        const rows=Array.from({length:count},(_,i)=>[rom.readInt16LE(off+4*i),rom.readInt16LE(off+4*i+2)]);
        if(new Set(rows.map(x=>x.join())).size<3||rows.some(x=>x.some(v=>v< -512||v>511)))continue;
        if(owners.has(a.value))return new Map(); // conflicting structural owners
        owners.set(a.value,true);
        const base="0x"+a.value.toString(16);
        function add(site,addressReg,dst,lane,signed){
            const r=`R[${addressReg}]`,index=`((${r}-${base})>>>2)`;
            const value=rows.reduceRight((text,pair,i)=>i===count-1?String(pair[lane]):
                `${index}==${i}?${pair[lane]}:${text}`,"");
            sites.set(ROM+site,{guard:`Program.NO_CARTRIDGE&&${r}>=${base}&&${r}<=${base}+${4*(count-1)}&&((${r}-${base})&3)==0${signed?`&&R[3]==${2*lane}`:""}`,
                assignment:`R[${dst}]=(${value})${signed?"":"&65535"};`,
                // The sole unsigned lane uses the original immediate LDRH
                // (R6+2). Its existing live owner check is exactly the
                // disjoint set of effective addresses below, not a second
                // register or a caller-state condition.
                ...(signed?{}:{structural:{
                    site:{width:2,dst,base:addressReg,offset:2,romLength:rom.length},
                    rows:rows.map((pair,i)=>({cell:{address:a.value+4*i+2,width:2,backing:pair[1]&65535}})),
                }})});
        }
        add(p+8,6,1,0,true);add(p+12,6,2,1,true);add(p+50,6,0,1,false);
        add(q+8,2,1,0,true);add(q+12,2,2,1,true);
        if(sites.size>40)return new Map();
    }
    return sites;
};

// Match the complete immutable C-locale table and its exact Thumb consumer
// (newlib libc/ctype/ctype_.c, toupper.c and tolower.c). Do not publish table
// addresses as readable ranges or infer extended-single-byte locale rules.
module.exports.cLocaleCaseConversion=function(rom){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const flags=c=>{
        if(c<0||c>127)return 0;
        if(c<32||c===127)return c>=9&&c<=13?40:32;
        if(c===32)return 136;
        if(c>=48&&c<=57)return 4;
        if(c>=65&&c<=90)return c<=70?65:1;
        if(c>=97&&c<=122)return c<=102?66:2;
        return 16;
    };
    for(let p=0xc0;p+20<=rom.length&&p+20<=0x02000000;p+=2){
        if(h(p)!==0x2203||h(p+2)!==0x4b03||h(p+4)!==0x5c1b||h(p+6)!==0x4013||
            h(p+10)!==0xd100||h(p+14)!==0x4770)continue;
        const cmp=h(p+8),adjust=h(p+12);
        if(!(cmp===0x2b02&&adjust===0x3820||cmp===0x2b01&&adjust===0x3020))continue;
        const lit=((p+6)&~3)+12,base=w(lit),q=base-0x08000000;
        if(q<=0xc0||q+256>rom.length||q+256>0x02000000||q-1<lit+4&&p<q+256)continue;
        let match=true;
        for(let c=-1;c<256;c++)if(rom.readUInt8(q+c)!==flags(c)){match=false;break;}
        if(!match)continue;
        sites.set(0x08000000+p+4,{
            guard:`Program.NO_CARTRIDGE&&R[3]==0x${base.toString(16)}u&&R[2]==3&&R[0]>=-1&&R[0]<=255`,
            assignment:"int cCharacter=R[0];R[3]=(cCharacter<0||cCharacter>127)?0:"+
                "(cCharacter<32||cCharacter==127)?((cCharacter>=9&&cCharacter<=13)?40:32):"+
                "(cCharacter==32)?136:(cCharacter>=48&&cCharacter<=57)?4:"+
                "(cCharacter>=65&&cCharacter<=90)?(cCharacter<=70?65:1):"+
                "(cCharacter>=97&&cCharacter<=122)?(cCharacter<=102?66:2):16;",
        });
    }
    return sites;
};

// Tonc's 512-sample signed 4.12 sine LUT:
// https://www.coranac.com/tonc/text/fixed.htm
// Match every sample, then lower the verified signed fetch to StrictMath.
// The table is not emitted, and the original signed post-shift remains.
module.exports.toncSineSamples=function(rom){
    const ROM=0x08000000,sites=new Map(),tables=new Map(),find=require("./halfword-candidates");
    const fit=(p,n)=>Number.isInteger(p)&&p>=0xc0&&p+n<=rom.length,
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((x,i)=>h(p+2*i)===x);
    const literal=(p,reg)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|reg<<8))return null;
        const pool=((p+4)&~3)+4*(h(p)&255);
        return fit(pool,4)?{pool,base:w(pool)}:null;
    };
    const b=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const hex=x=>"0x"+x.toString(16),overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    function table(lit,start,end){
        if(!lit)return false;
        const s=lit.base-ROM;
        if((s&1)||!fit(s,1024)||overlap(s,1024,lit.pool,4)||overlap(s,1024,start,end-start))return false;
        if(!tables.has(s)){
            let exact=true;
            for(let i=0;i<512;i++){
                if((h(s+i*2)<<16>>16)!==Math.trunc(4096*Math.sin(i*(Math.PI/256)))){exact=false;break;}
            }
            tables.set(s,exact);
        }
        return tables.get(s);
    }
    function emit(p,input,base,dst,direct,extra){
        const r=`R[${input}]`;
        sites.set(ROM+p,{
            guard:`Program.NO_CARTRIDGE&&R[${base}]==${hex(direct)}&&${r}>=0&&${r}<=1022&&(${r}&1)==0${extra}`,
            assignment:`R[${dst}]=(int)(4096.0*StrictMath.sin(${r}*(StrictMath.PI/512.0)));`,
        });
    }
    let scanned=0;
    for(const p of find(rom,0xfe00,0x5e00,0xc4,rom.length-3)){
        if(++scanned>65536||sites.size>64)return new Map();
        const op=h(p),dst=op&7,r0=op>>>3&7,r1=op>>>6&7,shift=h(p-2);
        if(r0===r1||(shift&0xffc0)!==0x0040)continue;
        const index=shift&7,phase=shift>>>3&7;
        if(index!==r0&&index!==r1)continue;
        const base=index===r0?r1:r0,post=h(p+2);
        // ASRS of the signed sample; reject unsigned, unrelated or
        // differently consumed loads even if their data happens to fit.
        if((post&0xfff8)!==(0x12c0|dst<<3))continue;
        const lit=literal(p-4,base);
        if(phase!==base&&table(lit,p-4,p+4)){
            const link=phase===index?"":`&&R[${phase}]==(R[${index}]>>>1)`;
            emit(p,index,base,dst,lit.base,link);
            continue;
        }
        // Framed dialog: SP+56 owns the table; SP+0 retains a +6 clock
        // that wraps at 512 before this saved-phase corridor.
        const producer=p-0x2ce,tick=p-0xd4,source=literal(producer,3);
        if(op!==0x5e9b||!eq(p-6,0x9b00,0x9a0e,0x005b)||!eq(p+2,0x12db,0x4699)||
            !eq(producer+2,0x930e,0xaf18)||!eq(tick,0x9b00,0x3306,0x001a,0x9300,0x2380,0x009b,0x429a,0xda00)||
            !eq(tick+18,0x2300,0x9300)||b(tick+16)!==producer+6||b(tick+22)!==producer+6||
            !table(source,producer,p+6))continue;
        emit(p,index,base,dst,source.base,
            `&&(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=0x0203ffc4)||(R[13]>=0x03000000&&R[13]<=0x03007fc4))&&`+
            `g.rw(R[13]+56)==${hex(source.base)}&&g.rw(R[13])==(R[${index}]>>>1)`);
    }
    return sites;
};

// A counted setup loop loads two unsigned byte parameters per object.
// Admit the exact two readers only, with a live cursor/counter guard.
module.exports.countedObjectBytePairs=function(rom){
    const ROM=0x08000000,find=require('./halfword-candidates'),sites=new Map();
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length,h=p=>rom.readUInt16LE(p),
        seq=(p,a)=>fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x);
    const call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    for(const p of find(rom,0xf807,0x7801,0xc0+30,rom.length-17)){
        const first=h(p),cursor=first>>>3&7,head=p-30,latch=p+8;
        if(cursor<4||first!==(0x7801|(cursor<<3))||h(p+2)!==(0x7842|(cursor<<3)))continue;
        const bump=h(latch+2),counter=bump>>>8&7,cmp=h(latch+4),bound=cmp&255,back=h(latch+6);
        if(counter<4||cursor===counter||[4,7].includes(cursor)||[4,7].includes(counter)||
            h(latch)!==(0x3002|(cursor<<8))||bump!==(0x3001|(counter<<8))||
            (cmp&0xff00)!==(0x2800|(counter<<8))||(back&0xff00)!==0xdd00||
            latch+10+((back<<24)>>23)!==head+8||bound<1||bound>23||
            !seq(latch+8,[0xbcf0,0xbc01,0x4700]))continue;
        // The corresponding loop indexes a single object-pointer array;
        // a separate setup call and one publication precede the pair.
        if(!seq(head,[0xb5f0,0x1c07,0x2000|(counter<<8),null,
            0x0080|(counter<<3),0x1c3c,null,0x1824,0x6820,0x2101,null,null,0x6820,null,0x61c1])||
            (h(head+12)&0xff00)!==0x3400||(h(head+12)&3)||
            (h(head+6)&0xff00)!==(0x4800|(cursor<<8))||(h(p-4)&0xff00)!==0x4900)continue;
        const setup=call(head+20),sink=call(p+4);
        if(!fit(setup,2)||!fit(sink,16)||setup===sink)continue;
        const x=h(sink),y=h(sink+2),flag=h(sink+4),xf=(x>>>6&31)*2,yf=(y>>>6&31)*2;
        if((x&0xf83f)!==0x8001||(y&0xf83f)!==0x8002||xf===yf||
            (flag&0xff00)!==0x3000||[xf,xf+1,yf,yf+1].includes(flag&255)||
            !seq(sink+6,[0x7801,null,0x4311,0x7001,0x4770]))continue;
        const mask=h(sink+8);
        if((mask&0xff00)!==0x2200||!(mask&255)||((mask&255)&((mask&255)-1)))continue;
        const lp=((head+10)&~3)+4*(h(head+6)&255),cp=(p&~3)+4*(h(p-4)&255);
        if(!fit(lp,4)||!fit(cp,4)||lp<latch+14||cp<latch+14||lp===cp)continue;
        const base=rom.readUInt32LE(lp),tg=rom.readUInt32LE(cp),off=base-ROM,count=bound+1,bytes=count*2;
        if(!fit(off,bytes)||!(tg&1)||!fit((tg&~1)-ROM,2)||[lp,cp,setup,sink,(tg&~1)-ROM].some((q,i)=>
            overlap(off,bytes,q,i===3?16:i<2?4:2))||overlap(off,bytes,head,latch+14-head))continue;
        const pairs=Array.from({length:count},(_,i)=>[rom.readUInt8(off+2*i),rom.readUInt8(off+2*i+1)]);
        const hex='0x'+base.toString(16),r='R['+cursor+']',i='R['+counter+']';
        for(let lane=0;lane<2;lane++){
            const value=pairs.reduceRight((a,row,j)=>j===bound?String(row[lane]):i+'=='+j+'?'+row[lane]+':'+a,'');
            const at=ROM+p+2*lane,guard='Program.NO_CARTRIDGE&&'+i+'>=0&&'+i+'<='+bound+'&&'+r+'=='+hex+'+2*'+i;
            if(sites.has(at))return new Map();
            sites.set(at,{guard,assignment:'R['+(lane+1)+']=g.readProvedCartByte('+r+'+'+lane+',('+value+'));',
                ...(lane===0?{publication:{site:ROM+p-2,target:tg,objectCount:count}}:{})});
        }
        if(sites.size>32)return new Map();
    }
    return sites;
};
