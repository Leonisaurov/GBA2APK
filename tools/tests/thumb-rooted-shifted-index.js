"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),{execFileSync}=require("node:child_process");
const {analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const layouts=[[0x192,0xc0,0x220,2,4,3],[0x308,0x104,0x3c0,1,6,5]];
const variants=[
    ["lsl",0,2,2,8],["lsl-zero",0,0,4,4],["lsr",1,29,0x80000000,4],
    ["lsr-32",1,0,0xffffffff,0],["asr",2,29,0x80000000,-4],["asr-32",2,0,0x7fffffff,0],
    ["unaligned-derived-word",2,0,0x80000000,null],["unknown-derived-word-base",0,2,0,null]
];
function fixture([e,arm,base,low,index,ptr],[name,mode,amount,arg,delta],arithmeticOnly=false){
    const rom=Buffer.alloc(0x680,0xff),h=(p,n)=>rom.writeUInt16LE(n,p),w=(p,n)=>rom.writeUInt32LE(n>>>0,p);
    const slot=base+0x30,offset=(at,to)=>(to-((at+4)&~3))/4;
    w(0,0xea000000|(((arm-8)>>2)&0xffffff));rom[0xb2]=0x96;
    w(arm,0xe59f0000);w(arm+4,0xe12fff10);w(arm+8,B+e+1);
    h(e,0xa000|(ptr<<8)|offset(e,base));
    h(e+2,name==="unknown-derived-word-base"?(0x4640|low):(0x4800|(low<<8)|offset(e+2,slot)));
    h(e+4,(mode<<11)|(amount<<6)|(low<<3)|index);
    h(e+6,arithmeticOnly?(index<<3)|7:0x5800|(index<<6)|(ptr<<3)|7);
    if(arithmeticOnly){h(e+8,0xdf03);h(e+10,0xe7fe);}else h(e+8,0xe7fe);
    w(slot,arg);for(let i=-4;i<=8;i+=4)w(base+i,0xd2fd7218+9*i);
    const row=(key,...sites)=>({key,lines:sites.map(p=>" /* 0x"+p.toString(16)+": fixture */")});
    return {rom,entry:B+arm,site:B+e+7,blocks:[row(B+arm,B+arm,B+arm+4),
        row(B+e+1,...[0,2,4,6,8].map(i=>B+e+i))],address:B+base+delta,value:(0xd2fd7218+9*delta)>>>0};
}
function check(result,f,[name,,,,delta]){
    const witnessed=result.derivedWordReadExamples.filter(r=>r.key===f.site);
    if(delta===null){
        assert.deepEqual(witnessed,[]);
        assert(result.unresolvedExamples.some(r=>r.key===f.site&&r.reason===name),JSON.stringify(result));
    }else{
        assert.deepEqual(witnessed,[{key:f.site,address:f.address,value:f.value}],name);
        assert.equal(result.unresolved,0,JSON.stringify(result));
    }
    assert.equal(result.admission,false);assert.equal(result.linkedReturnEdges,0);
}
// Numeric identity is not an authenticated return edge. A copied low
// register retains the BL token across an unrelated NOP, but not its shift.
for(const [e,arm] of layouts)for(const shifted of [false,true]){
    const f=fixture([e,arm,e+0x60,2,4,3],variants[0]),callee=e+0x30,
        h=(p,n)=>f.rom.writeUInt16LE(n,p),offset=callee-e-4;
    h(e,0xf000|((offset>>12)&2047));h(e+2,0xf800|((offset>>1)&2047));h(e+4,0xe7fe);
    h(callee,0x4673);h(callee+2,shifted?0x001b:0x46c0);h(callee+4,0x4718);
    const row=(key,...sites)=>({key,lines:sites.map(p=>" /* 0x"+p.toString(16)+": fixture */")});
    const q=analyze(f.rom,f.entry,[f.blocks[0],row(B+e+1,B+e),row(B+e+5,B+e+4),
        row(B+callee+1,B+callee,B+callee+2,B+callee+4)],{derivedWordLoads:true});
    assert.equal(q.linkedReturnEdges,shifted?0:1);
    if(shifted)assert(q.indirectExamples.some(x=>x.from===B+callee+5&&x.key===B+e+5));
}
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
const tree=dir=>Object.fromEntries(fs.readdirSync(dir).sort().map(x=>[x,fs.readFileSync(path.join(dir,x))]));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-rooted-shifts-"));
let audited=0,executed=0;
try{
    const cli=(cart,out,extra=[])=>run(process.execPath,["tools/recompiler.js",cart,"96",
        "--profile","tools/profile-empty.json","--java-dir",out,"--no-cartridge",...extra]);
    for(const [i,s] of layouts.entries())for(const v of variants){
        const f=fixture(s,v),options={derivedWordLoads:true};
        check(analyze(f.rom,f.entry,f.blocks,options),f,v);
        check(analyze(f.rom,f.entry,f.blocks,{...options,sparseInventory:true}),f,v);
        const dir=path.join(temp,i+"-"+v[0]),cart=path.join(dir,"fixture.gba"),report=path.join(dir,"audit.json"),
            out=path.join(dir,"audited"),plain=path.join(dir,"plain");fs.mkdirSync(dir);fs.writeFileSync(cart,f.rom);
        cli(cart,out,["--audit",report,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]);
        check(JSON.parse(fs.readFileSync(report)).codeDiscovery.rootedRomCfg,f,v);
        cli(cart,plain);assert.deepEqual(tree(out),tree(plain),"audit must leave Java byte-identical");
        audited++;
    }
    if(process.argv.includes("--jvm")){
        const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java",
            sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
        for(const [i,s] of layouts.entries())for(const v of variants.filter(x=>x[4]!==null)){
            const {rom}=fixture(s,v,true),dir=path.join(temp,i+"-jvm-"+v[0]),cart=path.join(dir,"fixture.gba"),
                out=path.join(dir,"out"),cls=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
            fs.mkdirSync(cls,{recursive:true});fs.writeFileSync(cart,rom);cli(cart,out);fs.unlinkSync(cart);
            fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(128);
        if(g.R[${s[4]}]!=${v[4]}||g.R[7]!=${v[4]}||(g.CPSR&32)==0)
            throw new AssertionError("incorrect shifted value in detached Thumb");
    }
}`);
            run(bin,["-Xmx160m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",cls,...sources(out),
                ...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
            run(bin,["-Xmx64m","-cp",cls,"com.gba2apk.game.Probe"]);executed++;
            fs.rmSync(dir,{recursive:true,force:true});
        }
    }
    console.log("Thumb shifted index: "+audited+" complete CLI audits, unchanged Java; "+executed+" detached arithmetic runs");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
