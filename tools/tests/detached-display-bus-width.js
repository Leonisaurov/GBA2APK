"use strict";
// Authored fixture: the CPU reaches the display bus through real emitted
// stores, not an interpreter, Java-only memory stubs, or a game's ROM.
const fs=require("node:fs"), os=require("node:os"), path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-display-bus-"));
try{
    const rom=Buffer.alloc(0x900),game=path.join(d,"synthetic.gba"),profile=path.join(d,"profile.json"),
        gen=path.join(d,"generated"),classes=path.join(d,"classes"),seeds=[];
    rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0xc0);
    [0xe5c10000,0xe1c100b0,0xe5810000].forEach((op,i)=>{
        const p=0x100+i*8;rom.writeUInt32LE(op,p);rom.writeUInt32LE(0xe12fff1e,p+4);seeds.push(0x08000000+p);
    });
    [0x7008,0x8008,0x6008].forEach((op,i)=>{
        const p=0x200+i*4;rom.writeUInt16LE(op,p);rom.writeUInt16LE(0x4770,p+2);seeds.push(0x08000001+p);
    });
    fs.mkdirSync(gen);fs.mkdirSync(classes);
    fs.writeFileSync(game,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),game,"128","--java-dir",gen,
        "--profile",profile,"--no-cartridge"],{cwd:d,stdio:"pipe"});
    fs.unlinkSync(game);
    const pr=path.join(d,"DisplayBusWidth.java");
    fs.writeFileSync(pr,`
package com.gba2apk.game;
final class DisplayBusWidth {
    static int checks;
    static void equal(int a,int b,String reason){
        if(a!=b)throw new AssertionError(reason+" actual="+Integer.toHexString(a)+" expected="+Integer.toHexString(b));
        checks++;
    }
    static void store(Game g,boolean thumb,int width,int address,int value){
        int n=width==1?0:width==2?1:2;
        int p=thumb?0x08000201+4*n:0x08000100+8*n;
        g.CPSR=0x1f|(thumb?32:0);g.R[15]=p&~1;g.R[14]=0x080000c0;
        g.R[0]=value;g.R[1]=address;
        if(Program.run(g,p)==0)throw new AssertionError("store not emitted");
        equal(g.R[15],0x080000c0,"native store and return");
    }
    // Independent region model for chosen positive and denied byte lanes.
    static int canonical(int address){
        int region=address>>>24;
        if(region!=6)return (region<<24)+(address&0x3ff);
        int lane=address&0x1ffff;
        if(lane>=0x18000)lane-=0x8000;
        return 0x06000000+lane;
    }
    static void bus(Game g,boolean thumb,int mode,int address,int width){
        int base=canonical(address)&~3,region=address>>>24;
        store(g,thumb,4,base-4,0xdcbafd98);
        store(g,thumb,4,base,0x87654321);
        store(g,thumb,4,base+4,0x1100cafe);
        g.wh(0x04000000,mode);
        store(g,thumb,width,address,0xb2f09c37);
        int[] reference={0x21,0x43,0x65,0x87};
        int lane=canonical(address)&3;
        boolean hole=region==6&&mode>=3&&(address&0x1c000)==0x18000;
        boolean byteDenied=region==7||(region==6&&(address&0x1ffff)>=(mode>=3?0x14000:0x10000));
        if(width==1&&!byteDenied){
            reference[lane&~1]=0x37;reference[(lane&~1)+1]=0x37;
        }else if(width>1&&!hole){
            int align=lane&~(width-1);
            for(int i=0;i<width;i++)reference[align+i]=0xb2f09c37>>>(8*i)&255;
        }
        for(int i=0;i<4;i++){
            equal(g.rb(base+i),reference[i],"physical byte lane");
            equal(g.rb((address&~3)+i),hole?0:reference[i],"bus mirror byte lane");
        }
        equal(g.rw(base-4),0xdcbafd98,"previous aligned word");
        equal(g.rw(base+4),region==6&&mode>=3&&((base+4)&0x1c000)==0x18000?0:0x1100cafe,
            "next aligned word");
    }
    static void visible(boolean thumb){
        Game g=new Game(new byte[0]);
        store(g,thumb,2,0x04000000,0);
        store(g,thumb,1,0x05000401,0x12);
        g.render();equal(g.rgb[0],0xff948421,"mirrored palette byte visible as backdrop");
        store(g,thumb,2,0x04000020,0x100);
        store(g,thumb,2,0x04000026,0x100);
        store(g,thumb,2,0x04000000,0x403);
        store(g,thumb,1,0x06020001,0x24);
        g.render();equal(g.rgb[0],0xff21084a,"mirrored BG video byte visible in mode 3");
        store(g,thumb,2,0x04000000,0x483);
        g.render();equal(g.rgb[0],-1,"forced blank masks visible VRAM without clearing it");
        equal(g.rh(0x06000000),0x2424,"forced blank preserves VRAM");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int[] addresses={0x05000409,0x050007fe,0x07000409,0x070007fe,
            0x0600fffd,0x06010001,0x06013ffd,0x06014001,0x06017ffd,
            0x06018001,0x0601bffd,0x0601c001,0x06020009};
        for(boolean thumb:new boolean[]{false,true}){
            for(int mode:new int[]{0,3,4,5})for(int p:addresses)for(int width:new int[]{1,2,4})
                bus(new Game(new byte[0]),thumb,mode,p,width);
            visible(thumb);
        }
        System.out.println("PASS "+checks+" detached ARM/Thumb display-bus lane, boundary and visibility checks");
    }
}
`);
    const sources=p=>fs.readdirSync(p).filter(s=>s.endsWith(".java")).map(s=>path.join(p,s));
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes, ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),pr],{stdio:"inherit"});
    execFileSync(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.DisplayBusWidth"],{stdio:"inherit"});
}finally{fs.rmSync(d,{recursive:true,force:true});}
