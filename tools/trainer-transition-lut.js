"use strict";
const R=0x08000000,H=v=>"0x"+(v>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;

// Both columns are selected by the original comparison. Keep the arithmetic
// and any terrain/party reads native; authorize only this final eight-byte
// lookup, not its neighboring transition families or callback assets.
function prove(rom,reader,trainerRows,fence){
    const p=reader+144;
    const fit=(a,n)=>Number.isInteger(a)&&a>=R+0xc0&&a<=R+rom.length-n,
        h=a=>rom.readUInt16LE(a-R),w=a=>rom.readUInt32LE(a-R);
    const eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=a=>{
        if(!fit(a,2)||(h(a)&0xff00)!==0x4800)return null;
        const at=((a+4)&~3)+4*(h(a)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!eq(p,[0x7e00,0x2501,0x2801,0xd100,0x2502])||
        !eq(p+14,[0x0600,0x0e06,0x8820,0x1c29])||
        !eq(p+26,[0x1c04,0x0624,0x0e24,0x1c28])||
        !eq(p+38,[0x0600,0x0e00,0x4284,0xd306])||
        !eq(p+48,[0x0071,0x3001,0xe004])||
        !eq(p+62,[0x0071,0x1809,0x7808,0xbc70,0xbc02,0x4708])||
        ![p+10,p+22,p+34].every(a=>fit(bl(a),2)))return null;
    const a=lit(p+46),b=lit(p+60);
    if(!a||!b||a.at===b.at||a.v!==b.v||(a.v&3)||!fit(a.v,8)||fence(a.v,8)!==false||
        [[reader,144+80],[a.at,4],[b.at,4],...trainerRows.map(x=>[x.row,40])].some(([x,n])=>over(x,n,a.v,8)))return null;
    const values=Array.from({length:8},(_,i)=>rom.readUInt8(a.v+i-R));
    if(values.some(x=>x>18))return null;
    return {table:a.v,values,site:p+66};
}
function prepare(rom,rows,fence=()=>false){
    if(rows?.kind!=="trainer-transition-row-bytes"||!Number.isInteger(rows.reader)||
        rows.rows?.length!==3||rows.rows.some(x=>!Number.isInteger(x.row))||typeof fence!=="function")return null;
    const q=prove(rom,rows.reader,rows.rows,fence);
    return q&&{kind:"trainer-transition-two-column-table",rows,...q};
}

// Early code ranking only. No early receipt can issue a runtime read.
function codeSelectors(rom,encounter){
    const w=encounter?.native?.transition,R0=w-R;
    if(encounter?.kind!=="rival-trainer-encounter"||!Number.isInteger(w)||R0<0xc0||R0+12>rom.length)return [];
    const h=p=>rom.readUInt16LE(R0+p);
    if(h(0)!==0xb500||(h(2)&0xf800)!==0xf000||(h(4)&0xf800)!==0xf800||
        h(6)!==0x0600||h(8)!==0x0e00||h(10)!==0x2100)return [];
    const reader=w+6+((h(2)<<21)>>9)+2*(h(4)&2047);
    return prove(rom,reader,[],()=>false)?.values??[];
}

function source(q,owner){
    if(q?.kind!=="trainer-transition-two-column-table"||typeof owner!=="string"||!owner.trim())return null;
    const r=q.rows,ctx=r.encounter?.quest?.ctx;
    if(!Number.isInteger(ctx))return null;
    return [
        `private static final int[] TRANSITION_TYPES={${q.values.join(",")}};`,
        "static int trainerTransitionType(Game g){int[] r=g.R;int sp=r[13];",
        `if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-32||sp>=0x03000000&&sp<=0x03008000-32))return -1;`,
        // Independent nested calls can clobber LR; saved caller links are stable.
        ...[[12,r.links[0]],[16,r.links[1]],[20,ctx],[24,r.links[2]],[28,r.links[3]]].map(([o,v])=>
            `if(!g.copyStackWordAvailable(${o})||g.copyStackWord(${o})!=${H(v)})return -1;`),
        `if(g.rb(${H(r.mode)})!=9||g.rh(${H(r.flags)})!=3||g.rw(${H(r.battle)})!=24||!(${owner}))return -1;`,
        `int trainer=g.rh(${H(r.opponent)});if(${r.rows.map(x=>`trainer!=${x.id}`).join("&&")})return -1;`,
        `int env=r[6],col=r[0]-${H(q.table)};if(env<0||env>3||col<0||col>1)return -1;`,
        `int i=2*env+col;return r[1]==${H(q.table)}+i?g.readProvedCartByte(r[1],TRANSITION_TYPES[i]):-1;}`
    ].join("\n");
}
module.exports={codeSelectors,prepare,source};
