"use strict";
const proof=require("./quest-log-scratch-name"),R=0x08000000,H=n=>"0x"+n.toString(16);
const over=(a,n,b,m)=>a<b+m&&b<a+n;
// Exact phase-one authored Quest Log script reader, not generic MOM/BX
// dispatch, not ownership of scene script bytes or any opcode effects.
function prepare(rom,{entry,name}={},isProtected=()=>false){
    if(name?.kind!=="quest-log-scratch-species-name"||typeof isProtected!=="function")return null;
    const known=proof.prepare(rom,entry,isProtected);
    if(!known||JSON.stringify(known)!==JSON.stringify(name))return null;
    return inspect(rom,known,isProtected);
}
function inspect(rom,known,isProtected){
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n;
    const h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const bn=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const ram=(p,n)=>p>=0x02000000&&p<=0x02040000-n&&!(p&3);
    const [entry,loop,dispatch,first]=known.targets.map(a=>a&~1),jump=lit(dispatch+14,1);
    if(!jump||!fit(jump.v,44)||(jump.v&3)||w(jump.v)!==first)return null;
    const arm=w(jump.v+4),wrapper=bl(arm),reader=bl(wrapper+10);
    if(arm!==first+68||!eq(arm+4,[0xe035])||
        !eq(wrapper,[0xb530,null,0x7828,null,0x1c21])||
        !eq(wrapper+18,[0x2280,0x0052,0x2001,0x1c21])||
        ![wrapper+14,wrapper+26,wrapper+32].every(p=>fit(bl(p),2))||
        !eq(wrapper+36,[0xbc30,0xbc01,0x4700]))return null;
    const scene=lit(wrapper+2,5),buffer=lit(wrapper+6,4),counter=lit(reader+32,2),save=lit(reader+52,1),
        offset=lit(reader+64,1),mask=lit(reader+72,1),table=lit(reader+84,1);
    if(!scene||!buffer||!counter||!save||!offset||!mask||!table||
        !ram(scene.v,1)||!ram(buffer.v,256)||!ram(counter.v,128)||
        save.v<0x03000000||save.v>0x03007ffc||(save.v&3)||
        offset.v!==0x1868||mask.v!==0xfff||table.v!==reader+112||
        !fit(table.v,42*4)||(table.v&3)||isProtected(table.v,42*4)!==false||
        !eq(reader,[0xb5f0,0x464f,0x4646,0xb4c0,0x4688,0x0600,0x0e04,0x2600,0x46b1,
          0x2280,0x0052,0x4640,0x2100])||!fit(bl(reader+26),2)||
        !eq(reader+30,[0x2700,null,0x2100,0x00b8,0x1880,0x6001,0x1c78,0x0400,0x0c07,0x2f1f,0xd9f7])||
        !eq(reader+54,[0x20cd,0x00c0,0x4360,0x6809,0x1840,null,0x1844,0x2700,0x8820,null,
          0x4001,0x2929,0xd900,0xe07e,0x0088,null,0x1840,0x6800,0x4687]))return null;
    const end=table.v+168,junction=end+94,epilogue=end+110;
    const boundaries=[end,end+12,end+24,end+36,end+56];
    const natives=[];
    for(let i=0;i<4;i++){
        const p=boundaries[i],called=bl(p+6);
        if(!eq(p,[0x00f1,0x4441,0x1c20])||!fit(called,2)||over(called,2,reader,epilogue+12-reader))return null;
        natives.push(called);
        if(i<3&&bn(p+10)!==end+46)return null;
    }
    if(new Set(natives).size!==4||!eq(end+46,[0x1c04,0x1c70,0x0400,0x0c06])||bn(end+54)!==junction||
        lit(end+60,5)?.v!==counter.v||
        !eq(end+56,[0x4648,0x0081,null,0x1949,0x1c20])||!fit(bl(end+66),2)||
        !eq(end+70,[0x1c04,0x4649,0x2900,0xd102,0x6828])||!fit(bl(end+80),2)||
        !eq(end+84,[0x4648,0x3001,0x0400,0x0c00,0x4681,0x2c00,0xd005,0x1c78,0x0400,0x0c07,0x2f1f,0xd800])||
        bn(end+108)!==reader+70||bn(reader+80)!==end+56||
        !eq(epilogue,[0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]))return null;
    const rows=Array.from({length:42},(_,i)=>w(table.v+4*i));
    if(rows.some(x=>!boundaries.includes(x))||new Set(rows).size!==boundaries.length)return null;
    const spans=[[entry,28],[loop,20],[dispatch,28],[jump.v,44],[first,30],[arm,6],[wrapper,42],
        [reader,88],...[scene,buffer,counter,save,offset,mask,table].map(x=>[x.at,4])];
    if(spans.some(([p,n])=>over(table.v,168,p,n))||
        [[scene.v,1],[buffer.v,256],[counter.v,128]].some(([a,n],i,all)=>
            all.slice(i+1).some(([b,m])=>over(a,n,b,m))))return null;
    return {kind:"quest-log-scene-event-table",receipt:known,reader,wrapper,arm,
        site:reader+88,destinationReg:0,table:table.v,rows,boundaries,
        targets:boundaries.map(a=>a|1),stage:known.stage,scene:scene.v,buffer:buffer.v,save:save.v,
        stride:0x668,offset:offset.v,eventMask:mask.v,eventCap:41,
        stack:[[12,scene.v],[24,(wrapper+14)|1],[28,known.stage],[36,(arm+4)|1],
            [44,known.returns[4]],[52,known.returns[5]]]};
}
function source(q){
    if(q?.kind!=="quest-log-scene-event-table")return null;
    return [
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}",
        "private static int ram(Game g,int sp,int a){return g.copyStackWordAvailable(a-sp)?g.copyStackWord(a-sp):-1;}",
        "private static final int[] CELL={"+q.rows.map(H).join(",")+"};",
        "static int target(Game g){int[] r=g.R;int sp=r[13];",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-56||sp>=0x03000000&&sp<=0x03008000-56)||"+
            "r[1]!="+H(q.table)+"||r[8]!="+H(q.buffer)+"||r[7]<0||r[7]>31)return -1;",
        "if(!("+q.stack.map(([o,v])=>"word(g,"+o+","+H(v)+")").join("&&")+"))return -1;",
        "int raw=ram(g,sp,"+H(q.scene)+"),s=ram(g,sp,"+H(q.stage)+"),b=ram(g,sp,"+H(q.save)+");",
        "if(raw==-1||(s&255)!=1||b<0x02000000||b>0x02040000-0x3d68||(b&3)!=0)return -1;",
        "int scene=raw&255;if(scene>3)return -1;",
        "int head=b+0x1300+"+H(q.stride)+"*scene,start=b+"+H(q.offset)+"+"+H(q.stride)+"*scene,p=r[4];",
        "int kind=ram(g,sp,head)&255;if(kind!=1&&kind!=2)return -1;",
        "if(p<start||p>=start+256||(p&1)!=0)return -1;",
        "int token=ram(g,sp,p&~3);if(token==-1)return -1;",
        "int i=(token>>>((p&2)*8))&"+H(q.eventMask)+";if(i>"+q.eventCap+"||r[0]!="+H(q.table)+"+4*i)return -1;",
        "return g.readProvedCartWord(r[0],CELL[i]);}",
    ].join("\n");
}
module.exports={prepare,source};
