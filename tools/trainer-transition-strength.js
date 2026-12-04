"use strict";
const R=0x08000000,X=x=>"0x"+(x>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
// Direction of every branch and all data used by the single-battle aggregate.
// This does not read IV/species, initialize a party, or choose the transition.
function prepare(rom,t,fence=()=>false){
    if(t?.kind!=="trainer-transition-row-bytes"||t.encounter?.kind!=="rival-trainer-encounter"||
       t.rows?.length!==3||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,x)=>fit(p,2*x.length)&&x.every((v,i)=>h(p+2*i)===v),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        branch=(p,op,d)=>fit(p,2)&&(h(p)&0xff00)===op&&p+4+2*((h(p)<<24)>>24)===d;
    const read=t.readers[1].site,call=read+22,a=bl(call);
    if(!eq(read,[0x7e00,0x2501,0x2801,0xd100,0x2502])||!fit(bl(read+10),2)||
       !eq(read+14,[0x0600,0x0e06,0x8820,0x1c29])||!eq(a,[0xb530,0x0400,0x0c00,0x0609,0x0e0c])||
       (h(a+10)&0xff00)!==0x4d00||
       !eq(a+12,[0x0081,0x1809,0x00c9,0x194a,0x1c10,0x3020,0x7800,0x42a0,0xd200,0x1c04,0x2300,0x7810])||
       !eq(a+36,[0x2801,0xd01f,0x2801,0xdc05,0x2800,0xd008,0xe052])||
       !eq(a+56,[0x2802,0xd028,0x2803,0xd039,0xe04a])||
       !eq(a+216,[0x1c18,0xbc30,0xbc02,0x4708]))return null;
    const lit=((a+14)&~3)+4*(h(a+10)&255);
    if(!fit(lit,4)||w(lit)!==t.table)return null;
    const readers=[{site:a+24,reg:0,src:0,plus:0,op:0x7800},{site:a+34,reg:0,src:2,plus:0,op:0x7810}];
    const paths=[[66,8,0x00d0],[104,16,0x0110],[142,8,0x00d0],[180,16,0x0110]].map(([off,stride,shift])=>{
        const p=a+off;
        if(!eq(p,[0x1c28,0x3024,0x1808,0x6801,0x2200,0x42a3])||
           !branch(p+12,0xd200,a+216)||
           !eq(p+14,[shift,0x1840,0x7880,0x1818,0x0600,0x0e03,0x1c50,0x0600,0x0e02,0x42a2])||
           !branch(p+34,0xd300,p+14))return null;
        return {stride,word:{site:p+6,reg:1,src:0,plus:0,op:0x6801},level:{site:p+18,reg:0,src:0,plus:2,op:0x7880}};
    });
    if(paths.some(x=>!x)||!eq(a+102,[0xe037])||!eq(a+140,[0xe024])||!eq(a+178,[0xe011]))return null;
    const blocked=[[a,224],[read-144,188],[lit,4],...t.rows.map(q=>[q.row,40])],rows=[],used=[];
    for(const row of t.rows){
        if(!fit(row.row,40)||row.doubleByte!==0)return null;
        const r=row.row,format=b(r),count=b(r+32),cell=r+36,party=w(cell),path=paths[format];
        if(!path||count<1||count>6||(party&3)||!fit(party,path.stride*count)||
           [[r,1],[r+32,1],[cell,4],[party+2,1]].some(([p,n])=>fence(p,n)!==false)||
           blocked.some(([p,n])=>over(p,n,party,path.stride*count))||used.some(([p,n])=>over(p,n,party,path.stride*count)))return null;
        const level=b(party+2);
        if(level<1||level>100)return null;
        rows.push({...row,format,count,cell,party,path,level});used.push([party,path.stride*count]);
    }
    for(const p of paths)if(rows.some(q=>q.path===p))readers.push(p.word,p.level);
    return {kind:"trainer-transition-strength",transition:t,rows,entry:a|1,link:(call+4)|1,readers};
}
function source(q,owner){
    if(q?.kind!=="trainer-transition-strength"||typeof owner!=="string"||!owner)return null;
    const t=q.transition,[count,format]=q.readers,ctx=t.encounter.quest.ctx;
    return [
        "static int trainerStrength(Game g,int p,int site){int[] r=g.R;int s=r[13];",
        "if((s&3)!=0||!(s>=0x02000000&&s<=0x02040000-44||s>=0x03000000&&s<=0x03008000-44)||"+
        "r[14]!="+X(q.link)+"||r[5]!="+X(t.table)+"||g.rb("+X(t.mode)+")!=9||"+
        "g.rh("+X(t.flags)+")!=3||g.rw("+X(t.battle)+")!=24||!("+owner+"))return -1;",
        ...[[0,t.opponent],[4,1],[8,q.link],[24,t.links[0]],[28,t.links[1]],[32,ctx],[36,t.links[2]],[40,t.links[3]]].map(([o,v])=>
            "if(!g.copyStackWordAvailable("+o+")||g.copyStackWord("+o+")!="+X(v)+")return -1;"),
        "int id=g.rh("+X(t.opponent)+");if(r[4]!=1)return -1;",
        ...q.rows.map(r=>"if(id=="+r.id+"){"+
          "if(site=="+X(count.site)+"&&p=="+X(r.row+32)+"&&p==r[0]&&r[2]=="+X(r.row)+"&&r[1]=="+r.id*40+")return g.readProvedCartByte(p,"+r.count+");"+
          "if(site=="+X(format.site)+"&&p=="+X(r.row)+"&&p==r[2]&&r[0]=="+r.count+"&&r[1]=="+r.id*40+")return g.readProvedCartByte(p,"+r.format+");"+
          "if(site=="+X(r.path.word.site)+"&&p=="+X(r.cell)+"&&p==r[0]&&r[1]=="+r.id*40+"&&r[3]==0)return g.readProvedCartWord(p,"+X(r.party)+");"+
          "if(site=="+X(r.path.level.site)+"&&r[1]=="+X(r.party)+"&&r[2]==0&&r[3]==0&&r[0]=="+X(r.party)+"&&p=="+X(r.party+2)+")return g.readProvedCartByte(p,"+r.level+");}"),
        "return -1;}"
    ].join("\n");
}
module.exports={prepare,source};
