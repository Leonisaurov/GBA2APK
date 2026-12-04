"use strict";
const R=0x08000000,X=n=>"0x"+(n>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
const RAM=(a,n)=>Number.isInteger(a)&&(a>=0x02000000&&a<=0x02040000-n||a>=0x03000000&&a<=0x03008000-n);

// Separate receipt for a closed native phase scheduler. Never read either
// per-type vector, graphic input, or subsequent scheduler's table here.
function structure(rom,e,fence=()=>false){
    if(e?.kind!=="rival-trainer-encounter"||!e.native||typeof fence!=="function")return null;
    const fit=(a,n)=>Number.isInteger(a)&&a>=R+0xc0&&a<=R+rom.length-n,
        h=a=>rom.readUInt16LE(a-R),w=a=>rom.readUInt32LE(a-R),
        eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>h(a+2*i)===x),
        bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
            a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1,
        lit=(a,r)=>{
            if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|r<<8))return null;
            const at=((a+4)&~3)+4*(h(a)&255);return fit(at,4)?{at,v:w(at)}:null;
        };
    const wrap=e.native.transition,root=bl(wrap+12);
    if(!eq(wrap+6,[0x0600,0x0e00,0x2100])||!eq(root,[0xb530,0x1c04,0x1c0d,0x0624,0x0e24,0x042d,0x0c2d])||
       !eq(root+16,[0x2101])||!eq(root+22,[0x0600,0x0e00])||
       !eq(root+28,[0x0081,0x1809,0x00c9,0x1889,0x814c,0x1c28])||
       !eq(root+44,[0xbc30,0xbc01,0x4700]))return null;
    const parent=lit(root+14,0),arena=lit(root+26,2),create=bl(root+18),p=parent?.v-1;
    if(!(parent?.v&1)||!RAM(arena?.v,16*40)||(arena.v&3)||lit(create+10,7)?.v!==arena.v||
       !eq(create,[0xb5f0,0x1c02,0x0609,0x0e09,0x2600])||
       !eq(create+12,[0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022,0x71e1,0x1c30])||
       !eq(create+36,[0x1c38,0x3008,0x1828,0x2100,0x2220])||!fit(bl(create+46),2)||
       !eq(create+50,[0x2001,0x7120,0x1c30,0xe008])||!eq(create+64,[0x1c70,0x0600,0x0e06,0x2e0f,0xd9e0])||
       !eq(p,[0xb530,0x0600,0x0e05,0x00a8,0x1940,0x00c0])||
       lit(p+12,1)?.v!==arena.v+8||
       !eq(p+14,[0x1844,0x2100,0x5e60,0x2800,0xd005,0x2801,0xd010,0xe023])||
       !eq(p+48,[0x78a0])||!eq(p+54,[0x8820,0x3001,0x8020,0xe013]))return null;
    const start=bl(p+50),childRoot=bl(start+26),screen=lit(start+20,0),child=lit(childRoot+8,0),c=child?.v-1;
    if(!eq(start,[0xb530,0x1c04,0x0624,0x0e24])||lit(start+18,1)?.v!==e.native.main||
       !(screen?.v&1)||!fit(screen.v-1,2)||!eq(start+22,[0x6048,0x1c20])||
       !eq(childRoot,[0xb510,0x1c04,0x0624,0x0e24])||!eq(childRoot+10,[0x2102])||
       bl(childRoot+12)!==create||!eq(childRoot+16,[0x0600,0x0e00])||lit(childRoot+20,2)?.v!==arena.v||
       !eq(childRoot+22,[0x0081,0x1809,0x00c9,0x1889,0x814c,0xbc10,0xbc01,0x4700])||
       !(child?.v&1)||!eq(c,[0xb530,0x0600,0x0e00])||lit(c+8,2)?.v!==arena.v||
       !eq(c+10,[0x0081,0x1809,0x00c9,0x188c,0x2108,0x5e60,0x0080,0x1940,0x6801,0x1c20])||
       !eq(bl(c+30),[0x4708])||!eq(c+34,[0x0600,0x2800,0xd1f4,0xbc30,0xbc01,0x4700]))return null;
    // RunTasks belongs to the same small native task arena library as
    // CreateTask. Require the only matching scheduler with this arena and
    // the original r1 veneer; do not infer entry from a saved address.
    const calls=[];
    for(let f=create-0x400;f<=create+0x400;f+=2){
        if(!eq(f,[0xb530])||!fit(bl(f+2),2)||
            !eq(f+6,[0x0600,0x0e00,0x2810,0xd00a])||lit(f+14,5)?.v!==arena.v||
            !eq(f+16,[0x0084,0x1824,0x00e4,0x1964,0x6821])||bl(f+26)!==bl(c+30)||
            !eq(f+30,[0x79a0,0x28ff,0xd1f5,0xbc30,0xbc01,0x4700]))continue;
        calls.push((f+30)|1);
    }
    if(calls.length!==1)return null;
    const table=lit(c+6,5),targets=[];

    if(!table||(table.v&3)||!fit(table.v,16)||fence(table.v,16)!==false||
       [[c,46],[table.at,4],[start,36],[childRoot,38],[root,50],[create,82],[p,108]].some(([a,n])=>over(a,n,table.v,16)))return null;
    for(let i=0;i<4;i++){
        const target=w(table.v+4*i);
        if(!(target&1)||!fit(target-1,4)||targets.includes(target)||
           !eq(target-1,[0xb510,0x1c04])||over(target-1,4,table.v,16))return null;
        targets.push(target);
    }
    const [f0,f1,f2,f3]=targets.map(t=>t-1),primary=lit(f0+18,1),secondary=lit(f2+4,1),find=bl(f1+16);
    // Independently prove phase writes and convergence. The literal vector
    // identities are compared but their contents are not touched.
    if(!primary||!secondary||primary.v===secondary.v||!fit(primary.v,4)||!fit(secondary.v,4)||
       lit(f1+4,1)?.v!==primary.v||lit(f3+8,1)?.v!==secondary.v||
       !eq(f0+20,[0x220a,0x5ea0,0x0080,0x1840,0x6800,0x2800,0xd10c,0x2002,0x8120,0x2001,0xe00f])||
       !eq(f0+60,[0x2104])||bl(f0+62)!==create||!eq(f0+66,[0x8920,0x3001,0x8120,0x2000,0xbc10,0xbc02,0x4708])||
       !eq(f1+6,[0x220a,0x5ea0,0x0080,0x1840,0x6800])||!fit(find,2)||
       !eq(f1+20,[0x0600,0x0e00,0x28ff,0xd003,0x2000,0xe005])||
       !eq(f1+36,[0x8920,0x3001,0x8120,0x2001,0xbc10,0xbc02,0x4708])||
       !eq(f2+6,[0x220a,0x5ea0,0x0080,0x1840,0x6800,0x2100])||bl(f2+18)!==create||
       !eq(f2+22,[0x8920,0x3001,0x8120,0x2000,0xbc10,0xbc02,0x4708])||
       !eq(f3+4,[0x2000,0x84e0])||!eq(f3+10,[0x220a,0x5ea0,0x0080,0x1840,0x6800])||bl(f3+20)!==find||
       !eq(f3+24,[0x0600,0x0e00,0x28ff,0xd101,0x2001,0x84e0,0x2000,0xbc10,0xbc02,0x4708]))return null;
    return {kind:"trainer-transition-phase-destinations",table:table.v,arena:arena.v,
        site:c+26,caller:calls[0],parent:parent.v,child:child.v,screen:screen.v,main:e.native.main,targets};
}
function nominate(rom,early){
    const q=structure(rom,early);
    return q?[q.parent,q.child,...q.targets]:[];
}
function prepare(rom,lut,fence=()=>false){
    const rows=lut?.rows,e=rows?.encounter;
    if(lut?.kind!=="trainer-transition-two-column-table"||
        rows?.kind!=="trainer-transition-row-bytes"||lut.values?.length!==8)return null;
    const q=structure(rom,e,fence);
    return q&&{...q,lut};
}
function source(q,owner){
    if(q?.kind!=="trainer-transition-phase-destinations"||typeof owner!=="string"||!owner)return null;
    return [
        "static int nativePhaseDestination(Game g,int p){int[] r=g.R;int row=r[4],sp=r[13],off=row-"+X(q.arena)+";",
        "if((sp&3)!=0||off<0||off>=640||off%40!=0||r[5]!="+X(q.table)+"||r[0]!=p||!("+owner+"))return -1;",
        "if(!g.copyStackWordAvailable(8)||g.copyStackWord(8)!="+X(q.caller)+")return -1;",
        "if(g.rw("+X(q.main+4)+")!="+X(q.screen)+"||g.rw(row)!="+X(q.child)+"||g.rb(row+4)!=1||g.rb(row+7)!=2)return -1;",
        "int phase=g.rh(row+8),type=g.rh(row+10);if(phase>3||p!="+X(q.table)+"+4*phase||!("+
            [...new Set(q.lut.values)].map(t=>"type=="+t).join("||")+"))return -1;",
        "int parents=0,children=0;for(int i=0;i<16;i++){int t="+X(q.arena)+"+40*i;if(g.rb(t+4)!=1)continue;",
        "int callback=g.rw(t);if(callback=="+X(q.child)+"&&++children!=1)return -1;",
        "if(callback=="+X(q.parent)+"&&(g.rb(t+7)!=1||g.rh(t+8)!=1||g.rh(t+10)!=type||++parents!=1))return -1;}",
        "if(parents!=1||children!=1)return -1;switch(phase){",
        ...q.targets.map((t,i)=>"case "+i+":return g.readProvedCartWord(p,"+X(t)+");"),"default:return -1;}}"
    ].join("\n");
}
module.exports={prepare,source,nominate,nominateReceipt:structure};
