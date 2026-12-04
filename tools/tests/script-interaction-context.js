"use strict";
const t=require("node:assert/strict"),{interactionContext}=require("../script-object-choice-proof"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x3000),at=a=>R+z+a,
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),W=(p,v)=>rom.writeUInt32LE(v,p+z),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,r,q,v)=>{H(p,0x4800|r<<8|((q-((p+4)&~3))/4));W(q,v);};
    const dispatch=0x600,interact=0x640,caller=0x580,setup=0x820,tick=0x780,runner=0x940,init=0x9e0,start=0xa10,
        helpers=[0xa30,0xa32,0xa34,0xa36],pre=0xa38,tramp=0xa3a,base=0xb00,end=0xc00,ctx=0x03002100+z,mode=ctx-8;
    L(dispatch+24,interact);
    H(caller,0xb510,0x0612,0x0e12,0x0609,0x0e09);L(caller+10,dispatch);H(caller+14,0x1c04,0x2c00,0xd101,0x2000,0xe00c);
    lit(caller+24,0,caller+56,at(0x1800));H(caller+26,0x4284,0xd005);
    lit(caller+30,0,caller+60,at(0x1820));H(caller+32,0x4284,0xd002,0x2005);L(caller+38,helpers[0]);
    H(caller+42,0x1c20);L(caller+44,setup);H(caller+48,0x2001,0xbc10,0xbc02,0x4708);
    H(setup,0xb530,0x1c05);[4,8,12].forEach((x,i)=>L(setup+x,helpers[i+1]));
    lit(setup+16,4,setup+52,ctx);lit(setup+18,1,setup+56,at(base));lit(setup+20,2,setup+60,at(end));
    H(setup+22,0x1c20);L(setup+24,init);H(setup+28,0x1c20,0x1c29);L(setup+32,start);L(setup+36,pre);
    lit(setup+40,1,setup+64,mode);H(setup+42,0x2000,0x7008,0xbc30,0xbc01,0x4700);
    H(init,0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a);
    H(start,0x6081,0x2101,0x7041,0x2001,0x4770);
    H(tick,0xb510);lit(tick+2,4,tick+36,mode);H(tick+4,0x7820,0x2802,0xd014,0x2801,0xd012);
    L(tick+14,pre);lit(tick+18,0,tick+40,ctx);L(tick+20,runner);H(tick+24,0x0600,0x2800,0xd006,0x2001,0xe009);
    H(tick+44,0x2002,0x7020);L(tick+48,helpers[0]);H(tick+52,0x2000,0xbc10,0xbc02,0x4708);
    H(runner,0xb510,0x1c04,0x7860,0x2801,0xd019);
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,tramp);H(tramp,0x4708);
    const choice={kind:"offline-object-choice-proof",base:at(base),end:at(end),runner:at(runner),
        native:{dispatcher:at(dispatch),interaction:at(interact)}};
    return {rom,at,H,W,L,tick,caller,dispatch,setup,runner,ctx,mode,choice};
}
for(const z of [0,0x400]){
    const f=fixture(z),q=interactionContext(f.rom,f.choice);
    t.equal(q.ctx,f.ctx);t.equal(q.mode,f.mode);
    t.equal(q.tick,f.at(f.tick));t.equal(q.launch,f.at(f.setup));
    for(const edit of [f=>f.W(f.tick+40,f.ctx+124),f=>f.W(f.setup+52,f.ctx+124),
        f=>f.W(f.tick+36,f.mode+2),f=>f.L(f.tick+20,f.runner+2),f=>f.H(f.caller+42,0x1c28),
        f=>f.H(f.setup+30,0x1c21),f=>f.L(f.caller+10,f.dispatch+2),f=>f.choice.end+=4]){
        const g=fixture(z);edit(g);t.equal(interactionContext(g.rom,g.choice),null);
    }
}
console.log("PASS native field interaction context: two relocated launch/tick pairs and 16 fail-closed controls");
