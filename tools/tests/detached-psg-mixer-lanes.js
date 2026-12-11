"use strict";
// Authored ARM/Thumb sound mixer stores; each width checks the power gate and readback.
// Optional oracle executes each store on the stock mGBA core.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-psg-mixer-lanes-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const values=[0,1,2,0xa5,0x301,0x3ff,0xc257,0xffff,0x0103ff3f];
const probe=`
package com.gba2apk.game;
final class PsgMixerLanesProbe {
    public static void main(String[] args) {
        int p=Integer.parseUnsignedInt(args[0],16),mix=0x04000080;
        int[] values={${values.map(v=>"0x"+v.toString(16))}};
        for(int mode=0;mode<2;mode++)for(int power=0;power<2;power++)
        for(int j=0;j<4;j++)for(int i=0;i<values.length;i++){
            Game g=new Game(new byte[0]);
            if(!Program.NO_CARTRIDGE||g.rom.length!=0)throw new AssertionError("expected detached program");
            int site=p+8*(mode*3+(j>0?j-1:0));
            g.wh(0x04000084,power==1?0x80:0);
            g.wh(0x04000082,0x0103);
            g.wh(mix,0xc220);
            g.CPSR=0xa00000df|(mode==1?32:0);g.R[15]=site;
            g.R[0]=mix+(j==1?1:0);g.R[1]=values[i];
            if(Program.run(g,site|mode)<=0)throw new AssertionError("missing lowered store");
            int before=g.rh(mix), lo=g.rb(mix), hi=g.rb(mix+1), neighbor=g.rh(0x04000082), master=g.rh(0x04000084);
            g.wh(0x04000084,0x80);
            System.out.printf("%04x %02x %02x %04x %04x %04x%n",before,lo,hi,neighbor,master,g.rh(mix));
        }
        Game transition=new Game(new byte[0]);
        transition.wh(0x04000084,0x80);
        transition.wh(mix,0xffff);
        transition.wh(0x04000082,0x0103);
        transition.wh(0x04000084,0);
        if(transition.rh(mix)!=0||transition.rh(0x04000082)!=0x0103)
            throw new AssertionError("master disable resets PSG routing, not Direct Sound control");
        // Backing words in checkpoints made by older versions could retain the reserved volume bits.
        Game restored=new Game(new byte[0]);
        restored.wh(0x04000084,0x80);
        restored.io[0x80]=(byte)0xa8;
        restored.io[0x81]=(byte)0xc2;
        if(restored.rb(mix)!=0x20||restored.rh(mix)!=0xc220)
            throw new AssertionError("reserved bit leaked through a stale latch");
        // An older writer could leave routing bits in raw I/O backing while
        // the master was off. Preserve the independent Direct Sound latch.
        restored.wh(0x04000084,0);
        restored.wh(0x04000082,0x0103);
        restored.io[0x80]=(byte)0xff;
        restored.io[0x81]=(byte)0x5a;
        if(restored.rb(mix)!=0||restored.rb(mix+1)!=0||restored.rw(mix)!=0x01030000)
            throw new AssertionError("powered-off saved PSG routing visible");
        restored.wh(0x04000084,0x80);
        if(restored.rh(mix)!=0||restored.rh(0x04000082)!=0x0103)
            throw new AssertionError("stale routing revived after re-enabling master");
    }
}
`;
const hex=(v,n)=>v.toString(16).padStart(n,"0");
function expected(){
    const rows=[];
    for(let mode=0;mode<2;mode++)for(let power=0;power<2;power++)
    for(let j=0;j<4;j++)for(const v of values){
        const low=j===0?0xc200|(v&255):j===1?0x0020|((v&255)<<8):v;
        const mix=power?low&0xff77:0;
        rows.push([hex(mix,4),hex(mix&255,2),hex(mix>>>8,2),(j===3?hex((v>>>16)&0x770f,4):"0103"),power?"0080":"0000",hex(mix,4)].join(" "));
    }
    return rows;
}
function verify(actual,y,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let j=0;j<y.length;j++)assert.equal(lines[j],y[j],`${label} row=${j}`);
}
try{
    const check=path.join(tmp,"PsgMixerLanesProbe.java"),answer=expected();fs.writeFileSync(check,probe);
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),rom=Buffer.alloc(0x4000,255);
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        rom.writeUInt32LE(0xeafffffe,0xc0);
        [0xe5c01000,0xe1c010b0,0xe5801000].forEach((op,i)=>{
            rom.writeUInt32LE(op,off+i*8);rom.writeUInt32LE(0xeafffffe,off+i*8+4);
        });
        [0x7001,0x8001,0x6001].forEach((op,i)=>{
            rom.writeUInt16LE(op,off+24+i*8);rom.writeUInt16LE(0xe7fe,off+26+i*8);
        });
        const p=off+0x08000000;
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+8,p+16,p+25,p+33,p+41],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16)]),answer,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"30","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit-"+off+".json")]);
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.PsgMixerLanesProbe",p.toString(16)]),answer,"JVM "+off);
    }
    console.log("288 detached SOUNDCNT_L stores, exact readback and isolated neighbor lanes"+(oracle?", 288 mGBA comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
