"use strict";
const scratchName=require("./quest-log-scratch-name"),R=0x08000000,hex=x=>"0x"+x.toString(16);
const intersects=(a,n,b,m)=>a<b+m&&b<a+n;
function prepare(rom,{entry,name}={},isProtected=()=>false){
    if(typeof isProtected!=="function"||name?.kind!=="quest-log-scratch-species-name")return null;
    const verified=scratchName.prepare(rom,entry,isProtected);
    if(!verified||JSON.stringify(verified)!==JSON.stringify(name))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n;
    const h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),b=p=>rom.readUInt8(p-R);
    const eq=(p,v)=>!(p&1)&&fit(p,v.length*2)&&v.every((x,i)=>x===null||h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const [,,dispatch,arm,scratch,create,box]=verified.targets.map(x=>x&~1);
    const party=lit(scratch+98,1);
    if(!party||party.v<0x02000000||party.v>0x02040000-600||(party.v&3)||
        !eq(scratch+90,[0x2005,0x1ac0,0x2164,0x4348,null,0x1840]))return null;
    const nm=verified.returns[0]-1, slice=box+0x124, from=box+0x184;
    const lc=nm+10,lang=lit(lc,2),origin=lit(from,2),info=lit(slice,4),xp=lit(slice+30,1),ability=lit(box+0x294,2);
    if(!lang||!origin||!info||!xp||ability?.v!==info.v||(info.v&3)||(xp.v&3)||
        !eq(nm,[0x1c38,0x2102,0x466a])||!eq(lc+2,[0x1c38,0x2103])||
        !eq(from-10,[0x1c38,0x2124,0xaa04])||!eq(from+2,[0x1c38,0x2125])||
        !eq(from+10,[0x2004,0x9006,0x1c38,0x2126,0x464a])||
        !eq(slice+2,[0x466a,0x89d1,0x00c8,0x1a40,0x0080,0x1900,0x7cc1,0x20ca,0x0040,0x1c0a,0x4342,0x466b,0x7c18,0x0080])||
        !eq(slice+32,[0x1840,0x1812,0x1c38,0x2119])||
        !eq(slice+44,[0x4669,0x89c8,0x00c2,0x1a12,0x0092,0x3412,0x1912,0x1c38,0x2120])||
        !eq(box+0x296,[0x466b,0x89d9,0x00c8,0x1a40,0x0080,0x1880,0x7dc0,0x2800,0xd008,0x9805,
            0x2101,0x4008,0x9006,0x1c38,0x212e,0x464a]))return null;
    const set=bl(lc+6),jump=lit(set+138,1);
    if(!eq(set,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
        !eq(set+128,[0x4650,0x2850,0xd900,0xe2c0,0x0080])||
        !eq(set+140,[0x1840,0x6800,0x4687])||!jump||jump.v!==set+0x98||!fit(jump.v,324)||
        ![nm+6,slice+40,slice+62,from-4,from+6,from+20,box+0x2b6].every(at=>bl(at)===set))return null;
    const leaf=i=>w(jump.v+4*i),ln=leaf(3),x=leaf(25),f=leaf(32),o=leaf(37),
        getter=bl(set+72),mask=lit(o+10,0);
    if(new Set([ln,x,f,o]).size!==4||!eq(ln,[0x7820,0x74b8,0xe1f0])||
        !eq(x,[0x7821,0x7860,0x0200,0x1809,0x78a0,0x0400,0x1809,0x78e0,0x0600,0x1809,0x4640,0x6041])||
        !eq(f,[0x7820,0x4641,0x7248,0xe190])||
        !eq(o,[0x7821,0x200f,0x4001,0x01c9,0x886a])||mask?.v!==0xfffff87f||!eq(o+12,[0x4010,0x4308,0x8068])||
        !eq(set+64,[0x1c06,0x6839,0x1c38,0x2203])||!eq(getter,[0xb570,0x1c05,0x1c08,0x0612,0x0e14,0x2600,0x2118])||
        !fit(bl(getter+14),2)||!eq(getter+18,[0x2817,0xd900,0xe143,0x0080]))return null;
    const finish=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1,tail=finish(x+24);
    if(tail!==finish(f+6)||tail!==finish(o+18)||tail!==finish(ln+4)||
        !eq(tail,[0x4650,0x280a,0xdd06,0x1c38])||!eq(tail+12,[0x83b8,0x1c38])||
        !eq(tail+20,[0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])||
        !fit(bl(tail+8),2)||!fit(bl(tail+16),2)||bl(tail+16)!==bl(set+122)||bl(tail+16)===bl(set+80))return null;
    const id=verified.id,row=info.v+28*id,lv=1;
    if(!fit(row,28)||!fit(xp.v,6*404))return null;
    const growth=b(row+19);
    if(growth>=6)return null;
    const cell=xp.v+404*growth+4*lv;
    const sources=[[lang.v,1],[origin.v,1],[row+18,1],[row+19,1],[row+23,1],[cell,4]];
    const exclusive=[[dispatch,28],[arm,30],[scratch,430],[create,112],[box,728],[set,146],[jump.v,324],
        [ln,6],[x,26],[f,8],[o,20],[tail,34],[getter,34],...([lang,origin,info,xp,ability,jump,mask].map(q=>[q.at,4]))];
    if(sources.some(([p,n],i)=>!fit(p,n)||isProtected(p,n)!==false||
        exclusive.some(([q,m])=>intersects(p,n,q,m))||
        sources.slice(i+1).some(([q,m])=>intersects(p,n,q,m))))return null;
    const language=b(lang.v),game=b(origin.v),friend=b(row+18),ability2=b(row+23),experience=w(cell);
    if(language<1||language>8||game<1||game>15||experience>0x7fffffff)return null;
    const sites=[];
    function rowSite(site,reg,source,value,role,link,offset){
        sites.push({site,reg,source,value,role,link,offset});
    }
    rowSite(ln,0,lang.v,language,"language",(lc+10)|1,0);
    rowSite(slice+14,1,row+19,growth,"growth",null,0);
    for(const [i,n] of [0,2,8,14].entries())rowSite(x+n,i===0?1:0,cell+i,(experience>>>(8*i))&255,"xp",(slice+44)|1,i);
    rowSite(f,0,row+18,friend,"friendship",(slice+66)|1,0);
    rowSite(o,1,origin.v,game,"origin",(from+10)|1,0);
    rowSite(box+0x2a2,0,row+23,ability2,"ability",null,0);
    return {kind:"quest-log-scratch-metadata",entry,name:verified,id,row,cell,party:party.v,sites,links:verified.returns.slice(1),
        getterReturn:(getter+18)|1};
}
function source(q){
    if(q?.kind!=="quest-log-scratch-metadata")return null;
    const H=hex,id=q.id;
    const out=[
        "private static boolean word(Game g,int n,int v){return g.copyStackWordAvailable(n)&&g.copyStackWord(n)==v;}",
        "private static boolean scratch(int h){return (h&3)==0&&h>=0x02000000&&h<=0x02040000-104&&(h+104<="+H(q.party)+"||h>="+H(q.party+600)+");}",
        "static int read(Game g,int site){int[] r=g.R;int sp=r[13];",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-212||sp>=0x03000000&&sp<=0x03008000-212)||!scratch(r[7]))return -1;",
        "switch(site){"
    ];
    function guard(offs){
        return offs.map(([o,v])=>"word(g,"+o+","+H(v)+")").join("&&");
    }
    q.sites.forEach((p,j)=>{
        let predicates,address;
        if(p.role==="growth"||p.role==="ability"){
            predicates=guard([[60,q.links[0]],[112,q.links[1]],[160,q.links[2]],[168,q.links[3]],[176,q.links[4]]]);
            predicates+="&&word(g,36,r[7])&&r[1]=="+id+"&&r[0]=="+H(q.row);
            address="r[0]+"+(p.role==="growth"?19:23);
        }else{
            predicates=guard([[28,p.link],[92,q.links[0]],[144,q.links[1]],[192,q.links[2]],[200,q.links[3]],[208,q.links[4]]]);
            predicates+="&&word(g,68,r[7])&&g.copyStackWordAvailable(44)&&(g.copyStackWord(44)>>>16)=="+id;
            predicates+="&&r[10]=="+({language:3,xp:25,friendship:32,origin:37}[p.role]);
            if(p.role==="language"||p.role==="origin")
                predicates+="&&r[14]=="+H(p.role==="origin"?q.getterReturn:p.link);
            if(p.role==="xp"||p.role==="origin"||p.role==="friendship"){
                const delta="(r["+(p.role==="origin"?5:8)+"]-r[7])";
                predicates+="&&"+delta+">=32&&"+delta+"<=68&&("+delta+"-32)%12==0";
            }
            address=p.role==="xp"?"r[4]+"+p.offset:"r[4]";
        }
        out.push("case "+j+":if("+predicates+"&&("+address+")=="+H(p.source)+")return g.readProvedCartByte("+address+","+p.value+");break;");
    });
    out.push("default:break;}return -1;}");
    return out.join("\n");
}
module.exports={prepare,source};
