"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
// A closed native door receipt owns only the continuation. Match five
// independently cataloged bookkeeping operations without reading the warp.
function discover(rom,{close,catalog}={}){
    if(!close||!catalog?.opcodes?.get)return null;
    const {base,end,runner,offset:previous,frontier:offset,records:prior}=close,frontier=offset+19;
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const b=a=>rom.readUInt8(a-ROM),h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(previous,25)||offset!==previous+6||prior?.length!==2||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    if(prior[0]?.kind!=="animated-door-close"||prior[1]?.kind!=="animated-door-wait"||
        prior.some((r,i)=>r.offset!==previous+5*i||r.opcode!==b(r.offset)||r.target!==target(r.offset)||!(r.target&1))||
        prior[0].target===prior[1].target||prior[0].params?.length!==2||prior[0].params.some(x=>x!==2)||
        prior[0].operands?.length!==2||prior[0].operands.some((v,i)=>v!==h(previous+1+2*i))||
        prior[1].params?.length!==0||prior[1].operands?.length!==0)return null;
    const expected=[[0,"var"],[5,"bit-clear"],[8,"var"],[13,"bit-set"],[16,"bit-set"]],
        records=[], spans=[[base,end-base],[runner-16,136],...prior.map((r,i)=>[r.target-1,i?14:68])];
    let half=null,varPtr=null,resolver=null;
    for(const [d,role] of expected){
        const p=offset+d,opcode=b(p),t=target(p),a=t-1,varRow=role==="var",arity=varRow?2:1;
        const entry=catalog.opcodes.get(opcode);
        if(!(t&1)||entry?.kind!==(varRow?"var":"bit")||entry.target!==t||entry.arity!==arity)return null;
        const rd=bl(a+(varRow?4:2)),f=bl(a+(varRow?12:10));
        if(half===null)half=rd;
        if(rd!==half)return null;
        const first=h(p+1);
        if(varRow){
            if(varPtr===null)varPtr=f;
            if(varPtr!==f||first<0x4000||first>=0x8000||h(p+3)!==1||
                !eq(a,[0xb530,0x1c05])||!eq(a+8,[0x0400,0x0c00])||!fit(f,2)||
                !eq(a+16,[0x1c04,0x1c28])||bl(a+20)!==half||
                !eq(a+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708]))return null;
            spans.push([a,34],[f,2]);
        }else{
            const ptr=bl(f+8);
            if(resolver===null)resolver=ptr;
            const setting=role==="bit-set";
            if(ptr!==resolver||!fit(ptr,2)||(d===16?first<0x4000||first>0x4007:first===0||first>=0x4000)||
                !eq(a,[0xb500])||!eq(a+6,[0x0400,0x0c00])||!eq(a+14,[0x2000,0xbc02,0x4708])||
                !eq(f,[0xb510,0x0400,0x0c04,0x1c20])||
                !eq(f+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810])||
                !eq(f+28,setting?[0x4301,0x7011]:[0x4388,0x7010])||
                !eq(f+32,[0x2000,0xbc10,0xbc02,0x4708]))return null;
            spans.push([a,20],[f,40],[ptr,2]);
        }
        records.push({offset:p,opcode,target:t,kind:role,params:varRow?[2,2]:[2],operands:varRow?[first,1]:[first]});
    }
    if(records[0].target!==records[2].target||records[3].target!==records[4].target||
        records[0].operands[0]===records[2].operands[0]||records[1].operands[0]===records[3].operands[0]||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        [...spans,[half,22]].some(([p,n])=>over(previous,25,p,n)))return null;
    return {base,end,runner,offset,frontier,half,records,targets:[...new Set(records.map(r=>r.target))]};
}
module.exports={discover};
