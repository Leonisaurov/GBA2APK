"use strict";

// Diagnostic only, on the original pre-output block objects. A verified BL
// creates a possible local continuation; only a stock emitted leaf consuming
// this invocation's link proves the closed-return subset. Neither is a root,
// global dominance proof, or permission to admit a block.
const {translateThumb}=require("./arm.js");
const BASE=0x08000000, FIRST=BASE+0xc0, MAX=0x02000000, MAX_CALLER_LINES=1024, MAX_LEAF=16;
const stamp=/^  \/\* 0x([0-9a-f]+): .* \*\/$/;
const code=(op,p,next)=>"  "+translateThumb(op,p,next)?.replace(/goto gba_dispatch;/g,"return;");
const tags=(value)=>Number.isSafeInteger(value)&&value>=FIRST+1&&value<=BASE+MAX&&value%2===1;
const stockThumb=block=>block&&tags(block.key)&&block.aliasOf===undefined&&block.auditRoot!=="pointer-scan"&&
    block.auditUnsupported==null&&block.continuation==null&&Array.isArray(block.lines)&&Array.isArray(block.succs);
const siteOf=line=>{const match=typeof line==="string"&&stamp.exec(line);return match?parseInt(match[1],16):null;};
const signed11=n=>(n<<21)>>21;

function inspect(rom,{inventory,source,successor,site,erasedTail=rom?.length}={}){
    const refuse=reason=>({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<0xc4||rom.length>MAX||!Number.isSafeInteger(erasedTail)||
       erasedTail<0xc4||erasedTail>rom.length||!(inventory instanceof Map))return refuse("input");
    const fit=(p,n)=>Number.isSafeInteger(p)&&p%2===0&&p>=FIRST&&p+n<=BASE+erasedTail;
    const h=p=>rom.readUInt16LE(p-BASE);
    const pair=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800;
    if(!stockThumb(source)||inventory.get(source.key)!==source||!fit(site,6)||source.lines.length>MAX_CALLER_LINES||
       source.succs.length>64)return refuse("caller-inventory");
    if(!pair(site))return refuse("original-pair");
    const dest=site+4+4096*signed11(h(site)&2047)+2*(h(site+2)&2047),resume=site+4,lr=resume+1;
    if(!fit(dest,2)||dest===site||dest===site+2||dest===resume||(h(dest)&0xf800)===0xf800||
       (h(resume)&0xf800)===0xf800)return refuse("target-or-resume");
    let p=source.key-1,seen=false;
    for(let i=0;i<source.lines.length;i++){
        const at=siteOf(source.lines[i]); if(at===null)continue;
        if(at!==p||!fit(p,2)||(h(p)&0xf800)===0xf800)return refuse("caller-layout");
        if(at===site){
            const expected="  R[14] = "+lr+"u; R[15] = 0x"+dest.toString(16).padStart(8,"0")+"; return;";
            if(i+2!==source.lines.length||source.lines[i+1]!==expected||
               source.lines[i+1]!==code(h(site),site,h(site+2)))return refuse("emitted-call");
            seen=true;break;
        }
        if((h(p)&0xf800)===0xf000)return refuse("earlier-call");
        p+=2;
    }
    if(!seen)return refuse("emitted-call");
    const matches=source.succs.filter(e=>e?.auditDirect?.site===site);
    const locals=source.succs.filter(e=>e?.addr===resume&&e.local===true);
    if(matches.length!==1||matches[0].addr!==dest||matches[0].thumb!==true||
       matches[0].local===true||matches[0].auditDirect.from!==source.key||
       matches[0].auditRoute?.kind!=="encoded-target"||matches[0].auditRoute.condition!==null||
       locals.length!==1||locals[0]!==successor||successor.thumb!==true||
       successor.directThumbReturn!==true||successor.auditDirect!==undefined)return refuse("exact-successors");

    const proof={source:source.key,site,target:dest+1,resume:lr,lr,admission:false};
    const potential=reason=>({...proof,status:"potential",reason});
    const callee=inventory.get(dest+1);
    if(!stockThumb(callee)||callee.key!==dest+1)return potential("callee-not-admitted");
    if(callee.lines.length<2||callee.lines.length%2||callee.lines.length>2*MAX_LEAF)
        return potential("leaf-budget-or-layout");
    p=dest;
    const linked=new Set([14]);
    for(let i=0;i<callee.lines.length;i+=2,p+=2){
        // Do not intersect this pair, its local successor, or any part of
        // the already emitted caller prefix, including the second half.
        if(!fit(p,2)||p>=source.key-1&&p<=resume||siteOf(callee.lines[i])!==p)
            return potential("leaf-layout");
        const op=h(p),rm=(op>>>3)&15;
        const bx=(op&0xff87)===0x4700,mov=(op&0xff00)===0x4600,rd=(op&7)|(op>>>4&8);
        if(callee.lines[i+1]!==code(op,p,null))return potential("leaf-emission");
        if(bx||mov&&rd===15){
            if(!linked.has(rm)||i+2!==callee.lines.length)return potential("unbound-return");
            return {...proof,status:"closed-return",returnSite:p,returnRegister:rm,mechanism:bx?"bx":"mov-pc"};
        }
        if(!mov||rm===15||rd===13||rd===15)return potential("unsupported-leaf-opcode");
        if(linked.has(rm))linked.add(rd);else linked.delete(rd);
    }
    return potential("no-return");
}
module.exports={inspect};
