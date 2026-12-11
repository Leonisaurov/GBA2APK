"use strict";

// Through the public recompiler CLI; optional native oracle uses the same
// 0x02000400 snapshot executable as the BitUnPack fixtures.
const assert=require("node:assert/strict"), fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bx-interworking-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",oracle=process.argv[2];
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,encoding:"utf8",timeout:60000});
const source=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const base=0x08000000,sink=0x02000400,marker=0x53,bypass=0x27;
function fixture(phase,kind){
    const rom=Buffer.alloc(0x40100,0xff),rel=phase*0x80,start=0xc0+rel,thumbSite=0x1c0+rel+phase*2,
        direct=kind==="pc", targetThumb=kind.endsWith("-t"), fromThumb=direct||kind.startsWith("thumb"),
        site=fromThumb?thumbSite:start+0x24,
        target=direct?(thumbSite+4)&~3:0x2c0+rel+(targetThumb?2:0),
        untaken=kind==="arm-bypass", alternate=0x520+rel,pool=0x620+rel;
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    const b=(from,to,cc=14)=>(cc<<28)|0x0a000000|(((to-from-8)>>2)&0xffffff);
    const ldr=(at,reg,value,slot)=>{w(at,0xe59f0000|(reg<<12)|(slot-at-8));w(slot,value);};
    const armMarker=(at,m)=>{w(at,0xe3a03000|m);w(at+4,0xe5843014);w(at+8,0xef030000);w(at+12,b(at+12,at+12));};
    w(0,b(0,start));rom[0xb2]=0x96;
    w(start,0xe321f0df);ldr(start+4,4,sink,pool);
    if(direct){
        ldr(start+8,2,base+thumbSite+1,pool+4);
        w(start+12,0xe12fff12);
        h(thumbSite,0x4778);
        h(thumbSite+2,0xe7fe);
    }else{
        // The target is reachable in the static graph through a separate
        // cold veneer, not inferred from an arbitrary register value.
        w(start+8,0xe1540004);
        w(start+12,b(start+12,alternate,1));
        ldr(alternate,2,base+target+Number(targetThumb),pool+12); w(alternate+4,0xe12fff12);
        ldr(start+16,1,base+target+(targetThumb?1:2),pool+4);
        w(start+20,0xe5841000);
        if(fromThumb){
            ldr(start+24,2,base+thumbSite-1,pool+8);w(start+28,0xe12fff12);
            h(thumbSite-2,0x6821); // LDR r1,[r4]: nonliteral pointer.
            h(thumbSite,0x4708);h(thumbSite+2,0xe7fe);
        }else{
            w(start+24,0xe5941000);w(start+28,0xe1a05005);w(start+32,0xe1a05005);
            w(site,untaken?0x112fff11:0x012fff11);
            armMarker(site+4,bypass);
        }
    }
    if(targetThumb){
        h(target,0x2353);h(target+2,0x6163);h(target+4,0xdf03);h(target+6,0xe7fe); // STR r3,[r4,#20]
    }else armMarker(target,marker);
    return {rom,key:base+site+Number(fromThumb),target:base+target+Number(targetThumb),
        targetThumb,value:untaken?bypass:marker,untaken,direct};
}
const probe=`
package com.gba2apk.game;
final class BxInterworkProbe {
    public static void main(String[] args) {
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge required");
        final int target=Integer.parseUnsignedInt(args[0],16);
        final int marker=Integer.parseUnsignedInt(args[1],16);
        try {g.stepLogicFrame(64);} catch (IllegalStateException ex){
            throw new AssertionError("dispatch chose "+Integer.toHexString(g.R[15]),ex);
        }
        if(g.rw(0x02000414)!=marker)throw new AssertionError("wrong destination");
        if(((g.CPSR>>>5)&1)!=(target&1))throw new AssertionError("wrong ISA");
        if(Program.run(g,0x02010002)==0)return;
        throw new AssertionError("unknown dynamic destination emitted");
    }
}`;
const cases=["pc","arm-a","thumb-a","arm-t","thumb-t","arm-bypass"];
try{
    const test=path.join(tmp,"BxInterworkProbe.java");fs.writeFileSync(test,probe);
    for(const phase of [0,1])for(const k of cases){
        const f=fixture(phase,k), d=fs.mkdtempSync(path.join(tmp,"case-")),
            cart=path.join(d,"guest.gba"),gen=path.join(d,"java"),classes=path.join(d,"classes");
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        function build(budget,out){
            const audit=out+".json";
            run(process.execPath,["tools/recompiler.js",cart,String(budget),"--java-dir",out,
                "--no-cartridge","--profile","tools/profile-empty.json","--audit",audit]);
            return JSON.parse(fs.readFileSync(audit,"utf8"));
        }
        if(f.direct){
            const cap=build(2,path.join(d,"cap"));
            assert(cap.coverage.missingRoutes.examples.some(e=>e.target===f.target&&e.reason==="budget-truncated"&&e.kind==="pc-derived"),
                "unreported BX PC destination at phase "+phase);
        }
        const full=build(32,gen);
        if(!f.direct){
            const indirect=full.coverage.indirectTransfers;
            const flows=k.startsWith("arm")?indirect.predicatedArm.byFamily:indirect.byFamily;
            assert(Object.keys(flows).some(name=>name.endsWith("bx-register")),
                "lost register-indirect classification "+k+"/"+phase);
        }
        if(oracle){
            const known=run(path.resolve(oracle),[cart]).trim().split(/\s+/);
            assert.equal(Number.parseInt(known[5],16),f.value,"native "+k+"/"+phase);
        }
        fs.unlinkSync(cart);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...source(gen),...source(path.join(root,"java/src/com/gba2apk/game")),test]);
        run(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.BxInterworkProbe",f.target.toString(16),f.value.toString(16)]);
    }
    console.log("12 detached ARM/Thumb BX fixtures (two layouts), exact PC edge budget attribution"+(oracle?", 12 mGBA native marker comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
