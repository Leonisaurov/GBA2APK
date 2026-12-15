"use strict";
// Compare pinned stock mGBA and detached Java for window effect permission
// on semi-transparent OBJ. The two expected images intentionally differ.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-objwin-mask-phase-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
if(!oracle||process.argv.length!==3)throw new Error("usage: node detached-objwin-semi-effects.js oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:80000,encoding:"utf8",maxBuffer:14*1024*1024}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
public final class ObjwinSemiEffectsProbe {
    private static final int IO=0x04000000, VRAM=0x06000000;
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int addr=IO+0x4a,p=Integer.parseUnsignedInt(args[0],16);
        for(String row:Files.readAllLines(Paths.get(args[1]))){
            String[] a=row.split(" ");
            int thumb=Integer.parseInt(a[0]),phase=Integer.parseInt(a[1]),cut=Integer.parseInt(a[2]);
            int kind=Integer.parseInt(a[3]),targets=Integer.parseInt(a[4]),old=Integer.parseInt(a[5]),next=Integer.parseInt(a[6]);
            Game g=new Game(new byte[0]);
            if(g.rom.length!=0)throw new AssertionError("cartridge payload");
            g.wh(0x05000000,0x6208);
            g.wh(0x05000002,0x2010);g.wh(0x05000004,0x4108);g.wh(0x05000202,0x5bc4);
            if(kind==0){
                g.wh(IO,0xF100);g.wh(IO+8,0x0800);
                for(int i=0;i<16;i++)g.wh(VRAM+2*i,0x2121);
            }else{
                g.wh(IO,0xF404);g.wh(IO+0x20,0x100);g.wh(IO+0x26,0x100);
                for(int i=0;i<19200;i++)g.wh(VRAM+2*i,(i%4==0)?0x0200:0x0201);
            }
            g.wh(IO+0x40,0x686a);g.wh(IO+0x44,0x2848);g.wh(IO+0x42,0x6970);g.wh(IO+0x46,0x2848);
            g.wh(IO+0x48,0x0030|(kind==0?0x0101:0x0404));
            g.wh(IO+0x50,(kind==0?0x0100:0x0400)|(targets==1?0x2000:0));g.wh(IO+0x52,0x0808);
            for(int i=0;i<128;i++)g.wh(0x07000000+i*8,0x0200);
            g.wh(0x07000000,0x0828);g.wh(0x07000002,0x8058);g.wh(0x07000004,512);
            for(int i=0;i<16;i++)for(int j=0;j<16;j++)
                g.wh(0x06014000+(i/4*32+i%4)*32+j*2,0x0101);
            g.wh(0x07000008,0x0428);g.wh(0x0700000a,0x8064);g.wh(0x0700000c,640);
            for(int i=0;i<16;i++)for(int j=0;j<16;j++)
                g.wh(0x06015000+(i/4*32+i%4)*32+j*2,0x1111);
            g.wh(addr,old);
            g.stepFrame(20000);
            final boolean[] written={false};
            g.blockObserver=key->{
                if(written[0]||g.rh(IO+6)!=cut||((g.rh(IO+4)>>>1)&1)!=phase)return;
                written[0]=true;
                int saved=g.R[15],state=g.CPSR,site=p+8*thumb;
                g.CPSR=0xa00000df|(thumb==1?32:0);g.R[15]=site;
                g.R[0]=addr;g.R[1]=next;
                if(Program.run(g,site|thumb)<=0)throw new AssertionError("missing emitted store");
                g.R[15]=saved;g.CPSR=state;
            };
            g.stepFrame(20000);
            if(!written[0])throw new AssertionError("not written "+row);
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
const transitions=[];
for(const kind of [0,1]){
    const bg=kind===0?1:4, showing=bg|16;
    // Change only the color-effect permission, then the eligible second layer,
    // of the two non-rectangular regions while WIN0/WIN1 stay fixed.
    transitions.push([kind,showing|(showing<<8),(showing|32)|(showing<<8)]);
    transitions.push([kind,(showing|32)|(showing<<8),showing|((showing|32)<<8)]);
    transitions.push([kind,showing|((showing|32)<<8),showing|(48<<8)]);
    transitions.push([kind,showing|(48<<8),(showing|32)|(showing<<8)]);
    transitions.push([kind,(showing|32)|(showing<<8),showing|(showing<<8)]);
    transitions.push([kind,showing|(showing<<8),showing|((showing|32)<<8)]);
}
const average=(a,b)=>[0,5,10].reduce((out,shift)=>out|((((a>>shift&31)+(b>>shift&31))>>1)<<shift),0);
function fixtures(targets){
    const rows=[],stock=[],guest=[];let differing=0,eligibleClear=0,ineligibleClear=0;
    for(let thumb=0;thumb<2;thumb++)for(let blank=0;blank<2;blank++)
    for(const [kind,old,next] of transitions){
        const cut=53;
        rows.push([thumb,blank,cut,kind,targets,old,next].join(" "));
        let nativeFrame="",guestFrame="";
        for(let y=0;y<160;y++)for(let x=0;x<240;x++){
            const reg=y<cut+blank?old:next;
            const spriteTexel=y>=40&&y<72&&x>=88&&x<120&&x%2===0;
            const inWin0=y>=40&&y<72&&x>=104&&x<106;
            const inWin1=y>=40&&y<72&&x>=105&&x<112;
            const bit=kind===0?1:4;
            const mask=inWin0?48|bit:inWin1?bit:(spriteTexel?reg>>8:reg&255);
            const sprite=y>=40&&y<72&&x>=100&&x<132;
            const bg=(mask&bit)!==0&&(kind===0||x%8!==0);
            const under=bg?(x&1?0x4108:0x2010):0x6208;
            const visible=(mask&16)!==0&&sprite, eligible=bg||targets===1, effects=(mask&32)!==0;
            const full=visible?0x5bc4:under, mixed=visible&&eligible?average(full,under):full;
            if(visible&&!effects){if(eligible)eligibleClear++;else ineligibleClear++;}
            const javaPixel=effects?mixed:full;
            if(javaPixel!==mixed)differing++;
            nativeFrame+=rgb(mixed);
            guestFrame+=rgb(javaPixel);
        }
        stock.push(nativeFrame);guest.push(guestFrame);
    }
    assert.equal(differing,eligibleClear);
    return {rows,stock,guest,differing,ineligibleClear};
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
    const file=path.join(tmp,"ObjwinSemiEffectsProbe.java");
    fs.writeFileSync(file,probe);
    const matrices=[0,1].map(targets=>{
        const result=fixtures(targets),file=path.join(tmp,"rows"+targets);
        fs.writeFileSync(file,result.rows.join("\n")+"\n");
        return {...result,file,targets};
    });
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
        for(const {rows,stock,file,targets} of matrices)
            check(run(oracle,[cart,p.toString(16),file]),rows,stock,"stock mGBA "+off+" targets="+targets);
        run(process.execPath,["tools/recompiler.js",cart,"64","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit"+off+".json")]);
        const audit=JSON.parse(fs.readFileSync(path.join(tmp,"audit"+off+".json"),"utf8"));
        for(const key of ["missingStaticEdges","unloweredSites","unresolvedIndirect","externalDirectEdges"])
            assert.equal(audit.findings[key],0,"audit: "+key);
        assert.equal(audit.budgetReached,false);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
        for(const {rows,guest,file,targets} of matrices)
            check(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ObjwinSemiEffectsProbe",p.toString(16),file]),rows,guest,"detached JVM "+off+" targets="+targets);
    }
    const diff=2*matrices.reduce((n,m)=>n+m.differing,0);
    const unblended=2*matrices.reduce((n,m)=>n+m.ineligibleClear,0);
    assert.equal(diff,91828,"exact scope of the window mask disagreement");
    assert.equal(unblended,2924,"visible ineligible controls with effects disabled");
    console.log("APKC_GBA_OBJWIN_SEMI_EFFECTS_DIAGNOSTIC_OK 192 cases 7372800 pixels per runtime; differing="+diff+" ineligible-color-effect-off="+unblended);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
