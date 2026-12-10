"use strict";
const R=0x08000000,
    hex=n=>"0x"+n.toString(16),
    ram=(a,n)=>Number.isInteger(a)&&(a>=0x02000000&&a<=0x02040000-n||a>=0x03000000&&a<=0x03008000-n);

// This lane resolves LAST_TALKED through the stock VarGet lookup. The
// previously proved participant is only a candidate: never set the variable.
function prepareAbsent(rom,{parser,approach,selector}={},fence=()=>false){
    const {base,end,runner,child:offset}=parser??{},wait=offset+7,
        lanes=approach?.lanes,r=lanes?.find(x=>x.selector===selector),peer=r?.stream,t=r?.dispatcher?.q,
        rel=t?.release,n=rel?.removal?.n,id=rel?.dialogue?.approach?.id,
        fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n,
        b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const eq=(p,v)=>!(p&1)&&fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    if(parser?.kind!=="trainer-battle-parser-mode9"||parser.mode!==9||parser.records?.length!==3||
        approach?.kind!=="rival-battle-final-approach"||lanes?.length!==9||
        !["base","end","runner"].every(k=>approach[k]===parser[k]&&t?.[k]===parser[k])||
        !fit(base,end-base)||(base&3)||(end&3)||!fit(runner-16,136)||!fit(offset,10)||typeof fence!=="function"||
        fence(offset,10)!==false||!ram(rel?.ctx,124)||(rel.ctx&3)||!n||!ram(n.save,4)||!ram(n.arena,576)||
        !ram(n.headerRam,28)||!Number.isInteger(id)||id<1||id>254||id!==peer?.object?.id||
        peer.object.mapSlot!==n.save||peer.object.arena!==n.arena||
        peer.object.mapGroup!==t.group||peer.object.mapNumber!==t.number||
        !parser.records.every(p=>lanes.filter(x=>x.trainer===p.offset).length===3)||
        !lanes.every(x=>x.stream?.object?.id===id&&x.stream.object.arena===n.arena&&x.stream.object.mapSlot===n.save&&
            x.stream.owner?.objectRow===peer.owner?.objectRow&&x.dispatcher?.q?.events===t.events&&
            x.stream.apply?.handler===peer.apply?.handler&&x.stream.wait?.handler===peer.wait?.handler&&
            x.stream.task?.callback===peer.task?.callback)||
        !fit(t.header,28)||w(t.header+4)!==t.events||!fit(t.events,20)||
        !fit(peer.owner?.objectRow,24)||b(peer.owner.objectRow)!==id)return null;
    const a=target(offset)-1,wh=target(wait),operand=h(offset+1),from=w(offset+3),
        half=bl(a+4),getter=bl(a+12),resolver=bl(getter+8),save=lit(a+34,1),saved=lit(a+46,0);
    if(target(offset)!==peer.apply?.handler||wh!==peer.wait?.handler||operand!==0x800f||h(wait+1)!==0||
        !fit(from,2)||
        !eq(a,[0xb530,0x1c05])||!eq(a+8,[0x0400,0x0c00])||
        !eq(a+16,[0x1c04,0x0424,0x0c24,0x1c28])||!eq(a+28,[0x1c03,0x0620,0x0e00])||
        !save||save.v!==n.save||!eq(a+36,[0x680a,0x7951,0x7912])||
        !fit(bl(a+24),2)||!fit(bl(a+42),2)||!saved||!ram(saved.v,2)||
        !eq(a+48,[0x8004,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(getter,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(getter+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(resolver,[0xb570,0x0400,0x0c04,0x1c26])||lit(resolver+8,0)?.v!==0x3fff||
        !eq(resolver+10,[0x4284,0xd804,0x2000])||!eq(resolver+24,[0x0420,0x2800])||
        !fit(resolver+28,2)||(h(resolver+28)&0xff00)!==0xdb00)return null;
    const hi=resolver+32+((h(resolver+28)<<24)>>23),table=lit(hi,0),bias=lit(hi+2,3),cell=table?.v+4*(operand-0x8000),
        interaction=rel.dialogue.reward?.give?.choice?.native?.interaction,last=lit(interaction+176,4);
    if(!table||(table.v&3)||table.v<end||bias?.v!==0xffff8000||
        !eq(hi+4,[0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708])||
        !fit(cell,4)||!last||!ram(last.v,2)||(last.v&1)||last.v===saved.v||w(cell)!==last.v||
        last.v!==rel.dialogue.reward.give.choice.native.lastTalked||fence(cell,4)!==false)return null;
    const reader={site:hi+10,cell,address:last.v,id:operand,cursor:offset+3,
        lr:(getter+12)|1,applyLink:(a+16)|1,runnerLink:(runner+110)|1},
        actor={id,arena:n.arena,save:n.save,group:t.group,number:t.number,header:n.headerRam,events:t.events},
        record=(p,kind,params,operands)=>({offset:p,opcode:b(p),target:target(p),kind,params,operands}),
        records=[record(offset,"apply-last-talked-motion",[2,4],[operand,from]),record(wait,"wait-lifecycle-followup",[2],[0])];
    const custody=rel.removal.custody,row=custody?.row,ball=row?.localId,hide=custody?.flag,
        flagOffset=custody?.flagOffset,flagMask=custody?.flagMask,applyFn=bl(a+42),lookup=bl(applyFn+20),
        lookupActor=bl(lookup+16),low=bl(lookupActor+24),bound=lit(low+16,6),
        wfn=wh-1,wCallback=peer.wait.continuation,wBody=wCallback-1,wPoll=bl(wBody+14),
        aWait=lit(wfn+24,0),wId=lit(wBody+2,0),wMap=lit(wBody+6,1),wGroup=lit(wBody+10,2);
    if(!Number.isInteger(selector)||custody?.selector!==selector||
        custody.kind!=="starter-post-remove-custody"||!Number.isInteger(ball)||ball<1||ball>254||ball===id||
        custody.choice!==rel.dialogue.reward?.give?.choice||!custody.choice.rows?.includes(row)||
        !fit(row.row,24)||b(row.row)!==ball||!Number.isInteger(hide)||hide<1||hide>=0x4000||
        h(row.row+20)!==hide||!Number.isInteger(flagOffset)||flagOffset<4||flagOffset>=0x6000||
        flagMask!==(1<<(hide&7))||rel.removal.flag===hide||
        rel.removal.flagOffset-(rel.removal.flag>>>3)!==flagOffset-(hide>>>3)||
        !eq(applyFn,[0xb510,0xb081,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b])||
        !eq(applyFn+24,[0x0600,0x2800,0xd001,0x2001,0xe013])||
        !eq(lookup,[0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12])||
        !eq(lookup+20,[0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001])||
        !eq(lookupActor,[0xb500,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x28fe,0xd902])||
        !eq(lookupActor+22,[0xe001])||!bound||bound.v!==n.arena||
        !eq(low,[0xb570,0x0600,0x0e05,0x0609,0x0e0c,0x0612,0x0e12,0x2100])||
        !eq(low+18,[0x00c8,0x1840,0x0080,0x1983,0x7818,0x07c0,0x2800,0xd00c,0x7a18,0x42a8,0xd109,
            0x7a58,0x42a0,0xd106,0x7a98,0x4290,0xd103,0x1c08,0xe007,0x6e38,0x0203,0x1c48,0x0600,
            0x0e01,0x290f,0xd9e5,0x2010,0xbc70,0xbc02,0x4708].map((v,i)=>i===19?(n.arena&65535):i===20?(n.arena>>>16):v))||
        !eq(wfn,[0xb510,0x1c04])||bl(wfn+4)!==half||bl(wfn+12)!==getter||
        !eq(wfn+16,[0x0400,0x0c01,0x2900,0xd001])||aWait?.v!==saved.v||!eq(wfn+26,[0x8001])||
        !eq(wfn+50,[0x1c20])||lit(wfn+48,1)?.v!==wCallback||
        !eq(bl(wfn+52),[0x2202,0x7042,0x6041,0x4770])||
        !eq(wBody,[0xb500])||wId?.v!==saved.v||wMap?.v!==saved.v+4||wGroup?.v!==saved.v+2||
        !eq(wBody+4,[0x7800])||!eq(wBody+8,[0x7809])||!eq(wBody+12,[0x7812])||
        !eq(wBody+18,[0x0600,0x0e00,0xbc02,0x4708])||
        !eq(wPoll,[0xb510,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b])||
        bl(wPoll+18)!==lookup||!eq(wPoll+22,[0x0600,0x2800,0xd112])||
        !eq(wPoll+66,[0x2001,0xb001,0xbc10,0xbc02,0x4708]))return null;
    return {kind:"trainer-child-motion-absent",parser,approach,base,end,runner,offset,frontier:offset+10,
        ctx:rel.ctx,reader,readers:{half,word:bl(a+24)},records,actor:{...actor,id:ball,hide,flagOffset,flagMask},selector,
        noOp:{lookup,low,setup:applyFn,setupMiss:applyFn+30,wait:wCallback,poll:wPoll,pollDone:wPoll+66,savedId:saved.v},
        targets:[a|1,wh,wCallback]};
}
function sourceAbsent(q,owner){
    if(q?.kind!=="trainer-child-motion-absent"||typeof owner!=="string"||!owner.trim())return null;
    const x=q.reader,a=q.actor,tag=a.id|(a.number<<8)|(a.group<<16),map=a.group|(a.number<<8);
    return [
        `static int trainerChildLastTalkedAbsent${a.id}(Game g,int p,int site){int[] r=g.R;int sp=r[13],d=${hex(q.ctx)}-sp;`,
        `if(site!=${hex(x.site)}||p!=${hex(x.cell)}||r[1]!=p||r[4]!=${hex(x.id)}||r[6]!=${hex(x.id)}||r[5]!=${hex(q.ctx)}||r[14]!=${hex(x.lr)})return 0;`,
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-36||sp>=0x03000000&&sp<=0x03008000-36))return 0;",
        ...[[4,q.ctx],[12,x.lr],[20,x.applyLink],[24,q.ctx],[32,x.runnerLink]].map(([off,v])=>
            `if(!g.copyStackWordAvailable(${off})||g.copyStackWord(${off})!=${hex(v)})return 0;`),
        `if(!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||!g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96)||`,
        `(g.copyStackWord(d)&65535)!=256||g.copyStackWord(d+8)!=${hex(x.cursor)}||g.copyStackWord(d+92)!=${hex(q.base)}||g.copyStackWord(d+96)!=${hex(q.end)}||!(${owner}))return 0;`,
        `if(!g.copyStackWordAvailable(${hex(x.address&~3)}-sp)||g.rh(${hex(x.address)})!=${a.id}||!g.copyStackWordAvailable(${hex(a.save)}-sp)||`,
        `!g.copyStackWordAvailable(${hex(a.header+4)}-sp)||g.copyStackWord(${hex(a.header+4)}-sp)!=${hex(a.events)})return 0;`,
        `int save=g.copyStackWord(${hex(a.save)}-sp);if((save&3)!=0||save<0x02000000||save>0x02040000-${Math.max(8,a.flagOffset+1)}||!g.copyStackWordAvailable(save+4-sp)||(g.copyStackWord(save+4-sp)&65535)!=${hex(map)})return 0;`,
        `if(!g.copyStackWordAvailable(((save+${a.flagOffset})&~3)-sp)||(g.rb(save+${a.flagOffset})&${a.flagMask})==0)return 0;`,
        `int matches=0;for(int i=0;i<16;i++){int s=${hex(a.arena)}+36*i-sp;if(!g.copyStackWordAvailable(s))return 0;`,
        `if((g.copyStackWord(s)&1)==0)continue;if(!g.copyStackWordAvailable(s+8))return 0;if((g.copyStackWord(s+8)&0xffffff)==${hex(tag)}&&++matches>1)return 0;}`,
        `return matches==0?g.readProvedCartWord(p,${hex(x.address)}):0;}`
    ].join("\n");
}
module.exports={prepareAbsent,sourceAbsent};
