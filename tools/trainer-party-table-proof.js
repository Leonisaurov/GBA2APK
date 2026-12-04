"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Static audit only. This module does not install data, issue memory reads
// at runtime, construct a party, or select/launch any battle callback.
function discover(rom,{parser,constructorCall}={},isProtected=()=>false){
    if(parser?.kind!=="trainer-battle-parser-mode9"||parser.mode!==9||parser.records?.length!==3||
        parser.descRows?.length!==9||typeof isProtected!=="function")return null;
    const {base,end,runner}=parser;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const K=constructorCall,constructor=bl(K),battle=lit(K-18,0),enemy=lit(K-6,0),opponent=lit(K-4,1),
        trainer=parser.descRows[1],a=constructor,trainerBase=lit(a+64,2),names=lit(a+260,1),create=bl(a+362);
    if(!Number.isInteger(K)||(K&1)||!fit(base,end-base)||!fit(a,988)||!battle||!enemy||!opponent||!trainerBase||!names||
        trainer?.type!==1||trainer.width!==2||opponent.v!==trainer.dst||
        !ram(battle.v,4)||(battle.v&3)||!ram(enemy.v,600)||(enemy.v&3)||!ram(opponent.v,2)||(opponent.v&1)||
        over(enemy.v,600,battle.v,4)||over(enemy.v,600,opponent.v,2)||
        !eq(K-16,[0x6800,0x2102,0x4008,0x2800,0xd106])||!eq(K-2,[0x8809])||!fit(bl(K+4),2)||
        !eq(a,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb089,0x9004,0x0409,0x0c09,0x9105,
            0x2000,0x4681,0x2080,0x00c0,0x4281,0xd101,0x2000,0xe1d3])||
        lit(a+36,0)?.v!==battle.v||lit(a+40,1)?.v!==0x80908||
        !eq(a+38,[0x6800])||!eq(a+42,[0x4008,0x9905,0x0089,0x9108,0x2808,0xd000,0xe1c1])||
        !fit(bl(a+56),2)||!eq(a+60,[0x2200,0x9206])||
        !eq(a+66,[0x9908,0x9b05,0x18c8,0x00c0,0x1880,0x3020,0x9c06,0xe1a5]))return null;
    if(lit(a+136,0)?.v!==trainerBase.v||lit(a+912,2)?.v!==trainerBase.v||
        lit(a+936,1)?.v!==trainerBase.v||lit(a+956,0)?.v!==trainerBase.v||
        (trainerBase.v&3)||!fit(trainerBase.v,40)||!fit(names.v,11)||
        !eq(a+96,[0x9b05,0x18c8,0x00c0,0x1881,0x7e08,0x2801,0xd102,0x2480,0x46a2,0xe008,
            0x7889,0x2080,0x4008,0x2188,0x468a,0x2800,0xd001,0x2278,0x4692,0x2600])||
        !eq(a+138,[0x9a08,0x9b05,0x18d1,0x00c9,0x1d03,0x18c9,0x7809,0x1c04,0x9806,0x3001,0x9007,
            0x29ff,0xd00c,0x9805,0x1811,0x00c9,0x1870,0x18c0,0x7800,0x4481,0x3601,0x1871,0x18c9,0x7808,
            0x28ff,0xd1f2,0x1c22,0x9908,0x9b05,0x18c8,0x00c1,0x1888,0x7800,0x2801,0xd051,0x2801,0xdc05,
            0x2800,0xd00a,0xe158]))return null;
    if(!eq(a+238,[0x1c10,0x3024,0x1808,0x6804,0x2600,0x9806,0x00c2,0x1910,0x8881,0x200b,0x4348])||
        !eq(a+262,[0x1840,0x7800,0x1c15,0x28ff,0xd00f,0x1c0b,0x270b,0x1910,0x8880,0x1c01,0x4379,
            0x1870,0x18c0,0x7800,0x4481,0x3601,0x1871,0x18c9,0x7808,0x28ff,0xd1f1,0x464a,0x0210,0x4482,
            0x192c,0x8821,0x0148,0x1a40,0x21ff])||!fit(bl(a+320),2)||
        !eq(a+324,[0x0600,0x0e06,0x9b06,0x2164,0x1c18,0x4348,0x9a04,0x1810,0x88a1,
            0x78a2,0x2301,0x9300,0x4653,0x9301,0x2302,0x9302,0x2300,0x9303,0x1c33])||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||!eq(a+366,[0xe10d]))return null;
    if(!eq(a+914,[0x9908,0x9b05,0x18c8,0x00c0,0x1880,0x3020,0x7800,0x4284,0xda00,0xe65c])||
        lit(a+934,2)?.v!==battle.v||
        !eq(a+938,[0x9c08,0x9b05,0x18e0,0x00c0,0x1840,0x7e01,0x6810,0x4308,0x6010])||
        !eq(a+958,[0x9c08,0x9a05,0x18a1,0x00c9,0x1809,0x3120,0x7808,0xb009,0xbc38,0x4698,
            0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]))return null;
    const other=[[base,end-base],[runner-16,136],[K-24,32],[a,988],[create,8],[battle.at,4],[enemy.at,4],[opponent.at,4],
        [trainerBase.at,4],[names.at,4],[names.v,11],...parser.records.map(r=>[r.offset,14])];
    const claimed=[];
    const safe=(p,n)=>(fit(p,n)&&isProtected(p,n)===false&&!other.some(([q,m])=>over(p,n,q,m))&&
        !claimed.some(([q,m])=>over(p,n,q,m)));
    const rows=[];
    for(const rec of parser.records){
        const id=rec.operands?.[1],p=rec.offset;
        if(rec.kind!=="trainer-battle-configure"||rec.params?.join(",")!=="1,2,2,4,4"||
            rec.operands?.[0]!==9||rec.operands[2]!==3||rec.frontier!==p+14||
            !fit(p,14)||b(p)!==rec.opcode||b(p+1)!==9||h(p+2)!==id||h(p+4)!==3||
            base+4*rec.opcode>=end||w(base+4*rec.opcode)!==rec.target||
            !Number.isInteger(id)||id<1||id>1023||rows.some(r=>r.id===id))return null;
        const row=trainerBase.v+id*40;
        if(!fit(row,40)||[[row,1],[row+2,1],[row+24,1],[row+32,1],[row+36,4]].some(([p,n])=>!safe(p,n))||
            b(row)!==0||b(row+24)!==0||b(row+32)!==1)return null;
        const encodedName=[];
        for(let i=0;i<12;i++){
            const p=row+4+i;
            if(!safe(p,1))return null;
            const v=b(p);encodedName.push(v);
            if(v===255)break;
        }
        if(encodedName.length<2||encodedName[encodedName.length-1]!==255)return null;
        const party=w(row+36);
        if((party&3)||!fit(party,8)||!safe(party,2)||!safe(party+2,1)||!safe(party+4,2)||over(row,40,party,8)||
            rows.some(r=>over(r.row,40,party,8)||over(r.party,8,row,40)||over(r.party,8,party,8)))return null;
        const iv=h(party),level=b(party+2),species=h(party+4);
        if(iv>255||level!==5||species<1||species>1023||rows.some(r=>r.species===species))return null;
        const genderMusic=b(row+2);
        claimed.push([row,40],[party,8]);
        rows.push({id,row,party,encodedName,genderMusic,format:0,doubles:false,count:1,iv,level,species});
    }
    const readers=[
        [104,1,0,1,24,"double"],[116,1,1,1,2,"genderMusic"],[150,1,1,1,0,"trainerName"],
        [174,1,0,0,0,"trainerName"],[184,1,0,1,0,"trainerName"],[202,1,0,0,0,"format"],[244,4,4,0,0,"party"],
        [254,2,1,0,4,"species"],[278,2,0,0,4,"species"],[312,2,1,4,0,"iv"],[340,2,1,4,4,"species"],
        [342,1,2,4,2,"level"],[926,1,0,0,0,"count"],[948,1,1,0,24,"double"],[970,1,0,1,0,"count"]
    ].map(([off,width,reg,src,plus,field])=>({at:a+off,width,reg,src,plus,field}));
    return {kind:"trainer-single-default-party-table",parser,constructorCall,constructor,create,
        opponent:opponent.v,enemy:enemy.v,battle:battle.v,trainerBase:trainerBase.v,trainerStride:40,partyStride:8,
        initialLink:(K+4)|1,rows,readers,otherData:{speciesNames:names.v,
            readers:[a+264,a+288,a+296]}};
}
module.exports={discover};
