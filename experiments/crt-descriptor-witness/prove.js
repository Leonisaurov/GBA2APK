"use strict";
const fs=require("node:fs");
const ROM=0x08000000, EWRAM=0x02000000, EEND=0x02040000;
function prove(rom,meta,sym){
    const fail=x=>{throw Error(x);};
    const w=at=>{
        if((at&3)||at<ROM||at+4>ROM+rom.length)fail("outside-aligned-rom");
        return rom.readUInt32LE(at-ROM);
    };
    const M=(op,mask)=>(op&mask)>>>0;
    const sx=(x,n)=>x<<(32-n)>>(32-n);
    const imm=op=>{const n=2*(op>>>8&15),v=op&255;return (v>>>n|v<<(32-n))>>>0;};
    const B=(at,op)=>at+8+(sx(op&0xffffff,24)<<2);
    const boot=sym.boot?.at, f=sym.apply, rows=sym.rows;
    if(w(ROM)>>>24!==0xea||B(ROM,w(ROM))!==boot||!f||!rows||rows.size%12||
        rows.size<24||rows.size>60||!meta.length||meta.length>120||meta.length%12)fail("fixture-authority");
    const launch=boot+8,link=boot+12;
    if(w(boot)!==0xe3a0d403||w(boot+4)!==0xe28dda07||w(launch)>>>12!==0xe59f0||w(link)>>>24!==0xeb||B(link,w(link))!==f.at||
        w(launch+8+(w(launch)&4095))!==rows.at)fail("unrooted-owner");
    const objects=[sym.source0,sym.source1];
    if((rows.at&3)||rows.at<f.at+f.size||rows.at+rows.size>ROM+rom.length||
        objects.some(o=>!o||(o.at&3)||o.at<rows.at+rows.size||o.size<4||o.at+o.size>ROM+rom.length)||
        objects[0].at<objects[1].at+objects[1].size&&objects[1].at<objects[0].at+objects[0].size)
        fail("unowned-object-range");
    const lanes=new Set();
    for(let i=0;i<meta.length;i+=12){
        const start=meta.readUInt32LE(i),offset=meta.readUInt32LE(i+4),width=meta.readUInt32LE(i+8);
        const object=objects.find(o=>o?.at===start);
        if(!object||![1,2,4].includes(width)||offset+width>object.size||offset%width)fail("invalid-typed-field");
        for(let k=0;k<width;k++){
            const a=start+offset+k;
            if(lanes.has(a))fail("overlapping-typed-fields");
            lanes.add(a);
        }
    }
    const reg=Array(16).fill(null);reg[0]=rows.at;reg[14]=link+4;
    const get=i=>{if(i>14||reg[i]===null)fail("unproved-register");return reg[i];};
    let pc=f.at,z=null,count=0;
    const effect=[],state=new Map(),readTrace=[],forms=new Set();
    let segment=[];
    const desc=at=>{
        if(at<rows.at||at+4>rows.at+rows.size)fail("read-outside-descriptor");
        segment.push(at);readTrace.push(at);return w(at);
    };
    for(let step=0;step<64;step++){
        if(pc<f.at||pc+4>f.at+f.size)fail("unproved-loop-exit");
        const at=pc,op=w(pc);pc+=4;
        const cond=op>>>28;
        if(cond<2){
            if(z===null)fail("unproved-predicate");
            if(z!==(cond===0))continue;
        }else if(cond!==14)fail("unproved-predicate");
        if(M(op,0x0fffffff)===0x012fff1e){
            const sentinel=rows.at+12*count;
            if(segment.length!==1||segment[0]!==sentinel||get(0)!==0||
                sentinel+12!==rows.at+rows.size||
                [0,4,8].some(k=>w(sentinel+k)!==0)||count<2||get(14)!==link+4)
                fail("unproved-sentinel-or-return");
            return {scope:"fixed linked fixture, typed source only",rows:effect,steps:step+1,
                forms:[...forms].sort(),descriptorReads:readTrace.length,sentinel,returnSite:at,
                // Original modeled values remain test evidence, not new code or resources.
                writes:[...state]};
        }
        if(op===0xef0b0000){
            const src=get(0),dst=get(1),ctrl=get(2),entry=rows.at+12*count;
            if(segment.length!==3||segment.some((r,i)=>r!==entry+4*i)||
                w(entry)!==src||w(entry+4)!==dst||w(entry+8)!==ctrl||src===0)
                fail("descriptor-provenance-or-iteration");
            const fill=!!(ctrl&0x01000000),n=ctrl&0x1fffff,nBytes=4*n,sourceBytes=fill?4:nBytes;
            if(M(ctrl,0xfee00000)!==0x04000000||n<1||n>8||(src|dst)&3||
                dst<EWRAM||dst+nBytes>EEND||!objects.some(o=>o&&src>=o.at&&src+sourceBytes<=o.at+o.size))
                fail("source-extent-or-control");
            for(let i=0;i<sourceBytes;i++)if(!lanes.has(src+i))fail("untyped-source-lane");
            for(let i=0;i<n;i++){
                const a=dst+4*i;
                if(state.has(a))fail("overlapping-effects");
                state.set(a,w(src+(fill?0:4*i)));
            }
            effect.push({svc:at,descriptor:entry,kind:fill?"fill":"copy",words:n});
            count++;segment=[];
            // Caller-saved data and flags are not authority after a BIOS
            // call. Verify that each compiler establishes them anew.
            for(let i=0;i<=3;i++)reg[i]=null;
            z=null;
            continue;
        }
        if(M(op,0x0ff0ffff)===0x03500000){
            z=get(op>>>16&15)===0;continue;
        }
        if(M(op,0x0fff0ff0)===0x01a00000){
            const d=op>>>12&15;if(d>=13)fail("unproved-mov");
            reg[d]=get(op&15);continue;
        }
        if(M(op,0x0ff00000)===0x02800000||M(op,0x0ff00000)===0x02400000){
            const d=op>>>12&15;if(d>=13)fail("unproved-alu-address");
            reg[d]= (get(op>>>16&15)+((op&0x00400000)?-1:1)*imm(op))>>>0;continue;
        }
        if(M(op,0x0f700000)===0x05100000){
            const d=op>>>12&15;if(d>=13)fail("unproved-ldr");
            reg[d]=desc(get(op>>>16&15)+((op&0x800000)?1:-1)*(op&4095));continue;
        }
        if(M(op,0x0f70ffff)===0x08100006){
            const base=get(op>>>16&15),inc=!!(op&0x800000),pre=!!(op&0x1000000);
            if(pre)fail("unproved-ldm-addressing");
            const lo=base+(inc?0:-4);
            reg[1]=desc(lo);reg[2]=desc(lo+4);
            forms.add(inc?"LDMIA":"LDMDA");continue;
        }
        if(M(op,0x0f000000)===0x0a000000){pc=B(at,op);continue;}
        fail("unsupported-local-instruction");
    }
    fail("loop-budget");
}
if(require.main===module){
    const [input,metadata,nm]=process.argv.slice(2);
    const sym=Object.fromEntries(fs.readFileSync(nm,"utf8").trim().split(/\n/).map(l=>{
        const [key,_,at,size]=l.trim().split(/\s+/);return [key,{at:parseInt(at,16),size:parseInt(size,16)}];
    }));
    try{console.log(JSON.stringify(prove(fs.readFileSync(input),fs.readFileSync(metadata),sym)));}
    catch(e){console.error(e.message);process.exitCode=1;}
}
