"use strict";
const R=0x08000000,H=n=>"0x"+(n>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;

// Exact original window/DMA effect schema: five code phases, seven
// coordinate rows and six reachable delays. Data never comes from
// outside this independently bounded layout.
function prepare(rom,effect,fence=()=>false){
    if(effect?.kind!=="trainer-transition-effect-destinations"||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const phase=effect.phase;
    const out=[];
    for(const row of effect.rows){
        const a=row.tag-1,table=lit(a+6,5),arena=lit(a+8,2);
        if(!table||(table.v&3)||arena?.v!==phase.arena||!fit(table.v,20)||fence(table.v,20)!==false||
            !eq(a,[0xb530,0x0600,0x0e00])||
            !eq(a+10,[0x0081,0x1809,0x00c9,0x188c,0x2108,0x5e60,0x0080,0x1940,0x6801,0x1c20])||
            !eq(bl(a+30),[0x4708])||!eq(a+34,[0x0600,0x2800,0xd1f4,0xbc30,0xbc01,0x4700]))continue;
        const states=Array.from({length:5},(_,i)=>w(table.v+4*i));
        if(new Set(states).size!==5||states.some(x=>!(x&1)||!fit(x-1,4)))continue;
        const [,g,,d,wake]=states.map(x=>x-1),geo=lit(g+16,6),delay=lit(d+82,1);
        if(!geo||!delay||geo.v!==table.v+20||delay.v!==geo.v+70||!fit(geo.v,70)||!fit(delay.v,12)||
            fence(geo.v,70)!==false||fence(delay.v,12)!==false||
            [[a,46],[g,100],[d,104],[wake,28],[table.at,4],[geo.at,4],[delay.at,4]].some(([p,n])=>over(p,n,table.v,102)))continue;
        if(!eq(g,[0xb570,0x4646,0xb440,0xb083,0x4680])||
            !eq(g+18,[0x4642,0x230a,0x5ed1,0x008c,0x1864,0x0064,0x19a1,0x2500,0x5f49,
                0x1cb2,0x18a2,0x2300,0x5ed2,0x1d33,0x18e3,0x2500,0x5f5b,0x1db5,0x1964,0x2500,0x5f64])||
            !eq(g+72,[0x4640,0x220a,0x5e81,0x0088,0x1840,0x0040,0x3608,0x1980,0x8800,0x4643,0x8198,0x8918,0x3001])||
            !eq(d,[0xb500,0x1c02,0x8950,0x3001,0x8150,0x0400,0x1400,0x2806,0xdd1c])||
            !eq(d+76,[0x8910,0x3001,0x8110])||
            !eq(d+84,[0x230a,0x5ed0,0x3801,0x0040,0x1840,0x8800,0x81d0,0x2001,0xbc02,0x4708])||
            !eq(wake,[0xb500,0x1c01,0x89c8,0x3801,0x81c8,0x0400,0x2800,0xd001,0x2000,0xe001,0x2001,0x8108,0xbc02,0x4708]))continue;
        const rows=Array.from({length:7},(_,i)=>Array.from({length:5},(_,j)=>{
            const v=h(geo.v+10*i+2*j);return j===4?v:(v<<16)>>16;
        }));
        if(rows.some(a=>a.some((v,i)=>v<0||v>[240,160,240,160,1][i])))continue;
        const delays=Array.from({length:6},(_,i)=>h(delay.v+2*i));
        if(delays.some(x=>x<1||x>120))continue;
        out.push({kind:"native-window-transition",effect,task:row.tag,type:row.type,table:table.v,states,
            site:a+26,link:(a+34)|1,geometry:geo.v,delay:delay.v,rows,delays,
            geometrySites:[[34,0x5f49,1,1,5],[42,0x5ed2,2,2,3],[50,0x5f5b,3,3,5],
                [58,0x5f64,4,4,5],[88,0x8800,0,0,-1]].map(([off,op,rd,rn,rm],i)=>
                    ({site:g+off,op,rd,rn,rm,field:i})),
            delaySite:d+94});
    }
    return out.length===1?out[0]:null;
}
function source(q,owner){
    if(q?.kind!=="native-window-transition"||typeof owner!=="string"||!owner)return null;
    const p=q.effect.phase;
    return [
        "static final int WINDOW_MISS=Integer.MIN_VALUE;",
        `private static final int[] WINDOW_PHASES={${q.states.join(",")}};`,
        `private static final int[] WINDOW_COORDS={${q.rows.flat().join(",")}};`,
        `private static final int[] WINDOW_DELAYS={${q.delays.join(",")}};`,
        "private static boolean windowTask(Game g,int row){",
        `int off=row-${H(p.arena)};if(off<0||off>=640||off%40!=0||!(${owner})||`,
        `g.rw(${H(p.main+4)})!=${H(p.screen)}||g.rw(row)!=${H(q.task)}||g.rb(row+4)!=1||g.rb(row+7)!=0)return false;`,
        `int outer=0,pending=0,active=0;for(int i=0;i<16;i++){int t=${H(p.arena)}+40*i;if(g.rb(t+4)!=1)continue;int cb=g.rw(t);`,
        `if(cb==${H(p.parent)}){if(g.rb(t+7)!=1||g.rh(t+8)!=1||g.rh(t+10)!=${q.type}||++outer!=1)return false;}`,
        `if(cb==${H(p.child)}){if(g.rb(t+7)!=2||g.rh(t+8)!=3||g.rh(t+10)!=${q.type}||++pending!=1)return false;}`,
        `if(cb==${H(q.task)}&&++active!=1)return false;}return outer==1&&pending==1&&active==1;}`,
        "static int windowPhase(Game g){int[] r=g.R;int row=r[4];",
        `if((r[13]&3)!=0||r[5]!=${H(q.table)}||!g.copyStackWordAvailable(8)||g.copyStackWord(8)!=${H(p.caller)}||!windowTask(g,row))return WINDOW_MISS;`,
        `int state=g.rh(row+8);return state>=0&&state<5&&r[0]==${H(q.table)}+4*state?g.readProvedCartWord(r[0],WINDOW_PHASES[state]):WINDOW_MISS;}`,
        "static int windowGeometry(Game g,int site,int address){int[] r=g.R;int row=r[8];",
        `if((r[13]&3)!=0||!g.copyStackWordAvailable(28)||g.copyStackWord(28)!=${H(q.link)}||`,
        `!g.copyStackWordAvailable(40)||g.copyStackWord(40)!=${H(p.caller)}||!windowTask(g,row)||g.rh(row+8)!=1)return WINDOW_MISS;`,
        "int i=g.rh(row+10),field;boolean signed;if(i<0||i>=7)return WINDOW_MISS;switch(site){",
        ...q.geometrySites.map(x=>`case ${H(x.site)}:field=${x.field};signed=${x.field<4};break;`),
        `default:return WINDOW_MISS;}if(address!=${H(q.geometry)}+10*i+2*field)return WINDOW_MISS;`,
        "int raw=g.readProvedCartHalf(address,WINDOW_COORDS[5*i+field]);return signed?(short)raw:raw;}",
        "static int windowDelay(Game g){int[] r=g.R;int row=r[2];",
        `if((r[13]&3)!=0||!g.copyStackWordAvailable(0)||g.copyStackWord(0)!=${H(q.link)}||`,
        `!g.copyStackWordAvailable(12)||g.copyStackWord(12)!=${H(p.caller)}||!windowTask(g,row)||g.rh(row+8)!=4)return WINDOW_MISS;`,
        `int i=g.rh(row+10)-1;return i>=0&&i<6&&r[0]==${H(q.delay)}+2*i?g.readProvedCartHalf(r[0],WINDOW_DELAYS[i]):WINDOW_MISS;}`
    ].join("\n");
}
module.exports={prepare,source};
