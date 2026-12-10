"use strict";

const ROM=0x08000000,hex=x=>"0x"+(x>>>0).toString(16);
const GET=[
    0xb570,0x8a85,0xb088,0x8ac6,0x2218,0x1945,0x0004,0xa802,0xffff,0xffff,0xffff,0x0032,
    0x9300,0x0029,0x2320,0xa802,0xffff,0xffff,0x2800,0xd001,0x69c0,0x1820,0xb008,0xbc70,0xbc02,0x4708,
];
const COPY=[
    0x0003,0xb530,0x001d,0x2a00,0xd006,0x780c,0x3a01,0x702c,0x3301,0x3101,0x2c00,0xd1f5,
    0x2100,0x189a,0x4293,0xd102,0xbc30,0xbc02,0x4708,0x7019,0x3301,0xe7f7,
];
const BSEARCH=[
    0xb5f0,0xb085,0x1e14,0x9002,0x9103,0x9301,0xd013,0x2b00,0xd011,0x2700,0x9d01,0x193e,
    0x0876,0x4375,0x9b03,0x195d,0x0029,0x9802,0x9b0a,0xf000,0xf80e,0x2800,0xdb09,0xd003,
    0x1c77,0x42a7,0xd3ee,0x2500,0x0028,0xb005,0xbcf0,0xbc02,0x4708,0x0034,0xe7f5,0x4718,
];
const COMPARE_WRAPPER=[0xb510,0x2218,0xffff,0xffff,0xbc10,0xbc02,0x4708];
const COMPARE=[
    0xb530,0x2400,0x3901,0x42a2,0xd101,0x2000,0xe005,0x5d03,
    0x3401,0x5d0d,0x42ab,0xd0f6,0x1b58,0xbc30,0xbc02,0x4708,
];

