"use strict";

const ROM=0x08000000,ANY=0xffff,LIT=0xfffe,hex=x=>"0x"+(x>>>0).toString(16);
const INIT=[
    LIT,0xb5f0,0x46c6,0x18c4,LIT,0x18c5,LIT,0x2600,0x4698,0xb500,LIT,
    0x0020,0x2220,0x4641,0x3840,ANY,ANY,0x0020,0x2220,0x0039,0x3820,ANY,ANY,
    0x7026,0x3444,0x42ac,0xd1ef,0xbc80,0x46b8,0xbcf0,0xbc01,0x4700,
];
const TILE_COPY=require("./bounded-scalar-fields").armReferenceCopyBody().slice(41,50);
function packedTilePairCopy(rom,banks){
    const variants=new Map(),sites=new Map(),plans=[],result={sites,plans},size=rom.length;
    if(!banks?.length)return result;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),byte=p=>rom.readUInt8(p),
        fit=(p,n)=>p>=0xc0&&p<=size-n,overlap=(p,n,q,m)=>p<q+m&&q<p+n;
    for(const bank of banks){
        const base=bank.source-ROM;
        if(!fit(base,bank.bytes))continue;
        const code=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
        for(const rel of code){
            if(rel+TILE_COPY.length*4>bank.bytes||w(base+rel)!==TILE_COPY[0])continue;
            if(TILE_COPY.every((v,i)=>code.has(rel+i*4)&&w(base+rel+i*4)===v))
                variants.set(bank.dest+rel,[]);
        }
    }
    if(!variants.size)return result;
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    function tile(addr){
        const p=addr-ROM;
        if(!fit(p,32)||(p&3))return null;
        const palette=new Set(),rows=new Set();
        for(let i=0;i<32;i++){
            const n=byte(p+i);
            if((n&15)>7||(n>>>4)>7)return null;
            palette.add(n&15);palette.add(n>>>4);
            if(n)rows.add(i>>>2);
        }
        if(palette.size<3||rows.size<4)return null;
        return Array.from({length:16},(_,i)=>h(p+2*i));
    }
    const possible=rom.matchHalfwords?rom.matchHalfwords(0xffff,INIT[1],0xc2,size-1):
        (function*(){for(let p=0xc2;p+2<=size;p+=2)if(h(p)===INIT[1])yield p;})();
    for(const root of possible){
        const p=root-2,end=p+INIT.length*2;
        if(!fit(p,INIT.length*2)||!INIT.every((v,i)=>v===ANY||v===LIT||h(p+2*i)===v))continue;
        const veneer=call(p+30);
        if(!fit(veneer,12)||(veneer&3)||call(p+42)!==veneer||
            w(veneer)!==0xe7fd4778||w(veneer+4)!==0xe51ff004)continue;
        const entry=w(veneer+8),cs=variants.get(entry);
        if(!cs||cs.length===16)continue;
        const refs=[0,8,12,20].map((i,j)=>{
            const op=h(p+i),ref=((p+i+4)&~3)+4*(op&255);
            return (op>>>8)===(j===3?0x4f:0x4b)&&ref>=end&&fit(ref,4)?{ref,value:w(ref)}:null;
        });
        if(refs.some(x=>!x))continue;
        const [start,stop,a,b]=refs.map(x=>x.value),rows=(stop-start)/68;
        if(start<64||(start&3)||!Number.isInteger(rows)||rows<1||rows>16||stop>0x4000||
            overlap(a,32,b,32)||[a,b].some(x=>overlap(x-ROM,32,p,end-p)||overlap(x-ROM,32,veneer,12)||
                refs.some(t=>overlap(x-ROM,32,t.ref,4))))continue;
        const first=tile(a),second=tile(b);
        if(!first||!second)continue;
        cs.push({start,stop,a,b,rows,ret1:(ROM+p+34)|1,ret2:(ROM+p+46)|1,first,second});
        plans.push({address:ROM+p,entry,records:rows,start,stop,sources:[a,b]});
        if(plans.length===32)break;
    }
    for(const [entry,cs] of variants){
        if(!cs.length)continue;
        const scopes=[];
        for(const c of cs){
            const base=`(R[5]-${c.stop})`,endHdr=((c.stop+3)&~3)+8,hdr=`g.rw(${base}-4)`,
                chunk=x=>`((${x})>=${endHdr}&&(${x})<=${endHdr+0x400}&&((${x})&3)==0)`;
            const common=`R[8]==${hex(c.a)}&&R[7]==${hex(c.b)}&&R[6]==0&&R[5]-R[4]>=68&&R[5]-R[4]<=${68*c.rows}&&(R[5]-R[4])%68==0&&`+
                `${base}>=0x02000008&&${base}<=0x02040000-${endHdr+0x404}&&(${base}&7)==0&&(${chunk(hdr)}||${hdr}==-4&&${chunk(`g.rw(${base}-8)`)})`;
            for(const [source,dist,ret,values] of [[c.a,64,c.ret1,c.first],[c.b,32,c.ret2,c.second]]){
                const off=`(R[1]-${hex(source)})`;
                const guard=`${common}&&R[14]==${hex(ret)}&&${off}>=0&&${off}<32&&(${off}&1)==0&&R[2]==30-${off}&&R[0]==R[4]-${dist}+${off}`;
                const value=values.reduceRight((next,v,i)=>`(_tile==${i*2}?${v}:${next})`,"0");
                scopes.push({guard,assignment:`int _tile=${off};R[3]=${value};R[1]+=2;`});
            }
        }
        sites.set(entry+4,{guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&g.cond(10)&&(${scopes.map(c=>`(${c.guard})`).join("||")})`,
            assignment:scopes.map(c=>`if(${c.guard}){${c.assignment}}`).join("else ")});
    }
    return result;
}
module.exports={packedTilePairCopy};
