"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>Number.isInteger(p)&&((p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n));

// Scoped scripted warp. The caller must first admit the independently
// witnessed bookkeeping receipt. This nominates source bytes and original
// native dispatch targets only. The scheduler, loads and status stay native.
function discover(rom,{prior,worldPlans}={}){
    if(!prior||!Array.isArray(worldPlans)||!worldPlans.length||worldPlans.length>4)return null;
    const {base,end,runner,half,frontier:offset,records:previous}=prior;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const thumb=k=>(k&1)!==0&&fit(k-1,2);
    if((base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||
        offset!==prior.offset+19||!fit(prior.offset,27)||!Array.isArray(previous)||previous.length!==5||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const target=p=>{const a=base+4*b(p);return a<end?w(a):0;};
    let cursor=prior.offset;
    const kinds=["var","bit-clear","var","bit-set","bit-set"];
    for(const [i,r] of previous.entries()){
        if(r?.kind!==kinds[i]||cursor>=offset||r.offset!==cursor||r.opcode!==b(cursor)||r.target!==target(cursor)||!thumb(r.target)||
            !Array.isArray(r.params)||!Array.isArray(r.operands)||r.params.length!==(i===0||i===2?2:1)||r.params.length!==r.operands.length||r.params.some(n=>n!==2))return null;
        cursor++;
        for(let i=0;i<r.params.length;i++){
            const n=r.params[i];
            if(cursor+n>offset||h(cursor)!==r.operands[i])return null;
            cursor+=n;
        }
    }
    if(cursor!==offset||!eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]))return null;
    const warp=target(offset),a=warp-1;
    if(!thumb(warp)||previous.some(r=>r.target===warp)||
        !eq(a,[0xb570,0x464e,0x4645,0xb460,0xb081,0x1c05,0x68a8,0x7801,0x4689,0x3001,0x60a8,
            0x7801,0x4688,0x1c41,0x60a9,0x7846,0x3101,0x60a9,0x1c28])||
        bl(a+38)!==half||bl(a+58)!==half||!eq(a+42,[0x0400,0x0c00])||
        !eq(a+50,[0x1c04,0x0424,0x0c24,0x1c28])||!eq(a+62,[0x0400,0x0c00])||
        !eq(a+70,[0x4649,0x0609,0x1609,0x4689,0x4641,0x0609,0x1609,0x4688,0x0636,0x1636,
            0x0624,0x1624,0x0600,0x1600,0x9000,0x4648,0x1c32,0x1c23])||
        !eq(a+118,[0x2001,0xb001,0xbc18,0x4698,0x46a1,0xbc70,0xbc02,0x4708]))return null;
    const varGet=bl(a+46),varPtr=bl(varGet+8),max=lit(varPtr+8,0);
    if(bl(a+66)!==varGet||!eq(varGet,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(varGet+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(varPtr,[0xb570,0x0400,0x0c04,0x1c26])||max?.v!==0x3fff||
        !eq(varPtr+10,[0x4284,0xd804,0x2000])||
        (!fit(varPtr+16,2)||(h(varPtr+16)&0xf800)!==0xe000))return null;
    const varExit=varPtr+20+((h(varPtr+16)<<21)>>20);
    if(varExit<varPtr+24||varExit>varPtr+256||!eq(varExit,[0xbc70,0xbc02,0x4708]))return null;
    // Signed byte arguments and coordinates use original var-or-value
    // conversion. Only nonnegative literal coordinates and the explicit
    // coordinate selector (-1) are admitted, not dynamic vars/event warps.
    const group=b(offset+1),number=b(offset+2),selector=b(offset+3),x=h(offset+4),y=h(offset+6);
    if(group>127||number>127||selector!==255||x>127||y>127)return null;
    const setter=bl(a+106),transition=bl(a+110),reset=bl(a+114),data=lit(setter+12,0),writer=bl(setter+44);
    if(!eq(setter,[0xb570,0xb082,0x1c04,0x1c0d,0x1c16,0x9906])||!data||!ram(data.v,8)||(data.v&3)||
        !eq(setter+14,[0x0624,0x1624,0x062d,0x162d,0x0636,0x1636,0x061b,0x161b,0x9300,0x0609,
            0x1609,0x9101,0x1c21,0x1c2a,0x1c33])||!eq(setter+48,[0xb002,0xbc70,0xbc01,0x4700])||
        !eq(writer,[0xb530,0x9c03,0x9d04,0x7001,0x7042,0x7083,0x0624,0x1624,0x8084,0x062d,0x162d,
            0x80c5,0xbc30,0xbc01,0x4700]))return null;
    const transitionGate=bl(transition+2),headerChecker=bl(transition+6),transitionState=lit(transition+24,0),
        callback=lit(transition+26,1),task=lit(transition+30,0),resetState=lit(reset,0);
    if(!eq(transition,[0xb500])||!eq(transition+18,[0x2009])||!eq(transition+28,[0x6001])||
        !eq(transition+32,[0x210a])||!eq(transition+38,[0xbc01,0x4700])||!transitionState||
        !ram(transitionState.v,4)||(transitionState.v&3)||!thumb(callback?.v)||!thumb(task?.v)||
        ![10,14,20,34].every(j=>fit(bl(transition+j),2))||
        !eq(transitionGate+2,[0x2001,0x7008,0x4770])||!ram(lit(transitionGate,1)?.v,1)||
        !resetState||!ram(resetState.v,3)||!eq(reset+2,[0x2200,0x2101,0x7041,0x7001,0x7082,0x4770])||
        over(data.v,8,transitionState.v,4)||over(data.v,8,resetState.v,3)||over(transitionState.v,4,resetState.v,3))return null;

    // Follow the native transition helper through its exact pending-data
    // header consumer. The getter's own table literal selects the typed plan.
    const core=bl(headerChecker+2),adapt=bl(core+4),getter=bl(adapt+22),table=lit(getter+4,2);
    if(!eq(headerChecker,[0xb510])||!eq(core,[0xb500])||lit(core+2,0)?.v!==data.v||
        !eq(core+8,[0x0400,0x0c00,0xbc02,0x4708])||
        !eq(adapt,[0xb500,0x1c01,0x2000,0x5608,0x0400,0x0c00,0x7849,0x0609,0x1609,0x0409,0x0c09])||
        !eq(adapt+26,[0x8a00,0xbc02,0x4708])||!table||!eq(getter,[0x0400,0x0409])||
        !eq(getter+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]))return null;
    const plans=worldPlans.filter(p=>p?.base===table.v);
    if(plans.length!==1)return null;
    const p=plans[0],groups=p.groups,recs=p.records,offs=p.offsets;
    if(!Array.isArray(groups)||!Array.isArray(offs)||!Array.isArray(recs)||groups.length!==offs.length||
        group>=groups.length||groups.length>128||recs.length>1024||!(p.layouts instanceof Map))return null;
    const start=groups[group],limit=groups[group+1]??recs.length,row=offs[group],index=start+number,
        header=p.headerBegin+28*index,record=recs[index];
    if(!Number.isInteger(start)||!Number.isInteger(limit)||start<0||limit>recs.length||number>=limit-start||
        limit-start>128||!fit(table.v+4*group,4)||w(table.v+4*group)!==row||
        !fit(row+4*number,4)||w(row+4*number)!==header||!fit(header,28)||!Array.isArray(record)||record.length!==7||
        record.some((v,i)=>!Number.isInteger(v)||w(header+4*i)!==(v>>>0)))return null;
    const layout=p.layouts.get(record[0]);
    if(!layout||!fit(record[0],28)||w(record[0])!==layout.width||w(record[0]+4)!==layout.height||
        x>=layout.width||y>=layout.height)return null;
    const forbidden=[[base,end-base],[runner-16,136],[half,22],[a,134],[varGet,28],[varPtr,varExit-varPtr+6],
        [setter,56],[writer,30],[transition,42],[transitionGate,8],[reset,14],[headerChecker,54],
        [core,16],[adapt,32],[getter,20],[table.v+4*group,4],[row+4*number,4],[header,28],[record[0],28],
        ...[max,data,transitionState,callback,task,resetState,table].map(q=>[q.at,4])];
    if(forbidden.some(([q,n])=>over(offset,8,q,n)))return null;
    return {base,end,runner,offset,frontier:offset+8,half,readers:[
        {at:a+14,reg:1,src:0,plus:0},{at:a+22,reg:1,src:0,plus:0},{at:a+30,reg:6,src:0,plus:1}],
        records:[{offset,opcode:b(offset),target:warp,kind:"map-warp-explicit",params:[1,1,1,2,2],
            operands:[group,number,selector,x,y]}],
        targets:[...new Set([warp,setter|1,transition|1,reset|1,callback.v,task.v])],
        destination:{group,number,selector:-1,x,y,index,header,layout:record[0]}};
}
module.exports={discover};
