"use strict";
const R=0x08000000,H=n=>"0x"+(n>>>0).toString(16);

// Type-dispatch data used to find or create an effect task, not the
// effect's internal states or graphic assets. Each selected code pointer
// is separately typed; new values can be supplied only by the typed LUT.
function prepare(rom,phase,fence=()=>false){
    if(phase?.kind!=="trainer-transition-phase-destinations"||phase.targets?.length!==4||
        phase.lut?.values?.length!==8||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,x)=>!(p&1)&&fit(p,2*x.length)&&x.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const cell=((p+4)&~3)+4*(h(p)&255);
        return fit(cell,4)?w(cell):null;
    };
    const f2=phase.targets[2]-1,f3=phase.targets[3]-1,table=lit(f2+4,1),again=lit(f3+8,1);
    if(!Number.isInteger(table)||(table&3)||table!==again||table+18*4!==phase.table||!fit(table,72)||
        !eq(f2,[0xb510,0x1c04])||!eq(f2+6,[0x220a,0x5ea0,0x0080,0x1840,0x6800,0x2100])||
        !eq(f2+22,[0x8920,0x3001,0x8120,0x2000,0xbc10,0xbc02,0x4708])||
        !eq(f3,[0xb510,0x1c04,0x2000,0x84e0])||!eq(f3+10,[0x220a,0x5ea0,0x0080,0x1840,0x6800])||
        !eq(f3+24,[0x0600,0x0e00,0x28ff,0xd101,0x2001,0x84e0,0x2000,0xbc10,0xbc02,0x4708]))return null;
    const rows=[];
    for(const type of new Set(phase.lut.values)){
        if(!Number.isInteger(type)||type<0||type>=18)return null;
        const cell=table+4*type;
        if(fence(cell,4)!==false)return null;
        const tag=w(cell),entry=tag-1;
        // The effect can use a distinct native function for each type.
        // Require the original Thumb frame and native task-index input.
        if(!(tag&1)||!fit(entry,6)||!eq(entry,[0xb530,0x0600,0x0e00]))continue;
        rows.push({type,cell,tag});
    }
    return rows.length?{kind:"trainer-transition-effect-destinations",phase,table,rows,
        sites:[f2+14,f3+18],link:(phase.site+9)|1}:null;
}

function source(q,owner){
    if(q?.kind!=="trainer-transition-effect-destinations"||typeof owner!=="string"||!owner)return null;
    const phase=q.phase;
    return [
        "static int nativeTransitionEffect(Game g,int entry,int site){int[] r=g.R;int row=r[4],sp=r[13],off=row-"+H(phase.arena)+";",
        `if((sp&3)!=0||off<0||off>=640||off%40!=0||r[0]!=entry||r[1]!=${H(q.table)}||r[5]!=${H(phase.table)}||!(${owner}))return -1;`,
        `if(!g.copyStackWordAvailable(0)||g.copyStackWord(0)!=row||!g.copyStackWordAvailable(4)||g.copyStackWord(4)!=${H(q.link)}||`,
        `!g.copyStackWordAvailable(16)||g.copyStackWord(16)!=${H(phase.caller)}||g.rw(${H(phase.main+4)})!=${H(phase.screen)})return -1;`,
        `if(g.rb(row+4)!=1||g.rb(row+7)!=2||g.rw(row)!=${H(phase.child)})return -1;`,
        `int type=g.rh(row+10),state=g.rh(row+8),n=0;if(!(site==${H(q.sites[0])}&&state==2||site==${H(q.sites[1])}&&state==3))return -1;`,
        `for(int i=0;i<16;i++){int a=${H(phase.arena)}+40*i;if(g.rb(a+4)==1&&g.rw(a)==${H(phase.parent)}){`,
        "if(g.rb(a+7)!=1||g.rh(a+8)!=1||g.rh(a+10)!=type||++n!=1)return -1;}}if(n!=1)return -1;",
        ...q.rows.map(x=>`if(type==${x.type}&&entry==${H(x.cell)})return g.readProvedCartWord(entry,${H(x.tag)});`),
        "return -1;}"
    ].join("\n");
}
module.exports={prepare,source};
