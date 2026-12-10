"use strict";

const ROM=0x08000000, SIZE=201;
// Canonical libstdc++ decimal-pair table, including its trailing NUL.
// https://github.com/gcc-mirror/gcc/blob/master/libstdc%2B%2B-v3/include/bits/charconv.h
const formatDigits=Array.from({length:100},(_,n)=>String.fromCharCode(48+Math.floor(n/10),48+n%10)).join("");
const hex=x=>"0x"+(x>>>0).toString(16);
// One interworking memcpy ABI: aligned 32-byte, aligned word and trailing
// byte paths remain in the guest. All its rejected alignment alternatives
// remain original too. Relocations are relative to the verified installed bank.
const ARM_COPY=require("./bounded-scalar-fields").armReferenceCopyBody();
function decimalPairCopy(rom,banks,inlinePlans=[]){
    const plans=[],sites=new Map(),markerPlans=[],result={plans,sites,markerPlans},n=rom.length;
    if(!banks?.length)return result;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const fit=(p,len)=>p>=0xc0&&p<=n-len,overlaps=(a,x,b,y)=>a<b+y&&b<a+x;
    const variants=new Map();
    for(const bank of banks){
        if(!bank.instructions?.length)continue;
        const start=bank.source-ROM,isArm=new Set(bank.instructions.filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        if(!fit(start,bank.bytes)||(start&3)||(bank.dest&3))continue;
        for(const rel of isArm){
            if(rel<0||rel+ARM_COPY.length*4>bank.bytes||w(start+rel)!==ARM_COPY[0]||
                !ARM_COPY.every((x,j)=>isArm.has(rel+4*j)&&w(start+rel+4*j)===x))continue;
            const entry=bank.dest+rel,outer=entry+220;
            if(variants.has(outer))continue;
            variants.set(outer,{entry,outer,link:outer+8,body:start+rel,calls:[]});
            if(variants.size===8)break;
        }
        if(variants.size===8)break;
    }
    if(!variants.size)return result;
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    const atStack=(p,width)=>`(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=${hex(0x02040000-p-width)})||(R[13]>=0x03000000&&R[13]<=${hex(0x03008000-p-width)}))`;
    const byte=i=>`((int)"${formatDigits}".charAt(${i}))`;
    const word=i=>`(${byte(i)}|(${byte(i+"+1")}<<8)|(${byte(i+"+2")}<<16)|(${byte(i+"+3")}<<24))`;
    const candidates=rom.matchHalfwords?rom.matchHalfwords(0xffff,0xae01,0xc0,n-1):
        (function*(){for(let p=0xc0;p+2<=n;p+=2)if(h(p)===0xae01)yield p;})();
    for(const p of candidates){
        if(!fit(p,16))continue;
        let load,branch,at,length,invoke;
        if(h(p+2)===0x22c9&&h(p+4)===0x0030&&h(p+6)>>>8===0x49){
            load=p+6;invoke=p+8;branch=p+14;at=p;length=16;
        }else if(fit(p-14,32)&&h(p+2)===0x0030&&h(p+4)>>>8===0x49&&h(p+6)===0x32c9&&h(p+8)===0x685d&&
            [0x2200,0x195b,0x701a,0x4653,0x681b,0x4698,0x4653].every((op,i)=>h(p-14+2*i)===op)){
            // Register-scheduled variant: MOV R2,#0 lives before the
            // stack receiver and literal loads; ADD R2,#201 remains exact.
            load=p+4;invoke=p+10;branch=p+16;at=p-14;length=32;
        }else continue;
        if(h(branch-2)!==0x2c63||(h(branch)&0xff80)!==0xd900||!fit(branch+4+2*(h(branch)&127),2))continue;
        const v=call(invoke);
        if(!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004)continue;
        const variant=variants.get(w(v+8));
        if(!variant||variant.calls.length===8)continue;
        const ref=((load+4)&~3)+4*(h(load)&255);
        if(ref<at+length||!fit(ref,4))continue;
        const src=w(ref),t=src-ROM;
        if(!fit(t,SIZE)||(t&3)||b(t+SIZE-1)!==0||overlaps(t,SIZE,at,length)||overlaps(t,SIZE,v,12)||
            overlaps(t,SIZE,ref,4)||overlaps(t,SIZE,variant.body,ARM_COPY.length*4))continue;
        let exact=true;
        for(let k=0;k<formatDigits.length;k++)if(b(t+k)!==formatDigits.charCodeAt(k)){exact=false;break;}
        if(!exact)continue;
        variant.calls.push({link:(ROM+invoke+4)|1,src});
    }
    for(const {entry,outer,link,calls} of variants.values()){
        if(!calls.length)continue;
        const sources=new Map();
        for(const {src,link:caller} of calls){
            if(!sources.has(src))sources.set(src,[]);
            sources.get(src).push(caller);
        }
        for(const lane of [
            {rel:72,pred:10,bytes:32,base:40,frame:28,position:d=>`${d}>=0&&${d}<=160&&(${d}&31)==0&&R[2]==169-${d}`},
            {rel:108,pred:10,bytes:4,base:12,frame:0,position:d=>`(${d}==192||${d}==196)&&R[2]==197-${d}`},
            {rel:136,pred:4,bytes:1,base:12,frame:0,position:d=>`${d}==200&&R[2]==0x80000000`},
        ]){
            const common=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${n}&&g.cond(${lane.pred})&&R[14]==${hex(link)}&&${atStack(lane.base,SIZE)}&&g.rw(R[13]+${lane.frame})==R[13]+${lane.base}`;
            const cases=Array.from(sources,([src,callers])=>{
                const idx=`(R[1]-${hex(src)})`,links=callers.map(c=>`g.rw(R[13]+${lane.frame+4})==${hex(c)}`);
                const guard=`${links.length===1?links[0]:"("+links.join("||")+")"}&&R[0]==R[13]+${lane.base}+${idx}&&${lane.position(idx)}`;
                let assignment=lane.bytes===1?"R[3]=0;":
                    Array.from({length:lane.bytes/4},(_,j)=>`R[${j+3}]=${word("(_digits+"+(j*4)+")")};`).join("")+`R[1]+=${lane.bytes};`;
                if(lane.bytes>1)assignment=`int _digits=${idx};${assignment}`;
                return {guard,assignment};
            });
            sites.set(entry+lane.rel,{guard:`${common}&&(${cases.map(x=>`(${x.guard})`).join("||")})`,
                assignment:cases.length===1?cases[0].assignment:cases.map(x=>`if(${x.guard}){${x.assignment}}`).join("else ")});
        }
        plans.push({wrapper:outer,entry,callers:calls.length,bytes:SIZE,reads:[72,108,136].map(r=>entry+r)});
    }
    // This wrapper is shared by the decimal formatter. Merge alternative
    // guarded loads here; choosing one entire site before testing its guard
    // would mask a second legitimate caller of the same ARM implementation.
    function alternative(site,guard,assignment){
        const previous=sites.get(site);
        sites.set(site,previous?{
            guard:`(${previous.guard})||(${guard})`,
            assignment:`if(${previous.guard}){${previous.assignment}}else{${assignment}}`,
        }:{guard,assignment});
    }
    if(!inlinePlans.length)return result;
    const markers=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x2209,0xc8,n-1):
        (function*(){for(let p=0xc8;p+2<=n;p+=2)if(h(p)===0x2209)yield p;})();
    for(const mid of markers){
        const p=mid-8;
        if(!fit(p,22)||h(p)!==0x465b||h(p+2)!==0x6818||h(p+4)>>>8!==0x4b||
            h(p+6)!==0x469c||h(p+10)>>>8!==0x49||h(p+12)!==0x4460||
            h(p+18)>>>8!==0x4a||h(p+20)!==0x4694)continue;
        const v=call(p+14);
        if(!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004)continue;
        const variant=variants.get(w(v+8));
        if(!variant)continue;
        const refs=[4,10,18].map(j=>((p+j+4)&~3)+4*(h(p+j)&255));
        if(refs.some(q=>q<p+22||!fit(q,4)))continue;
        const [off,src,after]=refs.map(q=>w(q)),t=src-ROM;
        const witness=inlinePlans.find(x=>x.source===src&&x.offset===off&&x.size>=off+9&&x.size<=0x10000);
        if(!witness||!fit(t,9)||(t&3)||(off&3)||b(t+8)!==0||after>=witness.size||
            refs.some(q=>overlaps(t,9,q,4))||overlaps(t,9,p,22)||overlaps(t,9,v,12)||
            overlaps(t,9,variant.body,ARM_COPY.length*4))continue;
        let letters=0,ascii=true;
        for(let j=0;j<8;j++){
            const x=b(t+j);
            if(x<32||x>126){ascii=false;break;}
            if(x>=65&&x<=90||x>=97&&x<=122)letters++;
        }
        if(!ascii||letters<2)continue;
        const {entry,link}=variant,caller=(ROM+p+18)|1,whole=((witness.size+3)&~3)+8;
        const obj="g.rw(R[11])",header=`g.rw(${obj}-4)`,chunk=x=>`((${x})>=${whole}&&(${x})<=${whole+8}&&((${x})&3)==0)`;
        const far=`(R[11]&3)==0&&((R[11]>=0x02000000&&R[11]<=0x0203fffc)||(R[11]>=0x03000000&&R[11]<=0x03007ffc))`;
        const live=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${n}&&R[14]==${hex(link)}&&${atStack(0,8)}&&${far}&&`+
            `g.rw(R[13]+4)==${hex(caller)}&&R[12]==${off}&&${obj}>=0x02000008&&${obj}<=0x02040000-${whole+4}&&(${obj}&7)==0&&`+
            `(${chunk(header)}||${header}==-4&&${chunk(`g.rw(${obj}-8)`)})&&g.rw(R[13])==${obj}+${off}`;
        const idx=`(R[1]-${hex(src)})`,same=`R[0]==g.rw(R[13])+${idx}`;
        alternative(entry+108,`${live}&&g.cond(10)&&${same}&&(${idx}==0||${idx}==4)&&R[2]==5-${idx}`,
            `R[3]=${idx}==0?${hex(w(t))}:${hex(w(t+4))};R[1]+=4;`);
        alternative(entry+136,`${live}&&g.cond(4)&&${same}&&${idx}==8&&R[2]==0x80000000`,"R[3]=0;");
        markerPlans.push({source:src,caller,offset:off,bytes:9,entry});
        if(markerPlans.length===8)break;
    }
    return result;
}

module.exports={decimalPairCopy};
