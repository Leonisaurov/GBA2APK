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
            "return matched==1&&g.rb("+hex(q.mode)+")==0&&g.rb("+hex(q.scheduler)+")==0&&g.rh("+hex(q.result)+")=="+result+"&&",
            "   (g.rb(save+"+q.flagOffset+")&"+q.flagMask+")!=0&&g.rh(save+"+q.selectorOffset+")=="+q.selector+
                "&&g.rh(save+"+q.speciesOffset+")=="+q.species+";}"
        ].join("\n");
    };
}
function emitGate(q){return custodyGate(q,1);}
function emitAwardGate(q,give){
    const n=give?.native, award=give?.records?.[0],level=award?.operands?.[1];
    if(q?.kind!=="starter-post-remove-custody"||give?.kind!=="starter-give-native"||give.prior?.custody!==q||
        give.choice!==q.choice||give.yes?.prompt?.result?.address!==q.result||
        give.records.length!==1||award.kind!=="give-native-party-creature"||level!==5||
        !ram(n?.count,1)||!ram(n?.storage,100)||(n.storage&3)||n.count>=n.storage&&n.count<n.storage+100)return null;
    // GIVEMON overwrites the selection result. A successful party copy
    // returns 0; keep the original branch proof plus the now-live member.
    const selection=custodyGate(q,0),count=hex(n.count),memberLevel=hex(n.storage+84);
    return name=>selection(name+"Selection")+"\n"+
        "private static boolean "+name+"(Game g){return g.rb("+count+")==1&&g.rb("+memberLevel+")=="+level+
        "&&"+name+"Selection(g);}";
}
module.exports={discover,emitGate,emitAwardGate};
