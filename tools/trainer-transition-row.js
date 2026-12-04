"use strict";
const R=0x08000000,hex=n=>"0x"+(n>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>Number.isInteger(a)&&(a>=0x02000000&&a<=0x02040000-n||a>=0x03000000&&a<=0x03008000-n);

// Detached transition presentation bytes only. Ownership of the script
// command, trainer party, graphics and transition LUT is separate.
function prepare(rom,{party,handler,encounter}={},fence=()=>false){
    const parser=party?.parser??encounter?.quest?.motion?.parser,{base,end,runner}=parser??{},
        fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n,
        b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,v)=>!(p&1)&&fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    function cond(p,opcode){return fit(p,2)&&(h(p)&0xff00)===opcode?p+4+2*((h(p)<<24)>>24):-1;}
    if((party?party.kind!=="trainer-single-default-party-table"||party.trainerStride!==40||party.rows?.length!==3:
        encounter?.kind!=="rival-trainer-encounter"||encounter.tag!==handler||encounter.records?.length!==1||
        encounter.records[0].target!==handler||encounter.offset!==encounter.quest.frontier||encounter.frontier!==encounter.offset+1)||parser?.kind!=="trainer-battle-parser-mode9"||
        parser.records?.length!==3||parser.mode!==9||
        !Number.isInteger(handler)||!(handler&1)||!fit(base,end-base)||(base&3)||(end&3)||
        end-base<128||end-base>1024||!fit(runner,120)||typeof fence!=="function"||
        !ram(parser.modeRAM,2)||!ram(parser.descRows?.[1]?.dst,2)||party&&parser.descRows[1].dst!==party.opponent)return null;
    const opcodes=Array.from({length:(end-base)/4},(_,i)=>i).filter(i=>w(base+4*i)===handler);
    if(opcodes.length!==1)return null;
    const cmd=handler-1,start=bl(cmd+2),wrapper=bl(start+46),read=bl(wrapper+2),type=lit(start+2,4),
        getMode=bl(start+8),getFlags=bl(start+20),mode=lit(getMode,0),flags=lit(getFlags,0),
        opponent=lit(read+2,4),table=lit(read+14,1);
    if(!eq(cmd,[0xb500])||!eq(cmd+6,[0x2001,0xbc02,0x4708])||
        !eq(start,[0xb510])||!type||!ram(type.v,4)||(type.v&3)||type.v!==(party?.battle??encounter.native.battle)||
        !eq(start+4,[0x2008,0x6020])||!eq(getMode+2,[0x7800,0x4770])||mode?.v!==parser.modeRAM||
        !eq(start+12,[0x0600,0x0e00,0x2809])||cond(start+18,0xd100)!==start+40||
        !eq(getFlags+2,[0x8800,0x4770])||flags?.v!==parser.descRows?.[2]?.dst||
        !eq(start+24,[0x2103,0x4001,0x2900])||cond(start+30,0xd000)!==start+40||
        !eq(start+32,[0x6820,0x2110,0x4308,0x6020])||!lit(start+40,1)||!lit(start+42,0)||
        !eq(start+44,[0x6088])||!fit(bl(start+50),2)||
        !eq(start+54,[0xbc10,0xbc01,0x4700])||
        !eq(wrapper,[0xb500])||!eq(wrapper+6,[0x0600,0x0e00,0x2100])||!fit(bl(wrapper+12),2)||
        !eq(wrapper+16,[0x2007])||!eq(wrapper+22,[0x2009])||!eq(wrapper+28,[0xbc01,0x4700])||
        !eq(read,[0xb570])||opponent?.v!==parser.descRows[1].dst||!ram(opponent.v,2)||
        !eq(read+4,[0x8821,0x2080,0x00c0,0x4281])||!fit(cond(read+12,0xd000),4)||
        !table||(party&&table.v!==party.trainerBase)||(table.v&3)||!fit(table.v,40)||
        !eq(read+16,[0x8822,0x0090,0x1880,0x00c0,0x1840,0x7841,0x2957])||
        !eq(read+136,[0x295a])||cond(read+30,0xd100)!==read+136||
        cond(read+138,0xd100)!==read+144||
        !eq(read+144,[0x7e00,0x2501,0x2801,0xd100,0x2502])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const out=[],blocked=[[base,end-base],[runner-16,136],[cmd,12],[start,60],[wrapper,32],[read,160],
        [opponent.at,4],[table.at,4],[type.at,4],...parser.records.map(r=>[r.offset,14])];
    if(encounter&&(encounter.native.transition!==wrapper||lit(start+40,1)?.v!==encounter.native.main||
        lit(start+42,0)?.v!==encounter.native.callback||encounter.records[0].opcode!==opcodes[0]))return null;
    const rows=party?.rows??parser.records.map(p=>({id:p.operands?.[1],row:table.v+40*p.operands?.[1],doubles:false}));
    for(const r of rows){
        const id=r.id,row=table.v+40*id,p=parser.records.find(p=>p.operands?.[1]===id);
        if(!p||p.operands?.[0]!==9||p.operands?.[2]!==3||!Number.isInteger(id)||id<1||id>1023||
            id===512||out.some(x=>x.id===id)||r.row!==row||!fit(row,40)||
            [[row+1,1],[row+24,1]].some(([a,n])=>fence(a,n)!==false||blocked.some(([x,m])=>over(a,n,x,m))))return null;
        const cls=b(row+1),duo=b(row+24);
        if(cls===0x57||cls===0x5a||duo!==0||r.doubles!==false)return null;
        out.push({id,row,classByte:cls,doubleByte:duo});
    }
    return {kind:"trainer-transition-row-bytes",party,encounter,table:table.v,opcode:opcodes[0],reader:read,opponent:opponent.v,
        mode:mode.v,flags:flags.v,battle:type.v,rows:out,
        readers:[{site:read+26,opcode:0x7841,reg:1,src:0,plus:1},{site:read+144,opcode:0x7e00,reg:0,src:0,plus:24}],
        links:[(wrapper+6)|1,(start+50)|1,(cmd+6)|1,(runner+110)|1],
        targets:[handler,start|1,wrapper|1,read|1]};
}
// Supply the original two bytes only inside the proved native call chain,
// with the independent mode9 script owner supplied by the caller.
function source(q,owner){
    if(q?.kind!=="trainer-transition-row-bytes"||typeof owner!=="string"||!owner.trim())return null;
    const [a,c]=q.readers;
    return [
        "static int trainerTransitionByte(Game g,int p,int site){int[] r=g.R;int sp=r[13],v;",
        `if(r[4]!=${hex(q.opponent)}||g.rb(${hex(q.mode)})!=9||
            g.rh(${hex(q.flags)})!=3||g.rw(${hex(q.battle)})!=24||!(${owner}))return -1;`,
        `if(r[14]!=${hex(q.links[0])}||(sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-32||sp>=0x03000000&&sp<=0x03008000-32))return -1;`,
        ...[12,16,24,28].map((o,i)=>`if(!g.copyStackWordAvailable(${o})||g.copyStackWord(${o})!=${hex(q.links[i])})return -1;`),
        ...(q.encounter?[`if(!g.copyStackWordAvailable(20)||g.copyStackWord(20)!=${hex(q.encounter.quest.ctx)})return -1;`]:[]),
        `int id=g.rh(${hex(q.opponent)});if(r[2]!=id)return -1;`,
        ...q.rows.map(r=>`if(id==${r.id}&&r[0]==${hex(r.row)}){
            if(site==${hex(a.site)}&&p==r[0]+1&&r[1]==${hex(q.table)}){v=${r.classByte};return g.readProvedCartByte(p,v);}
            if(site==${hex(c.site)}&&p==r[0]+24&&r[1]==${r.classByte}){
                return g.readProvedCartByte(p,${r.doubleByte});}}`),
        "return -1;}"
    ].join("\n");
}
module.exports={prepare,source};
