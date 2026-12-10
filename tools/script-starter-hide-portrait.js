"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// No new task or scheduler behavior. Nominate the original HIDE only
// at a typed result edge after the independently proved SHOW + menu.
function discover(rom,{choice,results,answer}={}){
    const picture=choice?.shared?.portrait;
    if(choice?.kind!=="offline-object-choice-proof"||!picture||results?.kind!=="starter-choice-results"||![0,1].includes(answer))return null;
    const {base,end,runner}=choice;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const slot=base+4*b(p);return slot<end?w(slot):0;};
    const bind=(r,n)=>fit(r?.offset,n)&&r.opcode===b(r.offset)&&r.target===target(r.offset)&&(r.target&1);
    if(results.base!==base||results.end!==end||results.runner!==runner||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!bind(picture,5)||picture.kind!=="show-portrait-witness"||
        picture.end!==picture.offset+5||picture.offset!==choice.shared.afterConfirmMovement||
        picture.params?.length!==3||[2,1,1].some((x,i)=>x!==picture.params[i])||
        picture.operands?.[0]!==h(picture.offset+1)||picture.operands?.[1]!==b(picture.offset+3)||
        picture.operands?.[2]!==b(picture.offset+4)||!Array.isArray(results.records)||results.records.length<4||
        results.records.length>5)return null;
    const [yesTest,yesJump,noTest,noJump]=results.records;
    if(!bind(yesTest,5)||!bind(yesJump,6)||!bind(noTest,5)||!bind(noJump,6)||
        results.offset!==yesTest.offset||results.frontier!==noJump.offset+7||
        yesTest.offset+5!==yesJump.offset||yesJump.offset+6!==noTest.offset||noTest.offset+5!==noJump.offset||
        yesTest.target!==noTest.target||yesJump.target!==noJump.target||
        h(yesTest.offset+1)!==h(noTest.offset+1)||
        h(yesTest.offset+3)!==1||h(noTest.offset+3)!==0||
        b(yesJump.offset+1)!==1||b(noJump.offset+1)!==1)return null;
    const yes=w(yesJump.offset+2),no=w(noJump.offset+2),offset=answer?yes:no;
    if(yes===no||!fit(yes,1)||!fit(no,1)||yesJump.operands?.[1]!==yes||noJump.operands?.[1]!==no||
        (results.yes!==undefined&&(results.yes?.target??results.yes)!==yes)||(results.no!==undefined&&(results.no?.target??results.no)!==no)||
        target(yes)!==target(no)||![yes,no].every(x=>Math.abs(x-yesTest.offset)<=0x4000))return null;
    const showWrapper=picture.target-1,show=bl(showWrapper+38),hideWrapper=target(offset)-1,hide=bl(hideWrapper+4);
    const task=lit(show+44,4),create=bl(show+94),finder=bl(show+48),arena=lit(show+116,1),
        hideTask=lit(hide+2,0),hideArena=lit(hide+16,0),resume=lit(hide+32,0);
    if(!eq(showWrapper,[0xb530,0x1c05])||!eq(showWrapper+36,[0x1c20])||
        !eq(showWrapper+42,[0x1c20,0x2100])||!fit(bl(showWrapper+46),2)||
        !eq(showWrapper+50,[0x2000,0xbc30,0xbc02,0x4708])||
        !eq(show,[0xb5f0,0x4647,0xb480,0x0400,0x0c00,0x4680,0x0609,0x0e0f,0x0612,0x0e16])||
        !task||!(task.value&1)||!fit(task.value-1,102)||!arena||!ram(arena.value,640)||(arena.value&3)||
        !eq(show+46,[0x1c20])||!eq(show+52,[0x0600,0x0e00,0x28ff,0xd149])||
        !eq(show+90,[0x1c20,0x2150])||
        !eq(show+118,[0x00a3,0x191b,0x00db,0x185b,0x0600,0x0e00,0x2100,0x8258,0x8119,0x4640,0x8158,0x819d])||
        lit(finder+6,1)?.value!==arena.value||lit(create+10,7)?.value!==arena.value||
        !eq(finder,[0xb500,0x1c03,0x2200,null,0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007])||
        !eq(finder+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708])||
        !eq(create,[0xb5f0,0x1c02,0x0609,0x0e09,0x2600,null,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,
            0x6022,0x71e1])||
        !eq(hideWrapper,[0xb510,0x1c04,null,null,0x1c01,0x2900,0xd004,0x1c20,null,null,
            0x2001,0xe000,0x2000,0xbc10,0xbc02,0x4708])||
        bl(hideWrapper+16)!==runner-16||!eq(runner-16,[0x2202,0x7042,0x6041,0x4770])||
        !eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])||
        !eq(bl(runner+30),[0x4700])||!eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060])||
        !eq(hide,[0xb500,null,null,null,0x0600,0x0e02,0x2aff,0xd00f])||bl(hide+4)!==finder||
        hideTask?.value!==task.value||hideArena?.value!==arena.value||
        !eq(hide+18,[0x0091,0x1889,0x00c9,0x1809,0x8908,0x3001,0x8108,null,0xe006])||
        !eq(hide+48,[0x2000,0xbc02,0x4708])||!(resume?.value&1))return null;
    const poll=resume.value-1,t=task.value-1,destroy=bl(t+92),free=bl(t+86);
    if(!eq(poll,[0xb500])||lit(poll+2,0)?.value!==task.value||bl(poll+4)!==finder||
        !eq(poll+8,[0x0600,0x0e00,0x28ff,0xd003,0x2000,0xe002])||!eq(poll+24,[0x2001,0xbc02,0x4708])||
        lit(t+12,1)?.value!==arena.value||!eq(t,[0xb530,0x0600,0x0e05,0x00a8,0x1940,0x00c0])||
        !eq(t+14,[0x1844,0x2108,0x5e60,0x2801,0xd023,0x2801,0xdc05,0x2800,0xd012,0xe01e])||
        !eq(t+40,[0x2802,0xd002,0x2803,0xd011,0xe016])||
        !eq(t+70,[0x8920,0x3001,0x8120,0xe008])||
        !eq(t+84,[0x7ca0])||!fit(free,2)||!eq(t+90,[0x1c28])||!eq(t+96,[0xbc30,0xbc01,0x4700])||
        lit(destroy+6,4)?.value!==arena.value||!eq(destroy,[0xb510,0x0600,0x0e00])||
        !eq(destroy+8,[0x0081,0x1809,0x00c9,0x190a,0x7910,0x2800,0xd029,0x2000,0x7110]))return null;
    const code=[[base,end-base],[runner-16,136],[picture.offset,5],[yesTest.offset,22],
        [showWrapper,58],[show,220],[hideWrapper,32],[hide,54],[finder,46],[create,30],[poll,30],[t,102],[destroy,26],
        ...[task,arena,hideTask,hideArena,resume].map(q=>[q.at,4])];
    if([yes,no].some(p=>code.some(([a,n])=>over(p,1,a,n))))return null;
    return {base,end,runner,offset,frontier:offset+1,choice,results,answer,task:task.value,poll:resume.value,
        records:[{offset,kind:"hide-starter-portrait",opcode:b(offset),target:hideWrapper|1,params:[],operands:[]}],
        targets:[hideWrapper|1,resume.value,task.value]};
}
module.exports={discover};
