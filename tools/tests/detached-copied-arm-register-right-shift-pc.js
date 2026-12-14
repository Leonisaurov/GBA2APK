"use strict";
// Cold CpuSet installation; ARM ADD/SUB PC with proved register-specified LSR, ASR or ROR.
// Optional stock mGBA oracle: copied-thumb-shifted-add-pc-mgba.c
// Set ARM_SHIFT_COUNT_EDGES=1 for the 0/32/33/255/256 boundary matrix (stock oracle required).
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{classify,installable}=require("../cpuset-bank-audit");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-copied-arm-register-right-shift-pc-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:90000,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
// An independently specified expected landing, not a second implementation
// of the register shifter. Rotate cases choose the inverse input by hand.
const edgeCases=[
    {kind:1,count:0,raw:[12,32]}, {kind:1,count:32,raw:[0x80000000,0x80000000],zero:true},
    {kind:1,count:33,raw:[0x80000000,0x80000000],zero:true},
    {kind:2,count:32,raw:[128,128],zero:true}, {kind:2,count:255,raw:[128,128],zero:true},
    {kind:3,count:32,raw:[12,32]}, {kind:3,count:33,raw:[24,64]},
    {kind:3,count:255,raw:[6,16]}, {kind:3,count:256,raw:[12,32]}
];
function immediate(value){
    for(let rotation=0;rotation<32;rotation+=2){
        const rotated=((value<<rotation)|(value>>>((32-rotation)&31)))>>>0;
        if(rotated<=255)return (rotation<<7)|rotated;
    }
    throw Error("fixture MOV immediate not representable");
}
function fixture(id,copy,wrapper,start,dst,taken,kind,edge){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const shapes=id?
        [[0x80,0x80,2,8],[0x480,0x80000000,28,48],[0x480,0x80000000,26,8]]:
        [[0x30,0x30,2,52],[0x480,0x80000000,26,8],[0x4c0,0xc0000000,28,52]];
    const [rawEnc,raw,shift,target]=edge?
        [immediate(edge.raw[id]),edge.raw[id],edge.count,edge.zero?40:id?8:52]:shapes[kind-1],site=28,mark=taken?0x66+id:0x42,ret=copy+14,
        sign=id?-1:1,source=3,shiftReg=5;
    let pool=copy+24;
    const literal=(p,rd,x)=>{h(p,0x4800|rd<<8|((pool-((p+4)&~3))>>2));w(pool,x);pool+=4;};
    const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
    w(0,branch(0,0xc0));rom[0xb2]=0x96;
    w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,ROM+copy-11);
    literal(copy-12,0,ROM+start+1);
    h(copy-10,0x2102);h(copy-8,0x4249);h(copy-6,0x4008);
    literal(copy-4,1,dst);literal(copy-2,2,0x04000010);
    const d=wrapper-copy-4;
    h(copy,0xf000|(d>>12&2047));h(copy+2,0xf800|(d>>1&2047));
    literal(copy+4,3,ROM+ret+1);h(copy+6,0x469e);literal(copy+8,4,dst+1);
    h(copy+10,0x2000|Number(taken));h(copy+12,0x4720);h(ret,0x2749);h(ret+2,0xe7fe);
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    rom.fill(0xff,start,start+64);
    h(start,0x4778);w(start+4,branch(4,16));
    w(start+16,0xe3500001);
    const load=site-8;
    w(start+load,id?(0xe3a05000|immediate(shift)):(0xe3a03000|rawEnc));
    w(start+site-4,id?(0xe3a03000|rawEnc):(0xe3a05000|immediate(shift)));
    w(start+site,(sign>0?0x008ff000:0x004ff000)|(shiftReg<<8)|(kind<<5)|0x10|source);
    w(start+site+4,0xe3a00042);w(start+site+8,0xe12fff1e);
    w(start+target,0xe3a00000|mark);w(start+target+4,0xe12fff1e);
    return {rom,load,site,target,mark,start,dst,raw,sign,source,taken,shift,shiftReg};

}
const probe=`
package com.gba2apk.game;
final class CopiedArmRegisterRightShiftPcProbe {
    public static void main(String[] a){
        int base=Integer.parseUnsignedInt(a[0],16),site=base+Integer.parseInt(a[1]),
            target=base+Integer.parseInt(a[2]),raw=Integer.parseUnsignedInt(a[3],16),shift=Integer.parseInt(a[4]);
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.stepFrame(700000);
        if(g.R[7]!=0x49)throw new AssertionError("wrong cold route");
        g.requireStartupCode(target,4);
        System.out.printf("%08x %08x %08x %08x%n",g.R[0],g.R[3],g.R[4],g.CPSR&0xf000003f);
        if(g.R[3]!=raw||g.R[5]!=shift)throw new AssertionError("wrong cold MOV producers");
        g.CPSR=0x4000001f;g.R[15]=site;
        if(Program.run(g,site)<=0||g.R[15]!=target||g.CPSR!=0x4000001f)
            throw new AssertionError("register ADD/SUB must use ARM PC+12 and preserve flags");
        for(int bad=0;bad<3;bad++){
            g.R[3]=bad==0?raw+1:raw;g.R[5]=bad==1?shift+1:bad==2?shift+256:shift;
            g.CPSR=0x4000001f;g.R[15]=site;
            boolean reject=false;
            try{Program.run(g,site);}catch(IllegalStateException e){reject=e.getMessage().contains("destino de llamada RAM");}
            if(!reject||g.R[15]!=site||g.CPSR!=0x4000001f)throw new AssertionError("bad input reached PC");
            g.CPSR=0x1f;
            if(Program.run(g,site)<=0||g.R[15]!=site+4||g.CPSR!=0x1f)
                throw new AssertionError("false predicate must not test either input");
        }

    }
}
`;
try{
    const check=path.join(tmp,"CopiedArmRegisterRightShiftPcProbe.java");fs.writeFileSync(check,probe);
    const baseline=!!process.env.BANK_BASELINE;
    const edges=process.env.ARM_SHIFT_COUNT_EDGES==="1";
    assert(!edges||!baseline,"edge matrix exercises already supported static admission");
    assert(!edges||oracle,"edge matrix requires stock mGBA");
    const cases=edges?edgeCases:[{kind:1},{kind:2},{kind:3}];
    for(const taken of edges?[true]:[true,false])for(const loc of [[0,0x220,0x340,0x400,0x03002100],[1,0x280,0x200,0x580,0x02002c00]])for(const shape of cases){
        const f=fixture(...loc,taken,shape.kind,edges?shape:null),bank={source:ROM+f.start,dest:f.dst,bytes:64,entryPoints:[f.dst|1]},
            p=installable(f.rom);
        const expected=[f.mark,f.raw,f.dst+1,taken?0x2000003f:0x0000003f].map(hex).join(" ");
        if(baseline){
            assert.equal(p.length,0,"baseline must reject register-shifted ARM ADD PC");
            assert(oracle,"baseline needs stock mGBA");
            const d=fs.mkdtempSync(path.join(tmp,"baseline-")),cart=path.join(d,"test.gba");
            fs.writeFileSync(cart,f.rom);
            assert.equal(run(oracle,[cart,hex(f.dst+(taken?f.target:f.site+4))]),expected);
            continue;
        }
        assert.equal(p.length,1,"only the proved bank is admitted");
        assert.equal(p[0].dest,f.dst);
        assert(p[0].instructions.some(x=>x.offset===f.target&&!x.thumb));
        assert.deepEqual(p[0].guardedCalls,[{offset:f.site,reg:3,target:f.raw,shiftReg:f.shiftReg,shiftValue:f.shift,condition:0}]);
        const mutate=(off,word)=>{const image=Buffer.from(f.rom);image.writeUInt32LE(word>>>0,f.start+off);return image;};
        const producer=f.rom.readUInt32LE(f.start+f.load),consumer=f.rom.readUInt32LE(f.start+f.site);
        for(const image of [mutate(f.site,consumer|0x100000),mutate(f.site,consumer|0x80),
                            mutate(f.load,producer&0x0fffffff),mutate(f.load,producer^0x1000),
                            mutate(f.site-4,f.rom.readUInt32LE(f.start+f.site-4)&0x0fffffff),mutate(f.site,consumer^0x600)]){
            assert(classify(image,bank,true).findings.length);
            assert.equal(installable(image).length,0);
        }
        if(edges&&shape.kind===2){
            // ASR(negative, >=32) yields -1, rather than zero. The
            // resulting unaligned arithmetic target is out of scope.
            const ldr=f.site-(loc[0]?4:8);
            const negative=mutate(ldr,0xe3a03000|immediate(0x80000000));
            assert(classify(negative,bank,true).findings.length);
            assert.equal(installable(negative).length,0);
        }
        const jump=60;
        for(const into of [f.site-4,f.site]){
            const late=mutate(jump,0xea000000|(((into-jump-8)>>2)&0xffffff));
            for(const roots of [[f.dst|1,f.dst+jump],[f.dst+jump,f.dst|1]])
                assert(classify(late,{...bank,entryPoints:roots},true).findings.length);
        }
        const dataUser=f.target===52?40:56,disp=f.target-dataUser-8,data=mutate(dataUser,
            (disp<0?0xe51f2000:0xe59f2000)|Math.abs(disp));
        data.writeUInt32LE(0xe12fff1e,f.start+dataUser+4);
        for(const roots of [[f.dst|1,f.dst+dataUser],[f.dst+dataUser,f.dst|1]])
            assert(classify(data,{...bank,entryPoints:roots},true).findings.some(z=>z.includes("solapa")||z.includes("incompatibles")));
        const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"fixture.gba"),
            gen=path.join(d,"gen"),classes=path.join(d,"classes");
        fs.writeFileSync(cart,f.rom);
        run(process.execPath,["tools/recompiler.js",cart,"180","--java-dir",gen,"--profile","tools/profile-empty.json",
            "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json")]);
        const audited=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8")).coverage.codeDomains.installedBanks;
        assert.equal(audited.banks,1);
        assert.equal(audited.missingStaticCandidates,0);
        assert(audited.byTransfer["guarded-indirect"]>=1);
        const native=oracle?run(oracle,[cart,hex(f.dst+(taken?f.target:f.site+4))]):null;
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        const result=run(java,["-Xmx96m","-XX:-UsePerfData","-cp",classes,"com.gba2apk.game.CopiedArmRegisterRightShiftPcProbe",hex(f.dst),String(f.site),String(f.target),hex(f.raw),String(f.shift)]);
        assert.equal(result,expected,"detached "+hex(f.dst));
        if(oracle)assert.equal(native,expected,"native "+hex(f.dst));
    }
    if(edges){
        console.log("PASS 18 cold ARM register shift-count boundary cases, 220 structural and 54 live refusals, all native mGBA installs matched");
    }else console.log(baseline?"Baseline rejects 12 register right-shifted ARM ADD PC banks executed by stock mGBA":
        "PASS 12 cold copied ARM LSR/ASR/ROR ADD/SUB PC (EQ taken/untaken), 144 structural and 36 runtime refusals"+
        (oracle?"; 12 native mGBA installs matched":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
