"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-display-irq-phase-"));
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass the pinned stock mGBA oracle binary");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,encoding:"utf8",timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const probe=`
package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
final class DisplayIrqPhase {
    public static void main(String[] a)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int base=Integer.parseUnsignedInt(a[0],16),disp=0x04000004,irq=0x04000202;
        for(String ln:Files.readAllLines(Paths.get(a[1]))){
            String[] p=ln.split(" ");
            int isa=Integer.parseInt(p[0]),phase=Integer.parseInt(p[1]),line=Integer.parseInt(p[2]),
                ctl=Integer.parseInt(p[3]),forced=Integer.parseInt(p[4]),ack=Integer.parseInt(p[5]);
            Game g=new Game(new byte[0]);
            g.wh(0x04000000,forced!=0?0x80:0);g.wh(disp,ctl);
            final int[] state={0};
            g.blockObserver=k->{
                int y=g.rh(disp+2),blank=(g.rh(disp)>>>1)&1;
                if(state[0]==0&&y==(line+227)%228&&blank==1){g.wh(irq,0x3fff);state[0]=1;return;}
                if(state[0]!=1||y!=line||blank!=phase)return;
                state[0]=2;
                int oldPc=g.R[15],oldCpsr=g.CPSR,pc=base+isa*0x20;
                g.R[15]=pc;g.CPSR=0xdf|(isa<<5);g.R[0]=irq;g.R[1]=ack;g.R[5]=disp;
                if(Program.run(g,pc|isa)<=0)throw new AssertionError("untranslated IRQ probe");
                System.out.printf("%d %d %d%n",g.R[2],g.R[3],g.R[4]&3);
                g.R[15]=oldPc;g.CPSR=oldCpsr;
            };
            g.stepLogicFrame(20000);
            if(state[0]!=2)g.stepLogicFrame(20000);
            if(state[0]!=2)throw new AssertionError("phase not reached "+ln);
        }
    }
}`;
try{
    const vectors=path.join(tmp,"vectors"),cart=path.join(tmp,"guest.gba"),profile=path.join(tmp,"profile.json"),
        file=path.join(tmp,"DisplayIrqPhase.java"),rows=[],expected=[];
    fs.writeFileSync(file,probe);
    for(const isa of [0,1])for(const phase of [0,1])for(const y of [0,159,160,161,226,227])
    for(const ctl of [0,8,16,24])for(const forced of [0,1]){
        const ack=phase?2:1;
        const pending=(y===160&&(ctl&8)!==0?1:0)|(phase&&(ctl&16)!==0?2:0);
        rows.push([isa,phase,y,ctl,forced,ack].join(" "));
        expected.push([pending,pending&~ack,(y>=160&&y<227?1:0)|(phase<<1)].join(" "));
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
        for(const isa of [0,1]){
            let p=off+isa*0x20;
            seeds.push(0x08000000+p+isa);
            const emit=(arm,thumb)=>{
                if(isa){rom.writeUInt16LE(thumb,p);p+=2;}
                else{rom.writeUInt32LE(arm,p);p+=4;}
            };
            emit(0xe1d020b0,0x8802); // IF before acknowledgment.
            emit(0xe1c010b0,0x8001); // Guest partial ACK.
            emit(0xe1d030b0,0x8803); // IF after acknowledgment.
            emit(0xe1d540b0,0x882c); // Observe actual DISPSTAT phase.
            emit(0xeafffffe,0xe7fe);
        }
        fs.writeFileSync(cart,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[],observed:[]}));
        verify(run(oracle,[cart,base.toString(16),vectors]),"stock mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"512","--profile",profile,"--java-dir",gen,
            "--audit",path.join(tmp,"audit"+off+".json"),"--no-cartridge"]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx240m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DisplayIrqPhase",base.toString(16),vectors]),
            "Java no-cartridge "+off);
    }
    console.log("APKC_GBA_DISPLAY_IRQ_PHASE_OK 384 cases / 1152 observations per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
