"use strict";
const hex=x=>"0x"+x.toString(16);
const R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Locate the ordinary clear-flag exit from a proved second fanfare.
// Nominate branch target identity, but do not publish its SETVAR/RETURN.
function discover(rom,{dialogue,fanfare}={},protect=()=>false){
    const intro=dialogue?.intro,a=dialogue?.approach,award=dialogue?.reward,removal=fanfare?.removal,
        {base,end,runner}=dialogue??{},offset=fanfare?.frontier,rows=fanfare?.records;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,v)=>!(p&1)&&fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    const cond=p=>p+4+2*((h(p)<<24)>>24);
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    if(dialogue?.kind!=="starter-rival-dialogue"||a?.kind!=="starter-rival-approach"||
        a.frontier!==dialogue.offset||a.reward!==award||award?.kind!=="starter-reward-suffix"||
        fanfare?.kind!=="rival-fanfare-reuse"||removal?.kind!=="rival-removal-state-proof"||removal.dialogue!==dialogue||
        !ram(removal.ctx,124)||(removal.ctx&3)||fanfare.ctx!==removal.ctx||!Array.isArray(rows)||rows.length!==2||fanfare.offset!==dialogue.frontier||
        ![a,award,fanfare,removal].every(x=>x.base===base&&x.end===end&&x.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(offset-4,20)||protect(offset,16)!==false)return null;
    const [play,wait]=rows,[oldPlay,oldWait]=award.records?.slice(4)??[];
    if(!oldPlay||!oldWait||play.offset!==offset-4||wait.offset!==offset-1||
        [play,wait].some((row,i)=>row?.kind!==["play-starter-fanfare","wait-starter-fanfare"][i]||row.opcode!==b(row.offset)||row.target!==target(row.offset)||
            row.target!==[oldPlay,oldWait][i].target)||
        play.params?.join()!=="2"||play.operands?.join()!==String(h(offset-3))||
        wait.params?.length!==0||wait.operands?.length!==0||
        wait.nativeYield?.tag!==oldWait.nativeYield?.tag||
        wait.nativeYield?.width!==14||!(wait.nativeYield.tag&1))return null;
    const [setAt,flagAt,branchAt,releaseAt,endAt,other]=[0,5,8,14,15,16].map(i=>offset+i);
    if(!fit(other,6)||b(branchAt+1)!==1||w(branchAt+2)!==other)return null;
    const [set,flag,branch,release,stop]=[setAt,flagAt,branchAt,releaseAt,endAt].map(p=>target(p)-1),
        priorSet=a.branches?.[0]?.selection?.records?.[2],selector=a.selector,
        variable=h(setAt+1),phase=h(setAt+3),flagId=h(flagAt+1),
        word=award.word,half=award.half,table=lit(branch+20,1),go=bl(branch+42),
        arena=lit(release+6,4),picked=lit(release+8,0),unlock=bl(release+2),
        busy=lit(unlock+14,1),endNative=bl(stop+2);
    if(new Set([set,flag,branch,release,stop]).size!==5||
        priorSet?.target!==set+1||priorSet.kind!=="var"||priorSet.operands?.[0]!==selector||
        variable<0x4000||variable>=0x8000||variable===selector||phase===0||
        !Number.isInteger(flagId)||flagId<1||flagId>=0x4000||
        h(other+1)===variable||target(other)!==set+1||
        !eq(set,[0xb530,0x1c05])||bl(set+4)!==half||!eq(set+8,[0x0400,0x0c00])||
        !fit(bl(set+12),2)||!eq(set+16,[0x1c04,0x1c28])||bl(set+20)!==half||
        !eq(set+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(flag,[0xb510,0x1c04])||bl(flag+4)!==half||!eq(flag+8,[0x0400,0x0c00])||
        !fit(bl(flag+12),2)||!eq(flag+16,[0x70a0,0x2000,0xbc10,0xbc02,0x4708])||
        !eq(branch,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28])||bl(branch+14)!==word||
        !eq(branch+18,[0x1c02])||!eq(branch+22,[0x0060,0x1900,0x78ab,0x18c0,0x1840,0x7800,
            0x2801,0xd103,0x1c28,0x1c11])||!eq(go,[0xb530,0x1c04,0x1c0d,0x68a1])||!fit(bl(go+8),2)||!eq(go+12,[0x60a5,0xbc30,0xbc01,0x4700])||
        !eq(branch+46,[0x2000,0xbc30,0xbc02,0x4708])||!table||!fit(table.v,18)||
        ![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(table.v+i)===v)||
        !arena||arena.v!==a.branches?.[0]?.stream?.object?.arena||!ram(arena.v,576)||!picked||!ram(picked.v,1)||
        !eq(release,[0xb510])||!eq(release+10,[0x7801,0x00c8,0x1840,0x0080,0x1901,0x7808,0x07c0,0x2800,
            0xd002,0x1c08])||!eq(release+34,[0x20ff,0x2100,0x2200])||
        !eq(release+44,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080,0x1900])||
        bl(release+30)!==bl(release+58)||![30,40,62,66].every(i=>fit(bl(release+i),2))||
        !eq(release+70,[0x2000,0xbc10,0xbc02,0x4708])||
        !eq(unlock,[0xb500])||!fit(bl(unlock+2),2)||!eq(unlock+6,[0x2000,0x2101])||
        !fit(bl(unlock+10),2)||!busy||!ram(busy.v,1)||!eq(unlock+16,[0x2000,0x7008,0xbc01,0x4700])||
        !eq(stop,[0xb500])||!eq(stop+6,[0x2000,0xbc02,0x4708])||
        !eq(endNative,[0x2100,0x7041,0x6081,0x4770]))return null;
    const getter=bl(flag+12),ptr=bl(getter+8),normal=fit(ptr+32,2)?cond(ptr+32):0,
        mode=lit(ptr+22,0),save=lit(normal,0);
    if(!eq(getter,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(getter+12,[0x2800,0xd009,0x7800,0x2107,0x4021,0x4108,0x2101,0x4008,0x2800,0xd001,0x2001,0xe000,0x2000,
            0xbc10,0xbc02,0x4708])||
        !eq(ptr,[0xb570,0x0405,0x0c2c,0x1c26,0x2c00,0xd101,0x2000])||
        lit(ptr+16,0)?.v!==0x3fff||!eq(ptr+18,[0x4284,0xd842])||
        !mode||mode.v!==removal.mode||!ram(mode.v,1)||!eq(ptr+24,[0x7800,0x2801,0xd008,0x2801])||
        (h(ptr+32)&0xff00)!==0xdd00||normal<ptr+40||normal>ptr+200||
        !save||save.v!==removal.n?.save||!ram(save.v,4)||(save.v&3)||!eq(normal+2,[0x08f1])||
        !fit(normal+4,4)||(h(normal+4)&0xff00)!==0x2300||
        (h(normal+6)&0xf83f)!==0x001b||!eq(normal+8,[0x18c9,0x6800])||!fit(normal+12,2)||(h(normal+12)&0xf800)!==0xe000||!eq(normal+16+2*((h(normal+12)<<21)>>21),[0x1840,0xbc70,0xbc02,0x4708]))return null;
    const flagBase=(h(normal+4)&255)*2**((h(normal+6)>>>6)&31),flagOffset=flagBase+(flagId>>>3),
        flagMask=1<<(flagId&7);
    if(!Number.isInteger(flagOffset)||flagOffset<4||flagOffset>=0x6000||
        flagBase+(removal.flag>>>3)!==removal.flagOffset||
        flagId===removal.flag||flagId===removal.custody?.flag)return null;
    if([[base,end-base],[runner-16,136],[half,22],[word,48],[set,34],[flag,26],[branch,54],[table.v,18],[table.at,4],
        [getter,44],[ptr,184],[mode.at,4],[save.at,4],[release,78],[arena.at,4],[picked.at,4],[unlock,24],[busy.at,4],[stop,12],[endNative,8],
        [intro?.child,8],[dialogue.offset,dialogue.frontier-dialogue.offset]].some(([p,n])=>over(offset,16,p,n)))return null;
    const rec=(p,kind,params,operands)=>({offset:p,opcode:b(p),target:target(p),kind,params,operands});
    // CALL_IF stores the already decoded continuation, then enters a
    // nested VM with one frame. RETURN pops that original caller.
    const secondary=h(other+1),secondaryValue=h(other+3),ret=target(other+5)-1,takeEnd=other+6,
        nativeRet=bl(ret+2),pop=bl(nativeRet+4),push=bl(go+8);
    const taken=protect(other,6)===false&&secondary>=0x4000&&secondary<0x8000&&
        ![variable,selector].includes(secondary)&&secondaryValue===1&&target(other)===set+1&&
        eq(push,[0xb500,0x1c02,0x1c0b,0x7811,0x1c48,0x2813,0xdc09,0x0088,0x1c11,0x310c,0x1809,0x600b,0x7810,0x3001,0x7010,0x2000,0xe000,0x2001,0xbc02,0x4708])&&
        eq(ret,[0xb500])&&eq(ret+6,[0x2000,0xbc02,0x4708])&&
        eq(nativeRet,[0xb510,0x1c04])&&eq(nativeRet+8,[0x60a0,0xbc10,0xbc01,0x4700])&&
        eq(pop,[0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010,0x7811,0x0089,0x1c10,
            0x300c,0x1840,0x6800,0xe000,0x2000,0xbc02,0x4708])&&
        ![[base,end-base],[runner-16,136],[table.v,18],[set,34],[ret,12],[nativeRet,16],[pop,34],[push,40]]
            .some(([p,n])=>over(other,6,p,n))?
        {offset:other,frontier:takeEnd,resume:releaseAt,variable:secondary,value:secondaryValue,
            records:[rec(other,"var",[2,2],[secondary,secondaryValue]),rec(other+5,"return",[],[])],targets:[set+1,ret+1]}:null;
    return {kind:"starter-rival-field-release",dialogue,fanfare,removal,ctx:removal.ctx,base,end,runner,offset,frontier:other,
        phase:{variable,value:phase},taken,flag:{id:flagId,resultOffset:2,requiredClear:0,offset:flagOffset,mask:flagMask,mode:mode.v,save:save.v},excludedBranch:other,
        conditionRead:{site:branch+32,bank:table.v+3,zero:0,one:taken?1:undefined,reg:0,src:0,
            lr:(branch+18)|1,runnerReturn:(runner+110)|1,cursor:releaseAt},
        release:{at:release,arena:arena.v,picked:picked.v,busy:busy.v},
        records:[rec(setAt,"var",[2,2],[variable,phase]),rec(flagAt,"checkflag",[2],[flagId]),
            rec(branchAt,"call-if",[1,4],[1,other]),rec(releaseAt,"release-map-actors",[],[]),rec(endAt,"end",[],[])],
        targets:[set+1,flag+1,branch+1,release+1,stop+1]};
}
function emitGate(q,award,flagState="clear"){
    if(!["clear","set"].includes(flagState))return null;
    return require("./script-rival-removal-proof").emitGate(q?.removal,flagState==="set"?"release-set":"release",award,q);
}
function conditionSite(q,owner,setOwner){
    const c=q?.conditionRead,set=setOwner!==undefined;
    if(q?.kind!=="starter-rival-field-release"||typeof owner!=="string"||!owner.trim()||
        c?.cursor!==q.records?.[3]?.offset||c.zero!==0||c.reg!==0||c.src!==0||
        (set&&(typeof setOwner!=="string"||!setOwner.trim()||!q.taken||c.one!==1)))return null;
    const header=`{int p=R[0],d=${hex(q.ctx)}-R[13],v=-1;if(R[2]==${hex(q.excludedBranch)}&&R[4]==1&&R[5]==${hex(q.ctx)}&&R[14]==${hex(c.lr)}&&g.copyStackWord(8)==${hex(c.runnerReturn)}&&g.copyStackWordAvailable(d)&&g.copyStackWordAvailable(d+8)&&g.copyStackWord(d+8)==${hex(c.cursor)}){`;
    const prove=(i,guard)=>`if(p==${hex(c.bank+i)}&&R[3]==${i}&&((g.copyStackWord(d)>>>16)&255)==${i}&&(${guard}))v=${i};`;
    return header+prove(0,owner)+(set?"else "+prove(1,setOwner):"")+"}R[0]=v<0?g.rb(p):g.readProvedCartByte(p,v);}";
}
module.exports={discover,emitGate,conditionSite};
