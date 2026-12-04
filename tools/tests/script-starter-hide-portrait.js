"use strict";
const z=require("node:assert/strict"),{discover}=require("../script-starter-hide-portrait"),R=0x08000000;
for(const [d,op] of [[0,19],[0xc00,60]]){
    const r=Buffer.alloc(0x7000),p=n=>R+d+n,
        b=(a,v)=>r.writeUInt8(v,a-R),h=(a,v)=>r.writeUInt16LE(v,a-R),w=(a,v)=>r.writeUInt32LE(v,a-R),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),bl=(a,q)=>{const x=q-a-4;o(a,0xf000|((x>>12)&2047),0xf800|((x>>1)&2047));},
        lit=(a,i,c,v)=>{const x=c-((a+4)&~3);z(x>=0&&x<1024&&!(x&3));h(a,0x4800|(i<<8)|(x>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x500),bx=p(0x580),showWrapper=p(0x700),hideWrapper=p(0x800),
        cmp=p(0x900),jump=p(0x980),show=p(0xa00),hide=p(0xc00),t=p(0xd00),finder=p(0xe00),create=p(0xf00),
        poll=p(0x1000),destroy=p(0x1100),free=p(0x1200),cry=p(0x1300),photo=p(0x1600),res=p(0x1700),
        yes=p(0x1800),no=p(0x1900),arena=0x03004000+d;
    [showWrapper,hideWrapper,cmp,jump].forEach((a,i)=>w(base+4*(op+i),a|1));
    o(runner-16,0x2202,0x7042,0x6041,0x4770);
    o(runner+12,0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d);
    bl(runner+30,bx);o(bx,0x4700);o(runner+34,0x0600,0x0e00,0x2801,0xd125,0x7060);
    o(showWrapper,0xb530,0x1c05);o(showWrapper+36,0x1c20);bl(showWrapper+38,show);
    o(showWrapper+42,0x1c20,0x2100);bl(showWrapper+46,cry);o(showWrapper+50,0x2000,0xbc30,0xbc02,0x4708);
    o(show,0xb5f0,0x4647,0xb480,0x0400,0x0c00,0x4680,0x0609,0x0e0f,0x0612,0x0e16);
    lit(show+44,4,show+192,t|1);o(show+46,0x1c20);bl(show+48,finder);o(show+52,0x0600,0x0e00,0x28ff,0xd149);
    o(show+90,0x1c20,0x2150);bl(show+94,create);lit(show+116,1,show+196,arena);
    o(show+118,0x00a3,0x191b,0x00db,0x185b,0x0600,0x0e00,0x2100,0x8258,0x8119,0x4640,0x8158,0x819d);
    o(finder,0xb500,0x1c03,0x2200,0,0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007);
    lit(finder+6,1,finder+28,arena);o(finder+32,0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708);
    o(create,0xb5f0,0x1c02,0x0609,0x0e09,0x2600,0,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022,0x71e1);
    lit(create+10,7,create+48,arena);
    o(hideWrapper,0xb510,0x1c04,0,0,0x1c01,0x2900,0xd004,0x1c20,0,0,0x2001,0xe000,0x2000,0xbc10,0xbc02,0x4708);
    bl(hideWrapper+4,hide);bl(hideWrapper+16,runner-16);
    o(hide,0xb500,0,0,0,0x0600,0x0e02,0x2aff,0xd00f);lit(hide+2,0,hide+36,t|1);bl(hide+4,finder);
    lit(hide+16,0,hide+40,arena);o(hide+18,0x0091,0x1889,0x00c9,0x1809,0x8908,0x3001,0x8108,0,0xe006);
    lit(hide+32,0,hide+44,poll|1);o(hide+48,0x2000,0xbc02,0x4708);
    o(poll,0xb500);lit(poll+2,0,poll+20,t|1);bl(poll+4,finder);
    o(poll+8,0x0600,0x0e00,0x28ff,0xd003,0x2000,0xe002);o(poll+24,0x2001,0xbc02,0x4708);
    o(t,0xb530,0x0600,0x0e05,0x00a8,0x1940,0x00c0);lit(t+12,1,t+36,arena);
    o(t+14,0x1844,0x2108,0x5e60,0x2801,0xd023,0x2801,0xdc05,0x2800,0xd012,0xe01e);
    o(t+40,0x2802,0xd002,0x2803,0xd011,0xe016);o(t+70,0x8920,0x3001,0x8120,0xe008);
    o(t+84,0x7ca0);bl(t+86,free);o(t+90,0x1c28);bl(t+92,destroy);o(t+96,0xbc30,0xbc01,0x4700);
    o(destroy,0xb510,0x0600,0x0e00);lit(destroy+6,4,destroy+36,arena);
    o(destroy+8,0x0081,0x1809,0x00c9,0x190a,0x7910,0x2800,0xd029,0x2000,0x7110);
    b(photo,op);h(photo+1,0x4002);b(photo+3,10);b(photo+4,3);b(yes,op+1);b(no,op+1);
    const common={base,end,runner},choice={...common,kind:"offline-object-choice-proof",shared:{afterConfirmMovement:photo,
        portrait:{offset:photo,end:photo+5,kind:"show-portrait-witness",opcode:op,target:showWrapper|1,params:[2,1,1],operands:[0x4002,10,3]}}};
    const records=[];
    for(const [delta,answer,dest] of [[0,1,yes],[11,0,no]]){
        const a=res+delta;b(a,op+2);h(a+1,0x800d);h(a+3,answer);b(a+5,op+3);b(a+6,1);w(a+7,dest);
        records.push({offset:a,opcode:op+2,target:cmp|1,operands:[0x800d,answer]},
            {offset:a+5,opcode:op+3,target:jump|1,operands:[1,dest]});
    }
    const results={...common,kind:"starter-choice-results",offset:res,frontier:res+23,yes:{target:yes},no:{target:no},records};
    for(const [answer,address] of [[0,no],[1,yes]]){
        r.readUInt8=function(q){z(![yes+1-R,no+1-R].includes(q),"next command may not be read");
            return Buffer.prototype.readUInt8.call(this,q);};
        const x=discover(r,{choice,results,answer});z(x);z.equal(x.offset,address);z.equal(x.frontier,address+1);
        z.equal(x.answer,answer);z.equal(x.results,results);z.deepEqual(x.targets,[hideWrapper|1,poll|1,t|1]);
        z.deepEqual(x.records,[{offset:address,kind:"hide-starter-portrait",opcode:op+1,target:hideWrapper|1,params:[],operands:[]}]);
    }
    for(const [a,v,n=2] of [[show+192,(t+2)|1,4],[show+196,arena+4,4],[create+48,arena+4,4],[finder+28,arena+4,4],
        [hide+36,(t+2)|1,4],[hide+44,(poll+2)|1,4],[hide+30,0x8109],[hideWrapper+16,0],[poll+20,(t+2)|1,4],
        [poll+24,0x2000],[destroy+36,arena+4,4],[t+74,0x8110],[res+3,0],[res+18,no+1,4],[no,op,1]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,a-R,n);z.equal(discover(bad,{choice,results,answer:1}),null);
    }
    z.equal(discover(r,{choice,results,answer:2}),null);
}
console.log("PASS two relocated starter SHOW/HIDE tasks, both bounded answer edges, 32 negative controls");
