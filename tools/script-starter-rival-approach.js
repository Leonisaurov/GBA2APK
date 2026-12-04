"use strict";
const R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Three native stock paths after the proved no-nickname continuation. The
// original selected variable, movement task, wait, and jump drive the scene.
// No claims on the converged dialogue or on the separate naming-screen path.
function discover(rom,{nickname,prior,phases,previous,catalog}={},isProtected=()=>false){
    const reward=nickname?.reward,choice=reward?.give?.choice,{base,end,runner}=reward??{},offset=nickname?.frontier;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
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
    const old=prior?.stream, walk=phases?.walks??[], no=nickname?.no;
    if(nickname?.kind!=="starter-nickname-no"||reward?.kind!=="starter-reward-suffix"||nickname.offset!==reward.frontier||
        no?.target!==offset-1||!fit(nickname.offset,offset-nickname.offset)||choice?.kind!=="offline-object-choice-proof"||
        choice.rows?.length!==3||previous?.kind!=="offline-structure-only"||!catalog?.opcodes?.get||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(runner-16,136)||
        !fit(offset,34)||isProtected(offset,34)!==false||
        old?.kind!=="offline-paired-movement-shape"||old.base!==base||old.end!==end||old.runner!==runner||
        old.task!==previous.task||old.action?.dispatcher!==previous.action?.dispatcher||
        walk.length!==2||walk.some(s=>s.stream?.task!==old.task||s.stream.action?.dispatcher!==old.action.dispatcher)||
        !prior.records?.every(owns)||prior.records?.length!==2||
        prior.records[0].target!==previous.apply?.handler||prior.records[1].target!==previous.wait?.handler||
        !fit(prior.offset,10)||prior.offset!==old.apply||old.wait!==old.apply+7||prior.frontier!==old.wait+3||
        h(old.wait+1)!==0)return null;
    const close=target(offset-1)-1,closeBody=bl(close+2);
    if(nickname.close?.kind!=="close-message"||nickname.close.offset!==offset-1||!owns(nickname.close)||nickname.records?.at(-1)!==nickname.close||
        !eq(close,[0xb500])||!eq(close+6,[0x2000,0xbc02,0x4708])||
        !eq(closeBody,[0xb500])||!eq(closeBody+6,[0x2000,0x2101])||
        !eq(closeBody+16,[0x2000,0x7008,0xbc01,0x4700]))return null;
    const obj=old.object,owner=old.owner,id=obj?.id;
    if(!Number.isInteger(id)||id<1||id>254||id!==owner?.id||id!==h(old.apply+1)||
        obj.mapGroup!==choice.group||obj.mapNumber!==choice.number||
        obj.resolver!==previous.object?.resolver||obj.arena!==previous.object?.arena||
        owner.header!==choice.header||owner.events!==choice.events||
        !fit(owner.header,28)||w(owner.header+4)!==owner.events||!fit(owner.events,20)||
        !fit(owner.objectRow,24)||b(owner.objectRow)!==id||walk[1].stream.object?.id!==id||
        walk[1].stream.owner?.objectRow!==owner.objectRow)return null;
    const n=b(owner.events),objects=w(owner.events+4);
    if(n<1||n>128||!fit(objects,24*n)||Array.from({length:n},(_,i)=>objects+24*i).filter(p=>b(p)===id).join(",")!==String(owner.objectRow))return null;
    const allowed=new Map(),head=[],cmp0=choice.rows[0].records?.[6],goto0=choice.rows[0].records?.[7];
    const variable=h(offset+1),copy=reward.records?.[0];
    if(!owns(cmp0)||!owns(goto0)||cmp0.kind!=="compare"||goto0.kind!=="goto-if"||
        !owns(copy)||copy.kind!=="copy-starter-selector"||copy.operands?.[1]!==variable||variable<0x4000||variable>=0x8000)return null;
    const cp=cmp0.target-1,gp=goto0.target-1,peek=lit(gp+20,1),cursorWrite=bl(gp+42),
        cmpModel=catalog.opcodes.get(cmp0.opcode),gpModel=catalog.opcodes.get(goto0.opcode);
    if(cmpModel?.kind!=="compare"||cmpModel.target!==(cp|1)||gpModel?.kind!=="goto-if"||gpModel.target!==(gp|1)||
        bl(cp+4)!==reward.half||bl(cp+20)!==reward.half||bl(gp+14)!==reward.word||
        !peek||!fit(peek.v,18)||![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(peek.v+i)===v)||
        !eq(cursorWrite,[0x6081,0x4770]))return null;
    for(const q of choice.rows){
        const s=q.records?.[2];
        if(!owns(s)||s.kind!=="var"||!fit(s.offset,5)||s.offset<q.root||s.offset+5>q.frontier||
            s.operands?.[0]!==variable||h(s.offset+1)!==variable||h(s.offset+3)!==s.operands?.[1]||
            allowed.has(s.operands[1]))return null;
        allowed.set(s.operands[1],q);
    }
    const rec=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    const stop=target(offset+33)-1,stopLeaf=bl(stop+2);
    if(!eq(stop,[0xb500])||!eq(stop+6,[0x2000,0xbc02,0x4708])||!eq(stopLeaf,[0x2100,0x7041,0x6081,0x4770]))return null;
    const cases=[],seen=new Set();
    for(let i=0;i<3;i++){
        const p=offset+11*i,name=h(p+3),q=allowed.get(name),branch=p+5,dest=w(branch+2);
        if(!q||seen.has(name)||h(p+1)!==variable||b(p)!==cmp0.opcode||target(p)!==cmp0.target||
            b(branch)!==goto0.opcode||target(branch)!==goto0.target||b(branch+1)!==1||
            !fit(dest,16)||Math.abs(dest-offset)>2048||over(dest,16,offset,34)||
            cases.some(x=>over(x.start,16,dest,16))||isProtected(dest,16)!==false)return null;
        seen.add(name);cases.push({selector:name,selection:q,start:dest});
        head.push(rec(p,"compare-rival-approach-selector",[2,2],[variable,name]),rec(branch,"goto-rival-approach-if-equal",[1,4],[1,dest]));
    }
    const ad=old.action.dispatcher,bank=lit(ad+4,2),normal=walk[0].stream.action.handlers?.filter(x=>x.kind===undefined||x.kind==="direction"),
        tails=walk[1].stream.action.handlers;
    if(!bank||(bank.v&3)||!fit(bank.v,4)||normal?.length!==1||tails?.length!==1||tails[0].kind!=="counted-tail"||
        !eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20])||
        !eq(bl(ad+26),[0x4710]))return null;
    const known=normal[0],tail=tails[0],ranges=[],handlers=new Map(),supports=new Set(),terminal=known.entries?.[2],
        spans=[[base,end-base],[runner-16,136],[nickname.offset,offset-nickname.offset],[offset,34],
            [owner.header,28],[owner.events,20],[objects,n*24],[ad,32],[bank.at,4],[cp,46],[gp,54],
            [peek.at,4],[peek.v,18],[stop,12],[stopLeaf,8],[old.apply,10],...cases.map(c=>[c.start,16])];
    if(tail.entries?.[2]!==terminal||!(terminal&1)||
        !eq(terminal-1,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770]))return null;
    let join=null,goto=null;
    for(const q of cases){
        const {start}=q,wait=start+7,jump=start+10,source=w(start+3),dest=w(jump+1),g=target(jump)-1;
        if(h(start+1)!==id||target(start)!==previous.apply.handler||target(wait)!==previous.wait.handler||
            h(wait+1)!==0||target(start+15)!==(stop|1)||!fit(dest,1)||Math.abs(dest-offset)>2048||
            (join!==null&&dest!==join)||(goto!==null&&g!==goto)||spans.some(([a,n])=>over(dest,1,a,n))||
            !eq(g,[0xb510,0x1c04])||bl(g+4)!==reward.word||!eq(g+8,[0x1c01,0x1c20])||
            bl(g+12)!==cursorWrite||!eq(g+16,[0x2000,0xbc10,0xbc02,0x4708])||
            !fit(source,2))return null;
        join=dest;goto=g;
        let count=0;
        while(count<12&&fit(source+count,1)&&b(source+count)!==0xfe)count++;
        if(!count||count===12||!fit(source,count+1)||b(source+count)!==0xfe||
            isProtected(source,count+1)!==false||
            [...spans,...ranges,[g,24],[dest,1]].some(([a,n])=>over(source,count+1,a,n)))return null;
        ranges.push([source,count+1]);
        q.bytes=Array.from({length:count+1},(_,i)=>b(source+i));q.source=source;q.wait=wait;q.jump=jump;
        q.records=[rec(start,"apply-lifecycle-followup",[2,4],[id,source]),
            rec(wait,"wait-lifecycle-followup",[2],[0]),rec(jump,"goto-rival-dialogue",[4],[dest])];
    }
    spans.push(...ranges,[goto,24],[join,1]);
    const normalDirs=new Set();
    function action(code){
        if(handlers.has(code))return handlers.get(code);
        const cell=bank.v+4*code,row=fit(cell,4)?w(cell):0;
        if((row&3)||!fit(row,12)||isProtected(cell,4)!==false||isProtected(row,12)!==false||
            spans.some(([p,n])=>over(cell,4,p,n)||over(row,12,p,n))||over(cell,4,row,12))return null;
        const entries=Array.from({length:3},(_,i)=>w(row+4*i));
        const a=entries[0]-1,k=entries[1]-1;
        if(!entries.every(v=>(v&1)&&fit(v-1,2))||entries[2]!==terminal||a===k||
            spans.some(([p,n])=>entries.some(e=>over(e-1,2,p,n))))return null;
        let hnd;
        if(code===tail.action){
            if(cell!==tail.cell||row!==tail.row||entries.some((v,i)=>v!==tail.entries[i])||
                !eq(a,[0xb530,0xb081,0x1c04,0x1c0d,0x2000|tail.direction])||bl(a+10)!==tail.directionLookup||
                bl(a+30)!==tail.init||bl(a+38)!==k||k!==tail.tick||tail.direction!==known.direction)return null;
            hnd=tail;
        }else{
            const dir=fit(a+6,2)?h(a+6)-0x2200:0;
            if(dir<1||dir>4||normalDirs.has(dir)||!eq(a,[0xb530,0x1c04,0x1c0d,0x2200|dir,0x2300])||
                bl(a+10)!==known.init||!eq(a+14,[0x1c20,0x1c29])||bl(a+18)!==k||
                !eq(a+22,[0x0600,0x0e00,0xbc30,0xbc02,0x4708])||
                !eq(k,[0xb510,0x1c0c])||bl(k+4)!==known.tick||
                !eq(k+8,[0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708])||
                (dir===known.direction&&(code!==known.action||cell!==known.cell||row!==known.row||entries.some((v,i)=>v!==known.entries[i]))))return null;
            normalDirs.add(dir);
            hnd={kind:"direction",action:code,cell,row,entries,init:known.init,tick:known.tick,direction:dir};
        }
        handlers.set(code,hnd);spans.push([cell,4],[row,12]);return hnd;
    }
    for(const q of cases){
        const actions=[...new Set(q.bytes.slice(0,-1))].map(action),sequence=q.bytes.slice(0,-1).map(op=>handlers.get(op));
        if(actions.some(x=>!x)||!sequence[0]||sequence[0].kind!=="direction"||
            sequence.slice(0,-1).some(x=>x.kind!=="direction")||
            !["direction","counted-tail"].includes(sequence.at(-1).kind))return null;
        supports.add(sequence.at(-1).kind);
        q.stream={...old,apply:q.start,wait:q.wait,
            movement:{start:q.source,end:q.source+q.bytes.length,count:q.bytes.length-1,bytes:q.bytes,role:"bounded-paired-walk-then-terminal"},
            action:{dispatcher:ad,handlers:actions}};
    }
    if(supports.size!==2)return null;
    return {kind:"starter-rival-approach",reward,nickname,base,end,runner,offset,frontier:join,selector:variable,id,
        records:[...head,...cases.flatMap(c=>c.records)],branches:cases,streams:cases.map(c=>c.stream),
        targets:[...new Set([cmp0.target,goto0.target,previous.apply.handler,previous.wait.handler,previous.wait.continuation,goto|1,
            ...[...handlers.values()].flatMap(h=>[...h.entries,h.init|1,h.tick|1,...(h.directionLookup?[h.directionLookup|1]:[])])])]};
}
module.exports={discover};
