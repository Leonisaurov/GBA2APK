"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-lifecycle-clear"),ROM=0x08000000;
for(const [delta,op,actor,id] of [[0,17,4,19],[0xb00,55,32,8]]){
    const r=Buffer.alloc(0x8000),p=a=>ROM+delta+a;
    const b=(a,v)=>r.writeUInt8(v,a-ROM),h=(a,v)=>r.writeUInt16LE(v,a-ROM),w=(a,v)=>r.writeUInt32LE(v,a-ROM);
    const o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),bl=(a,q)=>{const d=q-a-4;o(a,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        lit=(a,j,q,v)=>{const t=q-((a+4)&~3);assert(t>=0&&t<1024&&!(t&3));h(a,0x4800|(j<<8)|(t>>2));w(q,v);};
    const base=p(0x100),end=base+0x180,runner=p(0x400),half=p(0x600),native=p(0x700),mask=p(0x800),
        before=p(0x900),placementAt=p(0xa00),clearAt=placementAt+14,ad=p(0xb00),bank=p(0xc00),bx=p(0xd00),apply=p(0xe00),wait=p(0xf00),
        row0=p(0x1000),row1=p(0x1020),playerPath=p(0x1100),npcPath=p(0x1200),priorPath=p(0x1300),
        header=p(0x1400),layout=p(0x1500),events=p(0x1600),objects=p(0x1700),group=2,number=3,index=4,
        placements=[p(0x1800),p(0x1900),p(0x1a00)],cont=p(0x1b00),flag=23+id;
    [native,apply,wait,...placements].forEach((x,i)=>w(base+4*(op+i),x|1));
    o(native,0xb500);bl(native+2,half);o(native+6,0x0400,0x0c00);bl(native+10,mask);o(native+14,0x2000,0xbc02,0x4708);
    o(mask,0xb510,0x0400,0x0c04,0x1c20);
    o(mask+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4388,0x7010,0x2000,0xbc10,0xbc02,0x4708);
    b(before,op);h(before+1,flag);b(clearAt,op);h(clearAt+1,flag);
    const records=["remove-lifecycle-live-object","set-lifecycle-template-position","set-lifecycle-template-type"].map((kind,i)=>{
        const offset=placementAt+[0,3,10][i],opcode=op+3+i;b(offset,opcode);return {kind,offset,opcode,target:placements[i]|1};
    });
    o(ad,0xb510,0x1c04);lit(ad+4,2,ad+40,bank);
    o(ad+6,0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20);bl(ad+26,bx);o(bx,0x4710);
    const action=(row,i,kind)=>{const cell=bank+4*i,entries=[p(0x2800+i*32)|1,p(0x2810+i*32)|1,p(0x5000)|1];
        w(cell,row);entries.forEach((x,k)=>w(row+4*k,x));return {action:i,kind,row,cell,entries,init:p(0x2100),tick:p(0x2200),direction:2};};
    const directional=action(row0,12,"direction"),counted=action(row1,21,"counted-tail");
    const from=clearAt+3;
    function pair(q,a,s){b(q,op+1);h(q+1,a);w(q+3,s);b(q+7,op+2);h(q+8,0);}
    pair(from,255,playerPath);pair(from+10,id,npcPath);
    for(let j=0;j<4;j++)b(playerPath+j,directional.action);b(playerPath+4,0xfe);
    b(npcPath,counted.action);b(npcPath+1,0xfe);b(from+20,0xfa);
    w(header,layout);w(header+4,events);b(events,2);w(events+4,objects);b(objects,id);b(objects+24,actor);
    const common={base,end,runner},owner={kind:2,header,events,id:actor,objectRow:objects+24},task={},
        player={id:255,arena:0x02002000,mapSlot:0x03002000,resolver:p(0x5200),highResolver:p(0x5210)},
        map={...player,id:actor,mapGroup:group,mapNumber:number};
    const placement={...common,owner,offset:placementAt,frontier:clearAt,half,records};
    const walk={...common,owner,frontier:placementAt,proof:{owner,object:map,task,movement:{start:priorPath,end:priorPath+6},
        action:{dispatcher:ad,handlers:[directional]}}};
    const warp={...common,offset:before+3,destination:{header,layout,group,number,index}};
    const state={...common,offset:before,frontier:warp.offset,half,records:[{kind:"bit-clear",offset:before,opcode:op,target:native|1,operands:[flag]}]};
    const previous={kind:"offline-structure-only",object:player,task,action:{dispatcher:ad},readers:{half},
        apply:{handler:apply|1},wait:{handler:wait|1,continuation:cont|1}};
    const world={headerBegin:header-28*index,groups:[0,1,1],
        records:[[],[],[],[],[layout,events]],events:new Map([[events,{counts:[2],pointers:[objects]}]]),
        objectRows:new Map([[objects,{localId:id}],[objects+24,{localId:actor}]])};
    const paired=[{streams:[{task,action:{dispatcher:ad,handlers:[counted]}}]}];
    const opts={placement,walk,warp,state,previous,worldPlans:[world],paired};
    r.readUInt8=function(q){assert(q!==from+20-ROM,"unowned following command read");return Buffer.prototype.readUInt8.call(this,q);};
    const x=discover(r,opts,()=>false);
    assert(x);assert.equal(x.clear.frontier,from);assert.deepEqual(x.clear.records[0].operands,[flag]);
    assert.equal(x.walks.length,2);assert.equal(x.walks[0].stream.object.id,255);assert.equal(x.walks[1].stream.object.id,id);
    assert.equal(x.walks[1].stream.object.mapGroup,group);assert.equal(x.walks[1].stream.object.mapNumber,number);
    assert.deepEqual(x.walks[1].stream.movement.bytes,[counted.action,0xfe]);
    assert.deepEqual(x.walks.map(q=>q.frontier),[from+10,from+20]);
    assert.equal(discover(r,{...opts,paired:[]},()=>false).walks.length,1);
    for(const [a,v,n,length] of [[clearAt+1,0,2,-1],[before+1,0,2,-1],[mask+28,0x4301,2,-1],
        [placementAt,op,1,-1],[from+1,actor,2,0],[from+8,1,2,0],[playerPath+1,0,1,0],
        [from+13,playerPath,4,1],[npcPath+1,counted.action,1,1],[row1,1,4,1],[objects+24,id,1,1]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,a-ROM,n);const q=discover(bad,opts,()=>false);
        assert.equal(q?.walks.length??-1,length);
    }
    // Two byte streams can share a physical halfword without sharing
    // either byte. A one-byte overlap remains a conflicting claim.
    const oddPath=playerPath+1,adjacent=Buffer.from(r);
    adjacent.writeUInt32LE(oddPath,from+3-ROM);
    for(let i=0;i<4;i++)adjacent.writeUInt8(directional.action,oddPath+i-ROM);
    adjacent.writeUInt8(0xfe,oddPath+4-ROM);
    const previousPath=end=>({...walk,proof:{...walk.proof,movement:{start:oddPath-7,end}}});
    assert.equal(discover(adjacent,{...opts,walk:previousPath(oddPath)},()=>false).walks.length,2);
    assert.equal(discover(adjacent,{...opts,walk:previousPath(oddPath+1)},()=>false).walks.length,0);
    assert.equal(discover(r,opts,a=>a===playerPath).walks.length,0);
    assert.equal(discover(r,opts,a=>a===npcPath).walks.length,1);
}
console.log("PASS 2 relocated original clear+successive movement families, 28 negative/partial checks");
