"use strict";
const R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);

// Positive coordinate ownership plus the actual bounded native script
// graph. Only each tile's LOCK/SETVAR/GOTO prefix is admissible here;
// common stock effects, movement streams and trainer parser are separate.
function discover(rom,{release,engine,worldPlans}={},isProtected=()=>false){
    const d=release?.dialogue,a=d?.approach,reward=d?.reward,choice=reward?.give?.choice;
    const {base,end,runner}=engine??{},catalog=engine?.catalog;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?w(at):null;
    };
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const owns=(r,n)=>r&&fit(r.offset,n)&&b(r.offset)===r.opcode&&target(r.offset)===r.target&&(r.target&1);
    const rec=(offset,kind,params,operands,extra={})=>({offset,opcode:b(offset),target:target(offset),kind,params,operands,...extra});
    const [set,,,,stop]=release?.records??[],phase=release?.phase,firstReward=reward?.records?.[0],rival=a?.id,
        scratch=reward?.give?.records?.[0]?.operands?.[0],permanent=firstReward?.operands?.[0];
    if(release?.kind!=="starter-rival-field-release"||d?.kind!=="starter-rival-dialogue"||
        a?.kind!=="starter-rival-approach"||release.fanfare?.removal?.dialogue!==d||
        release.fanfare.frontier!==release.offset||release.records?.length!==5||release.removal?.dialogue!==d||
        ![release,d,reward,choice,a].every(q=>q?.base===base&&q.end===end&&q.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(runner-16,136)||
        !catalog?.opcodes?.get||!catalog?.kinds?.get||!Array.isArray(worldPlans)||worldPlans.length>16||
        !owns(set,5)||set.kind!=="var"||set.offset!==release.offset||set.params?.join()!=="2,2"||
        h(set.offset+1)!==phase?.variable||h(set.offset+3)!==phase.value||phase.value!==3||
        set.operands?.join()!==[phase.variable,phase.value].join()||
        !owns(stop,1)||stop.offset+1!==release.frontier||stop.kind!=="end"||
        !owns(firstReward,5)||firstReward.kind!=="copy-starter-selector"||
        firstReward.operands?.[1]!==a.selector||h(firstReward.offset+1)!==permanent||h(firstReward.offset+3)!==a.selector||
        new Set([phase.variable,permanent,a.selector,scratch]).size!==4||
        ![phase.variable,permanent,a.selector,scratch].every(x=>Number.isInteger(x)&&x>=0x4000&&x<0x8000)||
        choice.kind!=="offline-object-choice-proof"||choice.rows?.length!==3||a.branches?.length!==3||
        !Number.isInteger(rival)||rival<1||rival>=255)return null;
    const indexers=worldPlans.filter(p=>p?.coordinateConsumers===true&&Array.isArray(p.groups)&&Array.isArray(p.records)&&
        p.headerBegin+28*(p.groups[choice.group]+choice.number)===choice.header&&p.events?.has(choice.events));
    if(indexers.length!==1||!fit(choice.header,28)||w(choice.header+4)!==choice.events)return null;
    const world=indexers[0],hi=world.groups[choice.group]+choice.number,owner=world.records[hi],layoutAt=w(choice.header),
        layout=world.layouts?.get(layoutAt);
    const ev=world.events.get(choice.events),obj=ev.pointers?.[0],num=ev.counts?.[0],
        coord=ev.pointers?.[2],count=ev.counts?.[2],warp=ev.pointers?.[1],warpCount=ev.counts?.[1];
    if(!owner||owner[0]!==layoutAt||owner[1]!==choice.events||hi>=(world.groups[choice.group+1]??world.records.length)||
        !fit(choice.events,20)||count<3||count>64||num<1||num>64||warpCount<1||warpCount>64||
        !fit(coord,16*count)||!fit(obj,24*num)||!fit(warp,8*warpCount)||
        b(choice.events+2)!==count||w(choice.events+12)!==coord||b(choice.events)!==num||w(choice.events+4)!==obj||
        b(choice.events+1)!==warpCount||w(choice.events+8)!==warp||
        !fit(layoutAt,28)||!layout||w(layoutAt)!==layout.width||w(layoutAt+4)!==layout.height||w(layoutAt+12)!==layout.tiles||
        layout.width<3||layout.width>128||layout.height<3||layout.height>128||
        !fit(layout.tiles,2*layout.width*layout.height))return null;
    const g=world.grids?.get(layout.tiles);
    if(!g||g.start!==layout.tiles||g.w!==layout.width||g.h!==layout.height)return null;
    function cell(x,y,z){
        if(x<0||x>=g.w||y<0||y>=g.h)return false;
        const from=g.rows[y],to=g.rows[y+1];
        if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||from>=to||to>g.runs.length||to-from>g.w)return false;
        let cursor=0,v=-1;
        for(let i=from;i<to;i++){
            const n=g.runs[i]>>>16,c=g.runs[i]&65535;
            if(!n||cursor+n>g.w)return false;
            if(cursor<=x&&x<cursor+n)v=c;cursor+=n;
        }
        return cursor===g.w&&v===h(layout.tiles+2*(y*g.w+x))&&(v>>>12)===z&&!(v&0x0c00);
    }
    const tiles=[],all=[],tags=new Set();
    for(let i=0;i<count;i++){
        const addr=coord+16*i,tuple=world.coordinates?.get(addr);
        if(tuple?.length!==4||tuple.some((v,j)=>v!==w(addr+4*j)))return null;
        const [xy,cond,val,entry]=tuple,x=xy&65535,y=xy>>>16,z=cond&255,variable=cond>>>16;
        all.push({x,y,z,variable,val,entry});
        if(variable!==phase.variable||val!==phase.value)continue;
        const key=(y<<16)|x;
        if(tags.has(key)||!z||z>15||!fit(entry,12)||!world.coordinateRoots?.has(entry)||
            !cell(x,y,z)||!cell(x,y-1,z)||!cell(x,y+1,z)||
            Array.from({length:warpCount},(_,i)=>warp+8*i).some(p=>h(p)===x&&h(p+2)===y)||
            isProtected(entry,11)!==false)return null;
        tags.add(key);tiles.push({addr,x,y,z,entry});
    }
    if(tiles.length!==3)return null;
    tiles.sort((a,b)=>a.x-b.x);
    if(tiles.some((t,i)=>t.x!==tiles[0].x+i||t.y!==tiles[0].y||t.z!==tiles[0].z||
        all.filter(p=>p.x===t.x&&p.y===t.y&&(p.z===0||p.z===t.z)&&
            (p.variable!==phase.variable||p.val===phase.value)).length!==1))return null;
    const preexisting=a.branches[0].records?.[2],stopLeaf=bl(stop.target-1+2),goto=preexisting?.target-1,
        word=reward.word,half=reward.half;
    if(preexisting?.kind!=="goto-rival-dialogue"||!owns(preexisting,5)||!eq(stopLeaf,[0x2100,0x7041,0x6081,0x4770])||
        !eq(goto,[0xb510,0x1c04])||bl(goto+4)!==word||!eq(goto+8,[0x1c01,0x1c20])||
        !eq(bl(goto+12),[0x6081,0x4770])||!eq(goto+16,[0x2000,0xbc10,0xbc02,0x4708])||
        catalog.opcodes.get(set.opcode)?.kind!=="var"||catalog.opcodes.get(set.opcode)?.target!==set.target||
        bl(set.target-1+4)!==half||bl(set.target-1+20)!==half)return null;
    const mapSpans=[[base,end-base],[runner-16,136],[choice.header,28],[choice.events,20],[obj,24*num],[coord,16*count],
        [warp,8*warpCount],[layoutAt,28],[layout.tiles,2*g.w*g.h],[release.offset,release.frontier-release.offset],
        ...choice.rows.map(r=>[r.root,r.frontier-r.root])];
    let common=null;
    for(const [i,t] of tiles.entries()){
        const p=t.entry,lock=catalog.kinds.get(b(p)),hand=lock?.target-1,yieldTag=lock?.nativeYield?.tag,
            here=w(p+7);
        if(lock?.kind!=="lock"||lock.target!==target(p)||lock.params?.length!==0||lock.nativeYield?.width!==34||
            !(yieldTag&1)||!fit(yieldTag-1,34)||lit(hand+16,1)!==yieldTag||bl(hand+20)!==runner-16||!eq(hand,[0xb510,0x1c04])||
            !eq(hand+18,[0x1c20])||!eq(hand+24,[0x2001,0xe002])||!eq(hand+32,[0x2000,0xbc10,0xbc02,0x4708])||
            b(p+1)!==set.opcode||target(p+1)!==set.target||h(p+2)!==scratch||h(p+4)!==i+1||
            target(p+6)!==(goto|1)||target(p+11)!==stop.target||!fit(here,79)||
            (common!==null&&common!==here)||mapSpans.some(([q,n])=>over(p,12,q,n)||over(here,79,q,n))||
            tiles.some(u=>u!==t&&over(p,12,u.entry,12))||
            tiles.some(u=>over(here,79,u.entry,12)))return null;
        common=here;t.lane=i+1;
        t.inputs=[{button:128,from:[t.x,t.y-1],kind:"step-down"},
            {button:64,from:[t.x,t.y+1],kind:"step-up"}];
        t.records=[rec(p,"lock",[],[],{nativeYield:lock.nativeYield}),rec(p+1,"var",[2,2],[scratch,t.lane]),rec(p+6,"goto",[4],[common])];
    }
    // Prefix after the roots is a structural graph edge only. Before any
    // subsequent runtime stage, separately qualify its sound, movement, text.
    const move=a.branches[0].records,apply=move[0].target,wait=move[1].target,
        message=d.intro.records,close=a.nickname?.close,oak=choice.shared?.confirmActor,
        sound=target(common+2)-1;
    if(target(common)!==d.records[0].target||b(common+1)!==0||
        !eq(sound,[0xb530,0x1c04])||bl(sound+4)!==half||
        !eq(sound+8,[0x0400,0x0c01,0x1c0d,0x68a0,0x7802,0x3001,0x60a0])||
        !ram(lit(sound+22,0),1)||
        !h(common+3)||b(common+5)>1||
        ![6,16,35].every((o,i)=>target(common+o)===apply&&target(common+o+7)===wait&&
            h(common+o+1)===[rival,255,oak][i]&&fit(w(common+o+3),2)&&h(common+o+8)===0)||
        target(common+26)!==message[0].target||b(common+27)!==0||!fit(w(common+28),2)||
        target(common+32)!==message[1].target||b(common+33)!==message[1].operands?.[0]||target(common+34)!==close?.target)return null;
    const branches=[],entries=[],seen=new Set(),cmp=a.records?.[0],ifgo=a.records?.[1],selectorAt=common+45;
    function dispatch(p,variable,values){
        if(!fit(p,34)||!owns(cmp,5)||!owns(ifgo,6)||catalog.opcodes.get(cmp.opcode)?.kind!=="compare"||
            catalog.opcodes.get(ifgo.opcode)?.kind!=="goto-if"||target(p+33)!==stop.target)return null;
        const cases=[];
        for(let i=0;i<3;i++){
            const x=p+11*i,k=h(x+3),dest=w(x+7);
            if(target(x)!==cmp.target||h(x+1)!==variable||!values.includes(k)||cases.some(y=>y.value===k)||
                target(x+5)!==ifgo.target||b(x+6)!==1||!fit(dest,16)||Math.abs(dest-common)>1024||
                [...mapSpans,...tiles.map(q=>[q.entry,12]),[common,79]].some(([q,n])=>over(dest,16,q,n)))return null;
            cases.push({value:k,target:dest});
        }
        return cases;
    }
    const cases=dispatch(selectorAt,permanent,a.branches.map(b=>b.selector));
    if(!cases)return null;
    const occupied=[[common,79]], allMotion=[];
    for(const x of cases){
        const lanes=dispatch(x.target,scratch,tiles.map(t=>t.lane));
        if(!lanes||occupied.some(([q,n])=>over(x.target,34,q,n)))return null;
        occupied.push([x.target,34]);
        let entry=null;
        for(const lane of lanes){
            const p=lane.target,source=w(p+3),dest=w(p+11);
            if(!fit(p,16)||target(p)!==apply||h(p+1)!==rival||target(p+7)!==wait||h(p+8)!==0||
                target(p+10)!==(goto|1)||target(p+15)!==stop.target||!fit(source,2)||!fit(dest,1)||
                Math.abs(dest-common)>1024||occupied.some(([q,n])=>over(p,16,q,n))||
                (entry!==null&&entry!==dest))return null;
            occupied.push([p,16]);allMotion.push(source);entry=dest;
        }
        if(seen.has(entry))return null;
        seen.add(entry);entries.push(entry);branches.push({selector:x.value,root:x.target,lanes,trainerEntry:entry});
    }
    if(entries.some(p=>[...mapSpans,...occupied,...tiles.map(t=>[t.entry,12])].some(([q,n])=>over(p,1,q,n)))||
        allMotion.some(p=>[...occupied,...mapSpans].some(([q,n])=>over(p,2,q,n))))return null;
    const persist=bl(sound+42),queue=bl(sound+48),pointer=lit(queue,1),nativeSave=release.removal?.n?.save;
    const opening=eq(sound+24,[0x7800,0x3802,0x0600,0x0e00,0x2801,0xd907,0x2a01,0xd102,0x1c08])&&
      eq(sound+46,[0x1c28])&&eq(sound+52,[0x2000,0xbc30,0xbc02,0x4708])&&ram(nativeSave,4)&&
      lit(persist,1)===nativeSave&&eq(persist+2,[0x6809,0x8588,0x4770])&&ram(pointer,5)&&!(pointer&1)&&
      eq(queue+2,[0x8008])&&lit(queue+4,1)===pointer+2&&eq(queue+6,[0x2000,0x8008])&&
      lit(queue+10,1)===pointer+4&&eq(queue+12,[0x2001,0x7008,0x4770])&&isProtected(common,6)===false?
        {offset:common,frontier:common+6,attribute:{at:sound+16,opcode:0x7802,reg:2,src:0},
          records:[rec(common,"save-replace-lifecycle-state",[1],[0]),
            rec(common+2,"queue-original-scene-song",[2,1],[h(common+3),b(common+5)])],
          targets:[target(common),sound|1,persist|1,queue|1]}:null;
    return {kind:"rival-battle-coordinate-trigger",release,base,end,runner,group:choice.group,number:choice.number,header:choice.header,
        events:choice.events,phase:{...phase},permanent,scratch,tiles,common,opening,selectorAt,branches,entries,
        records:tiles.flatMap(t=>t.records),targets:[...new Set(tiles.flatMap(t=>t.records.flatMap(r=>[r.target,...(r.nativeYield?[r.nativeYield.tag]:[])])))]};
}
function bindParser(q,parser){
    if(q?.kind!=="rival-battle-coordinate-trigger"||parser?.kind!=="trainer-battle-parser-mode9"||parser.mode!==9||
       !["base","end","runner"].every(k=>q[k]===parser[k])||
       q.entries?.length!==3||q.branches?.length!==3||!Array.isArray(parser.records))return null;
    const bindings=[];
    for(const route of q.branches){
        const matches=parser.records.filter(x=>x.offset===route.trainerEntry),r=matches[0];
        if(matches.length!==1||!q.entries.includes(r.offset)||r.kind!=="trainer-battle-configure"||
            r.frontier!==r.offset+14||r.operands?.[0]!==9)return null;
        bindings.push({selector:route.selector,entry:r.offset,record:r});
    }
    return {kind:"rival-coordinate-to-trainer",trigger:q,parser,bindings};
}
// Scope the original tile prefix without retaining the old species scratch
// value: SETVAR replaces that lane natively during this very prefix.
function emitGate(q,t,stage="tile",motion,compact,face,route,last,trainer,child,music,quest,encounter){
    const text=stage==="compact"||stage==="compact-peek",peek=stage==="compact-peek",dispatch=stage==="dispatch",transitionRoute=stage==="trainer-transition-row",encounterRoute=stage==="trainer-encounter"||transitionRoute,questRoute=stage==="trainer-child-quest"||encounterRoute,musicRoute=stage==="trainer-child-music"||questRoute,childRoute=stage==="trainer-child-motion"||musicRoute,trainerRoute=stage==="trainer"||childRoute,laneRoute=stage==="lane"||trainerRoute,
        oak=stage==="oak"||dispatch||laneRoute,
        c=compact?.compact,edge=compact?.edge;
    const rel=q?.release,rem=rel?.removal,n=rem?.n,give=rel?.dialogue?.reward?.give,select=rem?.custody?.selector;
    if(q?.kind!=="rival-battle-coordinate-trigger"||rel?.kind!=="starter-rival-field-release"||
        rem?.kind!=="rival-removal-state-proof"||give?.kind!=="starter-give-native"||
        !q.tiles?.includes(t)||!["tile","opening","motion","compact","compact-peek","oak","dispatch","lane","trainer","trainer-child-motion","trainer-child-music","trainer-child-quest","trainer-encounter","trainer-transition-row"].includes(stage)||
        (stage!=="tile"&&(q.opening?.offset!==q.common||q.opening.frontier!==q.common+6))||
        ((stage==="motion"||text||oak)&&(motion?.kind!=="rival-battle-initial-motion"||motion.trigger!==q||
          motion.offset!==q.opening.frontier||motion.frontier!==q.common+26))||
        !q.branches?.some(b=>b.selector===select)||
        !["base","end","runner"].every(k=>q[k]===rel[k]&&rel[k]===rem[k])||
        !Number.isInteger(t.entry)||!Number.isInteger(t.x)||t.x<0||t.x>127||!Number.isInteger(t.y)||t.y<0||t.y>127||
        !Number.isInteger(t.z)||t.z<1||t.z>15||!Number.isInteger(q.group)||q.group<0||q.group>255||
        !Number.isInteger(q.number)||q.number<0||q.number>255||!Number.isInteger(q.events)||!Number.isInteger(t.lane)||t.lane<1||t.lane>3||
        !Number.isInteger(rel.flag?.offset)||rel.flag.offset<4||rel.flag.offset>=0x6000||!ram(rel.flag.mode,1)||
        !ram(rel.ctx,104)||(rel.ctx&3)||!ram(n?.save,4)||(n.save&3)||!ram(n.arena,576)||(n.arena&3)||
        !ram(n.headerRam,28)||(n.headerRam&3)||!ram(give.native?.count,1)||!ram(give.native?.storage,100)||
        give.records?.[0]?.operands?.[1]!==5||
        ![q.phase?.variable,q.permanent,q.scratch].every(v=>Number.isInteger(v)&&v>=0x4000&&v<0x8000)||
        q.phase.value!==3||q.phase.variable===q.permanent)return null;
    if((text||oak)&&(compact?.kind!=="rival-battle-compact-owner"||compact.motion!==motion||compact.ctx!==rel.ctx||
        !["base","end","runner"].every(k=>compact[k]===q[k]&&c?.[k]===q[k])||
        compact.offset!==motion.frontier||c.parent!==compact.offset||c.continuation!==c.parent+8||
        compact.close?.offset!==c.continuation||compact.frontier!==c.continuation+1||
        c.childCursor!==c.child+5||c.buttonReturnCursor!==c.child+7||
        compact.text?.source!==c.source||compact.text?.placeholders?.join()!=="6,1"||
        compact.records?.length!==3||compact.records[0]!==c.records?.[0]||compact.records[1]!==c.records?.[1]||
        compact.records[2]!==compact.close||compact.close.kind!=="close-message"||
        compact.child?.length!==4||!compact.child.every((r,i)=>r===c.records?.[i+2])||
        !Number.isInteger(rel.dialogue?.approach?.id)||rel.dialogue.approach.id<1||rel.dialogue.approach.id>254))return null;
    if(oak&&(face?.kind!=="rival-battle-oak-face"||face.compact!==compact||
        face.offset!==compact.frontier||face.frontier!==face.offset+10||
        !Number.isInteger(face.stream?.object?.id)||face.stream.object.id<1||face.stream.object.id>254||
        face.stream.owner?.id!==face.stream.object.id||
        face.stream.owner.events!==q.events||face.stream.owner.header!==q.header))return null;
    if((dispatch||laneRoute)&&(route?.kind!=="rival-battle-dispatch-lane"||route.q!==q||route.face!==face||route.tile!==t||
        route.first?.start!==q.selectorAt||route.first.end<=route.first.start||route.first.end>route.first.start+33||
        !q.branches.some(r=>r.selector===select&&r.root===route.second?.start&&
          r.trainerEntry===route.trainer&&r.lanes.some(l=>l.value===t.lane&&l.target===route.landing))||
        route.second.end<=route.second.start||route.second.end>route.second.start+33))return null;
    if(laneRoute&&(!last||last.lane!==route||last.dispatcher?.q!==q||last.dispatcher.face!==face||
        last.offset!==route.landing||last.frontier!==last.offset+15||last.trainer!==route.trainer||
        last.stream?.owner?.events!==q.events||last.stream?.owner?.id!==rel.dialogue.approach.id))return null;
    if(trainerRoute&&(trainer?.kind!=="trainer-battle-configure"||trainer.offset!==last.trainer||
        trainer.frontier!==trainer.offset+14||trainer.operands?.[0]!==9))return null;
    const parser=child?.parser,custody=rem?.custody,selected=custody?.row?.localId;
    if(childRoute&&(parser?.kind!=="trainer-battle-parser-mode9"||
        !parser.records.includes(trainer)||child.kind!=="trainer-child-motion-absent"||child.offset!==parser.child||child.frontier!==child.offset+10||
        child.records?.length!==2||child.records[0].offset!==child.offset||child.records[1].offset!==child.offset+7||
        child.reader?.cursor!==child.offset+3||!ram(child.reader.address,2)||!ram(child.noOp?.savedId,2)||
        !Number.isInteger(selected)||selected<1||selected>254||selected===rel.dialogue.approach.id||child.actor?.id!==selected||
        custody?.kind!=="starter-post-remove-custody"||!Number.isInteger(custody.flagOffset)||custody.flagOffset<4||custody.flagOffset>=0x6000||
        ![1,2,4,8,16,32,64,128].includes(custody.flagMask)||child.actor?.flagOffset!==custody.flagOffset||
        child.actor?.flagMask!==custody.flagMask||parser.descRows?.length!==9||
        parser.descRows.some((r,i)=>r.width!==[2,2,2,4,4,4,4,4,4][i]||!ram(r.dst,r.width))))return null;
    if(musicRoute&&(music?.kind!=="trainer-child-encounter-music"||music.absent!==child||music.parser!==parser||
        music.offset!==child.frontier||music.frontier!==music.offset+3||music.dispatch.cursor!==music.frontier))return null;
    if(questRoute&&(quest?.kind!=="trainer-child-quest-state"||quest.motion!==child||quest.music!==music||
        quest.offset!==music.frontier||quest.frontier!==quest.offset+14||quest.readers?.branch?.cursor!==quest.frontier||
        quest.records?.length!==3||quest.records.some((r,i)=>r.offset!==quest.offset+[0,3,8][i])))return null;
    if(encounterRoute&&(encounter?.kind!=="rival-trainer-encounter"||encounter.quest!==quest||
        encounter.offset!==quest.frontier||encounter.frontier!==encounter.offset+1||
        encounter.records?.length!==1||encounter.records[0].offset!==encounter.offset||
        encounter.records[0].params?.length!==0||!ram(quest.result,2)))return null;
    if(transitionRoute&&(!ram(encounter.native?.main,12)||!ram(encounter.native?.battle,4)||
        !(encounter.native?.callback&1)))return null;
    const y=c?.records?.[4]?.nativeYield;
    if(peek&&(!edge||!ram(y?.contextSlot,4)||(y.contextSlot&3)||!(y.tag&1)||y.width!==164||
        edge.returnLink!==y.tag+30||edge.contextSlot!==y.contextSlot||edge.child!==c.buttonReturnCursor||
        edge.childOpcode!==3||edge.parent!==c.continuation||edge.parentOpcode!==compact.close.opcode||
        edge.parentSite!==edge.site+20))return null;
    const world=(q.group|(q.number<<8)),tag=255|(q.number<<8)|(q.group<<16),
        pos=t.x|(t.y<<16),internal=(t.x+7)|((t.y+7)<<16),
        phase=2*q.phase.variable-0x7000,hold=2*q.permanent-0x7000,lane=2*q.scratch-0x7000,
        alt=rel.taken?.records?.[0]?.operands,whenSet=alt&&alt[0]>=0x4000&&alt[0]<0x8000&&alt[1]===1?2*alt[0]-0x7000:0,
        flag=rel.flag.offset,limit=Math.max(phase,hold,lane,flag,whenSet,childRoute?custody.flagOffset:0)+2,
        rivalTag=(oak&&!laneRoute?face.stream.object.id:(rel.dialogue?.approach?.id??0))|(q.number<<8)|(q.group<<16),
        lo=transitionRoute?encounter.frontier:encounterRoute?encounter.offset:questRoute?quest.offset:musicRoute?music.offset:childRoute?child.offset:trainerRoute?trainer.offset:laneRoute?last.offset:oak?face.offset:text?compact.offset:stage==="motion"?motion.offset:stage==="opening"?q.common:t.entry,
        hi=transitionRoute?encounter.frontier:encounterRoute?encounter.offset:questRoute?quest.frontier-(quest.branchShared?1:0):musicRoute?music.frontier:childRoute?child.frontier-1:trainerRoute?trainer.offset+1:laneRoute?last.frontier-1:oak?face.frontier-1:text?compact.frontier-1:stage==="motion"?motion.frontier-1:stage==="opening"?q.common+5:t.entry+10,
        checkLane=stage==="tile"?t.entry+6:lo,
        hex=v=>"0x"+(v>>>0).toString(16);
    const context=text?(peek?[
        "if(vm!=513||pc!="+hex(c.buttonReturnCursor)+"||g.R[0]!="+hex(c.continuation)+"||g.R[1]!=0||g.R[2]!="+hex(rel.ctx)+
            "||g.R[4]!="+hex(edge.contextSlot)+"||g.R[14]!="+hex(edge.returnLink)+"||g.copyStackWord(0)!="+hex(edge.returnLink)+
            "||g.copyStackWord(4)!="+hex(rel.ctx)+"||!g.copyStackWordAvailable("+hex(edge.contextSlot)+"-sp)"+
            "||g.copyStackWord("+hex(edge.contextSlot)+"-sp)!="+hex(rel.ctx)+
            "||!g.copyStackWordAvailable(d+4)||g.copyStackWord(d+4)!="+hex(y.tag)+")return false;"
    ]:[
        "if(vm==256){if(pc<"+hex(lo)+"||pc>"+hex(hi)+")return false;}",
        "else if(vm!=257||pc<"+hex(c.child)+"||pc>"+hex(c.child+8)+")return false;"
    ]).concat([
        "if(vm!=256&&(!g.copyStackWordAvailable(d+12)||!g.copyStackWordAvailable(d+100)||"+
            "g.copyStackWord(d+12)!="+hex(c.continuation)+"||g.copyStackWord(d+100)!="+hex(c.source)+"))return false;",
        ...(!peek?["if(vm==256&&pc=="+hex(c.continuation)+"&&(!g.copyStackWordAvailable(d+100)||g.copyStackWord(d+100)!="+hex(c.source)+"))return false;"]:[])
    ]):dispatch?["if(vm!=256||!((pc>="+hex(route.first.start)+"&&pc<"+hex(route.first.end)+")||(pc>="+
        hex(route.second.start)+"&&pc<"+hex(route.second.end)+")))return false;"]:
        ["if(vm!=256||pc<"+hex(lo)+"||pc>"+hex(hi)+")return false;"];
    return name=>[
        "private static boolean "+name+"(Game g){int sp=g.R[13],d="+hex(rel.ctx)+"-sp;",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203fffc||sp>=0x03000000&&sp<=0x03007ffc)||",
        "!g.copyStackWordAvailable(d)||!g.copyStackWordAvailable(d+8)||!g.copyStackWordAvailable(d+92)||!g.copyStackWordAvailable(d+96)||",
        "g.copyStackWord(d+92)!="+hex(q.base)+"||g.copyStackWord(d+96)!="+hex(q.end)+")return false;",
        "int pc=g.copyStackWord(d+8),vm=g.copyStackWord(d)&65535;",
        ...context,
        "if(",
        "!g.copyStackWordAvailable("+hex(n.save)+"-sp)||!g.copyStackWordAvailable("+hex(n.headerRam+4)+"-sp)||",
        "g.copyStackWord("+hex(n.headerRam+4)+"-sp)!="+hex(q.events)+")return false;",
        "int save=g.copyStackWord("+hex(n.save)+"-sp);if((save&3)!=0||save<0x02000000||save>0x02040000-"+limit+"||",
        "!g.copyStackWordAvailable(save-sp)||!g.copyStackWordAvailable(save+4-sp)||",
        "!g.copyStackWordAvailable(((save+"+phase+")&~3)-sp)||!g.copyStackWordAvailable(((save+"+hold+")&~3)-sp)||",
        "g.copyStackWord(save-sp)!="+hex(pos)+"||(g.copyStackWord(save+4-sp)&65535)!="+hex(world)+"||",
        "g.rh(save+"+phase+")!=3||g.rh(save+"+hold+")!="+select+"||g.rb("+hex(give.native.count)+")!=1||g.rb("+hex(give.native.storage+84)+")!=5)return false;",
        "if(g.rb("+hex(rel.flag.mode)+")!=0||!g.copyStackWordAvailable(((save+"+flag+")&~3)-sp)||",
        "(("+((text||dispatch||laneRoute)?"true":"pc>="+hex(checkLane))+")&&(!g.copyStackWordAvailable(((save+"+lane+")&~3)-sp)||g.rh(save+"+lane+")!="+t.lane+")))return false;",
        "if((g.rb(save+"+flag+")&"+rel.flag.mask+")!=0&&"+(whenSet?
          "(!g.copyStackWordAvailable(((save+"+whenSet+")&~3)-sp)||g.rh(save+"+whenSet+")!=1)":"true")+")return false;",
        ...(childRoute?[
            "if(!g.copyStackWordAvailable(((save+"+custody.flagOffset+")&~3)-sp)||"+
              "(g.rb(save+"+custody.flagOffset+")&"+custody.flagMask+")==0||"+
              "!g.copyStackWordAvailable("+hex(child.reader.address&~3)+"-sp)||g.rh("+hex(child.reader.address)+")!="+selected+")return false;",
            "if(pc>="+hex(child.offset+7)+"&&(!g.copyStackWordAvailable("+hex(child.noOp.savedId&~3)+
              "-sp)||g.rh("+hex(child.noOp.savedId)+")!="+selected+"))return false;",
            ...parser.descRows.map((r,i)=>{
              const value=[9,trainer.operands[1],trainer.operands[2],0,trainer.operands[3],trainer.operands[4],0,0,trainer.frontier][i];
              return "if(!g.copyStackWordAvailable("+hex(r.dst&~3)+"-sp)||g."+ (r.width===2?"rh":"rw")+
                "("+hex(r.dst)+")!="+hex(value)+")return false;";
            })
        ]:[]),
        ...(encounterRoute?[
            "if(!g.copyStackWordAvailable("+hex(quest.result&~3)+"-sp))return false;",
            "int observed=g.rh("+hex(quest.result)+"),cmp=(g.copyStackWord(d)>>>16)&255;",
            "if(observed==2||cmp!=(observed<2?0:2))return false;"
        ]:[]),
        ...(transitionRoute?[
            "if(!g.copyStackWordAvailable("+hex(encounter.native.main+8)+"-sp)||g.copyStackWord("+
              hex(encounter.native.main+8)+"-sp)!="+hex(encounter.native.callback)+")return false;"
        ]:[]),
        "int players=0,rivals=0;for(int i=0;i<16;i++){int at="+hex(n.arena)+"+36*i-sp;",
        "if(!g.copyStackWordAvailable(at))return false;if((g.copyStackWord(at)&1)==0)continue;",
        "if(!g.copyStackWordAvailable(at+8))return false;int a=g.copyStackWord(at+8);",
        ...((text||oak)?["if((a&0xffffff)=="+hex(rivalTag)+"&&++rivals>1)return false;"]:[]),
        ...(childRoute?["if((a&0xffffff)=="+hex(selected|(q.number<<8)|(q.group<<16))+")return false;"]:[]),
        "if((a&0xffffff)!="+hex(tag)+")continue;if(++players!=1||(a>>>28)!="+t.z+
          "||!g.copyStackWordAvailable(at+16)||g.copyStackWord(at+16)!="+hex(internal)+")return false;}",
        "return players==1"+((text||oak)?"&&rivals==1":"")+";}"
    ].join("\n");
}
module.exports={discover,bindParser,emitGate};
