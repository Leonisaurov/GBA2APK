"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-starter-rival-dialogue"),{decode}=require("../menu-text-lowering");
const R=0x08000000;
function fixture(d){
    const A=n=>R+d+n,rom=Buffer.alloc(0x4500);
    const b=(p,v)=>rom.writeUInt8(v,p-R),h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const hs=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;hs(p,0xf000|(x>>12&2047),0xf800|(x>>1&2047));};
    const lit=(p,r,k,to)=>{h(p,0x4800|r<<8|(k-((p+4)&~3))/4);w(k,to);};
    const [base,runner,offset,state,load,standard,message,wait,button,ret,remove,buf,half,word,cartBase,child,oldS,goto,vars,
        getter,introText,directText]=[0x200,0x500,0x800,0x1000,0x1100,0x1200,0x1300,0x1400,0x1500,0x1600,0x1700,0x1800,0x1900,
            0x1980,0x1a00,0x1b00,0x1c00,0x1d00,0x1e00,0x1f00,0x2000,0x2100].map(A);
    const selector=4,cart=cartBase+4*selector,objectVar=0x4004,speciesVar=0x4003,playerSpecies=0x4002,variable=0x4001,
        end=base+512,mapSlot=0x03001800;
    const types=["save-replace-lifecycle-state","literal-word","standard","message","message-wait","button-wait","return","remove-lifecycle-live-object","buffer-starter-species","goto-rival-dialogue","var"];
    const ts=[state,load,standard,message,wait,button,ret,remove,buf,goto,vars];
    const rec=(p,i,params=[],operands=[])=>{
        const opcode=20+i,target=ts[i]|1;b(p,opcode);w(base+4*opcode,target);
        let q=p+1;params.forEach((k,i)=>{(k===1?b:k===2?h:w)(q,operands[i]);q+=k;});
        return {offset:p,opcode,target,kind:types[i],params,operands};
    };
    lit(state,2,state+24,0x02000204);lit(state+2,3,state+28,0x02000202);
    hs(state+4,0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770);
    h(remove,0xb500);bl(remove+2,half);bl(remove+10,getter);hs(remove+14,0x0600,0x0e00);
    lit(remove+18,1,remove+40,mapSlot);hs(remove+20,0x680a,0x7951,0x7912);
    const busy=rec(child+5,4),yielding={tag:A(0x2601),width:26};busy.nativeYield=yielding;
    const past={base,end,runner,cart,child,standardSite:standard+24,childCursor:child+5,buttonReturnCursor:child+7,nativeYields:[yielding],
        records:[rec(oldS,1,[1,4],[0,A(0x2010)]),rec(oldS+6,2,[1],[selector]),
            rec(child,3,[4],[0]),busy,rec(child+6,5),rec(child+7,6)]};
    w(cart,child);
    rec(offset,0,[1],[0]);rec(offset+2,1,[1,4],[0,introText]);rec(offset+8,2,[1],[selector]);
    rec(offset+10,7,[2],[objectVar]);rec(offset+13,0,[1],[3]);rec(offset+15,8,[1,2],[0,speciesVar]);
    rec(offset+19,3,[4],[directText]);rec(offset+24,4);
    const placement={base,end,runner,records:[rec(A(0x2200),7,[2],[3])]};
    [0xfd,6,0xa1,0xff].forEach((v,i)=>b(introText+i,v));
    [0xfd,6,0xa2,0xfd,2,0xff].forEach((v,i)=>b(directText+i,v));
    const choice={rows:[]},object=[5,6,7],species=[1,4,7];
    for(let i=0;i<3;i++){
        const p=A(0x2800+i*40),row=A(0x2a00+24*i),other=(i+1)%3;
        const records=[null,null,rec(p,10,[2,2],[variable,i]),rec(p+5,10,[2,2],[playerSpecies,species[i]]),
            rec(p+10,10,[2,2],[speciesVar,species[other]]),rec(p+15,10,[2,2],[objectVar,object[other]])];
        choice.rows.push({root:p,row,frontier:p+20,localId:object[i],records});
        b(row,object[i]);w(row+16,p);h(row+20,0x100+i);
    }
    const give={choice,kind:"starter-give-native",prior:{compact:past}},buffer=rec(A(0x3100),8,[1,2],[0,playerSpecies]);
    const rewardWait={...rec(A(0x3110),4),nativeYield:yielding},reward={kind:"starter-reward-suffix",base,end,runner,give,buffer,
        records:[null,buffer,rec(A(0x3104),3,[4],[A(0x2020)]),rewardWait],half,word,bufferNative:{get:getter}};
    const branches=choice.rows.map((selection,i)=>{
        const start=A(0x3400+i*16),jump=start+10;
        return {selection,selector:i,start,jump,stream:{movement:{start:A(0x3600+i*4),bytes:[0x11,0xfe]}},
            records:[null,null,rec(jump,9,[4],[offset])]};
    });
    const approach={base,end,runner,kind:"starter-rival-approach",frontier:offset,reward,branches,selector:variable,streams:[{object:{mapSlot}}]};
    const selection={base,end,runner,choice,records:[rec(A(0x3800),0,[1],[0])]};
    const catalog={stds:new Map([[22,{first:cartBase,end:cartBase+32,at:standard+24-R}]])};
    return {rom,options:{approach,selection,placement,catalog,decode},offset,cart,child,introText,directText,b,h,w,choice,branches};
}
for(const d of [0,0x444]){
    const f=fixture(d),test=(opt=f.options,guard)=>discover(f.rom,opt,guard),out=test();
    assert.ok(out);assert.equal(out.frontier,f.offset+25);assert.equal(out.intro.child,f.child);assert.equal(out.records.length,8);
    assert.deepEqual(out.introText.placeholders,[6]);assert.deepEqual(out.directText.placeholders,[6,2]);
    assert.deepEqual(out.alternatives.map(a=>[a.selector,a.object,a.species]),[[0,6,4],[1,7,7],[2,5,1]]);
    assert.equal(test(f.options,(p,n)=>p===f.directText&&n===6),null);
    assert.equal(test({...f.options,selection:{...f.options.selection,choice:{...f.choice}}}),null);
    for(const [p,v] of [[f.offset+14,2],[f.offset+9,5],[f.offset+11,5],[f.offset+16,1],[f.introText+1,2],[f.directText+4,1],
        [f.choice.rows[1].row+20,0],[f.branches[0].jump+1,0x66],[f.choice.rows[0].root+18,5]]){
        const o=f.rom.readUInt8(p-R);f.b(p,v);assert.ok(test()===null,"expected denial at "+(p-R).toString(16));f.b(p,o);
    }
    f.w(f.cart,f.child+2);assert.equal(test(),null);f.w(f.cart,f.child);
    f.b(f.offset+25,255);assert.deepEqual(test(),out);
}
console.log("starter rival dialogue: 2 relocated compositions, 24 denials");
