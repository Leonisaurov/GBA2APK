"use strict";
const z=require("node:assert/strict"),{discover,emitGate}=require("../script-starter-confirm-walk"),R=0x08000000;
for(const [d,op,id,dir] of [[0,19,4,4],[0x800,62,26,1]]){
    const r=Buffer.alloc(0x6000),p=n=>R+d+n,
        b=(a,v)=>r.writeUInt8(v,a-R),h=(a,v)=>r.writeUInt16LE(v,a-R),w=(a,v)=>r.writeUInt32LE(v,a-R),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),bl=(a,q)=>{const x=q-a-4;o(a,0xf000|((x>>12)&2047),0xf800|((x>>1)&2047));},
        lit=(a,i,c,v)=>{const x=c-((a+4)&~3);z(x>=0&&x<1024&&!(x&3));h(a,0x4800|(i<<8)|(x>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x480),apply=p(0x600),wait=p(0x680),waitCb=p(0x700),
        cmp=p(0x800),jump=p(0x880),ad=p(0x900),bx=p(0x980),bank=p(0xa00),row=p(0xb00),start=p(0xc00),cleanup=p(0xd00),
        face=p(0xe00),counted=p(0xf00),update=p(0xf80),lookup=p(0x1000),table=p(0x1080),mapper=p(0x1100),sprite=p(0x1180),
        helper=p(0x1200),header=p(0x1300),events=p(0x1400),objectRows=p(0x1500),confirm=p(0x1600),path=p(0x1700),
        previousPath=p(0x1800),oldPath=p(0x1840),arena=0x02001000+d,mapSlot=0x03001000+d,group=1,number=0,acts=18;
    [apply,wait,cmp,jump].forEach((x,i)=>w(base+4*(op+i),x|1));
    b(confirm,op);h(confirm+1,id);w(confirm+3,path);b(confirm+7,op+1);h(confirm+8,0);
    b(path,acts);b(path+1,0xfe);b(confirm+10,0xfa);
    w(header+4,events);b(events,4);w(events+4,objectRows);b(objectRows,id);
    const ownerRows=new Map([[objectRows,{localId:id}]]),rows=[];
    for(let i=0;i<3;i++){
        const row=objectRows+24*(i+1),localId=id+i+1,root=p(0x1900+80*i),c=root+45,j=c+5;
        b(row,localId);w(row+16,root);ownerRows.set(row,{localId,script:root});
        b(c,op+2);h(c+1,0x4055);h(c+3,1);b(j,op+3);b(j+1,1);w(j+2,confirm);
        const records=Array.from({length:8},()=>({offset:root}));
        records.push({offset:c,kind:"compare",opcode:op+2,target:cmp|1,operands:[0x4055,1]},
            {offset:j,kind:"goto-if",opcode:op+3,target:jump|1,operands:[1,confirm]});
        rows.push({row,localId,root,frontier:j+6,records});
    }
    o(ad,0xb510,0x1c04);lit(ad+4,2,ad+40,bank);
    o(ad+6,0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20);bl(ad+26,bx);o(bx,0x4710);
    w(bank+4*acts,row);w(row,start|1);w(row+4,cleanup|1);
    o(start,0xb500,0x2200|dir);bl(start+4,face);o(start+8,0x2001,0xbc02,0x4708);
    o(cleanup,0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770);
    o(face,0xb530,0x1c04,0x1c0d,0x0611,0x0e09);bl(face+10,update);o(face+14,0x1c20);bl(face+16,mapper);
    o(face+20,0x7e20,0x0700,0x0f00);bl(face+26,lookup);o(face+30,0x1c02,0x0612,0x0e12,0x1c20,0x1c29);
    bl(face+40,sprite);o(face+44,0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0x8668,0xbc30,0xbc01,0x4700);
    bl(counted+28,update);
    o(lookup,0x0600,0x0e00,0,0x1840,0x7800,0x4770);lit(lookup+4,1,lookup+12,table);
    const typed=[5,5,6,7,8];typed.forEach((n,i)=>b(table+i,n));
    o(mapper,0xb500,0x2210,0x5e81,0x2312,0x5ec2);bl(mapper+10,helper);o(mapper+14,0xbc01,0x4700);
    o(sprite,0xb510,0x1c0c,0x0612,0x0e12,0x7840,0x06c0,0x2800,0xdb13,0x1c20,0x302a,0x7002);
    bl(sprite+24,helper);
    const common={base,end,runner},task={},object={arena,id,mapGroup:group,mapNumber:number,mapSlot,resolver:p(0x2500)},
        owner={objectRow:objectRows,events},body="R[0]=NativeSpriteAnimations.direction(g,R[0],"+table+");";
    const choice={...common,kind:"offline-object-choice-proof",header,events,group,number,rows,
        native:{arena,save:mapSlot,objectCount:4},shared:{confirm,afterConfirmMovement:confirm+10,confirmActor:id}};
    const oak={...common,kind:"offline-map-movement-shape",object,task,owner,movement:{start:previousPath,end:previousPath+2},
        action:{dispatcher:ad,handlers:[{entries:[0,0,cleanup|1]}]}};
    const prior={...common,kind:"offline-paired-movement-shape",task,movement:{start:oldPath,end:oldPath+2},action:{dispatcher:ad,
        handlers:[{kind:"counted-tail",init:counted,directionLookup:lookup,entries:[0,0,cleanup|1]}]}};
    const previous={kind:"offline-structure-only",task,object,action:{dispatcher:ad},apply:{handler:apply|1},
        wait:{handler:wait|1,continuation:waitCb|1}};
    const world={plans:[{headerBegin:header-28,groups:[0,1],records:[[],[0,events]],
        events:new Map([[events,{counts:[4],pointers:[objectRows]}]]),objectRows:ownerRows}]};
    const directions={sites:new Map([[lookup+8,body]]),rows:new Map([[table,typed]])};
    const opts={choice,oak,prior,previous,world,directions};
    r.readUInt8=function(q){z(q!==confirm+10-R,"unowned portrait read");return Buffer.prototype.readUInt8.call(this,q);};
    const x=discover(r,opts,()=>false);z(x);z.equal(x.frontier,confirm+10);
    z.deepEqual(x.records.map(q=>q.operands),[[id,path],[0]]);
    z.deepEqual(x.stream.movement.bytes,[acts,0xfe]);z.deepEqual(x.directionReader,{site:lookup+8,body,table});
    const gate=emitGate(x,(_choice,row)=>name=>"private static boolean "+name+"(Game g){return g.x=="+row.localId+";}");
    z(gate("choice").includes("choice_arm0(g)||choice_arm1(g)||choice_arm2(g)"));
    z.equal(emitGate(x,()=>null),null);z.throws(()=>gate("a!"),TypeError);
    for(const [a,v,n=2] of [[confirm+1,id+1],[confirm+8,id],[path+1,acts,1],[row+4,(cleanup+2)|1,4],
        [start+2,0x2200],[face+44,0x1c2b],[lookup+8,0x7801],[table,0x77,1],[rows[0].frontier-4,confirm+1,4],
        [rows[1].row+16,rows[0].root,4],[objectRows,id+1,1],[header+4,events+4,4]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,a-R,n);z.equal(discover(bad,opts,()=>false),null);
    }
    z.equal(discover(r,opts,a=>a===path),null);
    z.equal(discover(r,{...opts,directions:{...directions,sites:new Map()}},()=>false),null);
}
console.log("PASS two relocated shared choice-facing paths, 28 negatives and live-owner gate combination");
