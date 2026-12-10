"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const B=0x08000000,sha=x=>require("node:crypto").createHash("sha256").update(x).digest("hex");
const root=process.env.GBA_CALLED_ELF_ROOT||path.resolve(__dirname,"../..");
const {extract}=require(process.env.GBA_ELF_EXTRACTOR||path.join(root,"tools/elf32-arm-initialized-data.js"));
const {prepare}=require(path.join(root,"tools/thumb-called-crt-stage.js"));

// In this synthetic ELF, e_shoff follows all program headers. Distinct
// initialized sections and PT_LOADs have non-overlapping VMA/LMA/file ranges.
function elfFor(rom,rows) {
    const ph=52,sh=0xc0,codeAt=0x200,first=rows[0].source-B,dataAt=0xb00,
        dataFile=i=>dataAt+i*0x100,elf=Buffer.alloc(0xf00);
    const h=(p,v)=>elf.writeUInt16LE(v,p),w=(p,v)=>elf.writeUInt32LE(v>>>0,p),
        row=(p,v)=>v.forEach((x,i)=>w(p+4*i,x));
    elf.set([0x7f,0x45,0x4c,0x46,1,1,1]);h(16,2);h(18,40);w(20,1);w(24,B);
    w(28,ph);w(32,sh);h(40,52);h(42,32);h(44,rows.length+1);h(46,40);h(48,rows.length+2);
    row(ph,[1,codeAt,B,B,first,first,5,4]);
    row(sh+40,[0,1,6,B,codeAt,first,0,0,4,0]);rom.copy(elf,codeAt,0,first);
    rows.forEach(({source,destination,bytes},i)=>{
        const off=dataFile(i);
        row(ph+32*(i+1),[1,off,destination,source,bytes,destination===0x03007ff8?bytes:bytes+4,6,4]);
        row(sh+40*(i+2),[0,1,3,destination,off,bytes,0,0,4,0]);
        rom.copy(elf,off,source-B,source-B+bytes);
    });
    return {elf,ph,sh,dataFile};
}

