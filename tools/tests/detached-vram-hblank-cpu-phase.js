"use strict";
// Independent RGB555 HBlank VRAM generation oracle. A live CPU store before the drawing
// cutoff affects this row; a store in HBlank first affects its successor.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-vram-hblank-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-vram-hblank-cpu-phase.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:16*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class VramHblankProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),old=Integer.parseInt(a[4]),next=Integer.parseInt(a[5]);
            int restore=Integer.parseInt(a[6]);
            int depth=kind&1,cat=kind>>>1,width=depth==1?8:4;
            int addr=cat==0?VRAM+width:cat==1?VRAM+0x4146:VRAM+0x10400+width;
            if(cat>=3&&cat<6)addr=VRAM+(depth==1?0xa000:0)+(cat==4?24:48);
            if(cat>=6)addr=VRAM+(cat==6?2:0x4002);
            final int storeAddress=addr;
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(IO,cat>=6?(0x400|(1+depth)):cat>=3?(0x400|cat|(depth<<4)):cat==2?0x1060:0x100);
            if(cat>=6)g.wh(IO+0x0c,0x4800);
            g.wh(IO+0x20,0x100);g.wh(IO+0x26,0);g.wh(IO+8,0x0800|(depth<<7));g.wh(0x05000000,0x6208);
            g.wh(0x05000002,0x2010);g.wh(0x05000004,0x4108);
            g.wh(0x05000202,0x2010);g.wh(0x05000204,0x4108);
            for(int i=0;i<width*4;i++){
                int pix=depth==1?0x0101:0x1111;
                g.wh(VRAM+2*i,pix);g.wh(VRAM+8*width+2*i,pix*2);
                g.wh(VRAM+0x10400+2*i,pix);
            }
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,40|(depth<<13));g.wh(0x07000002,88);g.wh(0x07000004,32);
            if(cat>=3&&cat<6){
                int page=depth==1?0xa000:0;
                for(int off=0;off<(cat==3?480:cat==4?240:320);off+=2)
                    g.wh(VRAM+page+off,cat==4?0x0101:0x2010);
            }
            if(cat>=6){
                for(int i=0;i<32;i++){
                    g.wh(VRAM+2*i,0x0101);g.wh(VRAM+64+2*i,0x0202);
                }
            }
            g.wh(storeAddress,old);
            g.stepFrame(20000);
            final int[] written={0};
            g.blockObserver=key->{
                int writes=restore<160?2:1;
                if(written[0]>=writes||g.rh(IO+6)!=(written[0]==0?cut:restore)||
                   ((g.rh(IO+4)>>>1)&1)!=phase)return;
                int cpu=thumb^written[0];
                int saved=g.R[15],state=g.CPSR,site=p+8*cpu;
                g.CPSR=0xa00000df|(cpu==1?32:0);g.R[15]=site;
                g.R[0]=storeAddress;g.R[1]=written[0]++==0?next:old;
                if(Program.run(g,site|cpu)<=0)throw new AssertionError("missing emitted store");
                g.R[15]=saved;g.CPSR=state;
            };
            g.stepFrame(20000);
            if(written[0]!=(restore<160?2:1))throw new AssertionError("not written "+row);
            StringBuilder out=new StringBuilder();
            for(int v:g.pixels()){
                int rgb=(v>>>19&31)|((v>>>11&31)<<5)|((v>>>3&31)<<10);
                for(int shift=0;shift<=10;shift+=5)out.append("0123456789abcdefghijklmnopqrstuv".charAt((rgb>>>shift)&31));
            }
            System.out.println(out);
        }
    }
}
`;
const rgb=p=>[p&31,(p>>>5)&31,p>>>10].map(n=>n.toString(32)).join("");
function fixtures(){
    const rows=[],expected=[];
    for(let thumb=0;thumb<2;thumb++)for(let depth=0;depth<2;depth++)
    for(let cat=0;cat<3;cat++)for(const forward of [false,true])for(const cut of [43,44,45]){
        const pix=depth?0x0101:0x1111,old=cat===1?0:pix,next=cat===1?1:pix*2,affected=depth?2:4;
        rows.push([thumb,1,cut,cat*2+depth,forward?old:next,forward?next:old,160].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const updated=(y>cut)===forward;
            if(cat===2&&(y<40||y>=48||x<88||x>=96)){pixels+=rgb(0x6208);continue;}
            const changed=cat===1?y>=40&&y<48&&x>=24&&x<32:
                y%8===1&&x%8<affected;
            pixels+=rgb(updated&&changed?0x4108:0x2010);
        }
        expected.push(pixels);
    }
    // All screen rows sample bitmap row 0 (PD=0). Thus a changed pixel can
    // affect past rows if the deferred renderer does not retain VRAM versions.
    for(let thumb=0;thumb<2;thumb++)for(const mode of [3,4,5])
    for(let page=0;page<(mode===3?1:2);page++)
    for(const forward of [false,true])for(const cut of [7,79,151]){
        const old=mode===4?0x0101:0x2010,next=mode===4?0x0202:0x4108;
        rows.push([thumb,1,cut,mode*2+page,forward?old:next,forward?next:old,160].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const updated=(y>cut)===forward;
            const changed=x===24||(mode===4&&x===25);
            pixels+=rgb(mode===5&&x>=160?0x6208:updated&&changed?0x4108:0x2010);
        }
        expected.push(pixels);
    }
    // Revisit the same source pixel(s) after two writes to the same page:
    // the later restore must preserve the intervening rows that sampled B.
    for(let thumb=0;thumb<2;thumb++)for(const kind of [0,1,6,8,9,10,11])
    for(const forward of [false,true])for(const gap of [1,9]){
        const cat=kind>>>1,depth=kind&1,cut=48,restore=cut+gap;
        const old=cat===0?(depth?0x0101:0x1111):cat===4?0x0101:0x2010;
        const next=cat===0?old*2:cat===4?0x0202:0x4108;
        rows.push([thumb,1,cut,kind,forward?old:next,forward?next:old,restore].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const alternate=(y>cut&&y<=restore)===forward;
            const changed=cat===0?y%8===1&&x%8<(depth?2:4):x===24||(cat===4&&x===25);
            pixels+=rgb(cat===5&&x>=160?0x6208:alternate&&changed?0x4108:0x2010);
        }
        expected.push(pixels);
    }
    // Affine BG2 has an 8-bit map entry and 8-bit texel, unlike text BG.
    // A constant source row makes a tile-data or tilemap write observable
    // again after a restore, without changing the affine position registers.
    for(let thumb=0;thumb<2;thumb++)for(const cat of [6,7])
    for(const depth of [0,1])for(const invert of [false,true])for(const cut of [13,111])
    for(const restore of [cut+3,160]){
        const a=cat===6?0x0101:0,b=cat===6?0x0202:0x0101;
        rows.push([thumb,1,cut,cat*2+depth,invert?b:a,invert?a:b,restore].join(" "));
        let pixels="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const selected=cat===6?x%8===2||x%8===3:x>=16&&x<32;
            const alternate=(y>cut&&y<=restore)!==invert;
            pixels+=rgb(selected&&alternate?0x4108:0x2010);
        }
        expected.push(pixels);
    }
    return {rows,expected};
}
function check(out,rows,expected,label){
    const got=out.split("\n");
    assert.equal(got.length,expected.length,label);
    const mismatches=[];
    for(let i=0;i<got.length;i++){
        assert.equal(got[i].length,expected[i].length,label+" shape");
        for(let at=0;at<got[i].length;at++)if(got[i][at]!==expected[i][at]){
            mismatches.push({args:rows[i],x:Math.floor(at/3)%240,y:Math.floor(at/720),channel:at%3,actual:got[i][at],expected:expected[i][at]});
            break;
        }
    }
    assert.equal(mismatches.length,0,label+" "+JSON.stringify(mismatches));
}
try{
    const file=path.join(tmp,"VramHblankProbe.java");
    fs.writeFileSync(file,probe);
    const {rows,expected}=fixtures();
    const matrix=path.join(tmp,"rows");
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),
            gen=path.join(tmp,"gen"+off),classes=path.join(tmp,"classes"+off),
            rom=Buffer.alloc(0x4000,255),p=0x08000000+off;
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        for(let n=0;n<31;n++)rom.writeUInt32LE(0xe1a08008,0xc0+n*4);
        rom.writeUInt32LE(0xeaffffdf,0xc0+31*4);
        rom.writeUInt32LE(0xe1c010b0,off);rom.writeUInt32LE(0xeafffffe,off+4);
        rom.writeUInt16LE(0x8001,off+8);rom.writeUInt16LE(0xe7fe,off+10);
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+9],relocations:[],observed:[]}));
        function checkBatches(bin,args,label){
            for(let start=0;start<rows.length;start+=96){
                const batch=rows.slice(start,start+96);
                fs.writeFileSync(matrix,batch.join("\n")+"\n");
                check(run(bin,[...args,matrix]),batch,expected.slice(start,start+96),label);
            }
        }
        checkBatches(oracle,[cart,p.toString(16)],"stock mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        checkBatches(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.VramHblankProbe",p.toString(16)],"detached JVM "+off);
    }
    console.log("APKC_GBA_VRAM_HBLANK_CPU_PHASE_OK 504 cases 19353600 exact pixels per runtime");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
