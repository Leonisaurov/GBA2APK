"use strict";
// Read an original ARM LDR PC target from live EWRAM/IWRAM. The route is
// dynamic: profile seeds only make the independent target code available.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-ldr-pc-index-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
function invoke(bin,args,check=true){
    const r=spawnSync(bin,args,{cwd:tmp,encoding:"utf8",timeout:90000});
    if(r.error)throw r.error;
    if(check)assert.equal(r.status,0,r.stdout+r.stderr);
    return r;
}
const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function test(relocate) {
    const ROM=0x08000000, a=0x100+relocate, target=0x260+relocate,
        thumb=0x2a2+relocate, veneer=0x2c0+relocate, armMutant=0x2e0+relocate;
    const b=Buffer.alloc(0x540,255), keys=[], scenarios=[];
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    w(0,0xea00002e);b[0xb2]=0x96;w(0xc0,0xeafffffe);
    const rb=relocate?4:2, ri=relocate?5:3;
    for(let cond=0;cond<2;cond++)for(const pre of [0,1])for(const add of [0,1])for(const reg of [0,1]){
        const site=a+12*scenarios.length;
        w(site,0x0410f000|(rb<<16)|(cond<<28)|(reg<<25)|(pre<<24)|(add<<23)|(pre<<21)|
            (reg?(2<<7)|ri:20));
        w(site+4,0xe3a07071);w(site+8,0xe12fff1e); // predicate-false marker, then return
        keys.push(ROM+site);
        scenarios.push([ROM+site,cond,pre,add,reg]);
    }
    w(target,0xe3a07037);w(target+4,0xe12fff1e);keys.push(ROM+target);
    h(thumb,0x273a);h(thumb+2,0x4770);keys.push(ROM+thumb+1);
    w(veneer,0xe12fff10|ri);keys.push(ROM+veneer);
    w(armMutant,0xe12fff10|ri);keys.push(ROM+armMutant);
    const dir=fs.mkdtempSync(path.join(tmp,"layout-")),firm=path.join(dir,"fixture.gba"),
        profile=path.join(dir,"profile.json"),gen=path.join(dir,"gen"),cls=path.join(dir,"cls"),probe=path.join(dir,"LdrPcIndex.java");
    fs.writeFileSync(firm,b);fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    invoke(process.execPath,[path.join(root,"tools/recompiler.js"),firm,"128","--java-dir",gen,"--profile",profile,"--no-cartridge"]);
    fs.unlinkSync(firm);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.util.ArrayList;
final class LdrPcIndex {
    static final int BASE=${ROM}, TARGET=${ROM+target}, THUMB=${ROM+thumb}, BX=${ROM+veneer},
        RB=${rb}, RI=${ri}, MUTANT=${ROM+armMutant};
    static final int[][] CASES={${scenarios.map(v=>"{"+v.join(",")+"}").join(",")}};
    static int checks, tests;
    static void eq(int a,int b,String message){
        checks++;
        if(a!=b)throw new AssertionError(message+" actual="+Integer.toHexString(a)+" expected="+Integer.toHexString(b));
    }
    static void start(Game g,int forKey,int flags){
        g.CPSR=flags|0x1f;g.R[15]=forKey;g.R[14]=BASE+0xc0;
    }
    static void run(Game g,int k){if(Program.run(g,k)==0)throw new AssertionError("missing emitted block");}
    static void check(int[] test,int n,boolean ram,int low,boolean mutation){
        final int site=test[0], code=test[1], pre=test[2], add=test[3], reg=test[4], flags=n<<28;
        final boolean taken=((n&4)!=0)==(code==0);
        Game g=new Game(new byte[0]);
        final int raw=TARGET|low, old=ram?0x03008100:0x02040180, signed=(add==1?1:-1)*(reg==1?12:20),
            changed=old+signed, effective=pre==1?changed:old;
        g.ww(effective,raw);g.ww(effective+4,0x6f1a7481);
        ArrayList<Integer> observed=new ArrayList<Integer>();
        g.wordObserver=(read,address,v)->{if(read)observed.add(address);};
        g.R[RB]=old;g.R[RI]=mutation?raw:3;start(g,mutation?MUTANT:site,flags);
        run(g,mutation?MUTANT:site);
        eq(g.CPSR,flags|0x1f,"flags and ARM mode are unchanged");
        eq(g.R[RB],taken?changed:old,"writeback when predicate passes");
        eq(observed.size(),taken?1:0,"read occurs only for passed predicate");
        if(taken){
            eq(observed.get(0),effective,"original indexed effective address");
            eq(g.R[15],TARGET,"LDR to PC clears both low bits");
            eq(g.R[7],0,"no poison fallthrough on taken branch");
            run(g,TARGET);
        }
        eq(g.R[7],taken?0x37:0x71,"independent arrival marker");
        eq(g.R[15],BASE+0xc0,"arrival return");
        tests++;
    }
    static void interwork(){
        Game g=new Game(new byte[0]);start(g,BX,0x80000000);g.R[RI]=THUMB|1;
        run(g,BX);eq(g.CPSR,0x8000003f,"BX uses low bit to select Thumb");eq(g.R[15],THUMB,"Thumb physical address");
        g.R[14]=BASE+0xc0;
        run(g,THUMB|1);eq(g.R[7],0x3a,"Thumb destination actually executes");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached Java required");
        if(args.length>0){check(CASES[0],4,false,1,true);return;}
        for(int[] test:CASES)for(int n=0;n<16;n++)for(int low=0;low<4;low++)
            for(boolean ram:new boolean[]{false,true})check(test,n,ram,low,false);
        interwork();
        System.out.println("PASS "+tests+" ARM LDR PC indexed cases, "+checks+" observations, Thumb BX contrast");
    }
}
`);
    invoke(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const cmd=["-Xmx150m","-cp",cls,"com.gba2apk.game.LdrPcIndex"];
    console.log(invoke(java,cmd).stdout.trim());
    const mutant=invoke(java,[...cmd,"bx-instead"],false);
    assert(mutant.status!==0&&mutant.stderr.includes("flags and ARM mode"),"undetected BX interworking mutant\n"+mutant.stderr);
}
try{
    test(0);test(0x40);
    console.log("PASS 2 BX mutation controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
