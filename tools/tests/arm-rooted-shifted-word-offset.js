"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),{execFileSync}=require("node:child_process");
const {analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../.."),u=v=>v>>>0;
const layouts=[[0x14c,0x240,4,3,7,0x02001100],[0x374,0x480,9,6,8,0x03001200]];
const variants=[
    ["lsr",1,27,0x80000000,true,16],
    ["lsr-32",1,0,0xffffffff,true,0],
    ["asr",2,29,0x80000000,true,-4],
    ["asr-subtract",2,29,0x80000000,false,4],
    ["asr-32-positive",2,0,0x7fffffff,true,0],
    ["ror-subtract",3,4,0x40,false,-4],
    ["unaligned-derived-word",2,0,0x80000000,true,null],
    ["unsupported-rooted-transfer",3,0,0x80,true,null], // RRX
    ["unknown-derived-word-base",1,27,0,true,null]
];
const expected=0xa4719ce2;
function fixture([entry,data,rn,rm,rd,ram],v,detachedLoad=false){
    const [name,mode,amount,index,up,delta]=v,rom=Buffer.alloc(0x620,0xff),
        w=(p,n)=>rom.writeUInt32LE(u(n),p),
        branch=(p,to)=>0xea000000|(((to-p-8)>>2)&0xffffff),
        lit=(p,r,source)=>0xe59f0000|(r<<12)|(source-p-8),
        slot=data+0x70,base=detachedLoad?ram:B+data;
    w(0,branch(0,entry));rom[0xb2]=0x96;
    w(entry,lit(entry,rn,slot));w(slot,base);
    w(entry+4,name==="unknown-derived-word-base"?0xe1a0000c|(rm<<12):lit(entry+4,rm,slot+4));
    w(slot+4,index);
    w(entry+8,0xe7100000|(up?0x00800000:0)|(rn<<16)|(rd<<12)|(amount<<7)|(mode<<5)|rm);
    w(entry+12,detachedLoad?0xef030000:branch(entry+12,entry+12));
    if(detachedLoad)w(entry+16,branch(entry+16,entry+16));
    if(delta!==null)w(data+delta,expected);
    return {rom,entry:B+entry,site:B+entry+8,base,address:base+delta,
        blocks:[{key:B+entry,lines:[0,4,8,12].map(o=>" /* 0x"+(B+entry+o).toString(16)+": fixture */")}]};
}
function check(result,f,[name,,,,,delta]){
    const witness=result.derivedWordReadExamples.filter(r=>r.key===f.site);
    if(delta===null){
        assert.deepEqual(witness,[]);
        assert(result.unresolvedExamples.some(r=>r.key===f.site&&r.reason===name),JSON.stringify(result));
    }else{
        assert.deepEqual(witness,[{key:f.site,address:f.address,value:expected}],name);
        assert.equal(result.unresolved,0,JSON.stringify(result));
    }
    assert.equal(result.admission,false);assert.equal(result.linkedReturnEdges,0);
}
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n))]));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-shifted-load-"));
let audited=0,jvm=0;
try{
    const cli=(cart,out,extra=[])=>run(process.execPath,["tools/recompiler.js",cart,"96",
        "--profile","tools/profile-empty.json","--java-dir",out,"--no-cartridge",...extra]);
    for(const [i,s] of layouts.entries())for(const v of variants){
        const f=fixture(s,v),opts={derivedWordLoads:true},dir=path.join(tmp,i+"-"+v[0]),
            cart=path.join(dir,"input.gba"),report=path.join(dir,"audit.json"),
            out=path.join(dir,"audited"),plain=path.join(dir,"plain");
        fs.mkdirSync(dir);fs.writeFileSync(cart,f.rom);
        check(analyze(f.rom,f.entry,f.blocks,opts),f,v);
        check(analyze(f.rom,f.entry,f.blocks,{...opts,sparseInventory:true}),f,v);
        cli(cart,out,["--audit",report,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]);
        check(JSON.parse(fs.readFileSync(report)).codeDiscovery.rootedRomCfg,f,v);
        cli(cart,plain);assert.deepEqual(tree(out),tree(plain),"audit does not change Java");
        audited++;fs.rmSync(dir,{recursive:true,force:true});
    }
    if(process.argv.includes("--jvm")){
        const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
            src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
        for(const [i,s] of layouts.entries())for(const v of variants.filter(x=>x[5]!==null)){
            const {rom,address}=fixture(s,v,true),dir=path.join(tmp,i+"-jvm-"+v[0]),
                cart=path.join(dir,"input.gba"),out=path.join(dir,"out"),classes=path.join(dir,"classes"),
                probe=path.join(dir,"Probe.java");
            fs.mkdirSync(classes,{recursive:true});fs.writeFileSync(cart,rom);cli(cart,out);fs.unlinkSync(cart);
            fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe{
    public static void main(String[] a){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        Game g=new Game(new byte[0]);
        g.ww(${address-4},0x3293dca7);g.ww(${address},0x${expected.toString(16)});g.ww(${address+4},0x103e756b);
        g.stepLogicFrame(128);
        if(g.R[${s[4]}]!=0x${expected.toString(16)}||(g.CPSR&32)!=0||
            g.rw(${address-4})!=0x3293dca7||g.rw(${address+4})!=0x103e756b)
            throw new AssertionError("ARM shifted WRAM read/guards");
    }
}`);
            run(bin,["-Xmx160m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...src(out),...src(path.join(root,"java/src/com/gba2apk/game")),probe]);
            run(bin,["-Xmx64m","-cp",classes,"com.gba2apk.game.Probe"]);jvm++;
            fs.rmSync(dir,{recursive:true,force:true});
        }
    }
    console.log(`ARM shifted word offset: ${audited} CLI audits, unchanged Java; ${jvm} detached WRAM reads`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
