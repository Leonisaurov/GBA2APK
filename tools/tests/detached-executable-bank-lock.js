"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {proveArmStartupBanks}=require("../crt-resource-audit");
const project=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cpuset-bank-lock-"));
function fixture(thumb,kind){
    const rom=Buffer.alloc(0x500);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const code=0x280+kind*0x30+Number(thumb)*0x10,source=0x08000000+code;
    const rawSource=source+(kind===0?0x02000000:0x04000000);
    // Canonical IWRAM and a high physical mirror; vary both caller ISAs.
    const dest=thumb?0x03004320:0x03005678,rawDest=dest+(kind?0x478000:0);
    const control=kind===0?16:kind===1?0x04000008:8,service=kind===2?12:11;
    const at=thumb?0x140+kind*0x10:0xc0+kind*0x10, pool=0x200+kind*0x18;
    const al=(p,r,q,v)=>{w(p,0xe59f0000|(r<<12)|(q-p-8));w(q,v);};
    const tl=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    const want=41+kind+Number(thumb)*8;
    if(thumb){
        w(0,0xea00002e);al(0xc0,7,0xd0,0x08000001+at);w(0xc4,0xe12fff17);
        tl(at,0,pool,rawSource);tl(at+2,1,pool+4,rawDest);tl(at+4,2,pool+8,control);
        h(at+6,0xdf00|service);tl(at+8,5,pool+12,dest+1);
        h(at+10,0xf000);h(at+12,0xf803);  // BL at+20
        tl(at+14,6,pool+16,0x020000f0);h(at+16,0x6030);h(at+18,0xe7fe);h(at+20,0x4728);
        h(code,0x4805);h(code+2,0x4770);
    }else{
        w(0,0xea000000|((at-8)>>2));
        al(at,0,pool,rawSource);al(at+4,1,pool+4,rawDest);al(at+8,2,pool+8,control);
        w(at+12,0xef000000|(service<<16));al(at+16,5,pool+12,dest);
        w(at+20,0xe1a0e00f);w(at+24,0xe12fff15);
        al(at+28,6,pool+16,0x020000f0);w(at+32,0xe5860000);w(at+36,0xeafffffe);
        w(code,0xe59f0010);w(code+4,0xe12fff1e);
    }
    w(code+24,want);
    return {rom,source,rawSource,dest,rawDest,control,pool,site:0x08000000+at+(thumb?6:12),want};
}
function run(bin,args){execFileSync(bin,args,{cwd:project,stdio:"pipe"});}
function jvm(f,label){
    const dir=path.join(tmp,label),gen=path.join(dir,"java"),classes=path.join(dir,"classes"),
        cart=path.join(dir,"test.gba"),driver=path.join(dir,"Check.java");
    fs.mkdirSync(dir);fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
    run(process.execPath,["tools/recompiler.js",cart,"512","--profile","tools/profile-empty.json",
        "--no-cartridge","--typed-crt","--java-dir",gen]);
    fs.unlinkSync(cart);
    const lowered=fs.readFileSync(path.join(gen,"NativeCrtData.java"),"utf8");
    assert.match(lowered,/installTypedRamBank\(/);
    fs.writeFileSync(driver,`package com.gba2apk.game;
import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.BitSet;
final class Check {
    static void check(boolean yes,String why){if(!yes)throw new AssertionError(why);}
    static BitSet bits(Game g,String name)throws Exception{
        Field field=Game.class.getDeclaredField(name);field.setAccessible(true);
        BitSet result=(BitSet)field.get(g);
        return result==null?null:(BitSet)result.clone();
    }
    static void test(int offset)throws Exception{
        int dest=${f.dest},lock=dest+offset,codeBytes=${label.startsWith("thumb")?4:8};
        boolean conflict=offset>=0&&offset<32;
        String name="${label} offset="+offset;
        Game g=new Game(new byte[0]);
        check(Program.NO_CARTRIDGE,"not detached");
        Arrays.fill(g.iwram,(byte)0x71);
        g.installTypedIwramBank(dest,4,new int[]{0,4},new int[0],new int[0]);
        g.R[0]=0x08000400;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{0x08000401});
        byte[] expected=g.iwram.clone();
        if(!conflict)expected[(dest&0x7fff)+24]=(byte)${f.want};
        if(!conflict)for(int i=25;i<28;i++)expected[(dest&0x7fff)+i]=0;
        BitSet prepared=bits(g,"preparedIwram"),missing=bits(g,"missingIwram"),locked=bits(g,"lockedCrtBank");
        boolean rejected=false;
        try{g.stepFrame(400000);}
        catch(IllegalStateException ex){
            if(!conflict||!ex.getMessage().startsWith("reescritura de puente CRT traducido"))throw ex;
            rejected=true;
        }
        check(rejected==conflict,name+" wrong refusal outcome");
        check(Arrays.equals(g.iwram,expected),name+" unexpected IWRAM change");
        check(locked.equals(bits(g,"lockedCrtBank")),name+" changed veneer lock");
        g.requireTypedCrtCode(lock,12);
        if(conflict){
            check(prepared.equals(bits(g,"preparedIwram"))&&missing.equals(bits(g,"missingIwram")),
                name+" changed translated code or opaque-data marks");
            check(g.rw(0x020000f0)==0,name+" reached guest continuation");
        }else{
            g.requireStartupCode(dest,codeBytes);
            check(g.rw(0x020000f0)==${f.want},name+" installed guest code did not run");
            try{g.rh(${f.source});throw new AssertionError(name+" raw ROM reopened");}
            catch(IllegalStateException ex){check(ex.getMessage().contains("lectura de cartucho no traducida"),name+" wrong source diagnostic");}
        }
    }
    static void replace(int delta,boolean invalid)throws Exception{
        int old=${f.dest},dest=old+delta,source=0x08000400,control=0x84000004;
        Game g=new Game(new byte[0]);
        g.installTypedIwramBank(old,4,new int[]{0,4},new int[0],new int[0]);
        g.requireStartupCode(old,4);
        byte[] before=g.iwram.clone();
        g.R[0]=source;g.R[1]=dest;g.R[2]=control;
        try{
            g.installTypedCrtForwarders(source,dest,control,new int[]{invalid?0x08000400:0x08000401});
            check(!invalid,"bad destination admitted");
        }catch(IllegalStateException e){
            if(!invalid||!e.getMessage().contains("destino del puente CRT"))throw e;
            check(Arrays.equals(g.iwram,before),"invalid install wrote bytes");
        }
        if(!invalid)g.requireTypedCrtCode(dest,12);
        boolean stale=false;
        try{g.requireStartupCode(old,4);stale=true;}
        catch(IllegalStateException e){
            if(!e.getMessage().contains("rutina IWRAM todavía no preparada"))throw e;
        }
        check(stale==(delta!=0||invalid),"forwarder left stale IWRAM or revoked a valid owner");
    }
    static void bridgeOverlap(int delta)throws Exception{
        Game g=new Game(new byte[0]);
        int old=${f.dest},src=0x08000400,ctrl=0x84000004;
        g.R[0]=src;g.R[1]=old;g.R[2]=ctrl;
        g.installTypedCrtForwarders(src,old,ctrl,new int[]{0x08000401});
        g.requireTypedCrtCode(old,12);
        byte[] before=g.iwram.clone();
        boolean conflict=delta!=0&&Math.abs(delta)<16,rejected=false;
        g.R[1]=old+delta;
        try {g.installTypedCrtForwarders(src,g.R[1],ctrl,new int[]{0x08000405});}
        catch(IllegalStateException e){
            if(!e.getMessage().contains("solapamiento parcial de puentes CRT"))throw e;
            rejected=true;
        }
        check(rejected==conflict,"wrong bridge overlap outcome: "+delta);
        g.requireTypedCrtCode(old,12);
        if(rejected){
            check(Arrays.equals(g.iwram,before),"torn bridge wrote bytes");
            check(g.rw(old+12)==0x08000401,"old literal lost");
        }else{
            g.requireTypedCrtCode(old+delta,12);
            check(g.rw(old+delta+12)==0x08000405,"new literal not installed");
        }
    }
    public static void main(String[] args)throws Exception{
        for(int delta:new int[]{-16,-12,-8,-4,0,4,8,12,16})bridgeOverlap(delta);
        replace(0,false);replace(-16,false);replace(4,false);replace(0,true);
        for(int offset:new int[]{-16,0,4,16,24,32})test(offset);
    }
}`);
    const jav=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    run(jav,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources("java/src/com/gba2apk/game"),driver]);
    run(jav,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"]);
}
try{
    for(const thumb of [false,true])for(const kind of [0,2]){
        const f=fixture(thumb,kind),label=(thumb?"thumb":"arm")+"-"+kind;
        const [p,...rest]=proveArmStartupBanks(f.rom);
        assert.ok(p,label);assert.equal(rest.length,0);
        assert.deepEqual(p.entryPoints,[f.dest+Number(thumb)]);
        jvm(f,label);
    }
    console.log("PASS 36 bridge overlaps/controls, 16 forwarder ownership and rejection controls, 8 adjacent bank installs and 16 atomic executable-bank ownership refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
