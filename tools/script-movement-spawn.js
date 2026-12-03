"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);

// Script arity is not ownership of an actor ID. Require the exact
// originating coordinate event and independently copied template row.
function discover(rom,rows,worldPlans){
    const out=[];
    if(!Array.isArray(rows)||rows.length>256||!Array.isArray(worldPlans)||worldPlans.length>16)return out;
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),byte=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const branch=p=>ok(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    function owner(root,id){
        if(!ok(root,1))return null;
        const matches=[];
        for(let i=0;i<worldPlans.length;i++){
            const p=worldPlans[i];
            if(!p?.coordinateConsumers||!p.coordinateRoots?.has(root)||
                !p.coordinates?.size||p.coordinates.size>4096||!p.events?.size||p.events.size>4096||
                !p.objectRows?.size||p.objectRows.size>4096)continue;
            p.coordinates.forEach((row,coordinateRow)=>{
                if(row?.[3]!==root||!ok(coordinateRow,16)||w(coordinateRow+12)!==root||
                    w(coordinateRow)!==row[0]||w(coordinateRow+4)!==row[1]||w(coordinateRow+8)!==row[2])return;
                p.events.forEach((descriptor,events)=>{
                    const {counts,pointers}=descriptor,n=counts?.[0],c=counts?.[2],
                        objects=pointers?.[0],coords=pointers?.[2];
                    if(!Number.isInteger(n)||n<1||n>64||!Number.isInteger(c)||c<1||c>64||
                        !ok(events,20)||!ok(objects,n*24)||!ok(coords,c*16)||
                        byte(events)!==n||byte(events+2)!==c||w(events+4)!==objects||w(events+12)!==coords||
                        coordinateRow<coords||coordinateRow>=coords+c*16||((coordinateRow-coords)&15)!==0||
                        over(coords,c*16,objects,n*24)||over(events,20,objects,n*24)||
                        over(events,20,coords,c*16)||over(root,1,objects,n*24)||over(root,1,coords,c*16)||
                        over(root,1,events,20))return;
                    let selected=-1;
                    for(let j=0;j<n;j++){
                        const addr=objects+24*j,obj=p.objectRows.get(addr);
                        if(!obj||obj.localId!==byte(addr))return;
                        if(obj.localId!==id)continue;
                        if(selected>=0)return;
                        selected=addr;
                    }
                    if(selected>=0)matches.push({events,coordinateRow,objectRow:selected,id});
                });
            });
        }
        return matches.length===1?matches[0]:null;
    }
    for(let i=0;i<rows.length;i++){
        const {previous,priorDelay,runner,base,end,coordinateRoot}=rows[i]??{};
        const apply=previous?.apply?.address,wait=previous?.wait?.address,offset=wait+3;
        if(previous?.kind!=="offline-structure-only"||previous.object?.id!==255||
            !["single-counted-sprite-action-then-terminal","single-native-effect-action-then-terminal"].includes(previous.movement?.role)||
            priorDelay?.kind!=="wait-frames"||!ok(priorDelay.offset,3)||priorDelay.offset>=apply||
            wait!==apply+7||!ok(apply,16)||(base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base)||
            !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||!eq(runner-16,[0x2202,0x7042,0x6041,0x4770])||
            !eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])||
            !eq(bl(runner+30),[0x4700])||!eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(bl(runner+106),[0x4708]))continue;
        const cmd=(p,kind)=>{
            const opcode=byte(p),slot=base+4*opcode;
            if(slot>=end)return null;
            const target=w(slot);
            return target&1&&ok(target-1,2)?{offset:p,opcode,target,kind,params:[2],operands:[h(p+1)]}:null;
        };
        if(cmd(apply,"")?.target!==previous.apply.handler||cmd(wait,"")?.target!==previous.wait.handler||
            h(apply+1)!==previous.object.id||w(apply+3)!==previous.movement.start||h(wait+1)!==0)continue;
        const delay=cmd(offset,"wait-frames"),spawn=cmd(offset+3,"spawn-map-object");
        if(!delay||!spawn||delay.target!==priorDelay.target||delay.opcode!==priorDelay.opcode||
            byte(priorDelay.offset)!==delay.opcode)continue;
        const local=spawn.operands[0];
        if(local<1||local>=255)continue;
        const a=delay.target-1,b=spawn.target-1,half=previous.readers?.half,clock=lit(a+8,1),
            resume=lit(a+12,1),tick=resume?.v-1,tickClock=lit(tick+2,1);
        if(!eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
            !eq(a,[0xb510,0x1c04])||bl(a+4)!==half||!clock||(clock.v&1)||!ram(clock.v,2)||
            !eq(a+10,[0x8008])||!eq(a+14,[0x1c20])||bl(a+16)!==runner-16||
            !eq(a+20,[0x2001,0xbc10,0xbc02,0x4708])||!(resume?.v&1)||tickClock?.v!==clock.v||
            !eq(tick,[0xb500])||!eq(tick+4,[0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002])||
            !eq(tick+24,[0x2001,0xbc02,0x4708]))continue;
        const varGet=bl(b+10),varPtr=bl(varGet+8),limit=lit(varPtr+8,0),save=lit(b+18,1),
            spawnByMap=bl(b+26),lookup=bl(spawnByMap+20),find=bl(lookup+72);
        if(!eq(b,[0xb500])||bl(b+2)!==half||!eq(b+6,[0x0400,0x0c00])||
            !eq(b+14,[0x0600,0x0e00])||!save||(save.v&3)||!ram(save.v,4)||
            !eq(b+20,[0x680a,0x7951,0x7912])||!eq(b+30,[0x2000,0xbc02,0x4708])||
            !eq(varGet,[0xb510,0x0400,0x0c04,0x1c20])||
            !eq(varGet+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
            !eq(varPtr,[0xb570,0x0400,0x0c04,0x1c26])||!limit||limit.v<local||limit.v>0x7fff||
            !eq(varPtr+10,[0x4284,0xd804,0x2000])||!eq(branch(varPtr+16),[0xbc70,0xbc02,0x4708]))continue;
        if(!eq(spawnByMap,[0xb5f0,0xb082,0x0600,0x0e00,0x0609,0x0e0f,0x0612,0x0e16,0x1c39,0x1c32])||
            !eq(spawnByMap+24,[0x1c05,0x2d00,0xd013,0x466c,0x3406,0xa801,0x1c21])||!ok(bl(spawnByMap+38),2)||
            !eq(spawnByMap+42,[0xa801,0x2100,0x5e43,0x2100,0x5e60,0x9000,0x1c28,0x1c39,0x1c32])||
            !ok(bl(spawnByMap+60),2)||!eq(spawnByMap+64,[0x0600,0x0e00,0xe000,0x2010,0xb002,0xbcf0,0xbc02,0x4708]))continue;
        const header=lit(lookup+40,0);
        if(!eq(lookup,[0xb510,0x0600,0x0e04,0x0609,0x0e0b,0x0612,0x0e12])||lit(lookup+14,0)?.v!==save.v||
            !eq(lookup+16,[0x6801,0x2005,0x5608,0x4298,0xd10e,0x2004,0x5608,0x4290,0xd10a,0x208e,0x0100,0x1809])||
            !header||(header.v&3)||!ram(header.v,8)||!eq(lookup+42,[0x6840,0xe00a])||
            !eq(lookup+56,[0x1c10,0x1c19])||!ok(bl(lookup+60),2)||
            !eq(lookup+64,[0x6840,0x6841,0x7802,0x1c20])||!eq(lookup+76,[0xbc10,0xbc02,0x4708])||
            !eq(find,[0xb530,0x1c0d,0x0600,0x0e04,0x0612,0x0e12,0x2100,0x4291,0xd20d,
                0x0048,0x1840,0x00c0,0x1943,0x7818,0x42a0,0xd101,0x1c18,0xe005,
                0x1c48,0x0600,0x0e01,0x4291,0xd3f1,0x2000,0xbc30,0xbc02,0x4708]))continue;
        const typed=owner(coordinateRoot,local);
        if(!typed||[[a,28],[b,36],[half,22],[tick,30],[runner-16,136],[base,end-base],[varGet,28],
            [spawnByMap,80],[lookup,82],[find,54],[typed.events,20],[typed.coordinateRow,16],[typed.objectRow,24]]
            .some(([p,n])=>over(offset,6,p,n)))continue;
        out.push({offset,predecessor:wait,runner,base,end,frontier:offset+6,
            records:[delay,spawn],targets:[delay.target,resume.v,spawn.target],owner:typed});
    }
    return out;
}
module.exports={discover};
