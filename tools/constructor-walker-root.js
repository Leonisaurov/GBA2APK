"use strict";
const {inspect}=require("./constructor-walker-shape");
const BASE=0x08000000;
function discover(rom){
    const fits=(p,n)=>p>=0&&p+n<=rom.length;
    const w=p=>fits(p,4)&&!(p&3)?rom.readUInt32LE(p):null;
    const armBranch=w(0);
    if(armBranch===null||(armBranch>>>24)!==0xea)return [];
    const entry=8+((armBranch<<8)>>6);
    if(entry<0xc0||!fits(entry,16))return [];
    function lit(p,r){
        const i=w(p);
        if(i===null||((i&0xff7ff000)>>>0)!==((0xe51f0000|r<<12)>>>0))return null;
        const q=p+8+((i&0x800000)?1:-1)*(i&0xfff);
        return q>=entry+16?w(q):null;
    }
    const stack=lit(entry,13),call=w(entry+4),reg=(call>>>12)&15;
    if(stack===null||(stack&7)||stack<0x03000008||stack>0x03008000||
        reg>12||w(entry+8)!==0xe1a0e00f||w(entry+12)!==((0xe12fff10|reg)>>>0))return [];
    const target=lit(entry+4,reg);
    if(target===null||!(target&1))return [];
    const from=(target&~1)-BASE;
    if(from<entry+16||!fits(from,2)||(rom.readUInt16LE(from)&0xff00)!==0xb500)return [];
    // Potential end of the code+veneer window: only an actual Thumb
    // PC-relative ROM literal in the caller can nominate a bounded value.
    const candidates=new Set();
    for(let p=from;p+2<=rom.length&&p<from+512;p+=2){
        const h=rom.readUInt16LE(p);
        if((h&0xf800)!==0x4800)continue;
        const raw=w(((p+4)&~3)+4*(h&255));
        if(raw===null)continue;
        const q=raw-BASE;
        if(q>p&&q-from<=512&&q<=rom.length&&!(q&3))candidates.add(q);
    }
    if(candidates.size>32)return [];
    const matched=[];
    for(const to of candidates){
        const plans=inspect(rom,from,to);
        if(plans.length!==2||Math.min(...plans.map(p=>p.lo))!==BASE+to||
            plans[0].thunk!==plans[1].thunk||plans[0].compare>=plans[1].compare)continue;
        matched.push(plans);
    }
    return matched.length===1?matched[0]:[];
}
module.exports={discover};
