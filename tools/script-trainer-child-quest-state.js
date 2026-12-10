"use strict";
const R=0x08000000,hex=x=>"0x"+(x>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>Number.isInteger(a)&&(a>=0x02000000&&a<=0x02040000-n||a>=0x03000000&&a<=0x03008000-n);

// Preserve both original results of the mode-9 Quest Log test. Neither
// branch target, music, nor battle start is owned by this receipt.
function prepare(rom,{motion,music,existingCondition}={},fence=()=>false){
    const {base,end,runner,ctx}=motion??{},before=music?.records?.length===1?music.records[0]:music,
        start=motion?.frontier+3,check=start+3,branch=start+8,frontier=start+14,
        fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n,
        b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const eq=(p,v)=>!(p&1)&&fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    if(motion?.kind!=="trainer-child-motion-absent"||motion.offset!==motion.parser?.child||
        motion.parser.mode!==9||motion.frontier!==motion.offset+10||!ram(ctx,124)||(ctx&3)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(runner-16,136)||
        !fit(start-3,17)||typeof fence!=="function"||fence(start,14)!==false||
        (music!==before&&(music.absent!==motion||music.parser!==motion.parser||
            music.offset!==motion.frontier||music.frontier!==start))||
        before?.offset!==motion.frontier||before.opcode!==b(before.offset)||before.target!==target(start)||
        before.target!==target(before.offset)||before.params?.join()!=="2"||before.operands?.join()!=="56"||h(before.offset+1)!==56||
        h(start+1)!==0x187||h(check+1)!==0x800d||h(check+3)!==2||b(branch+1)!==1)return null;
    const s=target(start)-1,cmp=target(check)-1,go=target(branch)-1,branchTo=w(branch+2),
        half=bl(s+2),first=lit(s+10,1),last=lit(s+14,0),cell=first?.v+4*0x187,leaf=fit(cell,4)?w(cell)-1:-1,
        dst=lit(leaf,0),src=lit(leaf+2,1),varPtr=bl(cmp+12),compare=bl(cmp+32),word=bl(go+14),
        cond=lit(go+20,1),jump=bl(go+42);
    if(!fit(branchTo,1)||over(branchTo,1,start-3,17)||!eq(s,[0xb500])||
        !eq(s+6,[0x0400,0x0b80])||!eq(s+12,[0x1841])||!eq(s+16,[0x4281,0xd207,0x6808])||
        !eq(bl(s+22),[0x4700])||!eq(s+26,[0xe009])||!eq(s+48,[0x2000,0xbc02,0x4708])||
        !first||!last||first.v<end||(first.v&3)||(last.v&3)||last.v-first.v>2048||!fit(first.v,last.v-first.v)||
        !fit(cell,4)||cell>=last.v||!(w(cell)&1)||
        !dst||!src||!ram(dst.v,2)||(dst.v&1)||!ram(src.v,1)||over(dst.v,2,src.v,1)||
        !eq(leaf+4,[0x7809,0x8001,0x4770])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(cmp,[0xb530,0x1c04])||bl(cmp+4)!==half||bl(cmp+20)!==half||
        !eq(cmp+8,[0x0400,0x0c00])||!eq(cmp+16,[0x8805,0x1c20])||
        !eq(cmp+24,[0x1c01,0x0409,0x0c09,0x1c28])||!eq(cmp+36,[0x70a0,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(compare,[0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,0x4288,0xd001,
            0x2002,0xe000,0x2001,0xbc02,0x4708])||
        !eq(varPtr,[0xb570,0x0400,0x0c04,0x1c26])||lit(varPtr+8,0)?.v!==0x3fff||
        !eq(varPtr+10,[0x4284,0xd804,0x2000])||!eq(varPtr+24,[0x0420,0x2800])||
        !fit(varPtr+28,2)||(h(varPtr+28)&0xff00)!==0xdb00||
        !eq(go,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28])||
        !fit(word,4)||!eq(go+18,[0x1c02])||
        !eq(go+22,[0x0060,0x1900,0x78ab,0x18c0,0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11])||
        !eq(jump,[0x6081,0x4770])||!eq(go+46,[0x2000,0xbc30,0xbc02,0x4708])||
        !cond||!fit(cond.v,18)||![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(cond.v+i)===v))return null;
    const high=varPtr+32+((h(varPtr+28)<<24)>>23),vars=lit(high,0),bias=lit(high+2,3),vcell=vars?.v+4*13;
    if(!vars||(vars.v&3)||vars.v<end||bias?.v!==0xffff8000||
        !eq(high+4,[0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708])||
        !fit(vcell,4)||vcell>=first.v||w(vcell)!==dst.v||motion.reader?.site!==high+10||
        motion.reader.cell!==vars.v+4*15||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const spans=[[base,end-base],[runner-16,136],[start,14],[s,54],[leaf,10],[half,22],[cmp,46],
        [compare,32],[varPtr,high-varPtr+18],[go,54],[word,44],[jump,4]],
        data=[[cell,4],[vcell,4],[cond.v+3,3]];
    const branchShared=typeof existingCondition==="function"&&
        existingCondition({site:go+32,bank:cond.v+3,values:[0,1,0]})===true;
    if(data.some(([p,n],i)=>(!(i===2&&branchShared)&&fence(p,n)!==false)||
        [...spans,...data.slice(0,i)].some(([q,m])=>over(p,n,q,m))))return null;
    const rec=(p,kind,params,operands)=>({offset:p,opcode:b(p),target:target(p),kind,params,operands});
    return {kind:"trainer-child-quest-state",motion,music,base,end,runner,ctx,offset:start,frontier,taken:branchTo,
        state:src.v,result:dst.v,branchShared,
        readers:{
            special:{at:s+20,cell,value:leaf|1,cursor:check,lr:(s+6)|1},
            variable:{at:high+10,cell:vcell,value:dst.v,cursor:check+3,lr:(cmp+16)|1},
            branch:{at:go+32,bank:cond.v+3,cursor:frontier,lr:(go+18)|1}
        },
        records:[rec(start,"special",[2],[0x187]),rec(check,"compare",[2,2],[0x800d,2]),rec(branch,"goto-if",[1,4],[1,branchTo])],
        targets:[s|1,leaf|1,cmp|1,go|1]};
}
function source(q,owner){
    if(q?.kind!=="trainer-child-quest-state"||typeof owner!=="string"||!owner.trim())return null;
    const {special:s,variable:v,branch:b}=q.readers,link=hex(q.runner+110|1),c=hex(q.ctx);
    return [
        "static int trainerChildQuestState(Game g,int p,int site){int[] r=g.R;int sp=r[13],d="+c+"-sp;",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-28||sp>=0x03000000&&sp<=0x03008000-28)||",
        `!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||!g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96)||`,
        `(g.copyStackWord(d)&65535)!=256||g.copyStackWord(d+92)!=${hex(q.base)}||g.copyStackWord(d+96)!=${hex(q.end)}||!(${owner}))return -1;`,
        "int pc=g.copyStackWord(d+8);",
        `if(site==${hex(s.at)}&&p==${hex(s.cell)}&&p==r[1]&&r[4]==${c}&&pc==${hex(s.cursor)}&&r[14]==${hex(s.lr)}&&
            g.copyStackWord(0)==${link})return g.readProvedCartWord(p,${hex(s.value)});`,
        `if(site==${hex(v.at)}&&p==${hex(v.cell)}&&p==r[1]&&r[4]==0x800d&&r[6]==0x800d&&pc==${hex(v.cursor)}&&
            r[14]==${hex(v.lr)}&&g.copyStackWord(0)==${c}&&g.copyStackWord(12)==${hex(v.lr)}&&g.copyStackWord(16)==${c}&&g.copyStackWord(24)==${link})
            return g.readProvedCartWord(p,${hex(v.value)});`,
        ...(q.branchShared?[]:[
        `if(site==${hex(b.at)}&&p==r[0]&&r[2]==${hex(q.taken)}&&r[4]==1&&r[5]==${c}&&pc==${hex(b.cursor)}&&
            r[14]==${hex(b.lr)}&&g.copyStackWord(8)==${link}){`,
        `int state=g.rb(${hex(q.state)}),result=g.rh(${hex(q.result)}),cmp=((g.copyStackWord(d)>>>16)&255);`,
        `if(result==state&&cmp==(result<2?0:result==2?1:2)&&r[3]==cmp&&p==${hex(b.bank)}+cmp)
            return g.readProvedCartByte(p,cmp==1?1:0);}`]),
        "return -1;}"
    ].join("\n");
}
// These are code discoveries only, not grants. All table/state ownership
// still requires prepare's independently proved motion and music receipts.
function nominate(rom,{engine,mode}={}){
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
      h=p=>rom.readUInt16LE(p-R),b=p=>rom.readUInt8(p-R),w=p=>rom.readUInt32LE(p-R),
      {base,end}=engine??{},child=mode?.child;
    if(!fit(base,end-base)||!(end>base)||!fit(child,28)||
       h(child+11)!==0x38||h(child+14)!==0x187||h(child+17)!==0x800d||h(child+19)!==2||
       b(child+22)!==1)return [];
    const handler=p=>{
        const cell=base+4*b(p);return cell<end&&fit(cell,4)?w(cell):0;
    },first=handler(child+10),next=handler(child+13),cmp=handler(child+16),go=handler(child+21);
    if(!first||first!==next||!(cmp&1)||!(go&1)||cmp===go||
       !fit(cmp-1,6)||!fit(go-1,8)||
       h(cmp-1)!==0xb530||h(cmp+1)!==0x1c04||
       h(go-1)!==0xb530||h(go+1)!==0x1c05||h(go+3)!==0x68a8||h(go+5)!==0x7804)return [];
    return [cmp,go];
}
module.exports={prepare,source,nominate};
