"use strict";
const z=require("node:assert/strict"),{discover}=require("../script-lifecycle-music"),ROM=0x08000000;
for(const [bias,op] of [[0,24],[0xa00,68]]){
    const r=Buffer.alloc(0x7000),p=n=>ROM+bias+n,
        b=(a,v)=>r.writeUInt8(v,a-ROM),h=(a,v)=>r.writeUInt16LE(v,a-ROM),w=(a,v)=>r.writeUInt32LE(v,a-ROM),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),
        bl=(a,q)=>{const x=q-a-4;o(a,0xf000|(x>>12&2047),0xf800|(x>>1&2047));},
        lit=(a,i,c,v)=>{const d=c-((a+4)&~3);z(d>=0&&d<1024&&!(d&3));h(a,0x4800|(i<<8)|(d>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x400),half=p(0x600),
        clear=p(0x700),set=p(0x780),and=p(0x800),or=p(0x860),flagPtr=p(0x8d0),
        apply=p(0x900),wait=p(0x980),warpFn=p(0xa00),song=p(0xb00),resumeOp=p(0xb80),persist=p(0xc00),
        fadeIf=p(0xc60),current=p(0xd00),mapSong=p(0xe00),adapt=p(0xe80),world=p(0xf00),
        fade=p(0xf80),reset=p(0x1000),transition=p(0x1100),checker=p(0x1200),core=p(0x1300),
        old=p(0x2000),oldWarp=old+3,prior=p(0x2100),first=prior+3,last=first+10,at=last+10,
        slot=0x03004000+bias,modeSlot=0x02005000+bias,mixer=0x03001000+bias,
        flag=0x4000+(bias?3:1);
    const native=[clear,set,apply,wait,warpFn,song,resumeOp];native.forEach((a,i)=>w(base+4*(op+i),a|1));
    for(const [x,m,ops] of [[clear,and,[0x4388,0x7010]],[set,or,[0x4301,0x7011]]]){
        o(x,0xb500);bl(x+2,half);o(x+6,0x0400,0x0c00);bl(x+10,m);o(x+14,0x2000,0xbc02,0x4708);
        o(m,0xb510,0x0400,0x0c04,0x1c20);bl(m+8,flagPtr);
        o(m+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,...ops,0x2000,0xbc10,0xbc02,0x4708);
    }
    o(song,0xb500);bl(song+2,half);o(song+6,0x0400,0x0c00);bl(song+10,persist);o(song+14,0x2000,0xbc02,0x4708);
    lit(persist,1,persist+12,slot);o(persist+2,0x6809,0x8588,0x4770);
    o(resumeOp,0xb500);lit(resumeOp+2,0,resumeOp+36,modeSlot);
    o(resumeOp+4,0x7800,0x3802,0x0600,0x0e00,0x2801,0xd901);bl(resumeOp+16,fadeIf);
    o(resumeOp+20,0x2000,0xbc02,0x4708);
    o(fadeIf,0xb510,0,0,0x1c04,0x0424,0x0c24,0,0,0x0400,0x0c00,0x4284,0xd006,
        0,0,0x0400,0x0c00,0x2108,0,0,0xbc10,0xbc01,0x4700);
    bl(fadeIf+2,current);bl(fadeIf+12,mapSong);bl(fadeIf+24,mapSong);bl(fadeIf+34,fade);
    lit(current,0,current+16,mixer);o(current+2,0x8800,0x4770);
    o(mapSong,0xb500);lit(mapSong+2,0,mapSong+28,slot);o(mapSong+4,0x6800,0x3004);
    bl(mapSong+8,adapt);o(mapSong+12,0x0400,0x0c00,0xbc02,0x4708);
    o(adapt,0xb500,0x1c01,0x2000,0x5608,0x0400,0x0c00,0x7849,0x0609,0x1609,0x0409,0x0c09);
    bl(adapt+22,world);o(adapt+26,0x8a00,0xbc02,0x4708);
    o(world,0x0400,0x0409);o(world+6,0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770);
    bl(warpFn+110,transition);bl(transition+6,checker);bl(checker+2,core);bl(core+4,adapt);
    o(fade,0xb510,0x1c04,0x1c08,0x0424,0x0c24,0x0600,0x0e00);
    bl(fade+14,reset);lit(fade+18,1,fade+52,mixer);o(fade+20,0x2000,0x8008);
    lit(fade+24,0,fade+56,mixer+2);o(fade+26,0x8004);lit(fade+28,1,fade+60,mixer+4);
    o(fade+30,0x2006,0x7008,0xbc10,0xbc01,0x4700);
    lit(reset+22,0,reset+52,mixer);o(reset+24,0x2100,0x8001);lit(reset+28,0,reset+56,mixer+2);
    o(reset+30,0x8001);lit(reset+32,1,reset+60,mixer+4);o(reset+34,0x2005,0x7008,0xbc10,0xbc01,0x4700);
    const rec=(x,i,kind)=>{b(x,op+i);return {offset:x,opcode:op+i,target:native[i]|1,kind};};
    const common={base,end,runner},oldFlag=rec(old,1,"bit-set"),warpRecord=rec(oldWarp,4,"map-warp-explicit");
    h(old+1,flag);h(prior+1,flag-1);
    const state={...common,offset:old,frontier:oldWarp,half,records:[{...oldFlag,operands:[flag]}]},
        warp={...common,offset:oldWarp,records:[warpRecord],destination:{group:2,number:1}};
    const previousClear={...common,offset:prior,frontier:first,half,records:[rec(prior,0,"bit-clear")]};
    const pair=(x,id)=>{h(x+1,id);h(x+8,0);return {...common,offset:x,frontier:x+10,
        records:[rec(x,2,"apply-lifecycle-followup"),rec(x+7,3,"wait-lifecycle-followup")],
        stream:{object:{id,mapGroup:2,mapNumber:1,mapSlot:slot}}};};
    const stages={clear:previousClear,walks:[pair(first,255),pair(last,8)]};
    b(at,op);h(at+1,flag);b(at+3,op+5);h(at+4,0);b(at+6,op+6);b(at+7,0xff);
    const opts={stages,state,warp};
    r.readUInt8=function(q){z(q!==at+7-ROM,"must not read subsequent message");return Buffer.prototype.readUInt8.call(this,q);};
    const a=discover(r,opts);z(a);z.equal(a.frontier,at+7);z.equal(a.half,half);
    z.deepEqual(a.targets,[clear|1,song|1,resumeOp|1]);
    z.deepEqual(a.records.map(q=>[q.kind,q.params,q.operands]),[["bit-clear",[2],[flag]],
        ["set-map-music-override",[2],[0]],["resume-native-map-music",[],[]]]);
    for(const [q,v,n=2] of [[at+1,flag-1],[at+4,1],[at+6,op+5,1],[or+28,0x4388],[old+1,flag-1],
        [persist+12,slot+4,4],[mapSong+28,slot+4,4],[resumeOp+14,0xd902],[fadeIf+32,0x2109],
        [fade+56,mixer+4,4],[reset+60,mixer+2,4],[core+4,0],[first+8,9],[last+1,255]]){
        const qbuf=Buffer.from(r);qbuf.writeUIntLE(v,q-ROM,n);z.equal(discover(qbuf,opts),null);
    }
    z.equal(discover(r,{...opts,stages:{...stages,walks:stages.walks.slice(0,1)}}),null);
}
console.log("PASS two relocated flag/music/reset chains; 30 negatives, original message frontier untouched");
