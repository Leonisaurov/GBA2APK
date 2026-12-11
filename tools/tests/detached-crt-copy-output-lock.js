"use strict";

// Exercise the recompiled ARM SWINE dispatch, not a replacement Java
// stub. The existing proven table fixture has two independently relocated
// data/fill rows. No original cartridge exists at Java runtime.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const {closedPlans}=require("../crt-resource-audit");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"crt-data-output-"));
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(cmd,args){
    const r=spawnSync(cmd,cmd===java?["-XX:-UsePerfData",...args]:args,
        {cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function one(id){
    const cart=path.join(tmp,"data-"+id+".gba"),rom=fs.readFileSync(cart),
        base=rom.readUInt32LE(0x1d0)-0x08000000;
    rom.writeUInt32LE(0,base+0x54); // make the data row complete
    const fill=id===0?0:0x4fa63721;
    rom.writeUInt32LE(fill,base+0x80);
    const [{rows}]=closedPlans(rom);
    assert.equal(rows.length,2);assert.equal(rows[1].fillValue,fill);
    const output=rows.map((r,i)=>Array.from(i===0?
        rom.subarray(base,base+r.bytes):Buffer.alloc(r.bytes).fill(rom.subarray(base+0x80,base+0x84))));
    fs.writeFileSync(cart,rom);
    const gen=path.join(tmp,"gen-"+id),classes=path.join(tmp,"classes-"+id),
        file=path.join(tmp,"CrtDataLock.java");
    run(process.execPath,["tools/recompiler.js",cart,"100","--java-dir",gen,
        "--profile","tools/profile-empty.json","--no-cartridge","--typed-crt"]);
    fs.unlinkSync(cart);
    const block=fs.readFileSync(path.join(gen,"JavaBlock0.java"),"utf8"),
        lowered=fs.readFileSync(path.join(gen,"NativeCrtData.java"),"utf8");
    assert.match(block,/case 0x8000204:[\s\S]*NativeCrtData\.copy0\(g\)/);
    assert.match(lowered,/g\.beginTypedCrtCopy\(/);
    assert.match(lowered,/g\.fillTypedCrtWords\(/);
    fs.writeFileSync(file,`
package com.gba2apk.game;
import java.util.Arrays;
final class CrtDataLock {
    static final int[] TABLE={${rows.map(r=>r.tableRow).join(",")}},
        SOURCE={${rows.map(r=>r.source).join(",")}},
        DEST={${rows.map(r=>r.destination).join(",")}},
        CONTROL={${rows.map(r=>r.control|0).join(",")}};
    static final int[][] OUTPUT={${output.map(b=>"{"+b.join(",")+"}").join(",")}};
    static void check(boolean yes,String msg){if(!yes)throw new AssertionError(msg);}
    static void test(int row,int delta){
        int dest=DEST[row],locked=dest+delta,bytes=OUTPUT[row].length;
        boolean conflict=delta<bytes&&delta+16>0;
        String name="relocation ${id} row="+row+" delta="+delta;
        Game g=new Game(new byte[0]);
        Arrays.fill(g.iwram,(byte)0x71);
        g.R[0]=0x08000400;g.R[1]=locked;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{0x08000501});
        byte[] expected=g.iwram.clone();
        if(!conflict)
            for(int i=0;i<bytes;i++)expected[(dest&0x7fff)+i]=(byte)OUTPUT[row][i];
        g.CPSR=0xdf;g.R[4]=TABLE[row];g.R[15]=0x08000204;
        boolean rejected=false;
        try {check(JavaBlock0.run(g,0x08000204)==3,name+" untranslated block");}
        catch(IllegalStateException e){
            if(!conflict||!e.getMessage().startsWith("reescritura de puente CRT traducido"))throw e;
            rejected=true;
        }
        check(rejected==conflict,name+" wrong refusal outcome");
        check(Arrays.equals(expected,g.iwram),name+" unexpected RAM change");
        check(g.R[0]==SOURCE[row]&&g.R[1]==dest&&g.R[2]==CONTROL[row]&&
            g.R[4]==TABLE[row]+12&&g.R[15]==(conflict?0x08000214:0x08000210),name+" wrong continuation");
        g.requireTypedCrtCode(locked,12);
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE,"expected detached execution");
        for(int i=0;i<2;i++)
            for(int x:new int[]{-16,-4,0,4,OUTPUT[i].length-4,OUTPUT[i].length})test(i,x);
    }
}`);
    run(java,["-Xmx256m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CrtDataLock"]);
}
try{
    run(process.execPath,["tools/tests/crt-resource-audit.js","--partial-data",tmp]);
    one(0);one(1);
    console.log("PASS 8 exact CRT data/fill outputs and 16 atomic protected-destination refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
