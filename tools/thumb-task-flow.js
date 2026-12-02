"use strict";
const ROM=0x08000000,dispatch=require("./local-thumb-dispatch");
// Affine values are a*taskId+b (or null). The task scheduler supplies the
// byte-sized row index; the proof below never assumes a specific row value.
const val=(a,b)=>[a,b],cn=n=>val(0,n);
const add=(x,y)=>x&&y?val((x[0]+y[0])>>>0,(x[1]+y[1])>>>0):null;
const mul=(x,n)=>x?val(Math.imul(x[0],n)>>>0,Math.imul(x[1],n)>>>0):null;
const same=(x,y)=>x===y||x&&y&&x[0]===y[0]&&x[1]===y[1];

// Bounded dataflow from a Thumb function entry into all its store paths.
// Direct calls use the ABI: r0-r3/r12/LR lose their facts, r4-r11
// survive. This provides translation seeds only, not a dispatch rewrite.
function reachesTaskStore(rom,entry,store,baseReg,valueReg,arenas,writers=null,spriteArg=false){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),lo=entry,hi=store+2;
    const fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const states=new Map(),pending=[],halves=new Set(),literals=new Set();
    let valid=true;
    function returnsAfterStore(p){
        if(p<=hi||p>hi+24||!fit(p,2))return false;
        if((h(p)&0xff80)===0xb000)p+=2; // release local stack frame
        if(!fit(p,2))return false;
        if((h(p)&0xff00)===0xbd00)return true;
        if((h(p)&0xff00)===0xbc00&&h(p)&255)p+=2;
        if(!fit(p,4))return false;
        const op=h(p),mask=op&255;
        if((op&0xff00)!==0xbc00||mask===0||(mask&(mask-1)))return false;
        return h(p+2)===(0x4700|((31-Math.clz32(mask))<<3));
    }
    // A branch beyond the store is disjoint from this proof only if
    // all of its local continuations stay beyond the store. This applies
    // to scheduler rows and sprites alike; reject a reentry or indirect exit.
    function closedForwardExit(p){
        if(p<=hi||p>hi+224)return false;
        const pending=[[p,-1]],seen=new Set(),nonStarts=new Set();
        while(pending.length&&seen.size<256){
            const [at,restored]=pending.pop(),key=at*16+restored+1;
            if(at<hi||at>hi+224||!fit(at,2)||nonStarts.has(at))return false;
            if(seen.has(key))continue;
            seen.add(key);
            const op=h(at),mask=op&255;
            if(op===0x4770||(op&0xff00)===0xbd00)continue;
            if((op&0xff00)===0x4700){
                if(restored>=0&&op===(0x4700|(restored<<3)))continue;
                return false;
            }
            if((op&0xf800)===0xf000){
                if(!fit(at,4)||(h(at+2)&0xf800)!==0xf800)return false;
                const t=at+4+((op<<21)>>9)+2*(h(at+2)&2047);
                if(!fit(t,2)||t>=lo&&t<=hi+224)return false;
                for(let r=0;r<=8;r++)if(seen.has((at+2)*16+r))return false;
                nonStarts.add(at+2);pending.push([at+4,-1]);continue;
            }
            if((op&0xf800)===0xe000){pending.push([at+4+((op<<21)>>20),-1]);continue;}
            if((op&0xf000)===0xd000&&(op>>>8&15)<14){
                pending.push([at+4+((op<<24)>>23),-1],[at+2,-1]);continue;
            }
            if((op&0xff00)===0xbc00&&mask){
                pending.push([at+2,mask&(mask-1)?-1:31-Math.clz32(mask)]);continue;
            }
            const high=(op&0xfc00)===0x4400&&(op>>>8&3)<3&&((op&7)|((op>>>4)&8))!==15;
            if(!(op<0x4400||high||(op>=0x4800&&op<0xa000)||(op&0xff80)===0xb000))return false;
            pending.push([at+2,-1]);
        }
        return pending.length===0;
    }
    const push=(p,r)=>{
        if(p===hi||returnsAfterStore(p)||closedForwardExit(p))return;
        if(p<lo||p>=hi||(p&1)||halves.has(p)||literals.has(p)){valid=false;return;}
        const old=states.get(p);
        if(!old){states.set(p,r);pending.push(p);return;}
        const merged=old.map((x,i)=>same(x,r[i])?x:null);
        if(merged.some((x,i)=>!same(x,old[i]))){states.set(p,merged);pending.push(p);}
    };
    const initial=Array(17).fill(null),needsSpriteGuard=spriteArg==="allocatedGuarded";
    // Model the argument for the independently recognised scheduler's byte
    // row-ID domain, not for arbitrary direct callers of the same function.
    if(!writers)initial[0]=val(1,0);
    push(entry,initial);
    let steps=0;
    while(pending.length&&valid&&++steps<=2048){
        const p=pending.pop(),r=states.get(p).slice(),op=h(p);
        if(p===store)continue;
        const rd=op&7,rs=(op>>>3)&7,rx=(op>>>6)&7,kind=op&0xf800;
        const comparedIndex=r[16];
        r[16]=null;
        if(kind===0xf000){
            if(p+4>hi||(h(p+2)&0xf800)!==0xf800||states.has(p+2)||literals.has(p+2)){valid=false;break;}
            const t=p+4+((op<<21)>>9)+2*(h(p+2)&2047);
            if(!fit(t,2)||t>=lo&&t<hi){valid=false;break;}
            halves.add(p+2);for(const i of [0,1,2,3,12,14])r[i]=null;
            if(writers&&arenas.has(writers.get(t))){
                // Each creator can return a different ID. Forget earlier
                // ID-derived aliases before tracking the new result.
                for(let i=0;i<r.length;i++)if(r[i]?.[0])r[i]=null;
                r[0]=val(1,0);r[15]=null;
            }
            push(p+4,r);continue;
        }
        if(kind===0xe000){push(p+4+((op<<21)>>20),r);continue;}
        if((op&0xf000)===0xd000&&(op>>>8&15)<14){
            push(p+4+((op<<24)>>23),r.slice());
            // The verified creator returns 0..63 or 64. Only the
            // fallthrough of an exact BEQ after CMP index,#64 excludes 64.
            if(needsSpriteGuard&&(op&0xff00)===0xd000&&comparedIndex)r[15]=cn(1);
        }else if(kind===0x4800){
            const at=((p+4)&~3)+4*(op&255);
            if(!fit(at,4)||states.has(at)||states.has(at+2)||halves.has(at)||halves.has(at+2)){valid=false;break;}
            literals.add(at);literals.add(at+2);r[(op>>>8)&7]=cn(w(at));
        }else if(kind===0){
            const shift=(op>>>6)&31;
            const x=r[rs];
            r[rd]=mul(x,2**shift);
        }else if(kind===0x0800||kind===0x1000){
            const x=r[rs],shift=((op>>>6)&31)||32;
            r[rd]=kind===0x0800&&shift===24&&x&&x[0]===0x1000000&&x[1]===0?val(1,0):
                x&&x[0]===0?cn(kind===0x0800?(shift===32?0:x[1]>>>shift):(x[1]>>Math.min(shift,31))>>>0):null;
        }else if(kind===0x1800){
            const x=(op&0x0400)?cn(rx):r[rx];
            r[rd]=add(r[rs],(op&0x0200)?mul(x,-1):x);
        }else if(kind===0x2000)r[(op>>>8)&7]=cn(op&255);
        else if(kind===0x2800){
            if(needsSpriteGuard&&(op&255)===64&&same(r[(op>>>8)&7],val(1,0)))r[16]=cn(1);
        }
        else if(kind===0x3000||kind===0x3800){
            const d=(op>>>8)&7;r[d]=add(r[d],cn(kind===0x3000?op&255:-(op&255)));
        }else if((op&0xfc00)===0x4400){
            const k=(op>>>8)&3,d=rd|((op>>>4)&8),s=(op>>>3)&15;
            if(k===3){if(op===0x4770)continue;valid=false;break;}
            if(d===15&&k!==1){
                const plan=k===2?dispatch.inspect(rom,p-2):null;
                if(!plan||plan.rd!==s||plan.values){valid=false;break;}
                for(const t of plan.targets)push(t-ROM,r.slice());
                continue;
            }
            if(k===0)r[d]=add(r[d],r[s]);
            else if(k===2)r[d]=r[s]??null;
        }else if((op&0xfc00)===0x4000){
            if(![8,10,11].includes((op>>>6)&15))r[rd]=null;
        }else if((op&0xf000)===0x5000){
            if(((op>>>9)&7)>=3)r[rd]=null;
        }else if((op&0xe000)===0x6000||(op&0xf000)===0x8000){
            if(op&0x0800)r[rd]=null;
        }else if((op&0xf000)===0x9000){if(op&0x0800)r[(op>>>8)&7]=null;}
        else if((op&0xf000)===0xa000)r[(op>>>8)&7]=null;
        else if((op&0xff00)===0xb000){}
        else if(op===0xb400||op===0xbc00){valid=false;break;} // implicit PC transfer
        else if((op&0xfe00)===0xb400){}
        else if((op&0xfe00)===0xbc00){
            if(op&0x0100)continue;
            for(let i=0;i<8;i++)if(op&(1<<i))r[i]=null;
        }else if(kind===0xc000||kind===0xc800){
            r[(op>>>8)&7]=null;
            if(kind===0xc800)for(let i=0;i<8;i++)if(op&(1<<i))r[i]=null;
        }else{valid=false;break;}
        push(p+2,r);
    }
    const state=states.get(store),address=state?.[baseReg],target=state?.[valueReg];
    if(!valid||pending.length||target?.[0]!==0)return null;
    if(spriteArg===true?(address?.[0]!==1||address[1]!==0):
        spriteArg==="allocated"||needsSpriteGuard?
            (address?.[0]!==68||!arenas.has(address[1]-(needsSpriteGuard?0:28))||
                needsSpriteGuard&&!state?.[15]):
        (address?.[0]!==40||!arenas.has(address[1])))return null;
    const k=target[1],f=(k&~1)-ROM;
    return (k&1)&&fit(f,4)&&(h(f)&0xff00)===0xb500?k:null;
}

