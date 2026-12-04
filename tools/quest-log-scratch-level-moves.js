"use strict";
const metadata=require("./quest-log-scratch-metadata");
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);

// Exact initial *empty* move-slot constructor. Does not admit move learning
// or replacement or any broader battle resource table.
function initialMoves(rom,{id,box},isProtected){
    const level=1;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!eq(box,[0xb5f0])||!eq(box+698,[0x1c38])||
        !eq(box+704,[0xb008,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]))return null;
    const a=bl(box+700),getter=bl(a+18),levelGet=bl(a+30),ptr=lit(a+40,0),stop=lit(a+50,2),ptr2=lit(a+62,0),
        mask=lit(a+88,1),put=bl(a+102),repl=bl(a+122);
    if(!eq(a,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x210b,0x2200])||
        !eq(a+22,[0x1c04,0x0424,0x0c24,0x4640])||!eq(a+34,[0x0600,0x0e00,0x4682])||
        !eq(a+42,[0x00a6,0x1830,0x6800,0x8801])||
        !eq(a+52,[0x0c10,0x4281,0xd028,0x4691,0x2300])||
        !eq(a+64,[0x1837,0x6838,0x1818,0x8802,0x21fe,0x0209,0x1c08,0x4010,0x4654,0x0261,0x4288,0xdc19])||
        !eq(a+90,[0x1c08,0x1c04,0x4014,0x4640,0x1c21,0x9300])||
        !eq(a+106,[0x0400,0x4649,0x0c0d,0x9b00,0x4548,0xd104,0x4640,0x1c21])||
        !eq(a+126,[0x9b00,0x3302,0x6838,0x1818,0x8800,0x42a8,0xd1d8,0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])||
        !ptr||ptr2?.v!==ptr.v||(ptr.v&3)||stop?.v!==0xffff0000||mask?.v!==0x1ff||
        ![getter,levelGet,put,repl].every(x=>fit(x,2)))return null;
    const pp=lit(put+58,0),setter=bl(put+42),jump=lit(setter+138,1);
    if(!eq(put,[0xb5f0,0xb081,0x1c07,0x4668,0x8001,0x2500,0x466e,0x1c2c,0x340d,0x1c38,0x1c21,0x2200])||
        bl(put+24)!==getter||
        !eq(put+28,[0x0400,0x0c00,0x2800,0xd113,0x1c38,0x1c21,0x466a])||
        !eq(put+46,[0x1c29,0x3111,0x8830,0x0042,0x1812,0x0092])||
        !eq(put+60,[0x1812,0x1c38])||bl(put+64)!==setter||!eq(put+68,[0x8830,0xe00d])||
        !eq(put+92,[0x3501,0x2d03])||
        !pp||!eq(setter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
        !eq(setter+128,[0x4650,0x2850,0xd900,0xe2c0,0x0080])||
        !eq(setter+140,[0x1840,0x6800,0x4687])||!jump||(jump.v&3)||!fit(jump.v,4*81))return null;
    const ppLeaf=w(jump.v+4*17);
    if([18,19,20].some(i=>w(jump.v+4*i)!==ppLeaf)||
        !eq(ppLeaf,[0x4648,0x4450,0x3809,0x7821,0x7001])||
        !fit(ppLeaf+10,2)||(h(ppLeaf+10)&0xf800)!==0xe000)return null;
    const forbidden=[[box,720],[a,156],[getter,2],[levelGet,2],[put,112],[setter,148],[jump.v,4*81],
        [ppLeaf,12],[ptr.at,4],[ptr2.at,4],[stop.at,4],[mask.at,4],[pp.at,4],[jump.at,4]];
    const allowed=new Map();
    function data(p,n){
        if(!fit(p,n)||isProtected(p,n)!==false||forbidden.some(([q,m])=>over(p,n,q,m)))return false;
        const earlier=allowed.get(p);
        if(earlier!==undefined)return earlier===n;
        for(const [q,m] of allowed)if(over(p,n,q,m))return false;
        allowed.set(p,n);return true;
    }
    const rows=[];
    for(const species of [id]){
        if(!Number.isInteger(species)||species<1||species>1023||rows.some(r=>r.species===species))return null;
        const cell=ptr.v+4*species;
        if(!data(cell,4))return null;
        const list=w(cell),moves=[],seen=new Set(),values=[];
        if(list&1)return null;
        for(let i=0;i<=4;i++){
            const address=list+2*i;
            if(!data(address,2))return null;
            const value=h(address);values.push(value);
            if(value===65535)break;
            const learnt=value>>>9,id=value&511;
            if(learnt<1||learnt>100||id===0||i&&learnt<(values[i-1]>>>9))return null;
            if(learnt>level)break;
            if(i===4||seen.has(id))return null;
            const at=pp.v+12*id;
            if(!data(at,1))return null;
            const points=b(at);
            if(points<1||points>64)return null;
            seen.add(id);moves.push({id,level:learnt,at,points});
        }
        if(moves.length!==2||values.length!==3||(values[2]!==65535&&values[2]>>>9<=level))return null;
        rows.push({species,cell,list,values,moves});
    }
    return {rows,levelGet,setter,initial:a,put,base:ptr.v,ppBase:pp.v,
        initialLink:(box+704)|1,ppLink:(put+68)|1,putLink:(a+106)|1,
        words:[a+46,a+66,a+130],halves:[a+48,a+70,a+134],ppSite:ppLeaf+6,
        ppLeaf};
}