function fixture(i){
    const [arm,armPool,start,loop,pool,load,other,boot,registers]=i?
        [0x114,0xf4,0x194,0x37a,0x2c0,0x670,0x770,0,[5,1,2,4,3]]:
        [0xc0,0xe0,0x2a2,0x178,0x338,0x548,0x648,5,[1,2,3,4,0]];
    const [source,destination,end,remaining,lane]=registers;
    const rom=Buffer.alloc(0x800,0xff),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const d0=(i?0x03000000:0x02000000)+0x1f80,d1=(d0^0x01000000)+0x200;
    const data=[{source:B+load,destination:d0,bytes:12},{source:B+other,destination:d1,bytes:8}];
    for(const [j,x] of data.entries())
        for(let k=0;k<x.bytes;k++)rom[x.source-B+k]=(0xa7+k*71+i*23+j*41)&255;
    rom[0xb2]=0x96;w(0,0xea000000|((arm-8)>>2));
    const bootDelta=armPool-arm-8;
    w(arm,0xe51f0000|(bootDelta>=0?0x800000:0)|(boot<<12)|Math.abs(bootDelta));
    w(arm+4,0xe12fff10|boot);w(armPool,B+start+1);
    const calls=[data[i],{source:data[0].source,destination:d0+0x100,bytes:0},data[1-i]];
    calls.forEach((x,j)=>{
        const at=start+j*14, call=at+8;h(at,0x46c0);
        [x.source,x.destination,x.destination+x.bytes].forEach((v,k)=>{
            const pc=at+2+2*k,p=pool+j*12+k*4,off=(p-((pc+4)&~3))/4;
            assert(Number.isInteger(off)&&off>=0&&off<=255);h(pc,0x4800|(registers[k]<<8)|off);w(p,v);
        });
        const delta=loop-call-4;
        h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));h(call+4,0x46c0);
    });
    h(start+42,0xe7fe);
    [0x1a00|(destination<<6)|(end<<3)|remaining,0x2003|(lane<<8),
        0x1800|(lane<<6)|(remaining<<3)|remaining,0x4380|(lane<<3)|remaining,0xd003,
        0xc800|(source<<8)|(1<<lane),0xc000|(destination<<8)|(1<<lane),
        0x3804|(remaining<<8),0xd1fb,0x4770].forEach((v,k)=>h(loop+2*k,v));
    return {rom,data,calls,terminal:B+start+42,continuations:calls.map((_,j)=>B+start+13+j*14),
        registers:{source,destination,end,remaining,lane}};
}
for(const i of [0,1]){
    const {rom,data,registers}=fixture(i),e=elfFor(rom,data);
    const read=(x,pin=sha(x))=>extract(rom,x,{trustedElfSha256:pin});
    const good=read(e.elf);assert.equal(good.status,"layout-derived",JSON.stringify(good));
    assert.deepEqual(good.destinations.map(({destination,bytes,section,segment})=>[destination,bytes,section,segment]),
        data.map((d,j)=>[d.destination,d.bytes,j+2,j+1]));
    assert.deepEqual(good.dataLayout.ranges.map(r=>[r.start,r.bytes,r.hexBytes]),
        data.map(d=>[d.source,d.bytes,rom.subarray(d.source-B,d.source-B+d.bytes).toString("hex")]));
    const layout=JSON.stringify(good.dataLayout);
    assert.equal(prepare(rom,{registers,dataLayout:layout,expectedLayoutSha256:sha(layout)}).status,
        "prepared-called-crt-copy");
    // Valid ELF separately authenticates same bytes with different VMAs.
    // It is the integration stage, not the extractor, that must deny these.
    for(const wrong of [[data[0],{...data[1],destination:data[1].destination+0x100}],
         [{...data[0],destination:data[1].destination},{...data[1],destination:data[0].destination}]]){
        const p=read(elfFor(rom,wrong).elf);
        assert.equal(p.status,"layout-derived");
        assert.deepEqual(p.dataLayout,good.dataLayout);
        assert.notDeepEqual(p.destinations,good.destinations);
    }
    const alter=(mod,reason)=>{
        const x=Buffer.from(e.elf);mod(x);assert.equal(read(x).reason,reason);
    };
    alter(x=>{
        x.writeUInt16LE(4,44);x.copy(x,e.ph+3*32,e.ph+32,e.ph+64);
    },"data-mapping");
    alter(x=>x.writeUInt32LE(0x0a000000,e.ph+64+12),"elf-alias-load");
    alter(x=>x.writeUInt32LE(data[0].source,e.ph+64+12),"data-load-overlap");
    alter(x=>x[e.dataFile(1)]^=1,"data-rom-mismatch");
    alter(x=>x.writeUInt32LE(0,e.ph+64+24),"data-load");
    assert.equal(read(e.elf,"0".repeat(64)).reason,"elf-identity");
}
console.log("Called ELF sections: 2 synthetic closed corridors, two positive owners and zero caller, separate VMA audit and 12 extractor refusals");


