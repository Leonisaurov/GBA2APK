"use strict";

// Bounded Thumb-1 proof for one independently established, closed function
// region. This module never changes code generation. Supplying a visual
// prologue or a backwards byte window instead of real entries is unsound.
const UNKNOWN="unknown",LINK="entry-link",MAX_WORDS=512,MAX_DEPTH=1024;
const copy=s=>({sp:s.sp,r:s.r.slice(),words:new Set(s.words)});
const unknown=()=>({sp:null,r:Array(15).fill(null),words:new Set()});
function affine(s,r){return r===13?s.sp:s.r[r];}
function bounded(n){return Number.isInteger(n)&&Math.abs(n)<=MAX_DEPTH?n:null;}
function setSp(s,n){
    s.sp=bounded(n)!==null&&!(n&3)?n:null;
    if(s.sp===null){s.words.clear();for(let i=0;i<15;i++)if(typeof s.r[i]==="number")s.r[i]=null;}
}
// Keep no facts for memory at/above initial SP: it belongs to the caller.
function write(s,a,n,v){
    if(bounded(a)===null||bounded(a+n)===null){s.words.clear();return;}
    for(const p of s.words)if(p<a+n&&a<p+4)s.words.delete(p);
    if(n===4&&v===LINK&&!(a&3)&&a>=-MAX_DEPTH&&a<0)s.words.add(a);
}
function merge(into,from){
    let changed=false;
    if(into.sp!==null&&into.sp!==from.sp){into.sp=null;changed=true;}
    for(let i=0;i<15;i++)if(into.r[i]!==null&&into.r[i]!==from.r[i]){
        into.r[i]=null;changed=true;
    }
    for(const p of into.words)if(!from.words.has(p)){into.words.delete(p);changed=true;}
    return changed;
}
function signed(v,b){return (v<<(32-b))>>(32-b);}
function step(h,s){
    const f=h&0xf800,d=h&7,n=(h>>>3)&7,reg=(h>>>8)&7;
    if(f===0x9000||f===0x9800){
        const a=s.sp===null?null:s.sp+4*(h&255);
        if(f===0x9000)write(s,a,4,s.r[reg]);
        else s.r[reg]=s.words.has(a)?LINK:null;
        return true;
    }
    if(f===0xa800){s.r[reg]=s.sp===null?null:bounded(s.sp+4*(h&255));return true;}
    if((h&0xff00)===0xb000){
        if(s.sp!==null)setSp(s,s.sp+4*(h&127)*(h&128?-1:1));
        return true;
    }
    if((h&0xfe00)===0xb400||(h&0xfe00)===0xbc00){
        const pop=(h&0x0800)!==0,list=[];
        for(let i=0;i<8;i++)if(h&(1<<i))list.push(i);
        if(h&256){if(pop)return false;list.push(14);}
        if(!list.length)return false; // ARMv4T empty-list special behavior.
        if(!pop&&s.sp!==null)setSp(s,s.sp-list.length*4);
        for(let i=0;i<list.length;i++){
            const r=list[i],a=s.sp===null?null:s.sp+4*i;
            if(pop){s.r[r]=s.words.has(a)?LINK:null;s.words.delete(a);}
            else write(s,a,4,s.r[r]);
        }
        if(pop&&s.sp!==null)setSp(s,s.sp+list.length*4);
        return true;
    }
    if((h&0xfc00)===0x4400){
        const op=(h>>>8)&3,rd=d|((h>>>4)&8),src=(h>>>3)&15;
        if(op===3||rd===15||src===15)return false;
        if(op===1)return true;
        const moved=op===2?affine(s,src):null;
        if(rd===13)setSp(s,moved);
        else s.r[rd]=moved;
        return true;
    }
    if(f===0x6000||f===0x7000||f===0x8000){
        const width=f===0x6000?4:f===0x7000?1:2,a=s.r[n];
        write(s,typeof a==="number"?a+((h>>>6)&31)*width:null,width,s.r[d]);
        return true;
    }
    // No affine proof for the arbitrary index of register-offset stores.
    if((h&0xf000)===0x5000){
        if(((h>>>9)&7)<3)s.words.clear();else s.r[d]=null;
        return true;
    }
    if(f===0x6800||f===0x7800||f===0x8800||f===0x4800||f===0xa000){
        s.r[f===0x4800||f===0xa000?reg:d]=null;return true;
    }
    if(f===0x2800)return true;
    if(f===0x2000||f===0x3000||f===0x3800){
        const k=(h&255)*(f===0x3800?-1:1);
        if(f===0x2000)s.r[reg]=null;
        else if(typeof s.r[reg]==="number")s.r[reg]=bounded(s.r[reg]+k);
        else if(k)s.r[reg]=null;
        return true;
    }
    if(f===0x0000){s.r[d]=(h&0x07c0)===0?s.r[n]:null;return true;}
    if(h<0x2000){s.r[d]=null;return true;}
    if((h&0xfc00)===0x4000){
        const op=(h>>>6)&15;
        if(op!==8&&op!==10&&op!==11)s.r[d]=null; // TST/CMP/CMN only.
        return true;
    }
    return false;
}

exports.prove=function({words,entry,bx,extra=[]}){
    if(!words.length||words.length>MAX_WORDS)return UNKNOWN;
    const limit=words.length*2,within=a=>Number.isInteger(a)&&!(a&1)&&a>=0&&a<limit;
    if(!within(entry)||!within(bx)||!extra.every(within))return UNKNOWN;
    const start=unknown();start.r[14]=LINK;start.sp=0;
    const states=new Map(),queue=[];
    const send=(addr,state)=>{
        if(!within(addr))return false;
        if(!states.has(addr)){states.set(addr,copy(state));queue.push(addr);}
        else if(merge(states.get(addr),state))queue.push(addr);
        return true;
    };
    send(entry,start);
    for(const e of extra)send(e,unknown());
    for(let i=0;i<queue.length;i++){
        if(i>MAX_WORDS*16)return UNKNOWN;
        const pc=queue[i],h=words[pc>>>1],s=copy(states.get(pc));
        if((h&0xff87)===0x4700){
            const rm=(h>>>3)&15;
            if(s.sp!==0||rm===15||affine(s,rm)!==LINK)return UNKNOWN;
            continue;
        }
        if(pc===bx)return UNKNOWN;
        if((h&0xf800)===0xe000){
            if(!send(pc+4+2*signed(h&2047,11),s))return UNKNOWN;
            continue;
        }
        if((h&0xf000)===0xd000&&((h>>>8)&15)<14){
            if(!send(pc+2,s)||!send(pc+4+2*signed(h&255,8),s))return UNKNOWN;
            continue;
        }
        // No memory/clobber summary for calls. Do not assume an ABI for
        // arbitrary ARMv4T game code or hand-written target veneers.
        if(!step(h,s)||!send(pc+2,s))return UNKNOWN;
    }
    return states.has(bx)?LINK:UNKNOWN;
};
