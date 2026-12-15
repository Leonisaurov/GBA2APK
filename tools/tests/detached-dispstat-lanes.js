"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-dispstat-lanes-"));
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass the pinned stock mGBA oracle binary");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,encoding:"utf8",timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const probe=`
package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
final class DispstatLanes {
    public static void main(String[] a)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int base=Integer.parseUnsignedInt(a[0],16),addr=0x04000004;
        for(String ln:Files.readAllLines(Paths.get(a[1]))){
            String[] p=ln.split(" ");
            int isa=Integer.parseInt(p[0]),phase=Integer.parseInt(p[1]),line=Integer.parseInt(p[2]),
                kind=Integer.parseInt(p[3]),write=Integer.parseUnsignedInt(p[4]);
            Game g=new Game(new byte[0]);
            g.wh(addr,((line+1)<<8)|0x10);
            g.stepLogicFrame(20000);
            final boolean[] done={false};
            g.blockObserver=k->{
                if(done[0]||g.rh(addr+2)!=line||((g.rh(addr)>>>1)&1)!=phase)return;
                done[0]=true;
                int oldPc=g.R[15],oldCpsr=g.CPSR,pc=base+kind*0x40+isa*0x20;
                g.R[15]=pc;g.CPSR=0xdf|(isa<<5);g.R[0]=addr;g.R[1]=write;
                if(Program.run(g,pc|isa)<=0)throw new AssertionError("untranslated lane probe");
                System.out.printf("%d %d %d%n",g.R[2],g.R[3],g.R[4]);
                g.R[15]=oldPc;g.CPSR=oldCpsr;
            };
            g.stepLogicFrame(20000);
            if(!done[0])throw new AssertionError("phase not reached "+ln);
        }
    }
}`;
try{
    const vectors=path.join(tmp,"vectors"),cart=path.join(tmp,"guest.gba"),profile=path.join(tmp,"profile.json"),
        file=path.join(tmp,"DispstatLanes.java"),rows=[],expected=[],stockExpected=[];
    fs.writeFileSync(file,probe);
    for(const isa of [0,1])for(const phase of [0,1])for(const y of [0,32,159,160,226,227])
    for(const kind of [0,1,2,3,4]){
        const compare=kind<=1?y:y+1,controls=kind<=1?0x28:kind===2?0x38:0x10;
        const poison=kind===0?((0xcdab<<16)+((y<<8)|0xef))>>>0:
            kind===1?(y<<8)|0xef:kind===2?0xff:kind===3?0x9abd:0xff;
        // Word reaches DISPSTAT but cannot write VCOUNT. CPU-written status
        // bits 0-2 and reserved bits 6-7 cannot replace sampled status.
        const status=(compare<<8)|controls|(y>=160&&y<227?1:0)|(phase<<1)|(compare===y?4:0);
        rows.push([isa,phase,y,kind,poison].join(" "));
        expected.push([(y<<16)|status,y,0].join(" "));
        // The pinned stock core keeps its previous comparator status until
        // the next line and echoes reserved bits 6-7 on these CPU writes.
        // Compare its distinct, source-backed behavior instead of masking it.
        const stockStatus=(status&~4)|(kind<=2?0xc0:0);
        stockExpected.push([(y<<16)|stockStatus,y,0].join(" "));
    }
    fs.writeFileSync(vectors,rows.join("\n")+"\n");
    function verify(actual,label,model=expected){
        const observed=actual.split("\n");
        assert.equal(observed.length,rows.length,label);
        const bad=rows.flatMap((row,i)=>observed[i]===model[i]?[]:[{row,actual:observed[i],expected:model[i]}]);
        assert.equal(bad.length,0,label+" "+JSON.stringify(bad.slice(0,20)));
    }
    for(const off of [0x480,0x940]){
        const rom=Buffer.alloc(0x2000,255),seeds=[],base=0x08000000+off,
            gen=path.join(tmp,"gen"+off),classes=path.join(tmp,"classes"+off);
        rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);
        // Multi-instruction no-op loop avoids a tiny dispatch budget artifact.
        for(let i=0;i<31;i++)rom.writeUInt32LE(0xe1a08008,0xc0+i*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        for(const isa of [0,1])for(const k of [0,1,2,3,4]){
            let p=off+k*0x40+isa*0x20;
            seeds.push(0x08000000+p+isa);
            const emit=(arm,thumb)=>{
                if(isa){rom.writeUInt16LE(thumb,p);p+=2;}
                else{rom.writeUInt32LE(arm,p);p+=4;}
            };
            emit([0xe5801000,0xe1c010b0,0xe5c01000,0xe1c010b2,0xe5c01003][k],
                 [0x6001,0x8001,0x7001,0x8041,0x70c1][k]);
            emit(0xe5902000,0x6802); // LDR: packed VCOUNT/DISPSTAT.
            emit(0xe1d030b2,0x8843); // LDRH VCOUNT, including the reserved high byte.
            emit(0xe5d04003,0x78c4); // LDRB VCOUNT high alone.
            emit(0xeafffffe,0xe7fe);
        }
        fs.writeFileSync(cart,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[],observed:[]}));
        verify(run(oracle,[cart,base.toString(16),vectors]),"stock mGBA "+off,stockExpected);
        run(process.execPath,["tools/recompiler.js",cart,"512","--profile",profile,"--java-dir",gen,
            "--audit",path.join(tmp,"audit"+off+".json"),"--no-cartridge"]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx240m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DispstatLanes",base.toString(16),vectors]),
            "Java no-cartridge "+off);
    }
    console.log("APKC_GBA_DISPSTAT_LANES_DIAGNOSTIC 240 cases / 720 observations per runtime; 144 packed discrepancies, VCOUNT unchanged");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