exports.find=function(rom,store,arenas,writers=null){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),op=h(store),baseReg=(op>>>3)&7,valueReg=op&7;
    if((op&0xffc0)!==0x6000||baseReg===valueReg)return null;
    const load=h(store-2),pool=((store+2)&~3)+4*(load&255);
    if((load&0xff00)!==(0x4800|valueReg<<8)||pool+4>rom.length)return null;
    const target=w(pool),off=(target&~1)-ROM;
    if(!(target&1)||off<0xc0||off+4>rom.length||(h(off)&0xff00)!==0xb500)return null;
    // A cheap independent anchor prevents doing dataflow over arbitrary
    // scalar stores. Match a local earlier RAM base load before trying
    // candidate Thumb prologues within the bounded span.
    let owns=false;
    for(let f=store-4;f>=Math.max(0xc0,store-768);f-=2){
        const v=h(f);
        if((v&0xf800)===0x4800){
            const p=((f+4)&~3)+4*(v&255);
            if(p+4<=rom.length&&(arenas.has(w(p))||arenas.has(w(p)-8)))owns=true;
        }else if(owns&&(v&0xff00)===0xb500&&off!==f){
            if(reachesTaskStore(rom,f,store,baseReg,valueReg,arenas)===target)return target;
            if(writers)for(const arena of arenas)
                if(reachesTaskStore(rom,f,store,baseReg,valueReg,new Set([arena]),writers)===target)return target;
        }
    }
    return null;
};


