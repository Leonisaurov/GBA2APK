"use strict";

// Real Thumb DMA3 bootstrap lowered by --irq-bootstrap, with a translated
// ARM target. Only the installation span is atomic; earlier guest MMIO and
// callback table writes precede the triggering instruction.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(cmd,args){
    const r=spawnSync(cmd,cmd===java?["-XX:-UsePerfData",...args]:args,
        {cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"irq-bootstrap-ownership-"));
const probe=`
package com.gba2apk.game;
import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.BitSet;

final class IrqBootOwnership {
    static void check(boolean yes,String why){if(!yes)throw new AssertionError(why);}
    static BitSet bits(Game g,String name)throws Exception{
        Field field=Game.class.getDeclaredField(name);field.setAccessible(true);
        BitSet value=(BitSet)field.get(g);
        return value==null?null:(BitSet)value.clone();
    }
    static void test(int dest,int table,int state,int delta)throws Exception{
        int locked=dest+delta,p=dest&0x7fff;
        boolean conflict=delta>=0&&delta<128;
        String label="IRQ bootstrap "+Integer.toHexString(dest)+" lock="+delta;
        Game g=new Game(new byte[0]);Arrays.fill(g.iwram,(byte)0x76);
        g.ww(0x03007ffc,0);
        g.installTypedIwramBank(dest,4,new int[]{0,4},new int[0],new int[0]);
        g.installTypedIwramBank(dest+80,4,new int[]{0,4},new int[0],new int[0]);
        g.requireStartupCode(dest+80,4);
        g.R[0]=0x08000400;g.R[1]=locked;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{0x08000341});
        byte[] before=Arrays.copyOfRange(g.iwram,p-16,p+144);
        BitSet prepared=bits(g,"preparedIwram"),missing=bits(g,"missingIwram"),locks=bits(g,"lockedCrtBank");
        boolean rejected=false;
        try{g.stepFrame(700000);}
        catch(IllegalStateException ex){
            if(!conflict||!ex.getMessage().startsWith("reescritura de puente CRT traducido"))throw ex;
            rejected=true;
        }
        check(rejected==conflict,label+" wrong refusal outcome");
        check(locks.equals(bits(g,"lockedCrtBank")),label+" lock map changed");
        g.requireTypedCrtCode(locked,12);
        if(conflict){
            check(Arrays.equals(before,Arrays.copyOfRange(g.iwram,p-16,p+144)),label+" partial target change");
            check(prepared.equals(bits(g,"preparedIwram"))&&missing.equals(bits(g,"missingIwram")),
                  label+" partial provenance change");
            check(g.R[7]!=0x47&&g.rw(0x03007ffc)==0,label+" continuation or vector published");
        }else{
            for(int k=0;k<4;k++){
                before[16+72+k]=(byte)(table>>>(8*k));
                before[16+76+k]=(byte)(state>>>(8*k));
            }
            check(Arrays.equals(before,Arrays.copyOfRange(g.iwram,p-16,p+144)),label+" output or adjacency altered");
            check(g.R[7]==0x47&&g.rw(0x03007ffc)==dest,label+" vector not published");
            check(g.rw(dest+72)==table&&g.rw(dest+76)==state,label+" literal mismatch");
            g.requireStartupCode(dest,72);
            g.requireStartupCode(dest+68,4);
            for(int off:new int[]{72,76,80,124}){
                try{g.requireStartupCode(dest+off,4);throw new AssertionError(label+" opaque or literal code "+off);}
                catch(IllegalStateException ex){check(ex.getMessage().contains("IWRAM"),label+" wrong authority diagnostic");}
            }
            try{g.rw(dest+80);throw new AssertionError(label+" reading opaque tail");}
            catch(IllegalStateException ex){check(ex.getMessage().contains("IWRAM"),label+" wrong opaque read diagnostic");}
            try{g.rw(dest);throw new AssertionError(label+" reading raw opcode");}
            catch(IllegalStateException ex){check(ex.getMessage().contains("IWRAM"),label+" wrong raw read diagnostic");}
        }
    }
    public static void main(String[] args)throws Exception{
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int offset:new int[]{-16,0,16,64,76,112,128})
            test(Integer.parseInt(args[0]),Integer.parseInt(args[1]),Integer.parseInt(args[2]),offset);
    }
}`;
try{
    run(process.execPath,["tools/tests/irq-bootstrap-fixture.js",tmp]);
    const file=path.join(tmp,"IrqBootOwnership.java");fs.writeFileSync(file,probe);
    for(const i of [0,1]){
        const base=path.join(tmp,"irq-boot-"+i),cart=base+".gba",gen=base+"-java",classes=base+"-classes";
        const expect=fs.readFileSync(base+".expect","utf8").trim().split(/ +/);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,
            "--profile","tools/profile-empty.json","--no-cartridge","--irq-bootstrap"]);
        fs.unlinkSync(cart);
        assert.match(fs.readFileSync(path.join(gen,"NativeIrqBoot.java"),"utf8"),/g\.armIrqCodeCopy\(/);
        assert(sources(gen).some(f=>path.basename(f).startsWith("JavaBlock")&&
            fs.readFileSync(f,"utf8").includes("NativeIrqBoot.arm0(g)")));
        run(java,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
        run(java,["-Xmx80m","-cp",classes,"com.gba2apk.game.IrqBootOwnership",...expect]);
    }
    console.log("PASS 4 adjacent IRQ installs with code/literal/opaque classification and 10 atomic IRQ bank/provenance refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
