"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Frame-neutral prefix only. The independently scoped picture and the
// three typed object roots must already be admitted when these records
// publish; their original comparison semantics choose the next root.
function discover(rom,{confirm,choice,engine,lifecycle,portrait=choice?.shared?.portrait}={}){
    if(!confirm||choice?.kind!=="offline-object-choice-proof"||!portrait||
        !engine?.catalog?.opcodes?.get||lifecycle?.owner?.kind!==2)return null;
    const {base,end,runner,header,events,rows}=choice,offset=portrait.end,frontier=offset+35;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const binds=(p,r)=>r?.offset===p&&r.opcode===b(p)&&r.target===target(p)&&(r.target&1);
    const arity=(q,p)=>q?.kind===p&&q.arity===2;
    if(![confirm,engine,lifecycle].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        confirm.choice!==choice||lifecycle.owner.header!==header||
        (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||!fit(runner-16,136)||
        !fit(header,28)||!fit(events,20)||w(header+4)!==events||
        !fit(portrait.offset,40)||portrait.offset!==confirm.frontier||
        portrait.offset!==choice.shared?.afterConfirmMovement||offset!==portrait.offset+5||
        portrait.kind!=="show-portrait-witness"||!binds(portrait.offset,portrait)||
        portrait.params?.length!==3||[2,1,1].some((x,i)=>x!==portrait.params[i])||
        portrait.operands?.[0]!==h(portrait.offset+1)||portrait.operands?.[1]!==b(portrait.offset+3)||
        portrait.operands?.[2]!==b(portrait.offset+4)||rows?.length!==3||
        confirm.records?.length!==2||confirm.records[0].kind!=="apply-starter-confirmation-face"||
        confirm.records[1].kind!=="wait-starter-confirmation-face"||
        !fit(confirm.offset,10)||confirm.frontier!==confirm.offset+10||
        !confirm.records.every((r,i)=>binds(confirm.offset+7*i,r)))return null;
    const prior=lifecycle.records?.[1],state=target(offset)-1,read=lifecycle.reader,photo=portrait.target-1,
        save=lit(state,2),live=lit(state+2,3),half=portrait.half;
    if(lifecycle.records?.length!==2||!fit(prior?.offset,2)||!binds(prior.offset,prior)||
        prior.kind!=="save-replace-lifecycle-state"||prior.opcode!==b(offset)||prior.target!==target(offset)||
        prior.operands?.[0]!==b(prior.offset+1)||b(offset+1)!==b(prior.offset+1)||
        read?.at!==state+10||read.reg!==2||read.src!==1||
        !save||!live||save.value!==live.value+2||(live.value&1)||!ram(live.value,4)||
        !eq(state+4,[0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770])||
        !fit(half,22)||bl(photo+4)!==half)return null;
    const catalog=engine.catalog.opcodes,choices=new Map(),actorIds=new Set();
    let variable=null,compare=null,goto=null;
    for(const row of rows){
        const set=row.records?.[2],species=row.records?.[3],cmp=row.records?.[8],jump=row.records?.[9],id=row.localId;
        if(!Number.isInteger(id)||id<1||id>254||actorIds.has(id)||!fit(row.row,24)||b(row.row)!==id||
            w(row.row+16)!==row.root||!fit(row.root,row.frontier-row.root)||row.records?.length!==10||
            !fit(set?.offset,5)||!fit(species?.offset,5)||!fit(cmp?.offset,5)||!fit(jump?.offset,6)||
            !binds(row.root+2,set)||!binds(set.offset+5,species)||!binds(cmp.offset,cmp)||
            !binds(cmp.offset+5,jump)||jump.offset+6!==row.frontier||
            set.kind!=="var"||species.kind!=="var"||cmp.kind!=="compare"||jump.kind!=="goto-if"||
            set.target!==species.target||!arity(catalog.get(set.opcode),"var")||catalog.get(set.opcode).target!==set.target||
            set.operands?.[0]!==h(set.offset+1)||set.operands?.[1]!==h(set.offset+3)||
            species.operands?.[0]!==h(species.offset+1)||h(species.offset+1)!==portrait.operands[0]||
            species.operands?.[1]!==h(species.offset+3)||
            jump.operands?.[0]!==1||b(jump.offset+1)!==1||w(jump.offset+2)!==confirm.offset||
            jump.operands?.[1]!==confirm.offset)return null;
        const [v,selector]=set.operands;
        if(v<0x4000||v>=0x8000||v===portrait.operands[0]||choices.has(selector)||
            (variable!==null&&variable!==v)||(compare&&compare.target!==cmp.target)||(goto&&goto.target!==jump.target))return null;
        choices.set(selector,row);actorIds.add(id);variable=v;compare=cmp;goto=jump;
    }
    const cmpModel=catalog.get(compare.opcode),jumpModel=catalog.get(goto.opcode),
        c=compare.target-1,j=goto.target-1,word=ROM+jumpModel?.wordRead,table=jumpModel?.table;
    if(!arity(cmpModel,"compare")||cmpModel.target!==compare.target||jumpModel?.kind!=="goto-if"||
        jumpModel.target!==goto.target||jumpModel.params?.length!==2||jumpModel.params[0]!==1||jumpModel.params[1]!==4||
        ROM+jumpModel.take!==j||!fit(word,48)||bl(j+14)!==word||!fit(table,18)||lit(j+20,1)?.value!==table||
        !eq(bl(j+42),[0x6081,0x4770])||bl(c+4)!==half||bl(c+20)!==half||
        ![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(table+i)===v))return null;
    const forbidden=[[base,end-base],[runner-16,136],[header,28],[events,20],[confirm.offset,15],[photo,58],
        [state,22],[read.at,2],[save.at,4],[live.at,4],[half,22],[word,48],[table,18],[c,46],[j,54],
        ...rows.flatMap(q=>[[q.root,q.frontier-q.root],[q.row,24]])];
    if(forbidden.some(([p,n])=>over(offset,35,p,n)))return null;
    const branches=[],seen=new Set(),records=[];
    const add=(offset,kind,params,operands)=>records.push({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    add(offset,"save-replace-lifecycle-state",[1],[b(offset+1)]);
    for(let i=0;i<3;i++){
        const compareAt=offset+2+11*i,branch=compareAt+5,selector=h(compareAt+3),q=choices.get(selector),dest=w(branch+2);
        if(!q||seen.has(q)||b(compareAt)!==compare.opcode||target(compareAt)!==compare.target||
            h(compareAt+1)!==variable||b(branch)!==goto.opcode||target(branch)!==goto.target||b(branch+1)!==1||
            !fit(dest,1)||Math.abs(dest-offset)>0x4000||over(dest,1,offset,36)||
            forbidden.some(([p,n])=>over(dest,1,p,n))||branches.some(q=>q.target===dest))return null;
        seen.add(q);branches.push({selector,localId:q.localId,root:q.root,row:q.row,target:dest,branch});
        add(compareAt,"compare-starter-selector",[2,2],[variable,selector]);
        add(branch,"goto-starter-question-if-equal",[1,4],[1,dest]);
    }
    return {base,end,runner,offset,frontier,portraitAt:portrait.offset,choice,variable,half,word,table,
        reader:{at:read.at,reg:read.reg,src:read.src},branchReader:j+6,predicateReader:j+32,records,branches,
        targets:[prior.target,compare.target,goto.target]};
}
module.exports={discover};