// Registered sprites receive their own row as r0, not a task index.
// Discover replacement callbacks transitively along proved field writes.
exports.spriteFollowups=function(rom,roots,allocatedFrom=[],creators=new Map()){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const seen=new Set(roots),out=new Set(),pending=[...seen],allocRoots=new Set(allocatedFrom);
    if(creators.size){
        const find=require("./halfword-candidates");
        for(const p of find(rom,0xf800,0xf000,0xc0+4,rom.length-9)){
            const suffix=h(p+2),n=h(p+4)&7;
            if((suffix&0xf800)!==0xf800||h(p+4)!==(0x0600|n)||(h(p+6)&0xfff8)!==(0x0e00|(n<<3))||
                !creators.has(p+4+((h(p)<<21)>>9)+2*(suffix&2047)))continue;
            // This root is only a starting point for the proof, not an
            // emitted entry. Preserve the verified index through the full
            // local control flow before exporting any installed callback.
            for(let q=p-2;q>=Math.max(0xc0,p-384);q-=2){
                if((h(q)&0xff00)!==0xb500)continue;
                allocRoots.add(ROM+q+1);break;
            }
            if(allocRoots.size>1536)break;
        }
    }
    for(const v of allocRoots)if(!seen.has(v))pending.push(v);
    const arenas=new Set(creators.values());
    if(pending.length>2048)return out;
    for(let j=0;j<pending.length;j++){
        const from=pending[j]-ROM-1;
        if(!fit(from,8)||(h(from)&0xff00)!==0xb500)continue;
        for(let p=from+4;p<from+640&&fit(p,2);p+=2){
            const op=h(p);
            // Either write [sprite argument,#28], or write a computed
            // address in the callback slot of the independently proved arena.
            const field=(op&0xffc0)===0x61c0,direct=field&&seen.has(pending[j]),
                computed=(field||(op&0xffc0)===0x6000)&&arenas.size!==0;
            if(!direct&&!computed)continue;
            const addr=op>>>3&7,src=op&7,load=h(p-2),pool=((p+2)&~3)+4*(load&255);
            if((load&0xff00)!==(0x4800|(src<<8))||!fit(pool,4))continue;
            const val=w(pool),to=(val&~1)-ROM;
            if(!(val&1)||!fit(to,4)||seen.has(val)||(h(to)&0xff00)!==0xb500)continue;
            if(!(direct&&reachesTaskStore(rom,from,p,addr,src,null,null,true)===val)&&
                !(computed&&[...arenas].some(arena=>
                    reachesTaskStore(rom,from,p,addr,src,new Set([arena]),creators,field?"allocatedGuarded":"allocated")===val)))continue;
            seen.add(val);out.add(val);pending.push(val);
            if(pending.length>2048)return new Set();
        }
    }
    return out;
};
