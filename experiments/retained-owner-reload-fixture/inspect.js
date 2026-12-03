"use strict";
const ROM=0x08000000;
const sx=(x,n)=>x<<(32-n)>>(32-n);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&a%4===0&&n>0&&
    (a>=0x02000000&&a+n<=0x02040000||a>=0x03000000&&a+n<=0x03007ffc);

// Proof of this test ISA subset, not a general decoder or candidate producer.
function inspect(rom){
    const deny=reason=>({ok:false,reason});
    const fits=(p,n)=>Number.isInteger(p)&&p>=0&&p+n<=rom.length;
    const h=p=>fits(p,2)&&!(p&1)?rom.readUInt16LE(p):-1;
    const w=p=>fits(p,4)&&!(p&3)?rom.readUInt32LE(p):null;
    const eq=(p,ops)=>ops.every((x,i)=>h(p+2*i)===x);
    const bl=p=>{
        const a=h(p),b=h(p+2);
        return (a&0xf800)===0xf000&&(b&0xf800)===0xf800?
            p+4+(sx(a&2047,11)<<12)+2*(b&2047):-1;
    };
    const cond=(p,op)=>(h(p)&0xff00)===op?p+4+2*sx(h(p)&255,8):-1;
    function lit(p,r){
        const x=h(p);
        if((x&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(x&255),value=w(at);
        return value===null?null:{at,value};
    }
    function imm(p,op){const x=h(p);return (x&0xff00)===op?x&255:-1;}
    function acc(p,op,rn,rd,unit){
        const a=h(p);
        return (a&0xf83f)===(op|rn<<3|rd)?((a>>>6)&31)*unit:-1;
    }
    const header=w(0);
    if(header===null||(header>>>24)!==0xea)return deny("boot root");
    const boot=8+4*sx(header&0xffffff,24),load=w(boot+4),stackLoad=w(boot);
    if(boot<0xc0||load===null||((load&0xfffff000)>>>0)!==0xe59f3000||w(boot+8)!==0xe12fff13)return deny("boot root");
    if(stackLoad===null||((stackLoad&0xfffff000)>>>0)!==0xe59fd000||
        w(boot+8+(stackLoad&0xfff))!==0x03007000)return deny("fixture stack");
    const t=w(boot+12+(load&0xfff));
    if(t===null||!(t&1))return deny("Thumb root");
    const driver=(t&~1)-ROM,ownerRef=lit(driver,4),make=bl(driver+4),writer=bl(driver+10),scheduler=bl(driver+14);
    const halt=driver+18;
    if(!ownerRef||!ram(ownerRef.value,32)||!eq(driver+2,[0x1c20])||!eq(driver+8,[0x1c20])||
        !eq(halt,[0xe7fe])||![make,writer,scheduler].every(p=>p>=halt+2&&fits(p,18))||
        new Set([make,writer,scheduler]).size!==3)return deny("driver/owner");
    const owner=ownerRef.value,arenaRef=lit(make,1),index=imm(make+2,0x2200),stride=imm(make+4,0x2300);
    const ownerField=acc(make+10,0x6000,0,1,4),activeField=acc(make+14,0x7000,1,2,1);
    if(!arenaRef||index<0||stride<8||(stride&3)||!eq(make+6,[0x435a,0x1889])||
        ownerField<0||ownerField>=32||activeField<0||activeField>=stride||!eq(make+12,[0x2201])||
        !eq(make+16,[0x4770]))return deny("creator");
    if(!eq(writer,[0xb510,0x1c04]))return deny("writer owner save");
    const helper=bl(writer+4),sameOwnerOffset=acc(writer+8,0x6800,4,0,4);
    if(sameOwnerOffset!==ownerField)return deny("owner alias or wrong reload");
    const target=lit(writer+10,1),publishedAt=acc(writer+12,0x6000,0,1,4);
    if(!target||publishedAt<0||!eq(writer+14,[0xbc10,0xbc01,0x4700]))return deny("writer return or store");
    if(helper<=writer+18||!fits(helper,6))return deny("helper ancestry");
    const helperWrite=acc(helper+2,0x6000,0,1,4);
    if(imm(helper,0x2100)<0||helperWrite<0||helperWrite>=32||overlap(helperWrite,4,ownerField,4)||
        !eq(helper+4,[0x4770]))return deny("helper may mutate owner or escape");
    const scanIndex=imm(scheduler,0x2000),count=imm(scheduler+2,0x2800),
        arenaAgain=lit(scheduler+6,1),scanStride=imm(scheduler+8,0x2200);
    const activeRead=acc(scheduler+14,0x7800,0,1,1),callbackRead=acc(scheduler+20,0x6800,0,1,4);
    if(!arenaAgain||arenaAgain.value!==arenaRef.value||scanStride!==stride||scanIndex!==index||
        count<1||index>=count||cond(scheduler+4,0xd200)!==halt||
        !eq(scheduler+10,[0x4350,0x1840])||activeRead!==activeField||
        !eq(scheduler+16,[0x2901])||cond(scheduler+18,0xd100)!==halt||!eq(scheduler+22,[0x4708]))
        return deny("scheduler row or active gate");
    if(callbackRead<0||publishedAt!==callbackRead||callbackRead+4>stride||overlap(activeRead,1,callbackRead,4))
        return deny("wrong callback field");
    const arena=arenaRef.value,span=stride*count;
    if(!ram(arena,span)||overlap(arena,span,owner,32))return deny("owner and arena alias");
    const callback=(target.value&~1)-ROM, marker=lit(callback,0);
    if(!(target.value&1)||callback<=scheduler+22||!marker||marker.value!==0x02000100||
        imm(callback+2,0x2100)<0||!eq(callback+4,[0x6001,0x4770]))return deny("target body");
    return {ok:true,owner,ownerField,arena,count,stride,index,row:arena+stride*index,
        helperWrite,callbackRead,target:target.value,marker:imm(callback+2,0x2100)};
}
module.exports={inspect};
