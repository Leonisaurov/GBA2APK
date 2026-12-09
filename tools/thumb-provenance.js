"use strict";

const ROM=0x08000000;
const valid=(rom,p,n)=>p>=0xc0&&p+n<=rom.length;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

function literal(rom,at,reg){
    if(!valid(rom,at,2))return null;
    const op=rom.readUInt16LE(at);
    if((op&0xff00)!==(0x4800|(reg<<8)))return null;
    const pool=((at+4)&~3)+4*(op&255);
    return valid(rom,pool,4)?{value:rom.readUInt32LE(pool),pool}:null;
}

// Direct producers and derived values expose the same pool evidence.
function directEvidence(rom,start,end,regs){
    if(end-start!==regs.length*2)return null;
    const facts=new Map();
    for(let at=start;at<end;at+=2){
        if(!valid(rom,at,2))return null;
        const r=(rom.readUInt16LE(at)>>>8)&7,fact=literal(rom,at,r);
        if(!fact||facts.has(r)||overlaps(fact.pool,4,start,end+2-start))return null;
        facts.set(r,fact);
    }
    if(regs.some(r=>!facts.has(r)))return null;
    return {start,args:regs.map(r=>facts.get(r).value),pools:[...facts.values()].map(x=>x.pool)};
}

// Local constant expressions preceding a Thumb copy. Unknown input or
// control flow ends the slice; runtime still checks all proven arguments.
function directCall(rom,at){
    if(!valid(rom,at,4))return null;
    const hi=rom.readUInt16LE(at),lo=rom.readUInt16LE(at+2);
    if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return null;
    const target=at+4+((hi<<21)>>9)+2*(lo&2047);
    return valid(rom,target,2)?target:null;
}

// A direct leaf with no memory side effects, branches or calls. Low registers
// are modeled individually rather than preserved by assuming an ABI.
function leaf(rom,target,incoming,callerStart,callerEnd){
    for(let end=target;end<=target+24&&valid(rom,end,2);end+=2){
        if(rom.readUInt16LE(end)!==0x4770)continue;
        if(overlaps(target,end+2-target,callerStart,callerEnd-callerStart))return null;
        return constants(rom,end,[],[[target,end,true]],{incoming,allowCall:false});
    }
    return null;
}

function constants(rom,site,wanted,path=null,options={}){
    const h=p=>rom.readUInt16LE(p);
    let values=options.incoming?.slice()??Array(options.highMoves?15:8).fill(null);
    const pools=[];
    let call=null,usesHighMove=false;
    let start=path?path[0][0]:Math.max(0xc0,site-24);
    const unary=(r,v,f)=>values[r]=v===null?null:f(v)>>>0;
    const binary=(r,a,b,f)=>values[r]=a===null||b===null?null:f(a,b)>>>0;
    for(const [begin,end,strict] of path||[[start,site,false]])for(let p=begin;p<end;p+=2){
        if(!valid(rom,p,2))return null;
        const op=h(p),dst=op&7,src=(op>>>3)&7,reg=(op>>>8)&7,k=op&255;
        if((op&0xf800)===0xf000&&options.allowCall&&p+4<=end&&!call){
            const target=directCall(rom,p);
            const result=target===null?null:leaf(rom,target,values,start,site+2);
            if(!result){if(strict)return null;values.fill(null);pools.length=0;start=p+2;continue;}
            values=result.values;
            pools.push(...result.pools);
            call={at:p,target};
            p+=2;
        }else if((op&0xf800)===0x4800){
            const fact=literal(rom,p,reg);
            values[reg]=fact?fact.value:null;
            if(fact)pools.push(fact.pool);
        }else if((op&0xf800)===0xa000){
            values[reg]=ROM+((p+4)&~3)+4*k;
        }else if((op&0xf800)===0x2000)values[reg]=k;
        else if((op&0xf800)===0x3000)unary(reg,values[reg],a=>a+k);
        else if((op&0xf800)===0x3800)unary(reg,values[reg],a=>a-k);
        else if((op&0xf800)===0x1800){
            const n=(op>>>6)&7,b=op&0x0400?n:values[n];
            binary(dst,values[src],b,(a,b)=>op&0x0200?a-b:a+b);
        }else if((op&0xe000)===0&&(op&0x1800)!==0x1800){
            const bits=(op>>>6)&31,mode=(op>>>11)&3;
            unary(dst,values[src],v=>mode===0?v<<bits:mode===1?(bits?v>>>bits:0):
                (bits?v>>bits:v>>31));
        }else if((op&0xffc0)===0x4300)binary(dst,values[dst],values[src],(a,b)=>a|b);
        else if(options.highMoves&&op!==0x46c0&&(op&0xff00)===0x4600&&(op&0xc0)!==0&&
                ((op&7)|((op>>>4)&8))<15){
            // High-register MOV reads the architectural PC at p+4;
            // unlike ADR, it does not round this operand to a word.
            // A destination of PC is still a transfer, not fall-through.
            const source=(op>>>3)&15;
            values[(op&7)|((op>>>4)&8)]=source===15?ROM+p+4:values[source];
            usesHighMove=true;
        }else if(options.highMoves&&((op&0xffc0)===0x4280||(op&0xf800)===0x2800)){
            // Compare modifies flags, not the register facts of a decoded
            // fall-through. Other proof consumers keep their prior rules.
        }else if(op!==0x46c0){
            if(strict)return null;
            values.fill(null);pools.length=0;call=null;usesHighMove=false;start=p+2;
        }
    }
    if(wanted.some(r=>values[r]===null)||pools.some(p=>overlaps(p,4,start,site+2-start)))return null;
    return {args:wanted.map(r=>values[r]),start,pools,values,call,usesHighMove};
}