function classicGbfsMembers(rom,lookup){
    const plans=[],sites=new Map(),bindings=[],result={plans,sites,bindings};
    const winners=[...new Set((lookup?.plans||[]).map(p=>p.archive))].filter(x=>x!==null);
    if(winners.length!==1)return result;
    const base=winners[0],size=rom.length,pak=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}`;
    const b=p=>rom.readUInt8(p),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=0&&p<=size-n,exact=(p,x)=>fit(p,2*x.length)&&x.every((v,j)=>v===0xffff||v===h(p+2*j));
    const find=(mask,value)=>rom.matchHalfwords?rom.matchHalfwords(mask,value,0xc0,size-1):
        (function*(){for(let p=0xc0;p+2<=size;p+=2)if((h(p)&mask)===value)yield p;})();
    const lit=(p,reg)=>{
        if(!fit(p,2)||(h(p)>>>8)!==0x48+reg)return -1;
        const ref=((p+4)&~3)+(h(p)&255)*4;
        return fit(ref,4)?w(ref):-1;
    };
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    function nameAt(p,max,complete){
        if(!fit(p,max))return null;
        let s="";
        for(let i=0;i<max;i++){
            const n=b(p+i);
            if(n===0)return s||null;
            if(n<0x20||n>0x7e)return null;
            s+=String.fromCharCode(n);
        }
        return complete?null:s;
    }
    // Only the winner validated by the classic scanner is in scope. Make
    // sorted rows part of the proof for the recovered unsigned-byte bsearch.
    const dir=h(base-ROM+20),count=h(base-ROM+22),rows=[];
    if(!count||count>16)return result;
    for(let i=0;i<count;i++){
        const addr=base+dir+i*32,name=nameAt(addr-ROM,24,false);
        if(!name||i&&rows[i-1].name>=name)return result;
        rows.push({addr,name,offset:w(addr-ROM+28),size:w(addr-ROM+24)});
    }
    const leaves=[];
    for(const p of find(0xffff,GET[0])){
        if(!exact(p,GET))continue;
        const copy=call(p+16),search=call(p+32),cmpPointer=lit(p+20,3);
        if(cmpPointer<ROM||!(cmpPointer&1))continue;
        const wrapper=(cmpPointer-ROM)&~1;
        if(!exact(copy,COPY)||!exact(search,BSEARCH)||!exact(wrapper,COMPARE_WRAPPER))continue;
        const compare=call(wrapper+4);
        if(!exact(compare,COMPARE))continue;
        const extents=[[p,52],[copy,44],[search,72],[wrapper,14],[compare,32]].sort((a,b)=>a[0]-b[0]);
        if(extents.some(([k,n],i)=>i&&k<extents[i-1][0]+extents[i-1][1]))continue;
        leaves.push({p,copy,search,wrapper,compare});
        if(leaves.length===4)break;
    }
    if(!leaves.length)return result;
    const byEntry=new Map(leaves.map(leaf=>[leaf.p,[]]));
    for(const pc of find(0xff00,0x4900)){
        const calls=byEntry.get(call(pc+2));
        if(!calls||calls.length===8)continue;
        const addr=lit(pc,1),name=nameAt(addr-ROM,24,false);
        if(name)calls.push({addr,name,link:(ROM+pc+6)|1});
    }
    const cases=new Map(),add=(p,guard,assignment)=>{
        const cs=cases.get(p)||[];cs.push({guard:`${pak}&&(${guard})`,assignment});cases.set(p,cs);
    };
    const allowsStack=n=>`(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=${hex(0x02040000-n)})||(R[13]>=0x03000000&&R[13]<=${hex(0x03008000-n)}))`;
    const isLink=(where,calls)=>calls.map(c=>`${where}==${hex(c.link)}`).join("||");
    const char=(s,k)=>`(${k}<${s.length}?((int)${JSON.stringify(s)}.charAt(${k})):0)`;
    for(const {p,copy,wrapper,compare} of leaves){
        const calls=byEntry.get(p);
        if(!calls.length)continue;
        for(const c of calls){
            const row=rows.find(r=>r.name===c.name);
            if(row)bindings.push({ret:c.link,getter:ROM+p,archive:base,payload:base+row.offset,size:row.size});
        }
        const active=`R[0]==${hex(base)}`;
        const archLink=isLink("g.rw(R[13]+44)",calls);
        add(p+2,`${active}&&${allowsStack(16)}&&(${isLink("R[14]",calls)})`,`R[5]=${dir};`);
        add(p+6,`${active}&&${allowsStack(48)}&&(${archLink})`,`R[6]=${count};`);
        const fromCopy=`R[14]==${hex((ROM+p+20)|1)}&&${allowsStack(60)}`;
        for(const c of calls){
            const n=Math.min(c.name.length+1,24),delta=`(R[1]-${hex(c.addr)})`;
            add(copy+10,
                `${fromCopy}&&g.rw(R[13]+56)==${hex(c.link)}&&R[1]>=${hex(c.addr)}&&R[1]<${hex(c.addr+n)}&&R[2]==24-${delta}&&R[5]==R[13]+20+${delta}&&R[3]==R[5]`,
                `R[4]=${char(c.name,delta)};`);
        }
        const fromCompare=`R[14]==${hex((ROM+wrapper+8)|1)}&&${allowsStack(108)}&&R[0]==R[13]+68&&R[2]==24&&R[4]>=1&&R[4]<=24&&(${isLink("g.rw(R[13]+104)",calls)})`;
        // This helper decrements R1 and increments R4 immediately before its
        // second load; (R4-1) is the byte index in the selected directory row.
        for(const row of rows){
            add(compare+18,`${fromCompare}&&R[1]==${hex(row.addr-1)}`,`R[5]=${char(row.name,"(R[4]-1)")};`);
            add(p+40,`${allowsStack(48)}&&(${archLink})&&R[4]==${hex(base)}&&R[0]==${hex(row.addr)}`,`R[0]=${row.offset};`);
        }
        plans.push({entry:ROM+p,archive:base,queries:calls.length,entries:count});
    }
    for(const [p,options] of cases){
        sites.set(ROM+p,{
            guard:options.map(o=>`(${o.guard})`).join("||"),
            assignment:options.length===1?options[0].assignment:
                options.map(o=>`if(${o.guard}){${o.assignment}}`).join("else "),
        });
    }
    return result;
}
module.exports={classicGbfsMembers};
