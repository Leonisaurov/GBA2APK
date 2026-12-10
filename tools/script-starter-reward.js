"use strict";

const ROM=0x08000000;
const ram=(p,n)=>Number.isInteger(p)&&((p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n));
const overlaps=(p,n,q,m)=>p<q+m&&q<p+n;

// Nominate only the original command sequence after an independently
// proved award. Renderer/asset and post-award runtime custody are separate.
function discover(rom,{give,catalog}={},isProtected=()=>false){
    const {base,end,runner,frontier:offset,half,word,choice}=give??{};
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const owns=r=>r&&fit(r.offset,1)&&r.opcode===b(r.offset)&&r.target===target(r.offset)&&(r.target&1);
    const award=give?.records?.[0], rows=choice?.rows;
    if(give?.kind!=="starter-give-native"||give.prior?.kind!=="starter-acquisition-tail"||give.prior.results!==give.yes||
        give.prior.frontier!==give.offset||give.records?.length!==1||award?.kind!=="give-native-party-creature"||
        award.offset!==give.offset||offset!==award.offset+15||!fit(give.offset,34)||!fit(base,end-base)||(base&3)||(end&3)||
        end-base<128||end-base>1024||!fit(runner-16,136)||!owns(award)||isProtected(offset,19)!==false||
        choice?.kind!=="offline-object-choice-proof"||rows?.length!==3||give.species?.length!==3||
        new Set(give.species).size!==3||!catalog?.kinds?.get)return null;
    const dst=h(offset+1),selector=h(offset+3),slot=b(offset+6),species=h(offset+7),text=w(offset+10),song=h(offset+16);
    if(dst<0x4000||dst>=0x8000||selector<0x4000||selector>=0x8000||species<0x4000||species>=0x8000||
        new Set([dst,selector,species]).size!==3||slot!==0||species!==award.operands?.[0]||
        h(award.offset+1)!==species||!fit(text,1)||song===0)return null;
    const ids=[];
    for(const [i,row] of rows.entries()){
        const a=row.records?.[2],s=row.records?.[3];
        if(!owns(a)||!owns(s)||a.kind!=="var"||s.kind!=="var"||a.target!==s.target||a.offset+5!==s.offset||
            !fit(a.offset,10)||a.offset<row.root||s.offset+5>row.frontier||h(a.offset+1)!==selector||
            h(a.offset+3)!==a.operands?.[1]||h(s.offset+1)!==species||h(s.offset+3)!==give.species[i]||
            a.operands?.[0]!==selector||s.operands?.[0]!==species||s.operands?.[1]!==give.species[i]||
            !Number.isInteger(give.species[i])||give.species[i]<1||give.species[i]>1023||ids.includes(a.operands[1]))return null;
        ids.push(a.operands[1]);
    }
    const physical=[0,5,9,14,15,18].map(d=>target(offset+d));
    if(new Set(physical).size!==6||physical.some(t=>!(t&1)))return null;
    const [copy,buf,msg,wait,play,poll]=physical.map(t=>t-1);
    const resolve=bl(copy+12),get=bl(buf+18),strCopy=bl(buf+44),ramTable=lit(buf+26,1),nameTable=lit(buf+38,0);
    if(!eq(copy,[0xb530,0x1c04])||bl(copy+4)!==half||
        !eq(copy+8,[0x0400,0x0c00])||!eq(copy+16,[0x1c05,0x1c20])||bl(copy+20)!==half||
        !eq(copy+24,[0x0400,0x0c00])||bl(copy+28)!==resolve||
        !eq(copy+32,[0x8800,0x8028,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(buf,[0xb510,0x6881,0x780c,0x3101,0x6081])||bl(buf+10)!==half||
        !eq(buf+14,[0x0400,0x0c00])||!eq(buf+22,[0x0400,0x0c00])||
        !eq(buf+28,[0x00a4,0x1864,0x6822,0x210b,0x4341])||
        !eq(buf+40,[0x1809,0x1c10])||!eq(buf+48,[0x2000,0xbc10,0xbc02,0x4708])||
        !ramTable||!nameTable||(ramTable.v&3)||!fit(ramTable.v,4)||!fit(nameTable.v,11)||
        !ram(w(ramTable.v),12)||!fit(strCopy,2)||
        !eq(get,[0xb510,0x0400,0x0c04,0x1c20])||bl(get+8)!==resolve||
        !eq(get+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        give.species.some(id=>!fit(nameTable.v+11*id,11))||
        !eq(resolve,[0xb570,0x0400,0x0c04,0x1c26])||lit(resolve+8,0)?.v!==0x3fff)return null;
    const msgModel=catalog.kinds.get(b(offset+9)),waitModel=catalog.kinds.get(b(offset+14));
    const display=bl(msg+14),mode2=bl(wait+4),textTick=lit(wait+2,1)?.v;
    if(msgModel?.kind!=="message"||msgModel.target!==(msg|1)||waitModel?.kind!=="message-wait"||
        waitModel.target!==(wait|1)||waitModel.nativeYield?.tag!==textTick||waitModel.nativeYield?.width!==26||
        !eq(msg,[0xb510,0x1c04])||bl(msg+4)!==word||
        !eq(msg+8,[0x2800,0xd100,0x6e60])||!eq(msg+18,[0x2000,0xbc10,0xbc02,0x4708])||
        !eq(display,[0xb510,0x1c01])||
        !eq(wait,[0xb500])||!eq(wait+8,[0x2001,0xbc02,0x4708])||
        !eq(mode2,[0x2202,0x7042,0x6041,0x4770]))return null;
    const lookup=bl(play+10),fo=lit(poll+2,1)?.v,pt=fo-1,pollTask=bl(pt+2),find=bl(pollTask+4),
        songTable=lit(lookup+8,2),task=lit(pollTask+2,0)?.v,enqueue=bl(lookup+24);
    if(!eq(play,[0xb500])||bl(play+2)!==half||!eq(play+6,[0x0400,0x0c00])||
        !eq(play+14,[0x2000,0xbc02,0x4708])||
        !eq(poll,[0xb500])||bl(poll+4)!==mode2||!eq(poll+8,[0x2001,0xbc02,0x4708])||
        !(fo&1)||!eq(pt,[0xb500])||!eq(pt+6,[0x0600,0x0e00,0xbc02,0x4708])||
        !eq(pollTask,[0xb500])||!eq(pollTask+8,[0x0600,0x0e00,0x2801,0xd003,0x2001,0xe002])||
        !eq(pollTask+24,[0x2000,0xbc02,0x4708])||!(task&1)||!fit(task-1,2)||
        !eq(find,[0xb510,0x1c03,0x2200])||
        !eq(lookup,[0xb500,0x0400,0x0c03,0x2100])||
        !eq(lookup+10,[0x8810,0x4298,0xd109,0x0608,0x0e00])||
        !eq(lookup+28,[0xe00b])||!eq(lookup+36,[0x3204,0x3101,0x290d,0xd9ee])||
        !songTable||(songTable.v&1)||!fit(songTable.v,14*4)||!fit(bl(lookup+20),2)||
        !eq(enqueue,[0xb510])||lit(enqueue+2,4)?.v!==task||bl(enqueue+6)!==find)return null;
    const songRows=Array.from({length:14},(_,i)=>songTable.v+4*i).filter(a=>h(a)===song);
    if(songRows.length!==1||h(songRows[0]+2)<1)return null;
    const spans=[[base,end-base],[runner-16,136],[copy,44],[buf,56],[msg,26],[wait,14],[play,20],[poll,14],
        [get,28],[resolve,16],[word,48],[half,22],[mode2,8],[display,40],[pt,14],[pollTask,30],[find,26],[lookup,54],
        [enqueue,32],[songTable.v,56],[ramTable.v,4],[ramTable.at,4],[nameTable.at,4],[songTable.at,4],
        ...rows.map(x=>[x.root,x.frontier-x.root])];
    if(spans.some(([p,n])=>overlaps(offset,19,p,n)||overlaps(text,1,p,n))||overlaps(text,1,give.offset,34))return null;
    const rec=(d,kind,params,operands,extra={})=>({offset:offset+d,opcode:b(offset+d),target:target(offset+d),kind,params,operands,...extra});
    const records=[
        rec(0,"copy-starter-selector",[2,2],[dst,selector]),rec(5,"buffer-starter-species",[1,2],[slot,species]),
        rec(9,"message",[4],[text]),rec(14,"message-wait",[],[],{nativeYield:waitModel.nativeYield}),
        rec(15,"play-starter-fanfare",[2],[song]),
        rec(18,"wait-starter-fanfare",[],[],{nativeYield:{tag:fo,width:14}})
    ];
    return {kind:"starter-reward-suffix",give,base,end,runner,offset,frontier:offset+19,half,word,records,targets:physical,
        buffer:records[1],bufferNative:{resolver:resolve,get,nameTable:nameTable.v,stringBuffers:ramTable.v,copy:strCopy},
        direct:{source:text,offset:records[2].offset,cursor:records[3].offset},
        fanfare:{song,lookup,table:songTable.v,row:songRows[0],poll:fo,task,mode2}};
}
module.exports={discover};
