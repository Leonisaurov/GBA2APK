"use strict";
const R=0x08000000;
const over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>p>=0x02000000&&p<=0x02040000-n||p>=0x03000000&&p<=0x03008000-n;

// Exact script and text-envelope nominations. Runtime custody, alternatives
// for the nickname path, text/buffer assets and the later fanfare are separate.
function discover(rom,{approach,selection,placement,catalog,decode}={},isProtected=()=>false){
    const reward=approach?.reward,give=reward?.give,choice=give?.choice,past=give?.prior?.compact;
    const {base,end,runner,frontier:offset}=approach??{};
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((x,i)=>h(p+i*2)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    function owns(r,p=r?.offset){
        if(!r||!Array.isArray(r.params)||!Array.isArray(r.operands)||r.params.length!==r.operands.length||
            !r.params.every(n=>[1,2,4].includes(n))||r.offset!==p||!fit(p,1+r.params.reduce((a,v)=>a+v,0))||
            r.opcode!==b(p)||r.target!==target(p)||!(r.target&1))return false;
        let i=p+1;
        return r.params.every((n,k)=>{const x=n===1?b(i):n===2?h(i):w(i);i+=n;return x===r.operands[k];});
    }
    const record=(p,kind,params,operands,other={})=>({offset:p,opcode:b(p),target:target(p),kind,params,operands,...other});
    if(approach?.kind!=="starter-rival-approach"||reward?.kind!=="starter-reward-suffix"||
        give?.kind!=="starter-give-native"||choice?.rows?.length!==3||selection?.choice!==choice||
        ![reward,past,selection,placement].every(q=>q?.base===base&&q.end===end&&q.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(runner-16,136)||
        !fit(offset,25)||isProtected(offset,25)!==false||approach.branches?.length!==3||
        !catalog?.stds?.get||typeof decode!=="function")return null;
    const branchTags=new Set();
    for(const q of approach.branches){
        const jump=q.records?.[2];
        if(!choice.rows.includes(q.selection)||branchTags.has(q.selector)||q.selection.records[2]?.operands?.[1]!==q.selector||
            jump?.kind!=="goto-rival-dialogue"||jump.params?.join()!=="4"||jump.operands[0]!==offset||!owns(jump,q.jump))return null;
        branchTags.add(q.selector);
    }
    const state0=selection.records?.[0],state=target(offset)-1,saved=lit(state,2),live=lit(state+2,3);
    const removeAt=offset+10,replaceAt=offset+13,bufAt=offset+15,displayAt=offset+19,waitAt=offset+24;
    if(state0?.kind!=="save-replace-lifecycle-state"||!owns(state0)||state0.target!==(state|1)||
        target(replaceAt)!==state0.target||b(offset+1)!==state0.operands[0]||b(offset+1)!==0||b(replaceAt+1)!==3||
        !saved||!live||saved.v!==live.v+2||(live.v&1)||!ram(live.v,4)||
        !eq(state+4,[0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770]))return null;
    const parent=offset+2,callAt=parent+6,source=w(parent+2),selector=b(callAt+1),
        [oldLoad,oldCall,...shared]=past.records??[];
    if(past.records?.length!==6||!owns(oldLoad)||!owns(oldCall)||target(parent)!==oldLoad.target||
        target(callAt)!==oldCall.target||b(parent+1)!==0||selector!==oldCall.operands?.[0]||
        oldLoad.kind!=="literal-word"||oldCall.kind!=="standard")return null;
    const {first,end:last,at}=catalog.stds.get(b(callAt))??{},cart=first+4*selector,child=past.child;
    if(!fit(first,last-first)||(first&3)||(last&3)||last-first<8||last-first>128||!fit(cart,4)||cart>=last||
        cart!==past.cart||w(cart)!==child||past.standardSite!==R+at||!fit(child,8)||past.childCursor!==child+5||
        past.buttonReturnCursor!==child+7||shared.some((r,i)=>!owns(r,child+[0,5,6,7][i]))||
        shared.map(r=>r.kind).join()!=="message,message-wait,button-wait,return"||
        shared[0].operands?.[0]!==0||!past.nativeYields?.length)return null;
    const remove=target(removeAt)-1, earlier=placement.records?.[0],objectVar=h(removeAt+1),speciesVar=h(bufAt+2),buf=reward.buffer;
    const [msg,wait]=reward.records?.slice(2,4)??[],directSource=w(displayAt+1);
    if(earlier?.kind!=="remove-lifecycle-live-object"||!owns(earlier)||earlier.target!==(remove|1)||
        !eq(remove,[0xb500])||bl(remove+2)!==reward.half||bl(remove+10)!==reward.bufferNative?.get||
        !eq(remove+14,[0x0600,0x0e00])||!eq(remove+20,[0x680a,0x7951,0x7912])||
        lit(remove+18,1)?.v!==approach.streams?.[0]?.object?.mapSlot||
        objectVar<0x4000||objectVar>=0x8000||speciesVar<0x4000||speciesVar>=0x8000||
        new Set([objectVar,speciesVar,approach.selector,buf?.operands?.[1]]).size!==4||
        buf?.kind!=="buffer-starter-species"||buf!==reward.records?.[1]||!owns(buf)||target(bufAt)!==buf.target||b(bufAt+1)!==0||
        msg?.kind!=="message"||wait?.kind!=="message-wait"||!owns(msg)||!owns(wait)||
        target(displayAt)!==msg.target||target(waitAt)!==wait.target||
        !fit(source,2)||!fit(directSource,2))return null;
    const alternatives=[];
    for(const q of approach.branches){
        const [, ,pick, ownSpecies,rivalSpecies,rivalObject]=q.selection.records,
            object=rivalObject?.operands?.[1],species=rivalSpecies?.operands?.[1];
        const lookup=choice.rows.filter(row=>row.localId===object&&row.records?.[3]?.operands?.[1]===species);
        if(!owns(pick)||!owns(ownSpecies,pick.offset+5)||!owns(rivalSpecies,pick.offset+10)||!owns(rivalObject,pick.offset+15)||
            [pick,ownSpecies,rivalSpecies,rivalObject].some(row=>row.kind!=="var"||row.target!==pick.target||row.params.join()!=="2,2")||
            rivalSpecies.operands[0]!==speciesVar||rivalObject.operands[0]!==objectVar||
            lookup.length!==1||lookup[0]===q.selection||q.selection.localId===object||species===ownSpecies.operands[1]||
            !fit(lookup[0].row,24)||b(lookup[0].row)!==object||lookup[0].row===q.selection.row||
            w(lookup[0].row+16)!==lookup[0].root||h(lookup[0].row+20)===0)return null;
        alternatives.push({selector:q.selector,row:lookup[0],object,species,hideFlag:h(lookup[0].row+20)});
    }
    if(new Set(alternatives.map(x=>x.object)).size!==3||new Set(alternatives.map(x=>x.species)).size!==3||
        new Set(alternatives.map(x=>x.hideFlag)).size!==3)return null;
    const spans=[[base,end-base],[runner-16,136],[offset,25],[first,last-first],[child,8],
        [state,22],[saved.at,4],[live.at,4],[remove,36],...approach.branches.flatMap(q=>[[q.start,16],[q.stream.movement.start,q.stream.movement.bytes.length]]),
        ...choice.rows.flatMap(q=>[[q.row,24],[q.root,q.frontier-q.root]])];
    function text(p,expected){
        const tokens=decode(rom,p,p+160);
        if(!tokens?.length||tokens[0].address!==p||tokens.at(-1).kind!=="end"||
            tokens.filter(x=>x.kind==="placeholder").map(x=>x.operands[0]).join()!==expected.join()||
            tokens.some(x=>!["glyph","placeholder","break","end"].includes(x.kind)))return null;
        const width=tokens.at(-1).address+1-p;
        return fit(p,width)&&width<=160&&isProtected(p,width)===false&&
            !spans.some(([a,n])=>over(p,width,a,n))?{source:p,end:p+width,width,placeholders:expected}:null;
    }
    const introText=text(source,[6]),directText=text(directSource,[6,2]);
    if(!introText||!directText||over(source,introText.width,directSource,directText.width))return null;
    const intro={...past,parent,continuation:removeAt,source,
        records:[record(parent,"literal-word",[1,4],[0,source]),record(callAt,"standard",[1],[selector]),...shared]};
    const records=[record(offset,"save-replace-lifecycle-state",[1],[0]),...intro.records.slice(0,2),
        record(removeAt,"remove-rival-starter-object",[2],[objectVar]),
        record(replaceAt,"save-replace-lifecycle-state",[1],[3]),
        record(bufAt,"buffer-rival-starter-species",[1,2],[0,speciesVar]),
        record(displayAt,"message",[4],[directSource]),record(waitAt,"message-wait",[],[],{nativeYield:wait.nativeYield})];
    return {kind:"starter-rival-dialogue",approach,reward,selection,base,end,runner,offset,frontier:offset+25,
        intro,introText,directText,direct:{offset:displayAt,cursor:waitAt,source:directSource},records,
        stateRead:{at:state+10,reg:2,src:1},buffer:records[5],bufferNative:reward.bufferNative,
        remove:records[3],alternatives,
        targets:[...new Set([...records,...shared].map(r=>r.target).concat(past.nativeYields.map(y=>y.tag)))]};
}
module.exports={discover};