// Bounded forward diamond (conditional split and one unconditional merge).
// Evaluate each path separately. Never merge registers from different arms.
function diamond(rom,site,wanted,independentArms=false){
    const h=p=>rom.readUInt16LE(p),signed=(n,b)=>(n<<(32-b))>>(32-b),start=Math.max(0xc0,site-32);
    for(let p=site-8;p>=start;p-=2){
        const ins=h(p);
        if((ins&0xf000)!==0xd000||((ins>>>8)&15)>=14)continue;
        const other=p+4+2*signed(ins&255,8);
        if(other<p+6||other>=site)continue;
        const jump=other-2,b=h(jump);
        if((b&0xf800)!==0xe000)continue;
        const merge=jump+4+2*signed(b&2047,11);
        if(merge<other+2||merge>site)continue;
        const common=independentArms?[]:[[start,p,false]],tail=[[merge,site,true]];
        const left=constants(rom,site,wanted,[...common,[p+2,jump,true],...tail]);
        const right=constants(rom,site,wanted,[...common,[other,merge,true],...tail]);
        // A matching diamond without two complete arguments is deliberately
        // distinct from no diamond: don't fall back to its last arm.
        return left&&right?[left,right].map(x=>({...x,split:p,merge})):[];
    }
    return null;
}

// `null` means no diamond; an empty result means a diamond was found
// but not proved. Never substitute a straight-line proof for an open path.
function copyArguments(rom,site,regs){
    if(!Number.isInteger(site)||(site&1)||!valid(rom,site,2)||!regs.length||
       new Set(regs).size!==regs.length||regs.some(r=>!Number.isInteger(r)||r<0||r>=8))
        return {source:"invalid",choices:[]};
    const alternatives=diamond(rom,site,regs);
    if(alternatives!==null)return {source:"branch-alternatives",choices:alternatives.map(({args,start,pools})=>({args,start,pools}))};
    const direct=directEvidence(rom,site-2*regs.length,site,regs);
    if(direct)return {source:"literal",choices:[direct]};
    const local=constants(rom,site,regs,null,{allowCall:true});
    if(!local)return {source:"constant-slice",choices:[]};
    const {args,start,pools,call}=local;
    return {source:call?"direct-leaf":"constant-slice",choices:[{args,start,pools,...(call?{call}:{})}]};
}