function prepare(rom,{entry,name,meta}={},isProtected=()=>false,metadataProtected=isProtected){
    if(typeof isProtected!=="function"||typeof metadataProtected!=="function"||meta?.kind!=="quest-log-scratch-metadata")return null;
    const certified=metadata.prepare(rom,{entry,name},metadataProtected);
    if(!certified||JSON.stringify(certified)!==JSON.stringify(meta))return null;
    const [,,,,,create,box]=certified.name.targets.map(x=>x&~1),id=certified.id;
    const moves=initialMoves(rom,{id,box},isProtected);
    if(!moves)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const calc=bl(create+96),initial=moves.initial,levelReader=moves.levelGet,other=bl(calc+196),
        info=lit(levelReader+34,1),curves=lit(levelReader+32,6),getter=bl(levelReader+8);
    if(!info||!curves||((info.v|curves.v)&3)||!fit(curves.v,404*6)||!fit(getter,2)||
        !eq(create+94,[0x4640])||
        !eq(calc,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb090,0x1c05])||
        !eq(calc+190,[0x0400,0x0c07,0x1c28])||!eq(calc+200,[0x0600,0x0e00,0x9000])||
        levelReader===other)return null;
    const links=certified.links, readers=[];
    for(const [start,owner,inner] of [[levelReader,"move-level",initial],[other,"calc-level",calc]]){
        const st=lit(start+34,1),xp=lit(start+32,6),get=bl(start+8);
        if(!eq(start,[0xb570,0x1c05,0x210b,0x2200])||!fit(get,2)||bl(start+24)!==get||
            !eq(start+12,[0x1c04,0x0424,0x0c24,0x1c28,0x2119,0x2200])||
            !eq(start+28,[0x1c03,0x2201])||st?.v!==info.v||xp?.v!==curves.v||
            !eq(start+36,[0x00e0,0x1b00,0x0080,0x1841,0x7cc8,0x25ca,0x006d,0x4368,0x3004,0x1980,
                0x6800,0x4298,0xd80b,0x1c0c,0x3201,0x2a64,0xdc07,0x0091,0x7ce0,0x4368,0x1809,0x1989,0x6808,
                0x4298,0xd9f4,0x1e50,0x0600,0x0e00,0xbc70,0xbc02,0x4708]))return null;
        const stack=owner==="move-level"?
            [[12,(inner+34)|1],[48,moves.initialLink],[112,links[0]],[164,links[1]],[212,links[2]],[220,links[3]],[228,links[4]]]:
            [[12,(inner+200)|1],[108,(create+100)|1],[160,links[1]],[208,links[2]],[216,links[3]],[224,links[4]]];
        readers.push({start,owner,stack,growth:[start+44,start+72],xp:[start+56,start+80]});
    }
    const row=info.v+28*id,at=row+19;
    const [entries]=moves.rows;
    if(row!==certified.row||!fit(at,1))return null;
    const curve=curves.v+404*b(at);
    if(certified.cell!==curve+4)return null;
    const owned=[...readers.map(q=>[q.start,108]),[calc,700],[box,720],[create,112],[initial,156],
        [moves.setter,148],[moves.put,112],[moves.ppLeaf,12],[info.at,4],[curves.at,4],
        [entries.cell,4],[entries.list,2*entries.values.length],...entries.moves.map(x=>[x.at,1])];
    if(b(at)>=6||!fit(curve+4,8)||isProtected(at,1)!==false||isProtected(curve+4,8)!==false||
        owned.some(([p,n])=>over(at,1,p,n)||over(curve+4,8,p,n))||
        w(curve+4)===0||w(curve+8)<=w(curve+4)||w(curve+8)>0x7fffffff)return null;
    const sites=[];
    for(const r of readers)for(let i=0;i<2;i++){
        sites.push({site:r.growth[i],reg:0,kind:"growth",phase:i,owner:r.owner});
        sites.push({site:r.xp[i],reg:h(r.xp[i])&7,kind:"threshold",phase:i,owner:r.owner});
    }
    for(let i=0;i<3;i++){
        sites.push({site:moves.words[i],reg:0,kind:"word",phase:i});
        sites.push({site:moves.halves[i],reg:[1,2,0][i],kind:"half",phase:i});
    }
    sites.push({site:moves.ppSite,reg:1,kind:"pp"});
    if(new Set(sites.map(x=>x.site)).size!==15)return null;
    return {kind:"quest-log-scratch-level-moves",meta:certified,moves,readers,sites,
        row,curve,curves:curves.v,growth:b(at),exp:w(curve+4),next:w(curve+8)};
}

