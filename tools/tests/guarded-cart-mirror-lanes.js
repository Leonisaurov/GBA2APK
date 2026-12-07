"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createGuardedMemory}=require("../guarded-memory");
const B=0x08000000, C=B+0x2d0, W=[0x79,0x4e79,0x9bc34e79];
const aliases=[0x0a0002d0,0x0c0002d0];
const provider=(a,width,backing,canonical=C)=>["independent-owner",{cell:{address:a,width,backing,canonical}}];
const site=(width,base=1)=>({width,dst:0,base,romLength:0x500});
function lower(line,width,choices){return createGuardedMemory().lower(line,choices,123,site(width));}
const word="R[0]=g.rw(R[1]);";
assert.match(lower(word,4,[provider(aliases[0],4,W[2])]),/readProvedCartMirror/);
assert.equal(lower(word,4,[provider(aliases[0],4,W[2],C+4)]),word);
assert.equal(lower(word,4,[provider(0x0d0002d0,4,W[2],0x090002d0)]),word);
assert.equal(lower(word,4,[provider(aliases[0]+1,4,W[2],C+1)]),word);
assert.equal(lower(word,4,[provider(aliases[0],4,W[2]),provider(aliases[1],4,1)]),word);
assert.equal(lower(word,4,[provider(aliases[0],4,W[2]),provider(C,4,1)]),word);
assert.equal(lower(word,4,[provider(0x0a000500,4,W[2],B+0x500)]),word);
assert.equal(lower("R[0]=g.ldrsb(R[1]);",1,[provider(aliases[0],1,8)]),"R[0]=g.ldrsb(R[1]);");
if(process.argv.includes("--jvm")){
    const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-mirror-"));
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    const files=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    try{
        const rom=Buffer.alloc(0x500),keys=[B+0x181,B+0x191,B+0x1a1], width=[1,2,4];
        const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
        w(0,0xea00002e);w(0xc0,0xeafffffe);w(C-B,W[2]);rom[0xb2]=0x96;
        [0x7808,0x8808,0x6808].forEach((op,i)=>{h(keys[i]-B-1,op);h(keys[i]-B+1,0x4770);});
        const cart=path.join(tmp,"fixture.gba"),profile=path.join(tmp,"profile.json");
        fs.writeFileSync(cart,rom);fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"48","--java-dir",tmp,
            "--no-cartridge","--profile",profile],{stdio:"pipe"});
        fs.unlinkSync(cart);
        const edits=[0,0,0];
        for(const f of files(tmp).filter(p=>/JavaBlock\d+\.java$/.test(p))){
            const code=fs.readFileSync(f,"utf8").split("\n").map(line=>{
                for(let i=0;i<3;i++){
                    const candidate=lower(line,width[i],aliases.map(a=>provider(a,width[i],W[i])));
                    if(candidate!==line){edits[i]++;return candidate;}
                }
                return line;
            });
            fs.writeFileSync(f,code.join("\n"));
        }
        assert.deepEqual(edits,[1,1,1]);
        fs.writeFileSync(path.join(tmp,"MirrorRead.java"),`
package com.gba2apk.game;
final class MirrorRead {
    static final int[] K={${keys.join(",")}}, BASES={${aliases.join(",")}}, VALUES={0x79,0x4e79,0x9bc34e79};
    static void check(boolean c,String why){if(!c)throw new AssertionError(why);}
    static int run(Game g,int op,int raw){
        int key=K[op];
        g.R[0]=0x12;g.R[1]=raw;g.R[14]=0x080000c0;g.R[15]=key&~1;g.CPSR=CPSR();
        check(Program.run(g,key)!=0,"translated LDR");
        return g.R[0];
    }
    static int CPSR(){return 0x4000003f;}
    public static void main(String[] args){
        for(int op=0;op<3;op++)for(int raw:BASES){
            Game g=new Game(new byte[0]);final int[] seen={0};
            final int opId=op;
            g.wordObserver=(read,at,value)->{if(read){check(opId==2&&at==raw,"raw bus address");seen[0]++;}};
            check(run(g,op,raw)==VALUES[op],"typed mirror value");
            check(seen[0]==(op==2?1:0),"mirror bus observation");
            g.CPSR=CPSR();g.beginPrint(raw,0x08000400,"AZ19");
            int want=op==0?0x41:op==1?0x5a41:0x39315a41;
            check(run(g,op,raw)==want,"raw overlay precedence");
        }
        Game other=new Game(new byte[0]);
        other.ww(0x03000300,0x12591234);
        check(run(other,2,0x03000300)==0x12591234,"miss retains original WRAM");
        try{run(other,2,BASES[0]+4);throw new AssertionError("neighbor accepted");}
        catch(IllegalStateException e){check(e.getMessage().startsWith("lectura de cartucho no traducida"),"original refusal");}
        check(other.R[0]==0x12,"no result written on miss");
    }
}
`);
        const classes=path.join(tmp,"classes");
        execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...files(tmp),...files(path.join(root,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
        execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.MirrorRead"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log("PASS guarded typed cart mirror lanes: two windows and three widths, independent overlays and refusals");