// A decoded fall-through ending at a register transfer. The caller supplies
// the already-decoded instruction interval, never an arbitrary address scan.
function linearRegister(rom,start,site,reg){
    if(!Number.isInteger(reg)||reg<0||reg>=15||!valid(rom,site,2)||
       (start|site)&1||start<0xc0||site<=start||site-start>24)return null;
    // After an unmodeled instruction, start from unknown registers. A
    // fully reconstructed suffix needs no facts from before that barrier.
    const result=constants(rom,site,[reg],[[start,site,false]],{highMoves:true});
    return result&&site-result.start>=4?{value:result.args[0],pools:result.pools,
        ...(result.usesHighMove?{usesHighMove:true}:{})}:null;
}

// The caller identifies the exact BL edge and the decoded continuation.
// Do not combine values from a different caller or infer an indirect call.
function returnedRegister(rom,callerStart,callAt,site,reg){
    if(!Number.isInteger(reg)||reg<0||reg>=8||!valid(rom,site,2)||
       (callerStart|callAt|site)&1||callerStart<0xc0||callAt<callerStart||
       callAt-callerStart>24||site<callAt+4||site-callAt>28)return null;
    const result=constants(rom,site,[reg],[[callerStart,callAt,false],
        [callAt,callAt+4,true],[callAt+4,site,true]],{allowCall:true});
    return result?.call?.at===callAt?{value:result.args[0],pools:result.pools,call:result.call}:null;
}

// Starting only from a decoded direct BL, follow a bounded fall-through
// across compiler block splits. The same strict semantic evaluator must
// accept every instruction before a register transfer.
function returnTransfer(rom,callerStart,callAt){
    for(let at=callAt+4;at<=callAt+28&&valid(rom,at,2);at+=2){
        const op=rom.readUInt16LE(at),kind=op&0xff87;
        if(kind===0x4700||kind===0x4687){
            const result=returnedRegister(rom,callerStart,callAt,at,(op>>>3)&15);
            return result?{...result,at,isBx:kind===0x4700}:null;
        }
        if((op&0xe000)===0xe000||(op&0xf000)===0xd000||(op&0xff00)===0xbd00||
           (op&0xff87)===0x4487||(op&0xf8ff)===0xc800)return null;
    }
    return null;
}

// Each arm must produce its own value from unknown registers. These are
// candidate edges only: a bounded slice cannot exclude another incoming
// edge to either arm, the merge, or the transfer itself.
function branchRegister(rom,site,reg){
    if(!Number.isInteger(reg)||reg<0||reg>=8||!valid(rom,site,2)||(site&1))return [];
    const paths=diamond(rom,site,[reg],true)||[];
    if(paths.some(({pools,split})=>pools.some(p=>overlaps(p,4,split,site+2-split))))return [];
    return paths.map(({args,pools,split,merge})=>({value:args[0],pools,split,merge}));
}

// GNU ARMv4T-style indirect call: BL sets its native Thumb LR, and the
// exact one-instruction veneer BX Rn exchanges mode without touching LR.
// Only nominate a local constant caller value. No ABI assumption about an
// ordinary function and no statement about other veneer callers/entries.
function callViaRegister(rom,start,site){
    if((start|site)&1||start<0xc0||site<=start||site-start>24||
        !Number.isInteger(start)||!Number.isInteger(site))return null;
    const via=directCall(rom,site);
    if(via===null||overlaps(via,2,start,site+4-start))return null;
    const bx=rom.readUInt16LE(via),reg=(bx>>>3)&15;
    if((bx&0xff87)!==0x4700||reg>=8)return null;
    const proof=constants(rom,site,[reg],[[start,site,false]]),raw=proof?.args[0];
    if(!Number.isInteger(raw)||!(raw&1)&&(raw&3))return null;
    const width=raw&1?2:4,offset=(raw&-width)-ROM;
    if(!valid(rom,offset,width)||overlaps(offset,width,start,site+4-start)||
        overlaps(offset,width,via,2)||
        proof.pools.some(p=>overlaps(p,4,via,2)||overlaps(p,4,offset,width)||overlaps(p,4,site,4)))return null;
    return {target:raw,via:ROM+via+1,reg,producer:ROM+proof.start};
}
module.exports={copyArguments,literal,linearRegister,returnedRegister,returnTransfer,branchRegister,callViaRegister};
