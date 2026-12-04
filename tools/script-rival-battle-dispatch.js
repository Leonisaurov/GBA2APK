"use strict";
const ROM=0x08000000;
// Two original compare ladders, ending before the selected actor movement.
function discover(rom,{trigger:q,face},fence=()=>false){
    const d=face?.compact,m=d?.motion,a=q?.release?.dialogue?.approach,
        selector=q?.release?.removal?.custody?.selector,{base,end,runner}=q??{};
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const cmp=a?.records?.[0],g=a?.records?.[1],branch=q?.branches?.find(x=>x.selector===selector);
    if(q?.kind!=="rival-battle-coordinate-trigger"||face?.kind!=="rival-battle-oak-face"||
        m?.trigger!==q||face.frontier!==q.selectorAt||q.selectorAt!==q.common+45||
        ![face,d,m,a].every(x=>x?.base===base&&x.end===end&&x.runner===runner)||
        !fit(base,end-base)||!(cmp?.target&1)||!(g?.target&1)||!branch||q.branches?.length!==3||
        q.tiles?.length!==3||branch.lanes?.length!==3||typeof fence!=="function")return null;
    function path(at,variable,rows,key,value){
        const ret=[],full=[];
        if(!fit(at,34)||fence(at,33)!==false)return null;
        let chosen=-1;
        for(const [i,r] of rows.entries()){
            const p=at+11*i,k=r[key],dest=r.target??r.root;
            if(!fit(dest,1)||b(p)!==cmp.opcode||target(p)!==cmp.target||h(p+1)!==variable||h(p+3)!==k||
                b(p+5)!==g.opcode||target(p+5)!==g.target||b(p+6)!==1||w(p+7)!==dest)return null;
            if(k===value){if(chosen>=0)return null;chosen=i;}
            full.push({offset:p,opcode:b(p),target:cmp.target,kind:"compare",params:[2,2],operands:[variable,k]},
                      {offset:p+5,opcode:b(p+5),target:g.target,kind:"goto-if",params:[1,4],operands:[1,dest]});
        }
        if(chosen<0)return null;
        ret.push(...full.slice(0,2*(chosen+1)));
        return {start:at,end:at+11*(chosen+1),records:ret};
    }
    const first=path(q.selectorAt,q.permanent,q.branches,"selector",selector);
    if(!first)return null;
    const out=[];
    for(const t of q.tiles){
        const second=path(branch.root,q.scratch,branch.lanes,"value",t.lane),
            side=branch.lanes.find(x=>x.value===t.lane);
        if(!second||!side||!fit(side.target,15)||!fit(branch.trainerEntry,1))return null;
        out.push({kind:"rival-battle-dispatch-lane",q,face,tile:t,first,second,landing:side.target,
            trainer:branch.trainerEntry,records:[...first.records,...second.records]});
    }
    return {kind:"rival-battle-post-oak-dispatch",q,face,lanes:out,targets:[cmp.target,g.target]};
}
module.exports={discover};
