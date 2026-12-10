"use strict";
// Standalone emitter stage over independently proved ROM layouts. Until the
// CLI integrates the stage, replace exactly one generated SWI here.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
    assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),{analyze}=require("../rooted-bios-fastset-copy"),
    {prepare}=require("../rooted-fastset-java");
const runtime=path.join(root,"java/src/com/gba2apk/game");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fastset-java-"));
const srcs=p=>fs.readdirSync(p).filter(x=>x.endsWith(".java")).map(x=>path.join(p,x));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(exe,args)=>execFileSync(exe,args,{encoding:"utf8",timeout:90000,maxBuffer:4<<20});
const base=0x08000000;
try{
    for(const thumb of [false,true])for(const words of [8,16]){
        const stem=path.join(dir,(thumb?"thumb":"arm")+"-"+words),
            rootPc=words===8?0x140:0x2c0,pc=thumb?rootPc+16+(words===8?2:0):rootPc,
            site=pc+(thumb?6:12),key=base+site+Number(thumb),
            literals=rootPc+0x38,src=words===8?0x340:0x4c0,
            dest=words===8?0x02007fc0:0x030000bc;
        const rom=Buffer.alloc(0x600,0xff);
        const w=(i,v)=>rom.writeUInt32LE(v>>>0,i),h=(i,v)=>rom.writeUInt16LE(v,i),
            word=i=>(Math.imul(i+4,0x10234431)^0xd50271c9)>>>0;
        w(0,0xea000000|((rootPc-8)>>2)); rom[0xb2]=0x96;
        [base+src,dest,words].forEach((v,i)=>w(literals+i*4,v));
        const order=words===8?[2,0,1]:[1,0,2];
        if(thumb){
            w(rootPc,0xe59f3000); w(rootPc+4,0xe12fff13); w(rootPc+8,base+pc+1);
            order.forEach((r,i)=>h(pc+2*i,0x4800|(r<<8)|((literals+r*4-((pc+2*i+4)&~3))>>2)));
            h(site,0xdf0c);h(site+2,0xe7fe);
        }else{
            order.forEach((r,i)=>w(pc+4*i,0xe59f0000|(r<<12)|(literals+r*4-pc-4*i-8)));
            w(site,0xef0c0000);w(site+4,0xeafffffe);
        }
        for(let i=0;i<words;i++)w(src+4*i,word(i));
        const proof=analyze(rom);
        assert.equal(proof.status,"proved",JSON.stringify(proof));
        assert.deepEqual(proof.copies,[{site:key,source:base+src,destination:dest,words,control:words,
            data:Array.from({length:words},(_,i)=>word(i))}]);
        const emit=prepare(rom,proof);
        assert(emit);
        assert.equal(emit.emit(dir),null);
        assert.equal(emit.call(key^1),null);
        const statement=emit.call(key);
        assert.equal(statement,"RootedFastSetCopy.copy0(g);");
        assert.equal(emit.call(key),statement);
        assert.deepEqual(emit.placements(),[key]);
        assert.deepEqual(emit.placements(new Set()),[]);
        assert.equal(emit.emit(dir,new Set()),null);
        const different=Buffer.from(rom);different[src]^=1;
        assert.equal(prepare(different,proof),null);
        const fill={...proof,copies:[{...proof.copies[0],control:words|0x01000000}]};
        assert.equal(prepare(rom,fill),null);
        const cart=stem+".gba",probe=stem+"-Check.java";
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(probe,`package com.gba2apk.game;
import java.nio.file.*;
import java.util.*;
final class Check {
    static final boolean THUMB=${thumb};
    static final int SRC=${base+src}, DST=${dest}, WORDS=${words};
    static final int GUARD=0x61ba205e;
    static void check(boolean a,String m){if(!a)throw new AssertionError(m);}
    static int value(int i,boolean overlay) {
        int w=((i+4)*0x10234431)^0xd50271c9;
        return overlay&&i==0?(w&0xff0000ff)|0x00188200:w;
    }
    static Game fresh(byte[] cart,boolean overlay){
        Game g=new Game(cart);
        for(int i=-1;i<=WORDS;i++)g.ww(DST+4*i,GUARD);
        if(overlay)g.beginPaletteCopy(SRC+1,0x030011c0,new int[]{0x00112233});
        return g;
    }
    static void copy(byte[] cart,boolean overlay){
        Game g=fresh(cart,overlay);
        int entry=Program.ENTRY;
        if(THUMB)check(Program.run(g,entry)!=0&&(g.CPSR&32)!=0,"ARM to Thumb entry");
        g.R[3]=0xe75bd11f;g.R[4]=0x29ec3d84;
        int priorFlags=g.CPSR;
        ArrayList<String> trace=new ArrayList<>();
        g.wordObserver=(read,a,v)->{
            if((read&&a>=SRC&&a<SRC+4*WORDS)||(!read&&a>=DST&&a<DST+4*WORDS))
                trace.add((read?"R":"W")+a+":"+v);
        };
        check(Program.run(g,${base+pc+Number(thumb)})!=0,"copy dispatch");
        check(g.R[15]==${base+site+(thumb?2:4)}&&g.CPSR==priorFlags,"PC/flags");
        check(g.R[0]==SRC&&g.R[1]==DST&&g.R[2]==WORDS&&g.R[3]==0xe75bd11f&&g.R[4]==0x29ec3d84,
            "R0 through R4");
        check(trace.size()==2*WORDS,"ordered read/write events");
        for(int i=0;i<WORDS;i++){
            int v=value(i,overlay);
            check(trace.get(2*i).equals("R"+(SRC+4*i)+":"+v),"read event "+i+" "+overlay+" actual="+trace.get(2*i)+" expected="+"R"+(SRC+4*i)+":"+v);
            check(trace.get(2*i+1).equals("W"+(DST+4*i)+":"+v),"write event "+i);
        }
        g.wordObserver=null;
        for(int i=-1;i<=WORDS;i++)
            check(g.rw(DST+4*i)==(i<0||i>=WORDS?GUARD:value(i,overlay)),"copied word or guard "+i);
    }
    static void reject(byte[] cart,int scenario){
        Game g=fresh(cart,false);
        g.CPSR=0x1f|(THUMB?32:0);
        g.R[0]=SRC;g.R[1]=DST;g.R[2]=WORDS;
        if(scenario>=0&&scenario<3)g.R[scenario]+=4;
        if(scenario==3)g.CPSR^=32;
        int[] saved=g.R.clone();int priorFlags=g.CPSR;
        g.wordObserver=(r,a,v)->{throw new AssertionError("guard allowed a memory effect");};
        try {
            RootedFastSetCopy.copy0(g);
            throw new AssertionError("expected typed guard refusal");
        } catch(IllegalStateException e){
            check(e.getMessage().startsWith("CpuFastSet fuera de la prueba"),e.getMessage());
        }
        check(g.CPSR==priorFlags&&Arrays.equals(saved,g.R),"guard changed CPU state");
        g.wordObserver=null;
        for(int i=-1;i<=WORDS;i++)check(g.rw(DST+4*i)==GUARD,"guard changed WRAM");
    }
    public static void main(String[] args)throws Exception{
        byte[] cart=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        copy(cart,false);copy(cart,true);
        if(Program.NO_CARTRIDGE)for(int n=0;n<4;n++)reject(cart,n);
        else reject(cart,-1);
    }
}
`);
        for(const detached of [false,true]){
            const gen=stem+(detached?"-detached":"-attached"),classes=gen+"-classes";
            run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"48","--java-dir",gen,
                "--profile",path.join(root,"tools/profile-empty.json"),...(detached?["--no-cartridge"]:[])]);
            const helper=emit.emit(gen,new Set([key]));
            assert(helper);
            if(detached){
                const original=`g.swi(${thumb?12:786432}, ${base+site});`;
                const matches=srcs(gen).filter(file=>fs.readFileSync(file,"utf8").includes(original));
                assert.equal(matches.length,1);
                const content=fs.readFileSync(matches[0],"utf8");
                assert.equal(content.split(original).length,2);
                fs.writeFileSync(matches[0],content.replace(original,statement));
                fs.unlinkSync(cart);
            }
            fs.mkdirSync(classes);
            run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...srcs(gen),...srcs(runtime),probe]);
            run(java,["-Xmx150m","-cp",classes,"com.gba2apk.game.Check",cart]);
        }
    }
    console.log("PASS FastSet emitted Java stage: 4 proved ARM/Thumb layouts, 8 JVMs and 16 exact stock/overlay routes, register/WRAM guards, ordered reads/stores and 20 live-provenance refusals");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
