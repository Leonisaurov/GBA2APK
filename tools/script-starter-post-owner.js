"use strict";
const R=0x08000000,hex=x=>"0x"+(x>>>0).toString(16);
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// State witness only. It must be paired with a separately proved native
// successor and cannot establish by itself when or why a ball vanished.
function discover(rom,{choice,dispatch,remove}={}){
    const result=remove?.results,hide=remove?.hide;
    if(choice?.kind!=="offline-object-choice-proof"||dispatch?.choice!==choice||
        remove?.choice!==choice||hide?.choice!==choice||hide?.results!==result||hide.answer!==1||
        result?.kind!=="starter-choice-results")return null;
    const {base,end,runner,header,events,native:n,rows}=choice;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?w(at):-1;
    };
    const cond=p=>p+4+((h(p)<<24)>>23);
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const picked=dispatch.branches?.filter(q=>q.target===result.prompt?.offset),record=remove.records?.[0],
        id=picked?.[0]?.localId;
    if(![dispatch,remove,hide,result].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(header,28)||w(header+4)!==events||!fit(events,20)||
        !fit(hide.offset,4)||hide.offset!==result.yes?.target||hide.frontier!==remove.offset||
        remove.offset!==hide.offset+1||remove.frontier!==remove.offset+3||
        remove.records?.length!==1||record.kind!=="remove-selected-starter-object"||
        record.offset!==remove.offset||record.opcode!==b(record.offset)||record.target!==target(record.offset)||
        !(record.target&1)||record.operands?.[0]!==h(record.offset+1)||
        remove.reader?.addr!==n?.lastTalked||remove.reader?.result!==result.prompt?.result?.address||
        remove.reader?.scheduler!==result.prompt?.result?.schedulerState||
        !ram(remove.reader?.result,2)||!ram(remove.reader?.scheduler,1)||(remove.reader.result&1)||
        picked?.length!==1||!Number.isInteger(id)||id<1||id>254||rows?.length!==3||
        !ram(n.save,4)||!ram(n.headerRam,28)||!ram(n.lastTalked,2)||!ram(n.selectedSlot,1)||!ram(n.arena,576)||
        ((n.save|n.headerRam|n.arena)&3)||(n.lastTalked&1)||n.actorStride!==36||n.templateStride!==24||
        n.objectCount<4||n.objectCount>64||n.overrideMagic!==0x33||
        n.templateOffset<4||n.templateOffset>0x4000||n.overrideMetaOffset>0x6000||
        n.overrideMetaOffset<=n.templateOffset+24*n.objectCount||((n.templateOffset|n.overrideMetaOffset)&3))return null;
    const branch=picked[0],row=rows.find(q=>q.localId===id&&q.root===branch.root&&q.row===branch.row),
        objects=w(events+4),count=b(events),set=row?.records?.[2],species=row?.records?.[3];
    if(!row||count!==n.objectCount||!fit(objects,24*count)||!fit(row.row,24)||
        row.row<objects||row.row>=objects+24*count||(row.row-objects)%24!==0||b(row.row)!==id||
        w(row.row+16)!==row.root||!fit(set?.offset,5)||!fit(species?.offset,5)||
        set.offset!==row.root+2||species.offset!==set.offset+5||set.kind!=="var"||species.kind!=="var"||
        set.target!==species.target||set.target!==target(set.offset)||species.target!==target(species.offset)||
        set.operands?.[0]!==dispatch.variable||set.operands?.[0]!==h(set.offset+1)||
        branch.selector!==set.operands?.[1]||branch.selector!==h(set.offset+3)||
        species.operands?.[0]!==h(species.offset+1)||species.operands?.[1]!==h(species.offset+3))return null;
    const flag=h(row.row+20),selector=dispatch.variable,speciesVar=h(species.offset+1);
    if(!flag||flag>=0x4000||selector<0x4000||selector>=0x8000||
        speciesVar<0x4000||speciesVar>=0x8000||speciesVar===selector)return null;
    const removeNative=bl(record.target-1+26),flagSet=bl(removeNative+40),flagPtr=bl(flagSet+8),
        varPtr=bl(set.target-1+12);
    if(!eq(flagSet,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(flagSet+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,
            0x2000,0xbc10,0xbc02,0x4708])||
        !eq(flagPtr,[0xb570,0x0405,0x0c2c,0x1c26,0x2c00,0xd101,0x2000])||
        lit(flagPtr+16,0)!==0x3fff||!eq(flagPtr+18,[0x4284,0xd842])||
        !eq(flagPtr+24,[0x7800,0x2801,0xd008,0x2801])||
        !fit(flagPtr+32,2)||(h(flagPtr+32)&0xff00)!==0xdd00||
        !eq(varPtr,[0xb570,0x0400,0x0c04,0x1c26])||lit(varPtr+8,0)!==0x3fff||
        !eq(varPtr+10,[0x4284,0xd804,0x2000])||!eq(varPtr+24,[0x0420,0x2800])||
        !eq(varPtr+32,[0x7800,0x2801,0xd006,0x2801])||!fit(varPtr+40,2)||(h(varPtr+40)&0xff00)!==0xdd00)return null;
    const fm=lit(flagPtr+22,0),vm=lit(varPtr+30,0),f=cond(flagPtr+32),v=cond(varPtr+40);
    if(!ram(fm,1)||fm!==vm||f<flagPtr+40||f>flagPtr+200||v<varPtr+48||v>varPtr+200||
        lit(f,0)!==n.save||!eq(f+2,[0x08f1])||!fit(f+4,4)||(h(f+4)&0xff00)!==0x2300||
        (h(f+6)&0xf83f)!==0x001b||!eq(f+8,[0x18c9,0x6800])||
        lit(v,0)!==n.save||!eq(v+2,[0x0071])||!eq(v+6,[0x1889,0x6800,0x1840]))return null;
    const flagBase=(h(f+4)&255)*2**((h(f+6)>>>6)&31),varBias=lit(v+4,2)|0;
    const flagOffset=flagBase+(flag>>>3),varOffset=2*selector+varBias,spOffset=2*speciesVar+varBias;
    if(!Number.isInteger(flagBase)||flagBase<4||flagOffset>=0x6000||
        varOffset<4||varOffset>=0x6000||spOffset<4||spOffset>=0x6000||(varOffset&1)||(spOffset&1))return null;
    return {kind:"starter-post-remove-custody",remove,choice,row,branch,offset:remove.frontier,
        flag,flagOffset,flagMask:1<<(flag&7),selectorOffset:varOffset,speciesOffset:spOffset,
        selector:branch.selector,species:species.operands[1],mode:fm,result:remove.reader.result,scheduler:remove.reader.scheduler};
}

