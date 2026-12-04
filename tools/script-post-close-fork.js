"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Reuse an independently matched comparison/call machinery. The two new
// dual-actor branches are structure witnesses, not grants to their command
// bytes or the four pending movement streams.
function discover(rom,{close,fork,movement}={}){
    if(!close||!fork||movement?.kind!=="offline-structure-only")return null;
    const {base,end,runner,frontier:from,offset,records}=close;
    const {readers,table,branchReader,predicateReader}=fork;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const slot=o=>base+4*o,endSlot=o=>slot(o)<end;
    const find=o=>endSlot(o)?w(slot(o)):0;
    const target=p=>find(b(p));
    if(base!==fork.base||end!==fork.end||runner!==fork.runner||(base&3)||(end&3)||
        end-base<128||end-base>1024||!fit(base,end-base)||!fit(offset,26)||from!==offset+4||
        !fit(fork.offset,22)||fork.frontier!==fork.offset+22||fork.frontier>=offset||
        !fit(readers?.half,22)||!fit(readers?.word,48)||!fit(table,18)||
        records?.length!==2||records[0].kind!=="close-message"||records[1].kind!=="wait-frames"||
        !records.every((r,i)=>r.offset===offset+i&&r.opcode===b(r.offset)&&r.target===target(r.offset)))return null;
    const cmp=b(from),call=b(from+5),ct=find(cmp),ft=find(call),prior=fork.records;
    if(cmp===call||!(ct&1)||!(ft&1)||!fit(ct-1,46)||!fit(ft-1,54)||
        branchReader!==ft-1+6||predicateReader!==ft-1+32||fork.targets?.[0]!==ct||fork.targets?.[1]!==ft||
        b(from+11)!==cmp||b(from+16)!==call||b(from+6)!==1||b(from+17)!==1||
        prior?.length!==4||!prior.every((r,i)=>{
            const p=fork.offset+[0,5,11,16][i],t=i%2?ft:ct;
            return r.offset===p&&r.opcode===(i%2?call:cmp)&&r.opcode===b(p)&&r.target===t;
        })||b(fork.offset+6)!==1||b(fork.offset+17)!==1||
        ![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(table+i)===v))return null;
    const variable=h(from+1),left=h(from+3),right=h(from+14);
    if(variable<0x4000||variable>=0x8000||h(from+12)!==variable||left===right)return null;
    const old=fork.children;
    if(old?.length!==2||!old.every((c,i)=>fit(c.start,11)&&
        c.start===w(fork.offset+[7,18][i])&&c.wait===c.start+7&&c.returnAt===c.start+10&&
        target(c.start)===movement.apply?.handler&&target(c.wait)===movement.wait?.handler&&
        target(c.returnAt)===c.returnTarget&&h(c.start+1)===c.actor))return null;
    const actor=old[0].actor,returnTarget=old[0].returnTarget;
    if(!Number.isInteger(actor)||actor<1||actor>254||returnTarget!==old[1].returnTarget||
        old[1].actor!==actor||!(returnTarget&1)||!fit(returnTarget-1,12))return null;
    const a=w(from+7),d=w(from+18);
    if(over(a,18,d,18))return null;
    const protectedSpans=[[base,end-base],[runner-16,136],[offset,26],[fork.offset,22],...old.map(c=>[c.start,11]),
        [ct-1,46],[ft-1,54],[readers.half,22],[readers.word,48],[table,18],[returnTarget-1,12]];
    const children=[],seen=new Set();
    for(const start of [a,d]){
        if(!fit(start,18)||Math.abs(start-from)>0x4000||protectedSpans.some(([p,n])=>over(start,18,p,n))||
            target(start)!==movement.apply.handler||h(start+1)!==actor||
            target(start+7)!==movement.apply.handler||h(start+8)!==255||
            target(start+14)!==movement.wait.handler||h(start+15)!==0||
            target(start+17)!==returnTarget)return null;
        const motions=[w(start+3),w(start+10)];
        if(motions.some(m=>!fit(m,2)||seen.has(m)||over(m,2,a,18)||over(m,2,d,18)||
            protectedSpans.some(([p,n])=>over(m,2,p,n)))||motions[0]===motions[1])return null;
        motions.forEach(m=>seen.add(m));
        children.push({start,wait:start+14,returnAt:start+17,returnTarget,
            applies:[{address:start,actor,motion:motions[0]},{address:start+7,actor:255,motion:motions[1]}]});
    }
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    return {offset:from,frontier:from+22,base,end,runner,children,readers,table,branchReader,predicateReader,
        records:[record(from,"compare-follow-route",[2,2],[variable,left]),
            record(from+5,"call-if-follow-route",[1,4],[1,a]),
            record(from+11,"compare-follow-route",[2,2],[variable,right]),
            record(from+16,"call-if-follow-route",[1,4],[1,d])],targets:[ct,ft]};
}
module.exports={discover};
