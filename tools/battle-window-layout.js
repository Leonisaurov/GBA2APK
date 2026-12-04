"use strict";
const R=0x08000000,H=n=>"0x"+(n>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
// Mode-0 text BG sizes, indexed by the native BgTemplate size field.
const screens=[[32,32],[64,32],[32,64],[64,64]];
function prepare(rom,scan,windowLayout,fence=()=>false){
    if(scan?.kind!=="native-battle-scanline-descriptor"||!Array.isArray(windowLayout?.plans)||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),b=p=>rom.readUInt8(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const entry=scan.entry-1,boot=bl(entry+60),outer=bl(boot+200),relay=bl(outer+8),init=bl(relay+20),
        terrain=lit(relay+8,1),template=lit(relay+18,0),plan=windowLayout.plans.findIndex(p=>p.start+R===init);
    if(plan<0||!eq(boot+198,[0x7008])||!eq(outer,[0xb500,0x20c5])||
        !eq(outer+12,[0x2050,0x2100])||!eq(relay,[0xb500,0x2000])||
        !fit(bl(relay+4),2)||!eq(relay+10,[0x2000,0x2204])||!fit(bl(relay+14),2)||
        !eq(relay+28,[0xbc01,0x4700])||
        !terrain||!template||(terrain.v&3)||(template.v&3)||!fit(terrain.v,16)||
        terrain.v+16!==template.v)return null;
    const bg=new Map();
    for(let i=0;i<4;i++){
        const desc=w(terrain.v+4*i),idx=desc&3,size=desc>>>9&3;
        if(bg.has(idx))return null;
        bg.set(idx,screens[size]);
    }
    const rows=[];
    for(let i=0;i<33;i++){
        const ptr=template.v+8*i;
        if(!fit(ptr,8)||fence(ptr,8)!==false||
            [[boot,220],[outer,44],[relay,32],[init,0x1a0],[terrain.at,4],[template.at,4]].some(([p,n])=>over(p,n,ptr,8)))return null;
        const kind=b(ptr),x=b(ptr+1),y=b(ptr+2),width=b(ptr+3),height=b(ptr+4),pal=b(ptr+5),tile=h(ptr+6);
        if(kind===255){
            if(w(ptr)!==255||w(ptr+4)!==0||!rows.length)return null;
            rows.push([255,0]);break;
        }
        const dims=bg.get(kind);
        if(!dims||x>=dims[0]||y>=dims[1]||x+width>dims[0]||y+height>dims[1]||
            ((width===0)!==(height===0))||pal>15||tile+width*height>1024)return null;
        rows.push([w(ptr),w(ptr+4)]);
    }
    if(rows.length<2||rows.at(-1)[0]!==255)return null;
    const reads=[[0x5c,7,5,0,1],[0x72,1,6,3,1],[0x74,0,6,4,1],[0x10a,1,6,3,1],[0x10c,0,6,4,1],
        [0x15a,0,6,0,4],[0x15c,1,6,4,4],[0x170,0,6,3,1],[0x172,1,6,4,1],[0x18e,7,6,0,1]];
    return {kind:"native-battle-window-layout",plan,rows,base:template.v,main:scan.main,entry:scan.entry,
        links:[[36,(relay+24)|1],[40,(outer+12)|1],[44,(boot+204)|1],[60,scan.link]],
        sites:reads.map(([off,rd,rn,field,width])=>({site:init+off,rd,rn,field,width}))};
}
function source(q){
    if(q?.kind!=="native-battle-window-layout"||!q.rows?.length)return null;
    return [
        `private static final int[] BATTLE_WINDOW_ROWS={${q.rows.flat().map(H).join(",")}};`,
        "static long battleWindowField(Game g,int ptr,int off,int width,boolean initial){int[] r=g.R;",
        `if((r[13]&3)!=0||(initial?(r[5]!=${H(q.base)}||ptr!=r[5]):ptr!=r[6])||g.rw(${H(q.main+4)})!=${H(q.entry)})return -1L;`,
        ...q.links.map(([o,v])=>`if(!g.copyStackWordAvailable(${o})||g.copyStackWord(${o})!=${H(v)})return -1L;`),
        `int delta=ptr-${H(q.base)},index=r[8];if(delta<0||(delta&7)!=0||index<0||index>=${q.rows.length}||delta!=8*index)return -1L;`,
        `if(index==${q.rows.length-1}&&(off!=0||width!=1))return -1L;`,
        "if(width==4&&(off==0||off==4))return ((long)g.readProvedCartWord(ptr+off,BATTLE_WINDOW_ROWS[2*index+off/4]))&0xffffffffL;",
        "if(width==1&&(off==0||off==3||off==4))return g.readProvedCartByte(ptr+off,(BATTLE_WINDOW_ROWS[2*index+off/4]>>>((off&3)*8))&255);",
        "return -1L;}"
    ].join("\n");
}
module.exports={prepare,source};
