"use strict";
// Test the diagnostic, not stock open bus. No ROM is available to either JVM.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-strict-arm-block-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const sources=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
try{
    const rom=Buffer.alloc(0x600,0xff),base=0x08000000,keys=[];
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    for(const layout of [0x220,0x3c0])for(const [index,op] of [
        0xe8b10005, // LDMIA r1!, {r0,r2}
        0xe9b10005, // LDMIB
        0xe8310005, // LDMDA
        0xe9310005, // LDMDB
        0x08b10005, // LDMEQ IA, NZCV clear below
        0xe8a10005, // STMIA r1!, {r0,r2}, not a read
        0xe8b10000, // Empty-list LDMIA PC word; base changes by 64
        0xe8f18004, // LDMIA r1!, {r2,pc}^; one low word then one high
        0xe8f10005, // LDMIA r1!, {r0,r2}^; user registers
    ].entries()){
        const offset=layout+16*index;keys.push(base+offset);
        rom.writeUInt32LE(op,offset);rom.writeUInt32LE(0xeafffffe,offset+4);
    }
    const cart=path.join(dir,"fixture.gba"),profile=path.join(dir,"profile.json"),test=path.join(dir,"HighBlock.java");
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));fs.writeFileSync(cart,rom);
    for(const strict of [false,true]){
        const gen=path.join(dir,strict?"strict":"default"),audit=gen+".json";
        run(process.execPath,["tools/recompiler.js",cart,"100","--java-dir",gen,"--no-cartridge",
            "--profile",profile,"--audit",audit,...(strict?["--strict-high-cpu-reads"]:[])]);
        assert.equal(JSON.parse(fs.readFileSync(audit,"utf8")).highCpuReads?.mode,strict?"fail-closed":undefined);
        const generated=sources(gen).map(p=>fs.readFileSync(p,"utf8")).join("\n");
        for(const key of keys)
            if(strict)assert(generated.includes("g.strictCpuBlock(0x"+key.toString(16)+","),"site "+key.toString(16));
        if(!strict)assert(!generated.includes("strictCpuBlock"),"opt-in only");
    }
    fs.unlinkSync(cart);
    fs.writeFileSync(test,`
package com.gba2apk.game;
final class HighBlock {
    static void ok(boolean b,String label){if(!b)throw new AssertionError(label);}
    static Game fresh(int key,int a){
        Game g=new Game(new byte[0]);g.CPSR=0xd3;g.R[15]=key;g.R[1]=a;
        g.R[0]=0x12345678;g.R[2]=0x0badbeef;return g;
    }
    static int execute(Game g,int key){
        int ran=Program.run(g,key);ok(ran>0,"missing block");return ran;
    }
    static void refuse(int key,int address,int firstHigh){
        Game g=fresh(key,address);
        try{execute(g,key);throw new AssertionError("did not refuse "+Integer.toHexString(key));}
        catch(IllegalStateException e){
            String expected="ARM PC=0x"+Integer.toHexString(key)+" dirección=0x"+
                Integer.toHexString(firstHigh)+" ancho=4";
            ok(e.getMessage().contains(expected),e.toString()+" expected "+expected);
        }
        ok(g.R[0]==0x12345678&&g.R[2]==0x0badbeef&&g.R[1]==address&&g.CPSR==0xd3,
            "partial register effects");
    }
    public static void main(String[] args){
        ok(Program.NO_CARTRIDGE,"not detached");
        boolean strict=args.length!=0;int n=0,refused=0,mapped=0;
        int[] delta={0,4,-4,-8};
        for(int p:new int[]{0x08000220,0x080003c0}){
            for(int i=0;i<4;i++)for(int loc:new int[]{0x02000300,0x03000600})
              for(int lane=0;lane<4;lane++){
                int key=p+i*16,base=loc-delta[i]+lane;
                Game g=fresh(key,base);g.ww(loc,0x7755aa33);g.ww(loc+4,0x4488cc99);
                execute(g,key);
                ok(g.R[0]==0x7755aa33&&g.R[2]==0x4488cc99&&g.R[1]==base+(i<2?8:-8),"mapped mode/lane");
                mapped++;
                if(strict){refuse(key,base|0x80000000,loc|0x80000000);refused++;}
            }
            if(strict){
                for(int i=0;i<4;i++){refuse(p+i*16,0x0ffffffc-delta[i],0x10000000);refused++;}
                refuse(p+16*6,0x92000000,0x92000000);refused++;
                refuse(p+16*7,0x0ffffffc,0x10000000);refused++;
                refuse(p+16*8,0x90000004,0x90000004);refused++;
            }else{
                Game g=fresh(p,0x82000300);g.ww(0x02000300,0x7755aa33);execute(g,p);
                ok(g.R[0]==0x7755aa33,"legacy alias baseline");
            }
            Game falsePredicate=fresh(p+16*4,0x92000000);
            execute(falsePredicate,p+16*4);
            ok(falsePredicate.R[0]==0x12345678&&falsePredicate.R[1]==0x92000000,"false condition");
            Game store=fresh(p+16*5,0x82000300);store.ww(0x02000300,0xabcdef01);
            execute(store,p+16*5);
            ok(store.R[1]==0x82000308&&store.rw(0x02000300)==0xabcdef01,"high store remains separately handled");
            Game empty=fresh(p+16*6,0x02000100);empty.ww(0x02000100,p);
            execute(empty,p+16*6);
            ok(empty.R[15]==p&&empty.R[1]==0x02000140,"mapped empty-list PC fetch and writeback");
            n+=3;
        }
        System.out.println("ARM_BLOCK_STRICT_"+(strict?"AUDIT":"DEFAULT")+" mapped="+mapped+
            " refused="+refused+" other="+n);
    }
}
`);
    for(const strict of [false,true]){
        const gen=path.join(dir,strict?"strict":"default"),classes=gen+"-classes";
        run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),test]);
        const result=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.HighBlock",...(strict?["strict"]:[])]);
        assert.equal(result,strict?"ARM_BLOCK_STRICT_AUDIT mapped=64 refused=78 other=6":"ARM_BLOCK_STRICT_DEFAULT mapped=64 refused=0 other=6");
        console.log(result);
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
