"use strict";
const R=0x08000000,H=v=>"0x"+(v>>>0).toString(16);

function prepare(rom,q){
    if(q?.kind!=="trainer-transition-row-bytes"||q.encounter?.kind!=="rival-trainer-encounter"||
        q.rows.length!==3)return null;
    const fits=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fits(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fits(at,4)?w(at):null;
    };
    const wrap=q.encounter.native.transition,ctor=bl(wrap+12),mix=bl(ctor+40),pick=bl(mix+26);
    const task=lit(ctor+14,0),arena=lit(ctor+26,2),flags=lit(pick+2,0),trainerTable=lit(pick+52,2),id=lit(pick+54,0);
    if(!eq(wrap+6,[0x0600,0x0e00,0x2100])||
        !eq(ctor,[0xb530,0x1c04,0x1c0d,0x0624,0x0e24,0x042d,0x0c2d])||!eq(ctor+16,[0x2101])||
        !fits(bl(ctor+18),2)||!eq(ctor+22,[0x0600,0x0e00])||
        !eq(ctor+28,[0x0081,0x1809,0x00c9,0x1889,0x814c,0x1c28])||
        !eq(ctor+44,[0xbc30,0xbc01,0x4700])||
        !(task&1)||!eq(task-1,[0xb530])||!Number.isInteger(arena)||(arena&3)||
        arena<0x03000000||arena>0x03008000-640||
        !eq(mix,[0xb510,0x0400,0x0c04])||!fits(bl(mix+10),2)||
        !eq(mix+14,[0x2c00,0xd003,0x1c20])||!eq(mix+24,[0xe005])||
        !eq(mix+30,[0x0400,0x0c00])||!fits(bl(mix+34),2)||!eq(mix+38,[0xbc10,0xbc01,0x4700])||
        !eq(pick,[0xb500])||flags!==q.battle||trainerTable!==q.table||id!==q.opponent||
        !eq(pick+4,[0x6801,0x2080,0x0140,0x4008,0x2800,0xd143,0x2080,0x01c0,0x4008,0x2800,0xd103,0x2002,0x4008,0x2800,0xd004])||
        !eq(pick+44,[0x2008,0x4001,0x2900,0xd031])||
        !eq(pick+56,[0x8801,0x0088,0x1840,0x00c0,0x1880,0x7840,0x3853,0x2807,0xd821]))return null;
    return {kind:"native-trainer-battle-music",rows:q.rows,arena,task,flags,id,trainerTable,ctx:q.encounter.quest.ctx,
        links:[[0,(mix+30)|1],[8,(ctor+44)|1],[12,flags],[20,(wrap+16)|1],
          [24,q.links[1]],[28,q.encounter.quest.ctx],[32,q.links[2]],[36,q.links[3]]],
        site:pick+66};
}
function source(q,owner){
    if(q?.kind!=="native-trainer-battle-music"||typeof owner!=="string"||!owner.trim())return null;
    return [
        "static int battleMusicClass(Game g){int[] r=g.R;int sp=r[13];",
        `if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-40||sp>=0x03000000&&sp<=0x03008000-40)||r[14]!=${H(q.links[0][1])})return -1;`,
        ...q.links.map(([o,v])=>`if(!g.copyStackWordAvailable(${o})||g.copyStackWord(${o})!=${H(v)})return -1;`),
        `if(!g.copyStackWordAvailable(4)||g.rw(${H(q.flags)})!=24||r[2]!=${H(q.trainerTable)}||g.rh(${H(q.id)})!=r[1]||!(${owner}))return -1;`,
        "int type=g.copyStackWord(4),found=0;if(type<0||type>17)return -1;",
        `for(int i=0;i<16;i++){int p=${H(q.arena)}+40*i;`,
        `if(g.rb(p+4)==1&&g.rw(p)==${H(q.task)}&&g.rb(p+7)==1){if(g.rh(p+8)!=0||g.rh(p+10)!=type||++found>1)return -1;}}`,
        "if(found!=1)return -1;",
        ...q.rows.map(row=>`if(r[1]==${row.id}&&r[0]==${H(row.row)})return g.readProvedCartByte(r[0]+1,${row.classByte});`),
        "return -1;}"
    ].join("\n");
}
module.exports={prepare,source};