function source(q){
    if(q?.kind!=="quest-log-scratch-level-moves")return null;
    const H=hex,id=q.meta.id,L=q.meta.links,m=q.moves,[entry]=m.rows;
    const stopFromBody=entry.values[2]!==0xffff;
    const links=p=>p.map(([o,v])=>"word(g,"+o+","+H(v)+")").join("&&");
    const out=["private static boolean word(Game g,int o,int v){return g.copyStackWordAvailable(o)&&g.copyStackWord(o)==v;}",
        "private static boolean heap(int h){return (h&3)==0&&h>=0x02000000&&h<=0x02040000-104&&(h+104<="+H(q.meta.party)+"||h>="+H(q.meta.party+600)+");}",
        "private static boolean same(Game g,int a,int b){return g.copyStackWordAvailable(a)&&heap(g.copyStackWord(a))&&word(g,b,g.copyStackWord(a));}",
        "static int read(Game g,int site){int[] r=g.R;int sp=r[13];",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-272||sp>=0x03000000&&sp<=0x03008000-272))return -1;",
        "switch(site){"];
    const initial=links([[32,m.initialLink],[96,L[0]],[148,L[1]],[196,L[2]],[204,L[3]],[212,L[4]]])+
        "&&heap(r[8])&&word(g,72,r[8])&&r[10]==1&&r[6]=="+(id*4);
    const pp=links([[28,m.ppLink],[52,m.putLink],[88,m.initialLink],[152,L[0]],[204,L[1]],
        [252,L[2]],[260,L[3]],[268,L[4]]])+
        "&&heap(r[7])&&word(g,0,r[7])&&word(g,128,r[7])&&word(g,48,"+H(entry.cell)+")";
    const prefix=(i,g)=>"case "+i+":if("+g+")";
    const rd=(type,p,v)=>"return g.readProvedCart"+type+"("+p+","+v+");";
    for(const [i,s] of q.sites.entries()){
        const f=s.phase;
        if(s.kind==="growth"||s.kind==="threshold"){
            const r=q.readers.find(x=>x.owner===s.owner),m=s.owner==="move-level";
            let guard=links(r.stack)+"&&same(g,"+(m?"44,88":"4,84")+")&&r[6]=="+H(q.curves)+"&&r[3]=="+q.exp;
            if(f===0)guard+="&&r[4]=="+id+"&&r[1]=="+H(q.row)+"&&r[2]==1";
            else guard+="&&r[4]=="+H(q.row)+"&&r[2]==2";
            let read;
            if(s.kind==="growth"){
                if(f===1)guard+="&&r[1]==8&&r[5]==404";
                read=rd("Byte",f===0?"r[1]+19":"r[4]+19",q.growth);
            }else{
                guard+="&&r[5]==404&&"+(f===0?"r[0]=="+H(q.curve+4):
                    "r[0]=="+(404*q.growth)+"&&r[1]=="+H(q.curve+8));
                read=rd("Word",f===0?"r[0]":"r[1]",f===0?q.exp:q.next);
            }
            out.push(prefix(i,guard)+read+"break;");
        }else if(s.kind==="word"){
            const p=f===0?"r[0]":"r[7]";
            const guard=initial+"&&"+p+"=="+H(entry.cell)+"&&"+
                (f===0?"r[4]=="+id:f===1?(stopFromBody?"(r[3]==0||r[3]==2||r[3]==4)":"(r[3]==0||r[3]==2)"):"(r[3]==2||r[3]==4)");
            out.push(prefix(i,guard)+rd("Word",p,H(entry.list))+"break;");
        }else if(s.kind==="half"){
            if(f===0)out.push(prefix(i,initial+"&&r[4]=="+id+"&&r[0]=="+H(entry.list))+rd("Half","r[0]",entry.values[0])+"break;");
            else{
                out.push(prefix(i,initial+"&&r[7]=="+H(entry.cell))+"{");
                // After the ahead-of-cursor sentinel test, the original
                // body re-reads the stopping record to compare its level.
                // No PP admission is derived from this third record.
                for(const j of f===1?(stopFromBody?[0,1,2]:[0,1]):[1,2])
                    out.push("if(r[3]=="+2*j+"&&r[0]=="+H(entry.list+2*j)+")"+rd("Half","r[0]",entry.values[j]));
                out.push("}break;");
            }
        }else{
            out.push(prefix(i,pp)+"{int delta=r[9]-r[7]-32;");
            out.push("if(delta>=0&&delta<=36&&delta%12==0){");
            for(const [j,p] of entry.moves.entries()){
                out.push("if(r[10]=="+(17+j)+"&&r[0]==r[9]+8+"+j+"&&word(g,56,"+2*j+")&&g.copyStackWordAvailable(32)&&"+
                    "(g.copyStackWord(32)&65535)=="+p.id+"&&r[4]=="+H(p.at)+")"+rd("Byte","r[4]",p.points));
            }
            out.push("}}break;");
        }
    }
    out.push("default:break;}return -1;}");
    return out.join("\n");
}
module.exports={prepare,source};