if(process.argv.includes("--jvm")){
    const os=require("node:os"),{spawnSync}=require("node:child_process");
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-called-elf-jvm-"));
    const execute=(bin,args)=>{
        const p=spawnSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,timeout:120000});
        if(p.error)throw p.error;
        assert.equal(p.status,0,p.stdout+p.stderr);
        return p.stderr;
    };
    const snapshot=dir=>fs.readdirSync(dir).sort().map(n=>[n,fs.readFileSync(path.join(dir,n)).toString("hex")]);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    const javaFiles=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).sort().map(n=>path.join(dir,n));
    try{
        for(const i of [0,1]){
            const f=fixture(i),dir=fs.mkdtempSync(path.join(tmp,"linked-")),cart=path.join(dir,"input.gba"),
                elf=path.join(dir,"input.elf"),classes=path.join(dir,"classes"),goodDir=path.join(dir,"good");
            fs.writeFileSync(cart,f.rom);fs.mkdirSync(classes);
            const compile=(out,flags=[],cap=256)=>execute(process.execPath,[
                "tools/recompiler.js",cart,String(cap),"--profile","tools/profile-empty.json",
                "--java-dir",out,"--no-cartridge",...flags]);
            const options=(rows,pin)=>{
                const bytes=elfFor(f.rom,rows).elf;
                fs.writeFileSync(elf,bytes);
                return ["--closed-thumb-called-crt-elf",elf,"--trusted-called-crt-elf-sha256",pin??sha(bytes),
                    "--called-crt-registers",Object.values(f.registers).join(",")];
            };
            const base=path.join(dir,"stock");compile(base);
            const baseBytes=snapshot(base);
            assert.match(compile(goodDir,options(f.data)),/staged-called-crt-copy/);
            assert.notDeepEqual(snapshot(goodDir),baseBytes);
            const [a,b]=f.data;
            const alias=x=>x.destination+(x.destination<0x03000000?0x40000:0x8000);
            for(const [name,rows,reason] of [
                ["first-wram-alias",[{...a,destination:alias(a)},b],"elf-alias-load"],
                ["second-wram-alias",[a,{...b,destination:alias(b)}],"elf-alias-load"],
                ["bios-reserved-vma",[a,{...b,destination:0x03007ff8}],"closed-root"],
                ["io-register-vma",[{...a,destination:0x04000100},b],"closed-root"],
                ["both-invalid",[{...a,destination:0x05000100},{...b,destination:0x06000100}],"no-initialized-data"]
            ]){
                const out=path.join(dir,name);
                const report=compile(out,options(rows));assert(report.includes("[closed-thumb-called-crt] unchanged: "+reason),name+": "+report);
                assert.deepEqual(snapshot(out),baseBytes,name);
            }
            for(const [name,rows,pin] of [["wrong-vma",[a,{...b,destination:b.destination+0x100}]],
                ["swapped",[ {...a,destination:b.destination},{...b,destination:a.destination}]],
                ["digest",f.data,"0".repeat(64)]]){
                const out=path.join(dir,name);
                assert.match(compile(out,options(rows,pin)),/\[closed-thumb-called-crt\] unchanged\b/);
                assert.deepEqual(snapshot(out),baseBytes,name);
            }
            const small=path.join(dir,"small"),refused=path.join(dir,"small-refused");
            compile(small,[],3);
            assert.match(compile(refused,options(f.data),3),/unchanged: closed-emitted-program/);
            assert.deepEqual(snapshot(refused),snapshot(small),"budget denial produced exact stock");
            fs.unlinkSync(cart);fs.unlinkSync(elf);
            const bytes=x=>Array.from(f.rom.subarray(x.source-B,x.source-B+x.bytes));
            const probe=path.join(dir,"CalledElfProbe.java");
            fs.writeFileSync(probe,`
package com.gba2apk.game;
final class CalledElfProbe {
    static void eq(int a,int b,String why) {
        if(a!=b)throw new AssertionError(why+": "+Integer.toHexString(a)+" != "+Integer.toHexString(b));
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached Java");
        Game g=new Game(new byte[0]);
        int[] pcs={${f.continuations}}, sources={${f.calls.map(x=>x.source)}},
            destinations={${f.calls.map(x=>x.destination)}};
        int[][] expected={${f.calls.map(x=>"{"+bytes(x)+"}")}};
        for(int j=0;j<3;j++)for(int k=-1;k<=expected[j].length+1;k++)g.wb(destinations[j]+k,0x63);
        int[] continued={0};
        g.blockObserver=key->{
            int j=continued[0];if(j>=pcs.length||key!=pcs[j])return;
            int n=expected[j].length;
            eq(g.R[14],key,"tagged link");eq(g.CPSR&0x20,0x20,"Thumb continuation");
            eq(g.R[${f.registers.source}],sources[j]+n,"source writeback");
            eq(g.R[${f.registers.destination}],destinations[j]+n,"destination writeback");
            eq(g.R[${f.registers.end}],destinations[j]+n,"end unchanged");
            eq(g.R[${f.registers.remaining}],0,"zero remaining");
            for(int k=0;k<n;k++)eq(g.rb(destinations[j]+k),expected[j][k],"initialized byte");
            eq(g.rb(destinations[j]-1),0x63,"front guard");
            eq(g.rb(destinations[j]+n),0x63,"back guard");
            eq(g.rb(destinations[j]+n+1),0x63,"back guard +1");
            continued[0]++;
        };
        g.stepLogicFrame(700000);
        eq(continued[0],3,"three ordered returns");
        eq(g.R[15],${f.terminal},"closed terminal");
    }
}`);
            execute(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...javaFiles(goodDir),
                ...javaFiles(path.join(root,"java/src/com/gba2apk/game")),probe]);
            execute(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.CalledElfProbe"]);
        }
        console.log("Called ELF CLI/JVM: two detached images, four initialized intervals plus two empty calls, eighteen exact stock refusals");
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
