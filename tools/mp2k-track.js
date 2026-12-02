"use strict";
const ROM=0x08000000,HEADER=0xc0;
const CONTROL=new Set([0xba,0xbb,0xbc,0xbd,0xbe,0xbf,0xc0,0xc1,0xc2,0xc3,0xc4,0xc5,0xc8]);
// Decode control flow rather than treating arbitrary bytes before FINE as a
// resource. Retain cursor boundaries and explicit, typed operands only.
function intervals(ranges){
    const out=[];
    for(const [a,n] of [...ranges].sort((x,y)=>x[0]-y[0])){
        const p=out[out.length-1],b=a+n;
        if(p&&a<=p[1])p[1]=Math.max(p[1],b);else out.push([a,b]);
    }
    return out;
}
function decode(rom,root,protectedRanges=[]){return parse(rom,root,intervals(protectedRanges));}
function parse(rom,root,protectedRanges){
    const pending=[{at:root-ROM,status:0,returns:[]}],seen=new Set(),commands=new Map(),occupied=new Map();
    let failure=null;
    const legal=(at,n=1)=>{
        if(at<HEADER||at+n>rom.length)return false;
        let l=0,r=protectedRanges.length;
        while(l<r){const mid=(l+r)>>>1;if(protectedRanges[mid][0]<at+n)l=mid+1;else r=mid;}
        return l===0||at>=protectedRanges[l-1][1];
    };
    const reject=(reason,at)=>{if(!failure)failure={reason,address:ROM+at};};
    while(pending.length&&!failure){
        const state=pending.pop(),start=state.at;
        let {at,status,returns}=state;
        const key=[at,status,...returns].join(":");
        if(seen.has(key))continue;
        if(seen.size>=16000){reject("state limit",at);break;}
        seen.add(key);
        if(!legal(at)){reject("cursor outside stream resources",at);break;}
        const first=rom.readUInt8(at),explicit=first>=0x80,op=explicit?first:status;
        if(!op){reject("missing running status",at);break;}
        if(explicit){
            at++;
            if(op>=0xbd)status=op;
        }
        const operands=[];
        const u8=kind=>{
            if(!legal(at)){reject("truncated operand",at);return 0;}
            const v=rom.readUInt8(at);
            operands.push({address:ROM+at,kind,value:v});at++;return v;
        };
        const target=()=>{
            if(!legal(at,4)){reject("truncated target",at);return 0;}
            const v=rom.readUInt32LE(at);
            operands.push({address:ROM+at,kind:"track",value:v});at+=4;
            if(!legal(v-ROM))reject("invalid track branch",v-ROM);
            return v-ROM;
        };
        const options=(kinds)=>{
            for(const kind of kinds){
                if(!legal(at)){reject("missing optional operand lookahead",at);return;}
                if(rom.readUInt8(at)>=0x80)break;
                u8(kind);
            }
        };
        let kind,edges=null;
        if(op>=0x80&&op<=0xb0)kind="wait";
        else if(op===0xb1){kind="end";edges=[];}
        else if(op===0xb2){kind="jump";edges=[{at:target(),status,returns}];}
        else if(op===0xb3){
            kind="pattern";const dst=target();
            if(returns.length===3)reject("pattern nesting limit",start);
            edges=[{at:dst,status,returns:[...returns,at]}];
        }else if(op===0xb4){
            kind="return";
            if(returns.length)edges=[{at:returns[returns.length-1],status,returns:returns.slice(0,-1)}];
        }else if(op===0xb5){
            kind="repeat";const count=u8("repeatCount"),dst=target();
            edges=count?[{at,status,returns},{at:dst,status,returns}]:[{at:dst,status,returns}];
        }else if(op===0xb9){
            kind="memory";const mode=u8("mode"),slot=u8("memorySlot");
            const readsSlot=mode>=3&&mode<=5||mode>=12&&mode<=17,
                value=u8(readsSlot?"memorySourceSlot":"memoryImmediate");
            if(mode>17||slot>=16||(readsSlot&&value>=16))reject("unrecognized memory command",start);
            if(mode>=6){const dst=target();edges=[{at,status,returns},{at:dst,status,returns}];}
        }else if(CONTROL.has(op)){kind="control";u8(op===0xbd?"instrument":"parameter");}
        else if(op===0xcd){
            kind="extension";const ext=u8("extension");
            if(ext===8||ext===9)u8("echo");else reject("unrecognized extension",start);
        }else if(op===0xce){kind="release";options(["key"]);}
        else if(op>=0xcf){kind="note";options(["key","velocity","gateOffset"]);}
        else reject("unrecognized command",start);
        if(failure)break;
        if(!explicit&&at===start){reject("non-advancing running status",start);break;}
        const record={address:ROM+start,opcode:op,explicit,kind,operands,end:ROM+at},prev=commands.get(start);
        if(prev&&(prev.opcode!==op||prev.end!==record.end)){
            reject("ambiguous command boundary",start);break;
        }
        for(let p=start;p<at;p++){
            const owner=occupied.get(p);
            if(owner!==undefined&&owner!==start){reject("overlapping commands",p);break;}
            occupied.set(p,start);
        }
        commands.set(start,record);
        pending.push(...(edges??[{at,status,returns}]));
    }
    return {commands:failure?[]:[...commands.values()],failure};
}
// Two independently valid roots can give overlapping bytes different
// command boundaries or operand roles. Keep true shared suffixes, but
// reject all roots participating in a disagreeing interpretation.
function reconcile(scores){
    const commands=new Map(),owners=new Map(),conflicts=new Set(),excluded=new Set(),ambiguous=new Set();
    for(const [root,score] of scores)for(const cmd of score.commands){
        const signature=[cmd.address,cmd.opcode,cmd.end,Number(cmd.explicit),
            ...cmd.operands.map(o=>o.address+":"+o.kind)].join("/");
        let occurrence=commands.get(signature);
        if(occurrence){occurrence.add(root);continue;}
        occurrence=new Set([root]);commands.set(signature,occurrence);
        for(let at=cmd.address;at<cmd.end;at++){
            const previous=owners.get(at);
            if(previous){
                conflicts.add(at);ambiguous.add(previous);ambiguous.add(occurrence);
            }else owners.set(at,occurrence);
        }
    }
    for(const roots of ambiguous)for(const root of roots)excluded.add(root);
    return {conflicts,excluded};
}
module.exports={decode,parse,intervals,reconcile};
