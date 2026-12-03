"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const [dir,wanted]=process.argv.slice(2);
if(process.argv.length!==4||!/^0x[0-9a-f]{1,8}$/i.test(wanted||"")){
    console.error("usage: node trace-prefix.js GENERATED_DIR 0xADDRESS");
    process.exit(2);
}
const target=Number(wanted)>>>0;
const read=f=>fs.readFileSync(path.join(dir,f),"utf8");
const dispatch=new Map();
for(const file of fs.readdirSync(dir).filter(x=>/^JavaBlock\d+\.java$/.test(x))){
    const text=read(file),func=new Map();
    for(const f of text.matchAll(/^static void (f\d+)\(Game g\) \{ int\[\] R = g\.R;\n([\s\S]*?)^\}/gm)){
        func.set(f[1],f[2].split(/\n/).map(x=>x.trim()).filter(Boolean));
    }
    for(const m of text.matchAll(/^case (0x[0-9a-f]+): (f\d+)\(g\); return \d+;$/gmi)){
        assert.ok(func.has(m[2])); const k=Number(m[1]);assert.ok(!dispatch.has(k));
        dispatch.set(k,func.get(m[2]));
    }
}
const entry=Number(read("Program.java").match(/\bENTRY=(0x[0-9a-f]{1,8});/i)?.[1]);
assert.ok(Number.isInteger(entry)&&(entry&3)===0,"missing aligned ARM entry");
const r=Array(16).fill(null),origin=Array(16).fill("unknown");
const flags={T:0,N:null,Z:null,C:null,V:null};
const exact=Object.create(null),mem=Object.create(null);
function count(out,label){out[label]=(out[label]||0)+1;}
let retired=0,stores=0,typedReads=0,stop=null;
const u=x=>x>>>0;
const value=s=>Number(s);
const unknown=(kind,details={})=>{throw{kind,...details};};
const val=(i)=>{if(r[i]==null)unknown("unknown register",{register:i});return r[i];};
function set(i,v,why){
    if(i<0||i>=16)unknown("invalid register");
    r[i]=v===null?null:u(v);origin[i]=why;
    if(i!==15&&r[i]===target)count(exact,why);
}
function memUse(kind,address,why){
    if(address===target)count(mem,kind+": "+why);
}
function jump(pc){
    if((pc&(flags.T?1:3))!==0)unknown("unaligned control target");
    set(15,pc,"direct control");
}
function binaryReturn(i){
    const x=val(i);flags.T=x&1;jump(x&~1);
}
const ramWord=a=>(a&3)===0&&((a>=0x02000000&&a<0x02040000)||(a>=0x03000000&&a<0x03008000));
function execute(line){
    let m=line.match(/^R\[(\d+)\]\s*=\s*(0x[0-9a-f]+);(?:\s*if\(g.endBlock\(\)\)return;)?$/i);
    if(m){set(+m[1],value(m[2]),"literal");return line.includes("endBlock")?"end":null;}
    m=line.match(/^R\[14\] = (0x[0-9a-f]+); R\[15\] = (0x[0-9a-f]+); if\(g.endBlock\(\)\)return;$/i);
    if(m){set(14,value(m[1]),"link");jump(value(m[2]));return "end";}
    if(line==="if(g.endBlock())return;")return "end";
    m=line.match(/^\{ g\.CPSR = \(g\.CPSR & ~CPSR_T\) \| \(\(R\[(\d+)\] & 1\) != 0 \? CPSR_T : 0x0\); R\[15\] = R\[\1\] & ~0x1; if\(g\.endBlock\(\)\)return; \}$/)
      ||line.match(/^\{ int _bx(\d+)=R\[\1\] & 0x1; g\.CPSR = \(g\.CPSR & ~CPSR_T\) \| \(_bx\1 != 0 \? CPSR_T : 0x0\); R\[15\] = R\[\1\] & ~0x1; if\(g\.endBlock\(\)\)return; \}$/);
    if(m){binaryReturn(+m[1]);return "end";}
    m=line.match(/^g\.msr\(R\[(\d+)\], 9, 0\);$/);
    if(m){
        const x=val(+m[1]);
        if(x!==18&&x!==31)unknown("unmodeled processor mode");
        flags.T=0;flags.N=flags.Z=flags.C=flags.V=0;
        // Banked values are not presumed equal after MSR.
        for(const i of [13,14])set(i,null,"CPU mode switched");
        return null;
    }
    m=line.match(/^g\.alu\((\d+),(\d+),(\d+),(g\.(?:imm|shift)\(.+\)),(true|false),false,false\);$/);
    if(m){
        const op=+m[1],rn=+m[2],rd=+m[3],sf=m[5]==="true";
        let y,shiftSource=-1,carry=flags.C,b=m[4].match(/^g\.imm\((\d+),(\d+)\)$/);
        if(b){const x=+b[1],k=+b[2]; y=u((x>>>k)|(x<<(32-k)));if(k)carry=y>>>31;}
        else{
            b=m[4].match(/^g\.shift\((\d+),0,(\d+),false\)$/);
            if(!b)unknown("unsupported shifter");
            shiftSource=+b[1];const x=val(shiftSource),k=+b[2];if(k>31)unknown("shifter range");
            if(k)carry=(x>>>(32-k))&1;y=u(x<<k);
        }
        let x=null,v;
        if(op!==13)x=val(rn);
        switch(op){
            case 13:v=y;break;
            case 2:v=u(x-y);break;
            case 4:v=u(x+y);break;
            case 14:v=u(x&~y);break;
            default:unknown("unsupported ALU",{op});
        }
        if(sf){
            flags.N=v>>>31;flags.Z=Number(v===0);
            if(op===2){flags.C=Number(x>=y);flags.V=((x^y)&(x^v))>>>31;}
            else if(op===4){flags.C=Number(x+y>0xffffffff);flags.V=(~(x^y)&(x^v))>>>31;}
            else flags.C=carry;
        }
        const provenance=[op===13?null:origin[rn],origin[shiftSource]].find(x=>x?.includes("cursor"));
        set(rd,v,provenance||(rn===15?"PC-relative computation":"ALU constant"));
        return null;
    }
    m=line.match(/^if \(g.cond\(0x([0-3])\)\) \{ R\[15\] = (0x[0-9a-f]+); if\(g.endBlock\(\)\)return; \}$/i);
    if(m){
        const c=+m[1],f=c<2?flags.Z:flags.C;
        if(f===null)unknown("ambiguous condition");
        if(f===(c%2===0?1:0)){jump(value(m[2]));return "end";}
        return null;
    }
    if(line==="{ int _b0=R[0]; g.ww((_b0 + 520), R[0]); }"){
        if(val(0)!==0x04000000)unknown("unexpected prelude MMIO store");
        memUse("prelude-write",val(0)+520,origin[0]);stores++;return null;
    }
    const stm=/^\{ int _b=R\[([02])\]; int _i, _k=0; for \(_i=0; _i<8; _i\+\+\) if \(\((1|4) & \(1<<_i\)\) != 0\) \{ g\.ww\(\(_b \+ 4\*_k\) & ~0x3, \(_i==[02] && _k!=0 \? _b\+4 : R\[_i\]\)\); _k\+\+; \} R\[\1\] = _b \+ 4; \}$/;
    m=line.match(stm);
    if(m){
        const i=+m[1],a=val(i);
        if(!ramWord(a)||i===0&&+m[2]!==4||i===2&&+m[2]!==1)unknown("unexpected store/writeback");
        memUse("word store",a,i===0?"clear cursor":"CRT copy cursor");
        stores++;
        set(i,a+4,i===0?"clear cursor":"CRT copy cursor");return null;
    }
    if(line.startsWith("if(R[14]==")&&line.includes("NativeGnuCrtWords")){
        // Parse every generated guard independently; never call emitted word()
        // and never load bytes from the underlying cartridge.
        const pat=/if\(R\[14\]==(\d+)&&R\[4\]==(\d+)&&R\[2\]>=(\d+)&&R\[2\]<(\d+)&&\(\(R\[2\]-(\d+)\)&3\)==0&&R\[3\]==(\d+)-R\[2\]&&R\[1\]==(\d+)\+\(R\[2\]-(\d+)\)\)\{R\[0\]=NativeGnuCrtWords\.word\d+\(\(R\[2\]-(\d+)\)>>>2\);R\[1\]\+=4;\}else /g;
        const plans=[...line.matchAll(pat)];
        const fallback="{ { int _b=R[1]; int _i, _k=0; for (_i=0; _i<8; _i++) if ((1 & (1<<_i)) != 0) { R[_i]=g.rw((_b + 4*_k) & ~0x3); _k++; } R[1] = _b + 4; } }";
        if(!plans.length||line.replace(pat,"")!==fallback)unknown("unmodeled emitted copy");
        const d=val(2),source=val(1),L=val(14),end=val(4),remaining=val(3);
        const hit=plans.filter(p=>{
            const [lr,a,b,e,b2,a2,q,b3,b4]=p.slice(1).map(Number);
            if(!ramWord(d)||a!==a2||b!==b2||b!==b3||b!==b4)unknown("nonidentical copy guard fields");
            return L===lr&&end===a&&d>=b&&d<e&&(d-b)%4===0&&remaining===a-d&&source===q+d-b;
        });
        if(hit.length!==1)unknown(hit.length?"ambiguous typed copy":"first unproved cartridge read",
            {source,destination:d,remaining,link:L});
        set(0,null,"opaque modeled typed word");set(1,source+4,"CRT source cursor");typedReads++;
        return null;
    }
    unknown("unmodeled generated statement");
}
let key=entry;
jump(entry);
try{
    for(;retired<75000;retired++){
        key=(val(15)&~1)|flags.T;
        const lines=dispatch.get(key);
        if(!lines)unknown("unemitted key");
        let done=false;
        for(const line of lines){if(execute(line)==="end"){done=true;break;}}
        if(!done)unknown("no closed dispatch end");
    }
    unknown("structural dispatch cap");
}catch(e){
    if(e instanceof Error)throw e;stop={key,...e};
}
const hex=x=>typeof x==="number"?"0x"+x.toString(16):x;
const report={entry:hex(entry),target:hex(target),retired,stores,typedReads,
    registerMatches:exact,addressMatches:mem,
    stop:Object.fromEntries(Object.entries(stop).map(([k,v])=>[k,hex(v)]))};
console.log(JSON.stringify(report,null,2));
