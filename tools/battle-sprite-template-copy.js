"use strict";
const ROM=0x08000000,H=n=>"0x"+(n>>>0).toString(16),over=(p,n,q,m)=>p<q+m&&q<p+n;

function prepare(rom,phase,templates){
    if(phase?.kind!=="trainer-transition-phase-destinations"||!Array.isArray(templates?.plans))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n,
        h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const end=phase.parent-1,cb=lit(end+82,0),entry=cb?.v-1,init=bl(entry+14),
        holder=lit(init+12,4),echo=lit(init+38,0),data=lit(init+64,2);
    if(!(cb?.v&1)||!fit(bl(end+84),2))return null;
    if(!eq(entry,[0xb510])||![2,6,10,14].every(o=>fit(bl(entry+o),2))||
        !eq(entry+20,[0x6820,0x2140,0x4008,0x2800,0xd00e])||
        !eq(init,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x2600])||
        !holder||!echo||holder.v!==echo.v||(holder.v&3)||holder.v<0x02000000||holder.v>0x0203fffc||
        !eq(init+14,[0x6026,0x20c0,0x0040])||!fit(bl(init+20),2)||bl(init+30)!==bl(init+20)||
        !eq(init+24,[0x6020,0x2080,0x0200])||
        !eq(init+34,[0x6821,0x6008])||!eq(init+40,[0x6801,0x00b4,0x1d0a,0x1912,0x0373,0x6808,0x18c0,0x6010,
            0x0073,0x1998,0x00c0,0x1841])||!data||
        !eq(init+66,[0x3114,0x1880,0xc8a4,0xc1a4,0xc8a4,0xc1a4])||
        !eq(init+164,[0x4657,0x0638,0x0e06,0x2e03,0xd9bb])||
        !fit(data.v,96)||[[entry,36],[init,174],[holder.at,4],[echo.at,4],[data.at,4]].some(([a,n])=>over(data.v,96,a,n)))return null;
    const indices=templates.plans.map((rows,i)=>rows.length>=4&&rows.slice(0,4).every((r,j)=>r.source===data.v+24*j)?i:-1)
        .filter(i=>i>=0);
    if(indices.length!==1)return null;
    return {kind:"battle-sprite-template-copy",base:data.v,holder:holder.v,entry:cb.v,caller:(entry+18)|1,
        main:phase.main,plan:indices[0],sites:[init+70,init+74]};
}

function source(q){
    if(q?.kind!=="battle-sprite-template-copy"||!Number.isInteger(q.plan))return null;
    return [
        "static boolean battleSpriteTemplate(Game g,boolean second){int[] r=g.R;int i=r[6],sp=r[13];",
        `if(i<0||i>3||(sp&3)!=0||!g.copyStackWordAvailable(28)||g.copyStackWord(28)!=${H(q.caller)}||g.rw(${H(q.main+4)})!=${H(q.entry)})return false;`,
        `int data=g.rw(${H(q.holder)}),off=second?12:0,p=${H(q.base)}+24*i+off;`,
        "if((data&3)!=0||data<0x02000000||data>0x02040000-384||r[0]!=p||r[1]!=data+20+24*i+off)return false;",
        `int field=second?3:0;r[2]=NativeWindowLayout.template${q.plan}(g,p,field);`,
        `r[5]=NativeWindowLayout.template${q.plan}(g,p+4,field+1);r[7]=NativeWindowLayout.template${q.plan}(g,p+8,field+2);`,
        "r[0]+=12;return true;}"
    ].join("\n");
}
module.exports={prepare,source};