function custodyGate(q,result){
    if(q?.kind!=="starter-post-remove-custody")return null;
    const n=q.choice.native,id=q.row.localId,group=q.choice.group,num=q.choice.number,
        tag=hex(id|(num<<8)|(group<<16)),meta=hex((n.overrideMagic|(group<<8)|(num<<16)|(id<<24))>>>0),
        last=n.lastTalked&~3,sel=n.selectedSlot&~3,
        largest=Math.max(n.overrideMetaOffset+4,n.templateOffset+n.objectCount*24,q.flagOffset+1,
            q.selectorOffset+2,q.speciesOffset+2);
    const allowed=Array.isArray(result)?result:[result],lane="g.rh("+hex(q.result)+")";
    if(!allowed.length||allowed.some(v=>v!==0&&v!==1))return null;
    const predicate="("+allowed.map(v=>lane+"=="+v).join("||")+")";
    return name=>{
        if(!/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name))throw new TypeError("invalid post-remove owner");
        return [
            "private static boolean "+name+"(Game g){int sp=g.R[13];",
            "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203fffc||sp>=0x03000000&&sp<=0x03007ffc))return false;",
            "if(!g.copyStackWordAvailable("+hex(n.save)+"-sp)||!g.copyStackWordAvailable("+hex(n.headerRam+4)+"-sp)||",
            "   !g.copyStackWordAvailable("+hex(sel)+"-sp)||!g.copyStackWordAvailable("+hex(last)+"-sp))return false;",
            "int save=g.copyStackWord("+hex(n.save)+"-sp);",
            "if((save&3)!=0||save<0x02000000||save>0x02040000-"+largest+"||",
            "   !g.copyStackWordAvailable(save+4-sp)||(g.copyStackWord(save+4-sp)&65535)!="+hex(group|(num<<8))+"||",
            "   g.copyStackWord("+hex(n.headerRam+4)+"-sp)!="+hex(q.choice.events)+"||",
            "   ((g.copyStackWord("+hex(last)+"-sp)>>>"+8*(n.lastTalked&3)+")&65535)!="+id+")return false;",
            "int slot=(g.copyStackWord("+hex(sel)+"-sp)>>>"+8*(n.selectedSlot&3)+")&255;",
            "if(slot>=16)return false;",
            "for(int i=0;i<16;i++){int a="+hex(n.arena)+"+36*i;",
            "if(!g.copyStackWordAvailable(a-sp))return false;",
            "if((g.copyStackWord(a-sp)&1)==0)continue;",
            "if(i==slot||!g.copyStackWordAvailable(a+8-sp)||(g.copyStackWord(a+8-sp)&0xffffff)=="+tag+")return false;}",
            "if(!g.copyStackWordAvailable(save+"+n.overrideMetaOffset+"-sp)||g.copyStackWord(save+"+n.overrideMetaOffset+"-sp)=="+meta+")return false;",
            "int matched=0;for(int i=0;i<"+n.objectCount+";i++){int a=save+"+n.templateOffset+"+24*i;",
            "if(!g.copyStackWordAvailable(a-sp))return false;",
            "if((g.copyStackWord(a-sp)&255)!="+id+")continue;",
            "if(++matched!=1||!g.copyStackWordAvailable(a+16-sp)||!g.copyStackWordAvailable(a+20-sp)||",
            "g.copyStackWord(a+16-sp)!="+hex(q.row.root)+"||(g.copyStackWord(a+20-sp)&65535)!="+q.flag+")return false;}",
            "return matched==1&&g.rb("+hex(q.mode)+")==0&&g.rb("+hex(q.scheduler)+")==0&&"+predicate+"&&",
            "   (g.rb(save+"+q.flagOffset+")&"+q.flagMask+")!=0&&g.rh(save+"+q.selectorOffset+")=="+q.selector+
                "&&g.rh(save+"+q.speciesOffset+")=="+q.species+";}"
        ].join("\n");
    };
}
function emitGate(q){return custodyGate(q,1);}
function awardGate(q,give,result){
    const n=give?.native, award=give?.records?.[0],level=award?.operands?.[1];
    if(q?.kind!=="starter-post-remove-custody"||give?.kind!=="starter-give-native"||give.prior?.custody!==q||
        give.choice!==q.choice||give.yes?.prompt?.result?.address!==q.result||
        give.records.length!==1||award.kind!=="give-native-party-creature"||level!==5||
        !ram(n?.count,1)||!ram(n?.storage,100)||(n.storage&3)||n.count>=n.storage&&n.count<n.storage+100)return null;
    // GIVEMON overwrites the selection result. A successful party copy
    // returns 0; keep the original branch proof plus the now-live member.
    const selection=custodyGate(q,result),count=hex(n.count),memberLevel=hex(n.storage+84);
    return name=>selection(name+"Selection")+"\n"+
        "private static boolean "+name+"(Game g){return g.rb("+count+")==1&&g.rb("+memberLevel+")=="+level+
        "&&"+name+"Selection(g);}";
}
function emitAwardGate(q,give){return awardGate(q,give,0);}

