"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{inspectIndexedPcAddress}=require("../local-thumb-dispatch");
const root=path.resolve(__dirname,"../.."),ROM=0x08000000;
function fixture(k,mutation){
    const direct=k%2===0,inline=k<2,first=k===1||k===2,p=0x180+0x80*k+(k%2)*2,
        guard=p-(direct?8:10),f=p+0x40,a=f-0x20,b=f-0x10,done=p+0x50,
        table=inline?(p+7)&~3:(p+0x77)&~3,adr=first?p-4:p-2;
    const [sel,ix,base,rd]=[[0,2,1,3],[4,1,5,7],[2,0,6,1],[1,3,2,5]][k];
    const rom=Buffer.alloc(p+0x100),H=(q,v)=>rom.writeUInt16LE(v,q),W=(q,v)=>rom.writeUInt32LE(v>>>0,q),
        B=(q,t)=>H(q,0xe000|((t-q-4)>>1&0x7ff)), C=(q,t,n)=>H(q,0xd000|n<<8|((t-q-4)>>1&255));
    W(0,0xea00002e);rom[0xb2]=0x96;W(0xc0,0xe59f7000);W(0xc4,0xe12fff17);W(0xc8,ROM+guard+1);
    H(guard,0x2801|(mutation==="other-register"?((sel+1)&7):sel)<<8);
    if(direct)C(guard+2,f,mutation==="signed"?12:8);
    else {C(guard+2,guard+6,9);B(guard+4,f);}
    H(adr,0xa000|base<<8|((table-((adr+4)&~3))>>2));
    H(first?p-2:p-4,(mutation==="scale"?0x0040:0x0080)|sel<<3|ix);
    H(p,0x5800|ix<<6|base<<3|rd);H(p+2,0x4687|rd<<3);
    if(inline&&p+4!==table)H(p+4,mutation==="padding"?0x2001:0x46c0);
    W(table,ROM+(mutation==="odd"?a+1:a));
    W(table+4,ROM+(mutation==="overlap"?table+2:b));
    for(const [q,v] of [[a,81],[b,98],[f,115]]){H(q,0x2000|6<<8|v);B(q+2,done);}
    B(done,done);
    return {rom,p,guard,a,b,f,done,table,sel,ix,base,rd};
}
const run=(...a)=>execFileSync(...a,{encoding:"utf8",stdio:"pipe"});
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-adr-word-"));
try {
    for(let k=0;k<4;k++){
        const f=fixture(k),d=path.join(scratch,String(k));fs.mkdirSync(d);
        const plan=inspectIndexedPcAddress(f.rom,f.p);
        assert.deepEqual(plan?.targets,[ROM+f.a,ROM+f.b]);
        assert.equal(plan.unprovedTransferEntry,true);
        const rom=path.join(d,"fixture.gba"),audit=path.join(d,"audit.json");
        fs.writeFileSync(rom,f.rom);
        run(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"180","--java-dir",d,
            "--audit",audit,"--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge"]);
        fs.unlinkSync(rom);
        const route=JSON.parse(fs.readFileSync(audit)).typedThumbSwitchRoutes?.examples.find(x=>x.site===ROM+f.p);
        assert.deepEqual(route?.targets,[f.a,f.b].map(a=>({key:ROM+a+1,emitted:true})),String(k));
        assert.equal(route.transferEntryUnproved,true);
        if(process.argv.includes("--jvm"))jvm(d,f);
    }
    for(const m of ["other-register","signed","scale","odd","overlap","padding"]){
        const f=fixture(m==="padding"?1:0,m);
        assert.equal(inspectIndexedPcAddress(f.rom,f.p),null,m);
    }
    console.log("PASS four relocated ADR absolute switch layouts, six refusal controls.");
} finally {fs.rmSync(scratch,{recursive:true,force:true});}
function jvm(d,f){
    const driver=path.join(d,"Check.java"),cls=path.join(d,"classes");
    fs.writeFileSync(driver,`package com.gba2apk.game;
final class Check{
static void check(Game g,int key,int expected){
    g.CPSR=0x3f;g.R[15]=key;
    for(int i=0;i<24&&g.R[15]!=${ROM+f.done};i++){
        if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("missing key "+Integer.toHexString(g.R[15]));
    }
    if(g.R[15]!=${ROM+f.done}||g.R[6]!=expected||(g.CPSR&Game.CPSR_T)==0)
        throw new AssertionError("original switch effects: "+g.R[6]+" / "+expected);
}
public static void main(String[] args){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
    int[] selectors={0,1,2,0x40000001,0x80000000,-1};
    int[] values={81,98,115,115,115,115};
    for(int i=0;i<selectors.length;i++){
        Game g=new Game(new byte[0]);g.R[${f.sel}]=selectors[i];final int[] n={0};final int selected=i;
        g.wordObserver=(read,address,word)->{
            if(!read||selected>=2||address!=${ROM+f.table}+4*selected||
                word!=(selected==0?${ROM+f.a}:${ROM+f.b}))
                throw new AssertionError("word read did not match the original table address/value");
            n[0]++;
        };
        check(g,${ROM+f.guard},values[i]);
        if(n[0]!=(i<2?1:0))throw new AssertionError("original word read was lost or duplicated");
    }
    Game alternate=new Game(new byte[0]);alternate.R[${f.base}]=0x02000000;alternate.R[${f.ix}]=4;
    alternate.ww(0x02000004,${ROM+f.b});
    NativeLocalThumbDispatch.B0.target0(alternate);
    if(alternate.R[${f.rd}]!=${ROM+f.b})throw new AssertionError("separate entry changed the original effective RAM read");
    alternate.R[${f.base}]=${ROM+f.table};alternate.R[${f.ix}]=8;
    try {NativeLocalThumbDispatch.B0.target0(alternate);}
    catch(IllegalStateException e){
        if(!e.getMessage().contains("lectura de cartucho no traducida")||alternate.R[${f.rd}]!=${ROM+f.b})throw e;
        return;
    }
    throw new AssertionError("non-table cart word was substituted");
}
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const files=x=>fs.readdirSync(x).filter(n=>n.endsWith(".java")).map(n=>path.join(x,n));
    run(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",cls,...files(d),...files(path.join(root,"java/src/com/gba2apk/game"))]);
    run(java,["-cp",cls,"com.gba2apk.game.Check"]);
}
