"use strict";
const LOW=0x03000000, HIGH=0x03007ffc, UINT_MAX=0xffffffff;
const u32=n=>Number.isInteger(n)&&n>=0&&n<=UINT_MAX;
function run({start,end,returnTo,word,callback,knownControl=true}){
    const steps=[];
    const stopped=reason=>({ok:false,reason,steps});
    if(!knownControl)return stopped("unknown control state");
    if(!u32(start)||!u32(end))return stopped("not a 32-bit address");
    const bytes=end-start;
    if(bytes<0||bytes>0x7fffffff||start+bytes>UINT_MAX)return stopped("signed difference or wrap");
    if((start&3)!==0||(end&3)!==0||(bytes&3)!==0)return stopped("unaligned or word remainder");
    if(start<LOW||end>HIGH)return stopped("not a canonical IWRAM span");
    if(!u32(returnTo)||!(returnTo&1))return stopped("unknown Thumb continuation");
    if(bytes===0)return {ok:true,count:0,steps};
    const count=bytes/4;
    let cursor=start,index=0;
    do{
        if(index>=count||cursor!==start+4*index||cursor>end-4)return stopped("unsigned cursor mismatch");
        // The external fixture harness owns all data rights. Missing
        // evidence is not zero, and a previously read slot proves no neighbor.
        const row=word(cursor);
        if(!row||row.proved!==true||!u32(row.target)||!(row.target&1))
            return stopped("unknown live mutable word");
        const before=cursor;
        cursor+=4;index++;
        const ret=callback(row.target,{cursor,index,count,returnTo});
        if(!ret||ret.pc!==returnTo||ret.cursor!==cursor||ret.index!==index||ret.count!==count)
            return stopped("callback continuation or preserved registers unknown");
        steps.push({slot:before,target:row.target,cursor,index});
        // BHI after CMP count,index uses unsigned order. Any callback NZCV
        // is dead for this branch; no dependence on previous signed flags.
    }while((count>>>0)>(index>>>0));
    return {ok:true,count,steps};
}
module.exports={run};
