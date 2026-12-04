"use strict";
const R=0x08000000,hex=x=>"0x"+(x>>>0).toString(16);
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
const over=(a,n,b,m)=>a<b+m&&b<a+n;

function discover(rom,{dialogue,custody,context,placement}={},isProtected=()=>false){
    const {base,end,runner}=dialogue??{}, award=dialogue?.reward?.give,choice=award?.choice,n=choice?.native,a=dialogue?.approach,
        ctx=context?.ctx,previous=custody?.remove,records=dialogue?.records,remove=dialogue?.remove,state=records?.[4];
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const owns=(r,n)=>r&&fit(r.offset,n)&&r.opcode===b(r.offset)&&base+4*r.opcode<end&&
        r.target===w(base+4*r.opcode)&&(r.target&1);
    const start=remove?.offset,frontier=state?.offset+2;
    if(dialogue?.kind!=="starter-rival-dialogue"||award?.kind!=="starter-give-native"||
        dialogue.approach?.kind!=="starter-rival-approach"||a.frontier!==dialogue.offset||a.reward!==dialogue.reward||
        award.prior?.custody!==custody||custody?.kind!=="starter-post-remove-custody"||
        previous?.choice!==choice||choice?.kind!=="offline-object-choice-proof"||
        ![a,award,choice,previous,context,placement].every(q=>q?.base===base&&q.end===end&&q.runner===runner)||
        context.mode!==custody.scheduler||!ram(ctx,104)||(ctx&3)||!ram(n?.arena,576)||n.actorStride!==36||
        !ram(n.save,4)||(n.save&3)||n.overrideMagic!==0x33||!Number.isInteger(n.objectCount)||n.objectCount<4||n.objectCount>64||
        !Number.isInteger(n.templateOffset)||n.templateOffset<4||n.templateOffset>0x4000||
        !Number.isInteger(n.overrideMetaOffset)||n.overrideMetaOffset<n.templateOffset+n.objectCount*24||
        n.overrideMetaOffset>0x6000||((n.templateOffset|n.overrideMetaOffset)&3)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(runner-16,136)||
        !fit(start,5)||records?.length!==8||remove!==records[3]||remove.kind!=="remove-rival-starter-object"||
        start!==dialogue.intro?.continuation||start!==dialogue.offset+10||state.offset!==start+3||
        frontier!==dialogue.buffer?.offset||isProtected(start,5)!==false||
        !owns(remove,3)||remove.params?.join()!=="2"||remove.operands?.join()!==String(h(start+1))||
        !owns(state,2)||state.kind!=="save-replace-lifecycle-state"||state.params?.join()!=="1"||
        state.operands?.join()!=="3"||b(state.offset+1)!==3||
        state.target!==records[0].target||!owns(records[0],2)||records[0].offset!==dialogue.offset)return null;
    const old=placement.records?.[0],prev=previous.records?.[0],handler=remove.target-1,fn=bl(handler+26),
        half=bl(handler+2),getter=bl(handler+10),varPtr=bl(getter+8),save=lit(handler+18,1),
        arena=lit(fn+54,1),flagByActor=bl(fn+32),flagSet=bl(fn+40),flagPtr=bl(flagSet+8),del=bl(fn+58),
        actorResolver=bl(fn+18),role=a.streams?.[0]?.object;
    if(!owns(old,3)||old.kind!=="remove-lifecycle-live-object"||old.target!==remove.target||
        !owns(prev,3)||prev.kind!=="remove-selected-starter-object"||prev.target!==remove.target||
        half!==placement.half||half!==dialogue.reward.half||half!==previous.half||save?.v!==n.save||
        arena?.v!==n.arena||role?.arena!==n.arena||role.id!==a.id||!Number.isInteger(a.id)||a.id<1||a.id>254||
        bl(actorResolver+16)!==role.resolver||
        !eq(handler,[0xb500])||!eq(handler+6,[0x0400,0x0c00])||
        !eq(handler+14,[0x0600,0x0e00])||!eq(handler+20,[0x680a,0x7951,0x7912])||
        !eq(handler+30,[0x2000,0xbc02,0x4708])||
        !eq(getter,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(getter+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(fn,[0xb500,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b])||
        !eq(fn+22,[0x0600,0x2800,0xd110,0x4668,0x7800])||
        !eq(fn+36,[0x0400,0x0c00])||!eq(fn+44,[0x4668,0x7801,0x00c8,0x1840,0x0080])||
        !eq(fn+56,[0x1840])||!eq(fn+62,[0xb001,0xbc01,0x4700])||
        !eq(actorResolver,[0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12])||
        !eq(actorResolver+20,[0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001,0xbc10,0xbc02,0x4708])||
        lit(flagByActor+6,1)?.v!==n.arena||!eq(flagByActor,[0xb500,0x0600,0x0e00])||
        !eq(flagByActor+8,[0x00c2,0x1812,0x0092,0x1852,0x7a10,0x7a51,0x7a92])||!fit(bl(flagByActor+22),2)||
        !eq(flagByActor+26,[0x0400,0x0c00,0xbc02,0x4708])||
        !eq(del,[0xb500,0x7802,0x2102,0x4249,0x4011,0x7001])||!fit(bl(del+12),2)||!eq(del+16,[0xbc01,0x4700]))return null;
    const mode=lit(varPtr+30,0)?.v,cond=p=>p+4+((h(p)<<24)>>23),stateFn=state.target-1,
        savedState=lit(stateFn,2)?.v,liveState=lit(stateFn+2,3)?.v;
    if(!fit(varPtr+40,2)||!fit(flagPtr+32,2)||(h(varPtr+40)&0xff00)!==0xdd00||(h(flagPtr+32)&0xff00)!==0xdd00||
        !eq(varPtr,[0xb570,0x0400,0x0c04,0x1c26])||lit(varPtr+8,0)?.v!==0x3fff||
        !eq(varPtr+10,[0x4284,0xd804,0x2000])||!eq(varPtr+24,[0x0420,0x2800,0xdb4c])||
        !eq(varPtr+32,[0x7800,0x2801,0xd006,0x2801])||mode!==custody.mode||!ram(mode,1)||
        !eq(flagSet,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(flagSet+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,
            0x2000,0xbc10,0xbc02,0x4708])||
        !eq(flagPtr,[0xb570,0x0405,0x0c2c,0x1c26,0x2c00,0xd101,0x2000])||lit(flagPtr+16,0)?.v!==0x3fff||
        !eq(flagPtr+18,[0x4284,0xd842])||!eq(flagPtr+24,[0x7800,0x2801,0xd008,0x2801])||lit(flagPtr+22,0)?.v!==mode||
        !ram(liveState,4)||(liveState&1)||savedState!==liveState+2||
        !eq(stateFn+4,[0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770])||
        dialogue.stateRead?.at!==stateFn+10||dialogue.stateRead.reg!==2||dialogue.stateRead.src!==1)return null;
    const v=cond(varPtr+40),f=cond(flagPtr+32);
    if(v<varPtr+48||v>varPtr+200||f<flagPtr+40||f>flagPtr+200||
        lit(v,0)?.v!==n.save||!eq(v+2,[0x0071])||!eq(v+6,[0x1889,0x6800,0x1840])||
        lit(f,0)?.v!==n.save||!eq(f+2,[0x08f1])||!fit(f+4,4)||(h(f+4)&0xff00)!==0x2300||
        (h(f+6)&0xf83f)!==0x001b||!eq(f+8,[0x18c9,0x6800]))return null;
    const bias=lit(v+4,2)?.v|0,flagBase=(h(f+4)&255)*2**((h(f+6)>>>6)&31),
        idVar=remove.operands[0],spVar=dialogue.buffer?.operands?.[1],objectOffset=2*idVar+bias,speciesOffset=2*spVar+bias;
    if(bias!==-0x7000||![idVar,spVar].every(x=>Number.isInteger(x)&&x>=0x4000&&x<0x8000)||
        new Set([idVar,spVar,a.selector]).size!==3||
        ![objectOffset,speciesOffset].every(x=>x>=4&&x<0x6000)||flagBase<4||flagBase>=0x6000)return null;
    const possible=dialogue.alternatives?.filter(x=>x.selector===custody.selector),branch=a.branches?.filter(x=>x.selection===custody.row&&x.selector===custody.selector),
        selected=possible?.[0],row=selected?.row,id=selected?.object,flag=selected?.hideFlag,source=custody.row;
    const objs=fit(choice.events,20)?w(choice.events+4):0,count=fit(choice.events,20)?b(choice.events):0;
    if(possible?.length!==1||branch?.length!==1||!choice.rows?.includes(row)||!choice.rows.includes(source)||row===source||
        !Number.isInteger(id)||id<1||id>254||id===a.id||id!==row.localId||
        flag===custody.flag||!Number.isInteger(flag)||flag<1||flag>=0x4000||
        count!==n.objectCount||!fit(objs,24*count)||!fit(row.row,24)||row.row<objs||row.row>=objs+24*count||
        (row.row-objs)%24||Array.from({length:count},(_,i)=>objs+24*i).filter(p=>b(p)===id).length!==1||
        b(row.row)!==id||w(row.row+16)!==row.root||h(row.row+20)!==flag||row.records?.[3]?.operands?.[1]!==selected.species)return null;
    const setSpecies=source.records?.[4],setObject=source.records?.[5];
    if(!owns(setSpecies,5)||!owns(setObject,5)||bl(setObject.target-1+12)!==varPtr||
        setSpecies.target!==setObject.target||setSpecies.kind!=="var"||setObject.kind!=="var"||
        setSpecies.offset<source.root||setSpecies.offset+5!==setObject.offset||setObject.offset+5>source.frontier||
        h(setSpecies.offset+1)!==spVar||h(setSpecies.offset+3)!==selected.species||
        h(setObject.offset+1)!==idVar||h(setObject.offset+3)!==id||
        !Number.isInteger(selected.species)||selected.species<1||selected.species>412)return null;
    const flagOffset=flagBase+(flag>>>3);
    if(!Number.isInteger(flagOffset)||flagOffset<4||flagOffset>=0x6000||
        [[base,end-base],[runner-16,136],[choice.events,20],[objs,count*24],[handler,36],[getter,28],[varPtr,184],[flagPtr,184],
            [stateFn,22],[fn,68],[del,20]].some(([p,n])=>over(start,5,p,n)))return null;
    // A failed or fenced later renderer must not erase the independently
    // proved REMOVE + C7. Nominate the two subsequent native phases in
    // order; no stage includes its following opcode or owns any text.
    const buffer=dialogue.buffer,mp=records[6],wp=records[7],
        bufferPeer=dialogue.reward.buffer,messagePeer=dialogue.reward.records?.[2],waitPeer=dialogue.reward.records?.[3];
    const followup={buffer:null,message:null};
    if(buffer===records[5]&&buffer?.kind==="buffer-rival-starter-species"&&owns(buffer,4)&&buffer.params?.join()==="1,2"&&
        buffer.operands?.join()===[0,spVar].join()&&b(frontier+1)===0&&h(frontier+2)===spVar&&
        bufferPeer===dialogue.reward.records?.[1]&&bufferPeer?.kind==="buffer-starter-species"&&
        bufferPeer.target===buffer.target&&bufferPeer.operands?.[0]===0&&bufferPeer.operands?.[1]!==spVar&&
        isProtected(frontier,4)===false){
        followup.buffer={records:[buffer],lo:frontier,hi:frontier+3};
        const messageAt=frontier+4,waitAt=messageAt+5,source=mp?.operands?.[0],direct=dialogue.direct,body=dialogue.directText;
        if(owns(mp,5)&&owns(wp,1)&&mp.kind==="message"&&wp.kind==="message-wait"&&
            mp.offset===messageAt&&wp.offset===waitAt&&dialogue.frontier===waitAt+1&&
            mp.params?.join()==="4"&&mp.operands?.length===1&&wp.params?.length===0&&wp.operands?.length===0&&
            messagePeer?.kind==="message"&&waitPeer?.kind==="message-wait"&&
            mp.target===messagePeer.target&&wp.target===waitPeer.target&&wp.nativeYield===waitPeer.nativeYield&&
            wp.nativeYield?.width===26&&(wp.nativeYield.tag&1)&&fit(wp.nativeYield.tag-1,26)&&
            fit(source,1)&&w(messageAt+1)===source&&direct?.offset===messageAt&&direct.cursor===waitAt&&direct.source===source&&
            body?.source===source&&body.placeholders?.join()==="6,2"&&fit(source,body.width)&&body.end===source+body.width&&
            !over(source,body.width,frontier,10)&&isProtected(messageAt,6)===false){
            // During native direct expansion, the original VM is parked at
            // the WAITMESSAGE opcode. Include it, not the following fanfare.
            followup.message={records:[mp,wp],lo:messageAt,hi:waitAt};
        }
    }
    return {kind:"rival-removal-state-proof",dialogue,custody,ctx,base,end,runner,offset:start,frontier,records:[remove,state],followup,
        n,actor:id,rival:a.id,row,tag:id|(choice.number<<8)|(choice.group<<16),
        rivalTag:a.id|(choice.number<<8)|(choice.group<<16),
        overrideTag:(n.overrideMagic|(choice.group<<8)|(choice.number<<16)|(id<<24))>>>0,
        objectOffset,speciesOffset,species:selected.species,flag,flagOffset,flagMask:1<<(flag&7),mode,
        stateRead:{...dialogue.stateRead,cursor:state.offset+1,opcode:0x780a,old:savedState,live:liveState}};
}

function emitGate(q,phase,award,extension){
    if(q?.kind!=="rival-removal-state-proof"||!["remove","state","buffer","message","fanfare","release","release-set"].includes(phase)||typeof award!=="function")return null;
    const {n,ctx,tag,rivalTag,row,objectOffset,speciesOffset,flagOffset,flagMask,overrideTag}=q,
        limit=Math.max(n.overrideMetaOffset+4,n.templateOffset+24*n.objectCount,objectOffset+2,speciesOffset+2,flagOffset+1),
        post=phase!=="remove",next=q.followup?.[phase];
    if(phase==="buffer"||phase==="message"){
        const d=q.dialogue, expected=phase==="buffer"?[d?.buffer]:d?.records?.slice(6,8);
        if(!next||!expected||next.records?.length!==expected.length||next.records.some((r,i)=>r!==expected[i])||
            next.lo!==(phase==="buffer"?q.frontier:d.direct?.offset)||
            next.hi!==(phase==="buffer"?q.frontier+3:d.direct?.cursor))return null;
    }
    if(phase==="fanfare"&&(extension?.kind!=="rival-fanfare-reuse"||extension.removal!==q||
        extension.ctx!==ctx||!["base","end","runner"].every(k=>extension[k]===q[k])||
        extension.offset!==q.dialogue.frontier||extension.offset!==q.followup?.message?.hi+1||
        extension.frontier!==extension.offset+4||extension.heldCursor!==extension.offset+3||
        extension.records?.length!==2||extension.records[0]?.offset!==extension.offset||
        extension.records[0].kind!=="play-starter-fanfare"||extension.records[0].params?.join()!=="2"||
        extension.records[0].operands?.join()!==String(extension.first?.song)||
        extension.records[1]?.offset!==extension.heldCursor||extension.records[1].kind!=="wait-starter-fanfare"||
        extension.records[1].params?.length!==0||extension.records[1].operands?.length!==0))return null;
    const releasing=phase==="release"||phase==="release-set",isSet=phase==="release-set",
        final=releasing?extension:null,f=final?.flag,taken=isSet?final?.taken:null;
    if(releasing&&(final?.kind!=="starter-rival-field-release"||final.removal!==q||
        final.fanfare?.removal!==q||final.fanfare.frontier!==final.offset||final.dialogue!==q.dialogue||
        final.ctx!==ctx||!["base","end","runner"].every(k=>final[k]===q[k])||
        final.records?.length!==5||!final.records.every((r,i)=>r.offset===final.offset+[0,5,8,14,15][i])||
        final.frontier!==final.offset+16||!Number.isInteger(f?.offset)||f.offset<4||f.offset>=0x6000||
        !Number.isInteger(f.id)||f.id===q.flag||f.id===q.custody?.flag||
        f.mask!==(1<<(f.id&7))||f.offset-(f.id>>>3)!==q.flagOffset-(q.flag>>>3)||
        f.mode!==q.mode||f.save!==n.save||f.requiredClear!==0))return null;
    if(isSet&&(!taken||taken.offset!==final.excludedBranch||taken.offset!==final.frontier||
        taken.resume!==final.records[3].offset||taken.frontier!==taken.offset+6||
        taken.records?.length!==2||taken.records[0]?.offset!==taken.offset||taken.records[1]?.offset!==taken.offset+5||
        taken.records[0].kind!=="var"||taken.records[0].params?.join()!=="2,2"||
        taken.records[0].operands?.join()!==[taken.variable,1].join()||taken.value!==1||
        taken.records[1].kind!=="return"||taken.records[1].params?.length!==0||taken.records[1].operands?.length!==0))return null;
    const [lo,hi]=final?[final.offset,final.frontier-1]:phase==="remove"?[q.offset,q.offset+2]:phase==="state"?
        [q.records[1].offset,q.stateRead.cursor]:phase==="fanfare"?[extension.offset,extension.heldCursor]:[next.lo,next.hi];
    return name=>{
        if(!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))throw new TypeError("invalid rival removal owner");
        return award(name+"Award")+"\n"+[
            `private static boolean ${name}(Game g){int sp=g.R[13],d=${hex(ctx)}-sp;`,
            `if(!${name}Award(g)||!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||!g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96)||`,
            `g.copyStackWord(d+92)!=${hex(q.base)}||g.copyStackWord(d+96)!=${hex(q.end)})return false;`,
            `int pc=g.copyStackWord(d+8),vm=g.copyStackWord(d)&65535;if(!g.copyStackWordAvailable(${hex(n.save)}-sp))return false;`,
            ...(taken?[
                `if(vm==256){if(pc<${hex(lo)}||pc>${hex(hi)})return false;}`,
                `else if(vm==257){if(pc<${hex(taken.offset)}||pc>=${hex(taken.frontier)}||!g.copyStackWordAvailable(d+12)||g.copyStackWord(d+12)!=${hex(taken.resume)})return false;}`,
                "else return false;"
            ]:[`if(vm!=256||pc<${hex(lo)}||pc>${hex(hi)})return false;`]),
            `int s=g.copyStackWord(${hex(n.save)}-sp);if((s&3)!=0||s<0x02000000||s>0x02040000-${Math.max(limit,f?f.offset+1:0)}||`,
            `!g.copyStackWordAvailable(((s+${objectOffset})&~3)-sp)||!g.copyStackWordAvailable(((s+${speciesOffset})&~3)-sp)||
            !g.copyStackWordAvailable(((s+${flagOffset})&~3)-sp)||`,
            `g.rb(${hex(q.mode)})!=0||g.rh(s+${objectOffset})!=${q.actor}||g.rh(s+${speciesOffset})!=${q.species}||`,
            `(g.rb(s+${flagOffset})&${flagMask})!=${post?flagMask:0}||!g.copyStackWordAvailable(s+${n.overrideMetaOffset}-sp)||`,
            `g.copyStackWord(s+${n.overrideMetaOffset}-sp)==${hex(overrideTag)})return false;`,
            ...(f?[`if(!g.copyStackWordAvailable(((s+${f.offset})&~3)-sp)||(g.rb(s+${f.offset})&${f.mask})!=${isSet?f.mask:0})return false;`]:[]),
            `int matches=0;for(int i=0;i<${n.objectCount};i++){int a=s+${n.templateOffset}+24*i-sp;`,
            "if(!g.copyStackWordAvailable(a))return false;",
            `if((g.copyStackWord(a)&255)!=${q.actor})continue;`,
            `if(++matches!=1||!g.copyStackWordAvailable(a+16)||!g.copyStackWordAvailable(a+20)||g.copyStackWord(a+16)!=${hex(row.root)}||`,
            `(g.copyStackWord(a+20)&65535)!=${q.flag})return false;}`,
            `int balls=0,rivals=0;for(int i=0;i<16;i++){int a=${hex(n.arena)}+36*i-sp;`,
            "if(!g.copyStackWordAvailable(a))return false;if((g.copyStackWord(a)&1)==0)continue;",
            "if(!g.copyStackWordAvailable(a+8))return false;int t=g.copyStackWord(a+8)&0xffffff;",
            `if(t==${hex(tag)})balls++;else if(t==${hex(rivalTag)})rivals++;}`,
            `return matches==1&&balls==${post?0:1}&&rivals==1;}`
        ].join("\n");
    };
}
module.exports={discover,emitGate};
