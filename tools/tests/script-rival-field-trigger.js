"use strict";
const assert=require("node:assert/strict"),{discover,bindParser}=require("../script-rival-field-trigger");
const R=0x08000000;
function fixture(d){
    const A=n=>R+d+n,rom=Buffer.alloc(0x7000);
    const b=(p,v)=>rom.writeUInt8(v,p-R),h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const hs=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;hs(p,0xf000|(x>>12&2047),0xf800|(x>>1&2047));};
    const lit=(p,r,k,to)=>{h(p,0x4800|r<<8|(k-((p+4)&~3))/4);w(k,to);};
    const [base,runner,header,display,events,obj,coord,warp,tiles,lock,endFn,varFn,go,sound,mode2,lockPoll,half,word,store,
        cmp,eqGo,play,wait,load,std,close,state,common]=[0x200,0x500,0x700,0x780,0x880,0x900,0xa00,0xb00,0xc00,0x1100,
            0x1180,0x1200,0x1280,0x1300,0x4f0,0x1380,0x1400,0x1480,0x1500,0x1580,0x1600,0x1680,0x1700,0x1780,0x1800,0x1880,0x1900,0x3000].map(A);
    const [scratch,perm,prev,scene,vstate]=[0x4002,0x4031,0x4001,0x4055,3],end=base+512,frame={base,end,runner},
        gW=9,gH=8,el=3,sy=4,sx=3,cell=0x3289,rival=8,oak=4,releaseAt=A(0x1a00);
    function rec(p,op,target,kind,params=[],operands=[]){
        target|=1;b(p,op);w(base+4*op,target);let at=p+1;
        params.forEach((n,i)=>{(n===1?b:n===2?h:w)(at,operands[i]);at+=n;});
        return {offset:p,opcode:op,target,kind,params,operands};
    }
    const ops=[null,lock,endFn,varFn,go,sound,play,wait,load,std,close,state,cmp,eqGo];
    const cmd=(p,i,...rest)=>rec(p,i,ops[i],...rest);
    hs(lock,0xb510,0x1c04);lit(lock+16,1,lock+28,lockPoll|1);h(lock+18,0x1c20);bl(lock+20,mode2);
    hs(lock+24,0x2001,0xe002);hs(lock+32,0x2000,0xbc10,0xbc02,0x4708);
    bl(endFn+2,endFn+20);hs(endFn+20,0x2100,0x7041,0x6081,0x4770);
    bl(varFn+4,half);bl(varFn+20,half);
    hs(go,0xb510,0x1c04);bl(go+4,word);hs(go+8,0x1c01,0x1c20);bl(go+12,store);
    hs(go+16,0x2000,0xbc10,0xbc02,0x4708);hs(store,0x6081,0x4770);
    hs(sound,0xb530,0x1c04);bl(sound+4,half);hs(sound+8,0x0400,0x0c01,0x1c0d,0x68a0,0x7802,0x3001,0x60a0);
    lit(sound+22,0,sound+64,0x02001200+d);
    for(let i=0;i<gW*gH;i++)h(tiles+2*i,cell);w(display,gW);w(display+4,gH);w(display+12,tiles);
    w(header,display);w(header+4,events);
    b(events,2);b(events+1,3);b(events+2,6);w(events+4,obj);w(events+8,warp);w(events+12,coord);
    const g={start:tiles,w:gW,h:gH,rows:Array.from({length:gH+1},(_,i)=>i),runs:Array(gH).fill(gW<<16|cell)},coordinates=new Map(),roots=new Set();
    const entries=[];
    for(let i=0;i<3;i++){
        const x=sx+i,entry=A(0x2400+16*i);entries.push(entry);
        h(warp+8*i,x);h(warp+8*i+2,7);
        cmd(entry,1,"lock");cmd(entry+1,3,"var",[2,2],[scratch,i+1]);cmd(entry+6,4,"goto",[4],[common]);cmd(entry+11,2,"end");
        for(const [j,value] of [[i,3],[i+3,2]]){
            const p=coord+16*j,root=value===3?entry:A(0x2600),tuple=[sy<<16|x,scene<<16|el,value,root];
            tuple.forEach((a,k)=>w(p+k*4,a));coordinates.set(p,tuple);roots.add(root);
        }
    }
    const model={
        coordinateConsumers:true,headerBegin:header,groups:[0],records:[[display,events]],
        events:new Map([[events,{counts:[2,3,6],pointers:[obj,warp,coord]}]]),
        layouts:new Map([[display,{width:gW,height:gH,tiles}]]),grids:new Map([[tiles,g]]),coordinates,coordinateRoots:roots
    };
    const baseVars=[0,1,2],roots2=[common+90,common+130,common+170],trainers=[common+400,common+432,common+464];
    function cmp3(p,v,vs,roots){
        vs.forEach((x,i)=>{cmd(p+11*i,12,"compare",[2,2],[v,x]);cmd(p+11*i+5,13,"goto-if",[1,4],[1,roots[i]]);});
        cmd(p+33,2,"end");
    }
    cmd(common,11,"save-replace-lifecycle-state",[1],[0]);cmd(common+2,5,"play-effect",[2,1],[43,0]);
    [6,16,35].forEach((o,i)=>{
        cmd(common+o,6,"apply",[2,4],[[rival,255,oak][i],A(0x2900+i*8)]);cmd(common+o+7,7,"wait",[2],[0]);
    });
    cmd(common+26,8,"literal-word",[1,4],[0,A(0x2960)]);cmd(common+32,9,"standard",[1],[4]);cmd(common+34,10,"close-message");
    cmp3(common+45,perm,baseVars,roots2);
    for(const [i,p] of roots2.entries()){
        const children=[common+220+48*i,common+236+48*i,common+252+48*i];
        cmp3(p,scratch,[1,2,3],children);
        for(const [k,c] of children.entries()){
            cmd(c,6,"apply",[2,4],[rival,A(0x2a00+16*i+4*k)]);cmd(c+7,7,"wait",[2],[0]);
            cmd(c+10,4,"goto",[4],[trainers[i]]);cmd(c+15,2,"end");
        }
    }
    const rootStub=baseVars.map((selector,i)=>({root:A(0x1c00+16*i),frontier:A(0x1c01+16*i),selector}));
    const choice={...frame,kind:"offline-object-choice-proof",group:0,number:0,header,events,rows:rootStub,shared:{confirmActor:oak}},
        reward={...frame,give:{choice,records:[{operands:[scratch]}]},word,half,
            records:[rec(A(0x1b00),16,A(0x1b40),"copy-starter-selector",[2,2],[perm,prev])]},
        approach={...frame,kind:"starter-rival-approach",selector:prev,id:rival,
            nickname:{close:cmd(A(0x1ba0),10,"close-message")},
            branches:rootStub.map((x,i)=>({selector:i,records:[cmd(A(0x3800),6,"apply"),cmd(A(0x3802),7,"wait"),cmd(A(0x3810),4,"goto-rival-dialogue",[4],[A(0x3820)])]})),
            records:[cmd(A(0x3840),12,"compare",[2,2],[prev,0]),cmd(A(0x3845),13,"goto-if",[1,4],[1,A(0x3880)])]},
        dialogue={...frame,kind:"starter-rival-dialogue",approach,reward,
            intro:{records:[cmd(A(0x3900),8,"literal-word",[1,4],[0,A(0x2960)]),cmd(A(0x3906),9,"standard",[1],[4])]},
            records:[cmd(A(0x3920),11,"save-replace-lifecycle-state",[1],[0])]};
    const removal={dialogue},fanfare={removal,frontier:releaseAt},
        release={...frame,kind:"starter-rival-field-release",dialogue,removal,fanfare,phase:{variable:scene,value:vstate},
            records:[cmd(releaseAt,3,"var",[2,2],[scene,vstate]),null,null,null,cmd(releaseAt+15,2,"end")],
            offset:releaseAt,frontier:releaseAt+16};
    const engine={...frame,catalog:{kinds:new Map([[1,{kind:"lock",target:lock|1,params:[],nativeYield:{tag:lockPoll|1,width:34}}]]),
        opcodes:new Map([[3,{kind:"var",target:varFn|1}],[12,{kind:"compare",target:cmp|1}],[13,{kind:"goto-if",target:eqGo|1}]])}};
    return {rom,b,h,w,entries,trainers,coord,warp,tiles,common,roots2,model,g,cell,gW,opts:{release,engine,worldPlans:[model]}};
}
for(const d of [0,0x444]){
    const f=fixture(d),doIt=(opts=f.opts,gate)=>discover(f.rom,opts,gate),q=doIt();
    assert.ok(q);assert.deepEqual(q.tiles.map(x=>[x.x,x.y,x.z,x.lane]),[[3,4,3,1],[4,4,3,2],[5,4,3,3]]);
    assert.deepEqual(q.entries,f.trainers);assert.equal(q.records.length,9);assert.equal(q.tiles[0].inputs[0].button,128);
    const parser={kind:"trainer-battle-parser-mode9",base:q.base,end:q.end,runner:q.runner,mode:9,records:q.entries.map(offset=>
        ({kind:"trainer-battle-configure",offset,frontier:offset+14,operands:[9]}))};
    assert.ok(bindParser(q,parser));assert.equal(bindParser(q,{...parser,records:parser.records.slice(1)}),null);
    assert.equal(bindParser(q,{...parser,mode:3}),null);
    assert.equal(doIt(f.opts,(p,n)=>p===f.entries[1]&&n===11),null);
    for(const [p,v] of [[f.entries[0]+4,2],[f.coord+8,2],[f.tiles+2*(4*f.gW+3),f.cell|0x0400],
        [f.warp+2,4],[f.common+33,5],[f.roots2[0]+3,2],[f.roots2[2]+1,0x4031]]){
        const old=f.rom.readUInt16LE(p-R);f.h(p,v);assert.ok(doIt()===null,(p-R).toString(16));f.h(p,old);
    }
    f.b(f.trainers[0],255);assert.deepEqual(doIt(),q);
}
console.log("rival native stage-3 coordinate trigger: 2 relocated layouts, route/brush/ownership denials");