// In the nickname-only corridor, preserve the original result lifecycle.
// 0 is still required on entry; a native menu may later return 0 or 1.
// Never allow its 0xff pending result or otherwise widen the reward owner.
function emitNicknameGate(q,give,nick,ctx,phase){
    const m=nick?.menu,n=nick?.outcome;
    if(nick?.kind!=="starter-nickname-no"||nick.reward?.give!==give||m?.offset!==nick.offset||
        n?.prompt!==m||nick.no?.target!==nick.close?.offset||nick.frontier!==nick.close.offset+1||
        !["base","end","runner"].every(k=>nick[k]===give[k]&&m[k]===give[k]&&n[k]===give[k])||
        !ram(ctx,104)||(ctx&3)||!["open","branch","close"].includes(phase)||
        !["address","width","task","schedulerState"].every(k=>m.result?.[k]===give.yes?.prompt?.result?.[k])||
        m.result?.address!==q.result||m.result?.schedulerState!==q.scheduler)return null;
    const custody=awardGate(q,give,phase==="branch"?[0,1]:0);
    if(!custody)return null;
    const inside=(lo,hi)=>"(pc>="+hex(lo)+"&&pc<="+hex(hi)+")",
        child=phase==="open"?inside(m.child,m.child+9):
            phase==="branch"?inside(m.child+9,m.child+10):null,
        main=phase==="open"?inside(m.offset,m.frontier):
            phase==="branch"?inside(n.offset,n.frontier):inside(nick.no.target,nick.frontier);
    return name=>custody(name+"Award")+"\n"+[
        "private static boolean "+name+"(Game g){int sp=g.R[13],d="+hex(ctx)+"-sp;",
        "if(!"+name+"Award(g)||!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||",
        "   !g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96))return false;",
        "int mode=g.copyStackWord(d),depth=mode&255,pc=g.copyStackWord(d+8);",
        "if((mode&0xff00)!=0x100||g.copyStackWord(d+92)!="+hex(nick.base)+"||g.copyStackWord(d+96)!="+hex(nick.end)+")return false;",
        "if(depth==0)return "+main+";",
        child?"return depth<=19&&"+child+"&&g.copyStackWordAvailable(d+8+4*depth)&&g.copyStackWord(d+8+4*depth)=="+hex(m.frontier)+";":"return false;",
        "}"
    ].join("\n");
}
// This is script-command custody only. Movement animation/WAIT task
// bytes may run while the VM sleeps and require their own reader proof.
function emitRivalApproachGate(q,give,approach,context,phase){
    const nick=approach?.nickname,n=q?.choice?.native,ctx=context?.ctx;
    if(approach?.kind!=="starter-rival-approach"||nick?.kind!=="starter-nickname-no"||
        approach.reward!==nick.reward||approach.reward?.give!==give||approach.offset!==nick.frontier||
        nick.no?.target!==nick.close?.offset||nick.frontier!==nick.close.offset+1||
        !["base","end","runner"].every(k=>approach[k]===give[k]&&nick[k]===give[k]&&context?.[k]===give[k])||
        !ram(ctx,124)||(ctx&3)||context.mode!==q?.scheduler||!["head","branch"].includes(phase)||
        approach.selector!==q.row?.records?.[2]?.operands?.[0]||
        approach.reward.records?.[0]?.operands?.[1]!==approach.selector||
        !Number.isInteger(approach.id)||approach.id<1||approach.id>254||q.row?.localId===approach.id||
        !ram(n?.arena,576)||n.actorStride!==36)return null;
    const paths=approach.branches;
    if(!Array.isArray(paths)||paths.length!==3||new Set(paths.map(x=>x.selector)).size!==3||
        paths.some(x=>x.stream?.object?.id!==approach.id||x.stream.object.arena!==n.arena||
            x.stream.object.mapGroup!==q.choice.group||x.stream.object.mapNumber!==q.choice.number||
            !Number.isInteger(x.start)||x.wait!==x.start+7||x.jump!==x.start+10||
            x.records?.length!==3||x.records[0].offset!==x.start||x.records[1].offset!==x.wait||
            x.records[2].offset!==x.jump||x.records[2].operands?.[0]!==approach.frontier||
            x.records.map(r=>r.kind).join()!=="apply-lifecycle-followup,wait-lifecycle-followup,goto-rival-dialogue"||
            x.records[0].operands?.[0]!==approach.id||x.records[1].operands?.[0]!==0))return null;
    const selected=paths.filter(x=>x.selector===q.selector&&x.selection===q.row),
        rows=approach.records?.slice(0,6);
    if(selected.length!==1||rows?.length!==6||
        rows.some((r,i)=>r.offset!==approach.offset+11*(i>>>1)+(i&1?5:0)||
            r.kind!==(i&1?"goto-rival-approach-if-equal":"compare-rival-approach-selector")||
            r.operands?.[0]!==((i&1)?1:approach.selector)||
            r.operands?.[1]!==((i&1)?paths[i>>>1].start:paths[i>>>1].selector)))return null;
    const pick=selected[0],lo=phase==="head"?approach.offset:pick.start,
        hi=phase==="head"?approach.offset+33:pick.jump+5,
        tag=hex(approach.id|(q.choice.number<<8)|(q.choice.group<<16)),guard=awardGate(q,give,0);
    if(!guard||!Number.isInteger(approach.frontier)||approach.frontier>=lo&&approach.frontier<=hi)return null;
    return name=>guard(name+"Award")+"\n"+[
        "private static boolean "+name+"(Game g){int sp=g.R[13],d="+hex(ctx)+"-sp;",
        "if(!"+name+"Award(g)||!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||",
        "   !g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96))return false;",
        "int pc=g.copyStackWord(d+8);if((g.copyStackWord(d)&65535)!=256||",
        "   g.copyStackWord(d+92)!="+hex(approach.base)+"||g.copyStackWord(d+96)!="+hex(approach.end)+"||",
        "   pc<"+hex(lo)+"||pc>"+hex(hi)+")return false;",
        "int rival=0;for(int i=0;i<16;i++){int a="+hex(n.arena)+"+36*i-sp;",
        "if(!g.copyStackWordAvailable(a))return false;if((g.copyStackWord(a)&1)==0)continue;",
        "if(!g.copyStackWordAvailable(a+8))return false;",
        "if((g.copyStackWord(a+8)&0xffffff)=="+tag+"&&++rival>1)return false;}",
        "return rival==1;}"
    ].join("\n");
}
// Only the native intro's root trio and original standard child. The
// continuation (object removal) and second message need separate owners.
function rivalIntroGate(q,give,dialogue,context,peek){
    const a=dialogue?.approach,intr=dialogue?.intro,r=dialogue?.records,n=q?.choice?.native,
        receipt=dialogue?.introText,ctx=context?.ctx,x=dialogue?.offset;
    if(dialogue?.kind!=="starter-rival-dialogue"||dialogue.reward!==a?.reward||
        !emitRivalApproachGate(q,give,a,context,"branch")||x!==a.frontier||
        !["base","end","runner"].every(k=>dialogue[k]===give[k]&&intr?.[k]===give[k])||
        !Array.isArray(r)||r.length!==8||!Array.isArray(intr.records)||intr.records.length!==6||
        intr.parent!==x+2||intr.continuation!==x+10||intr.source!==receipt?.source||
        receipt?.placeholders?.join()!=="6"||!Number.isInteger(intr.child)||intr.child===intr.parent||
        intr.childCursor!==intr.child+5||intr.buttonReturnCursor!==intr.child+7||
        r[0]?.kind!=="save-replace-lifecycle-state"||r[0]?.offset!==x||
        r[0]?.params?.join()!=="1"||r[0]?.operands?.join()!=="0"||
        r[1]!==intr.records[0]||r[1].offset!==intr.parent||r[1].kind!=="literal-word"||
        r[1].params?.join()!=="1,4"||r[1].operands?.join()!==[0,intr.source].join()||
        r[2]!==intr.records[1]||r[2].offset!==x+8||r[2].kind!=="standard"||
        r[2].params?.join()!=="1"||r[3]?.offset!==intr.continuation||
        intr.records.slice(2).some((v,i)=>v?.offset!==intr.child+[0,5,6,7][i]||
            v?.kind!==["message","message-wait","button-wait","return"][i]||
            v?.params?.join()!==(i===0?"4":"")||v?.operands?.join()!==(i===0?"0":""))||
        !Number.isInteger(intr.source)||intr.source<0x080000c0||intr.source>=0x0a000000||
        intr.child<x+10&&x<intr.child+8)return null;
    const tag=hex(a.id|(q.choice.number<<8)|(q.choice.group<<16)),gate=awardGate(q,give,0);
    return name=>gate(name+"Award")+"\n"+[
        "private static boolean "+name+"(Game g){int sp=g.R[13],d="+hex(ctx)+"-sp;",
        "if(!"+name+"Award(g)||!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||",
        "   !g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96))return false;",
        "int m=g.copyStackWord(d)&65535,pc=g.copyStackWord(d+8);",
        "if(g.copyStackWord(d+92)!="+hex(a.base)+"||g.copyStackWord(d+96)!="+hex(a.end)+")return false;",
        ...(peek?[
            "if(m!=513||pc!="+hex(intr.buttonReturnCursor)+"||g.R[2]!="+hex(ctx)+
                "||g.R[1]!=0||g.R[0]!="+hex(intr.continuation)+"||g.R[14]!="+hex(peek.returnLink)+
                "||g.R[4]!="+hex(peek.contextSlot)+"||g.copyStackWord(0)!="+hex(peek.returnLink)+
                "||g.copyStackWord(4)!="+hex(ctx)+"||!g.copyStackWordAvailable("+hex(peek.contextSlot)+"-sp)"+
                "||g.copyStackWord("+hex(peek.contextSlot)+"-sp)!="+hex(ctx)+")return false;",
            "if(!g.copyStackWordAvailable(d+4)||g.copyStackWord(d+4)!="+hex(peek.callback)+
                "||!g.copyStackWordAvailable(d+12)||g.copyStackWord(d+12)!="+hex(intr.continuation)+
                "||!g.copyStackWordAvailable(d+100)||g.copyStackWord(d+100)!="+hex(intr.source)+")return false;"
        ]:[
        "if(m==256){if(pc<"+hex(x)+"||pc>="+hex(intr.continuation)+")return false;}",
        "else if(m==257){if(pc<"+hex(intr.child)+"||pc>"+hex(intr.child+8)+
            "||!g.copyStackWordAvailable(d+12)||g.copyStackWord(d+12)!="+hex(intr.continuation)+
            "||!g.copyStackWordAvailable(d+100)||g.copyStackWord(d+100)!="+hex(intr.source)+")return false;}",
        "else return false;"
        ]),
        "int rival=0;for(int i=0;i<16;i++){int a="+hex(n.arena)+"+36*i-sp;",
        "if(!g.copyStackWordAvailable(a))return false;if((g.copyStackWord(a)&1)==0)continue;",
        "if(!g.copyStackWordAvailable(a+8))return false;",
        "if((g.copyStackWord(a+8)&0xffffff)=="+tag+"&&++rival>1)return false;}",
        "return rival==1;}"
    ].join("\n");
}
function emitRivalIntroGate(q,give,dialogue,context){return rivalIntroGate(q,give,dialogue,context,null);}
// A WAITBUTTON native callback may peek the frozen caller as a condition,
// but that does not acquire any dispatch authority over the parent command.
function emitRivalIntroPeekGate(q,give,dialogue,context,edge){
    const intr=dialogue?.intro,button=intr?.records?.[4],y=button?.nativeYield,
        ret=intr?.records?.[5],next=dialogue?.remove;
    if(!edge||!Number.isInteger(y?.tag)||!(y.tag&1)||y.width!==164||
        !Number.isInteger(y.contextSlot)||!ram(y.contextSlot,4)||(y.contextSlot&3)||
        edge.contextSlot!==y.contextSlot||edge.child!==ret?.offset||edge.childOpcode!==3||
        ret?.opcode!==3||edge.parent!==next?.offset||next!==dialogue.records?.[3]||
        next.kind!=="remove-rival-starter-object"||edge.parentOpcode!==next.opcode||
        !Number.isInteger(edge.site)||edge.parentSite!==edge.site+20||edge.returnLink!==y.tag+30)return null;
    return rivalIntroGate(q,give,dialogue,context,{...edge,callback:y.tag});
}
module.exports={discover,emitGate,emitAwardGate,emitNicknameGate,emitRivalApproachGate,emitRivalIntroGate,emitRivalIntroPeekGate};
