"use strict";

// Diagnostic discovery only. Neither a byte pattern nor a discovered
// catalog grants permission to dispatch code or to materialize its bank.
const ROM=0x08000000;
const fits=(p,n,end)=>p>=0xc0&&p+n<=end;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const sourceBytes=r=>r.role==="fill"?4:r.bytes;

function crtRegions(rom) {
    const limit=Math.min(rom.length,0x02000000), rows=[], seen=new Set();
    const w=p=>rom.readUInt32LE(p);
    for(let pc=0xc0;pc+20<=limit;pc+=4){
        const adr=w(pc);
        if(![0xe24f4000,0xe28f4000].includes((adr&0xfffff000)>>>0)||
            w(pc+4)!==0xe8b40007||w(pc+8)!==0xe3500000||
            w(pc+12)!==0x1f0b0000||w(pc+16)!==0x1afffffb)continue;
        const rotate=(adr>>>8&15)*2, imm=adr&255;
        const step=(imm>>>rotate|imm<<(32-rotate))>>>0;
        const table=pc+8+((adr&0x00800000)?step:-step);
        if((table&3)||!fits(table,12,limit)||seen.has(table))continue;
        const found=[];let terminated=false,valid=true;
        for(let i=0;i<24;i++){
            const off=table+i*12;
            if(!fits(off,12,limit)){valid=false;break;}
            const source=w(off),dest=w(off+4),control=w(off+8);
            if(source===0){terminated=dest===0&&control===0;break;}
            const bytes=(control&0x1fffff)*4, region=dest>>>24;
            const role=(control&0x01000000)?"fill":"copy";
            const length=role==="fill"?4:bytes;
            if(((control&0xfee00000)>>>0)!==0x84000000||((source|dest)&3)||
                (region!==2&&region!==3&&region!==6)||
                (region===2?dest<0x02000000||dest+bytes>0x02040000:
                 region===3?dest<0x03000000||dest+bytes>0x03007ffc:
                 dest<0x06000000||dest+bytes>0x06018000)||
                !fits(source-ROM,length,limit)){
                valid=false;break;
            }
            if(bytes!==0)found.push({source,destination:dest,bytes,role,control,call:ROM+pc+12,tableRow:ROM+off});
        }
        if(!valid||!terminated||!found.length)continue;
        if(found.some((r,i)=>found.slice(0,i).some(s=>overlaps(r.destination,r.bytes,s.destination,s.bytes))))continue;
        seen.add(table);
        for(const row of found)rows.push(row);
        if(rows.length>=128)break;
    }
    return rows;
}

function inspectFramePattern(rom,regions,consumer) {
    const pc=(consumer&~1)-ROM, h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
    const inProvider=(p,n)=>regions.some(r=>overlaps(p,n,r.source,sourceBytes(r)));
    if(!(consumer&1)||!fits(pc,0x2a,rom.length)||inProvider(pc+ROM,0x2a))return null;
    const code=(off,op)=>h(pc+off)===op;
    if(!code(0,0xb5f8)||!code(6,0x6834)||!code(8,0x682b)||!code(10,0x429c)||
        !code(12,0xd100)||(h(pc+14)&0xf800)!==0xe000||
        (h(pc+16)&0xff00)!==0x2c00||(h(pc+18)&0xff00)!==0xd000||
        !code(22,0x00e1)||!code(24,0x58ca)||!code(26,0x185b)||!code(28,0x685f)||
        !code(32,0x6811)||!code(34,0x681b)||!code(36,0x18c9)||!code(40,0x7910))return null;
    const lit=(off,r)=>{
        const ins=h(pc+off);
        if((ins&0xff00)!==(0x4800|r<<8))return null;
        const at=((pc+off+4)&~3)+4*(ins&255);
        return at>=pc+0x2a&&fits(at,4,rom.length)&&!inProvider(at+ROM,4)?w(at):null;
    };
    const selected=lit(2,6),previous=lit(4,5),table=lit(20,3),clock=lit(30,3);
    const sentinel=h(pc+16)&255,count=sentinel-1, at=table-ROM;
    if([selected,previous,table,clock].some(x=>x===null)||(selected|previous|table|clock)&3||
        new Set([selected,previous,clock]).size!==3||count<2||count>64||!fits(at,8*count,rom.length)||
        overlaps(at,8*count,pc,0x2a)||inProvider(table,8*count))return null;
    const inside=(r,p,n)=>p>=r.destination&&p+n<=r.destination+r.bytes;
    const owners=regions.filter(r=>r.role==="copy"&&r.destination>>>24===3&&
        inside(r,selected,4)&&inside(r,previous,4)&&inside(r,clock,4));
    if(owners.length!==1)return null;
    const bank=owners[0],src=bank.source-ROM;
    if(!fits(src,bank.bytes,rom.length))return null;
    const before=address=>w(src+address-bank.destination);
    if([selected,previous].some(address=>before(address)!==sentinel&&before(address)>=count))return null;
    let last=null,end=null,total=0;
    const rows=[];
    for(let i=0;i<count;i++){
        const address=w(at+8*i),size=w(at+8*i+4),length=8*size;
        if((address&3)||size<1||size>64||!inside(bank,address,length)||
            address<Math.max(selected,previous,clock)+4||(last!==null&&address+length!==last)||
            total+size>1024||regions.some(r=>r!==bank&&overlaps(r.destination,r.bytes,address,length)))return null;
        if(i===0)end=address+length;
        last=address;total+=size;
        const parts=[];
        for(let j=0;j<size;j++){
            const duration=before(address+8*j),duty=before(address+8*j+4);
            if(duration<1||duration>255||duty>8)return null;
            parts.push({duration,duty});
        }
        rows.push({address,parts});
    }
    return {consumer,table,sentinel,selected,previous,clock,bank:bank.destination,
        source:bank.source,begin:last,end,total,rows};
}

function audit(rom) {
    const regions=crtRegions(rom), catalogs=[];
    if(regions.length)for(let pc=0xc0,limit=Math.min(rom.length,0x02000000);pc+0x2a<=limit;pc+=2){
        if(rom.readUInt16LE(pc)!==0xb5f8)continue;
        const hit=inspectFramePattern(rom,regions,ROM+pc+1);
        if(hit){
            const {rows,total,...plan}=hit;
            catalogs.push({...plan,entries:rows.length,parts:total,status:"structurally-typed-not-emitted"});
            if(catalogs.length===32)break;
        }
    }
    return {scope:"structural evidence only; reachability, runtime writers and game completeness not proved",
        regions,catalogs};
}
module.exports={crtRegions,inspectFramePattern,audit};
