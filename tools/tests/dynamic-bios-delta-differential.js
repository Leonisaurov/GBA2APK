"use strict";

// Original ARM/Thumb SWIs 0x16–0x18 with guest-initialized WRAM.
// Optional independent HLE comparison: pass a trusted mGBA libretro core or
// --native-oracle with the compiled delta-mgba-oracle runner.
// Native mode is exact including R0/R1; legacy libretro remains diagnostic.
// Only the Java contract governs refusals.
// ROM-owned static lowering and cycles on a physical GBA are outside this test.
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"), {spawnSync}=require("node:child_process");
const nativeFlag=process.argv[2]==="--native-oracle";
if(nativeFlag&&!process.argv[3])throw new Error("pass the compiled native mGBA runner");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java", oracle=process.argv[2]&&path.resolve(process.argv[nativeFlag?3:2]);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-delta-"));
const MARK=0x7c592ab1, GUARD=0x13579bdf;
function run(cmd,args){
    // Keep parallel OpenJDK launchers off the shared hsperfdata PID namespace.
    const flags=cmd===java?["-XX:-UsePerfData",...args]:args;
    const r=spawnSync(cmd,flags,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout.trim();
}
function fixture(thumb,swap,{service, destination, bytes, format, length, mirrored}){
    const wr=swap?0x03001220:0x02001730, quantum=swap?0x8000:0x40000,
        bank=swap?0x020025d0:0x030019a0, otherQuantum=swap?0x40000:0x8000,
        src=wr+(mirrored?5*quantum:0),
        base=destination==="video"?0x06000b20:destination==="overlap"?wr+4:destination==="header"?wr+9*quantum:
            destination==="same-bank"?wr+0x80+9*quantum:bank+(mirrored?7*otherQuantum:0),
        dst=destination==="odd"?base+1:base, sink=0x02000400, rom=Buffer.alloc(0x40100);
    const boot=swap?0x240:0xc0, thumbEntry=0x362, post=0x400, pool=0x500;
    let pc=boot, lp=pool;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at), ins=v=>{w(pc,v);pc+=4;};
    const ldr=(reg,val)=>{ins(0xe59f0000|(reg<<12)|(lp-pc-8));w(lp,val);lp+=4;};
    const store=(base,reg,offset)=>ins((offset<0?0xe5000000:0xe5800000)|(base<<16)|(reg<<12)|Math.abs(offset));
    const load=(base,reg,offset)=>ins((offset<0?0xe5100000:0xe5900000)|(base<<16)|(reg<<12)|Math.abs(offset));
    w(0,0xea000000|((boot-8)>>2)); rom[0xb2]=0x96;
    ins(0xe321f09f); // System mode, IRQ/FIQ disabled.
    ldr(0,src); ldr(1,dst); ldr(2,base); ldr(4,sink);
    ldr(3,GUARD);
    for(const offset of [-4,0,4,8,12,16])store(2,3,offset);
    ldr(3,((length??bytes.length)<<8)|(format??(service===0x18?0x82:0x81))); store(0,3,0);
    bytes.forEach((b,i)=>{ins(0xe3a03000|b); ins(0xe5c03000|(4+i));});
    if(thumb){
        ldr(3,0x08000001+thumbEntry); ins(0xe12fff13);
        [0xdf00|service,0x4b00,0x4718].forEach((op,i)=>rom.writeUInt16LE(op,thumbEntry+2*i));
        w(thumbEntry+6,0x08000000+post);
    } else {
        ins(0xef000000|(service<<16));
        ins(0xea000000|((post-pc-8)>>2));
    }
    pc=post;
    ldr(5,base);
    for(const [from,to] of [[-4,0],[8,4],[16,8],[0,0x3c],[4,0x40],[12,0x44]]){
        load(5,3,from); store(4,3,to);
    }
    store(4,0,12);store(4,1,16);ldr(3,MARK);store(4,3,20);
    ins(0xe3a03000);ins(0xef030000);ins(0xeafffffe);
    return {rom,src,dst,base};
}
const cases=[
    {service:0x16,bytes:[0x82]}, // singleton; ROM-resource decoder currently rejects size=1
    {service:0x16,bytes:[0xff,2,0xfe,4,0xfa]},
    {service:0x17,destination:"video",bytes:[0x1f,0xe1,0xe0,0x23,0x1c,0x60]},
    {service:0x18,bytes:[0xff,0xff,0x20,0,0xc1,3,0x1f,0x78]},
    {service:0x18,destination:"video",bytes:[0xfe,0xff,4,0,0xff,0xff]},
    {service:0x16,destination:"odd",bytes:[0xab,0x11,0x30]},
    {service:0x17,destination:"video",bytes:[1,2,3],reject:"cabecera o tamaño"},
    {service:0x18,destination:"odd",bytes:[1,2],reject:"alineación o destino"},
    {service:0x16,format:0x82,bytes:[1,2,3,4],reject:"cabecera o tamaño"},
    {service:0x16,destination:"overlap",bytes:[1,2,3,4],reject:"búferes BIOS superpuestos"},
    {service:0x18,length:0x10fff0,bytes:[1,2],reject:"cabecera o tamaño"},
    {service:0x16,mirrored:true,destination:"odd",bytes:[0xf9,0x27,0xff]},
    {service:0x16,mirrored:true,destination:"same-bank",bytes:[0xfe,0x33,0xf0,3,4]},
    {service:0x17,mirrored:true,destination:"video",bytes:[0xfa,0x10,0x13,0xff,5,7]},
    {service:0x18,mirrored:true,destination:"same-bank",bytes:[0xf0,0xff,0x12,0,0xff,0xff]},
    {service:0x18,mirrored:true,bytes:[0x33,0x01,0x00,0xff,0xfe,0x01]},
    {service:0x16,mirrored:true,destination:"header",bytes:[0x21,0xfc,0x10,0xe0]},
    {service:0x18,mirrored:true,destination:"header",bytes:[0x7a,0xff,0xbc,0x34]},
    {service:0x16,mirrored:true,destination:"overlap",bytes:[1,2,3,4],reject:"búferes BIOS superpuestos"}
];
function expected({service,destination,bytes}){
    const width=service===0x18?2:1;
    const input=Buffer.from(bytes), result=Buffer.alloc(8);
    for(const offset of [0,4])result.writeUInt32LE(GUARD,offset);
    if(destination==="header")input.copy(result,4); // Header already latched; unread stream remains disjoint.
    const values=[];
    for(let n=0;n<input.length;n+=width)
        if(n+width<=input.length)values.push(input.readUIntLE(n,width));
    for(let n=0;n<values.length;n++){
        const sum=values.slice(0,n+1).reduce((a,b)=>a+b,0)%(256**width);
        result.writeUIntLE(sum,n*width+(destination==="odd"?1:0),width);
    }
    return [result.readUInt32LE(0),result.readUInt32LE(4)];
}
let oraclePass=0,oracleMismatch=0,oracleRegisterMismatch=0,positive=0,negative=0;
const javaSource=`
package com.gba2apk.game;
final class DeltaProbe {
    static int raw(Game g,int base,int off){
        byte[] b=base==3?g.iwram:g.ewram;
        if(base==6)return g.rw(0x06000000+off);
        off &= base==3?0x7fff:0x3ffff;
        return (b[off]&255)|((b[off+1]&255)<<8)|((b[off+2]&255)<<16)|((b[off+3]&255)<<24);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached AOT");
        Game game=new Game(new byte[0]);
        try { game.stepLogicFrame(256); }
        catch(IllegalStateException e){
            System.out.print(e.getMessage()+"\\n");
            int to=Integer.parseInt(args[0],16);
            for(int off=-4;off<=16;off+=4)
                if(raw(game,to>>>24,(to&0xffffff)+off)!=Integer.parseUnsignedInt(args[4+(off+4)/4],16))
                    throw new AssertionError("refusal already changed destination "+off);
            for(int i=0;i<3;i++)if(game.R[i]!=Integer.parseInt(args[i+1],16))
                throw new AssertionError("refusal already changed R"+i);
            if(raw(game,2,0x414)!=0)throw new AssertionError("guest continued after refusal");
            return;
        }
        for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x ",raw(game,2,0x400+off));
    }
}
`;
function sources(dir){return fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));}
try{
    const probe=path.join(temp,"DeltaProbe.java");
    fs.writeFileSync(probe,javaSource);
    const jvm=["-Xmx320m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8"];
    for(const thumb of [false,true])for(const swap of [false,true])for(const [idx,c] of cases.entries()){
        const subset=process.env.GBA_DELTA_MIRRORS_ONLY;
        if((subset==="1"&&!c.mirrored)||(subset==="header"&&c.destination!=="header"))continue;
        const d=fs.mkdtempSync(path.join(temp,"case-")), cart=path.join(d,"synth.gba"),
            out=path.join(d,"generated"), classes=path.join(d,"classes");
        fs.mkdirSync(classes);
        const f=fixture(thumb,swap,c);
        fs.writeFileSync(cart,f.rom);
        const words=expected(c);
        const hex=n=>(n>>>0).toString(16).padStart(8,"0");
        const guards=Array(6).fill(GUARD);
        if(c.destination==="overlap"){
            guards[0]=(c.bytes.length<<8)|0x81;
            guards[1]=Buffer.from(c.bytes).readUInt32LE();
        }
        const answer=[GUARD,GUARD,GUARD,f.src+4+c.bytes.length,f.dst+c.bytes.length,MARK,
            words[0],words[1],GUARD,0].map(hex).join(" ");
        if(oracle&&!c.reject){
            const native=(nativeFlag?run(oracle,[cart]):run("python3",["java/tests/holdout/snapshot_mgba.py",oracle,cart]));
            if(nativeFlag)assert.equal(native,answer,
                `mGBA HLE mode=${thumb} bank=${swap} case=${idx}`);
            const p=native.split(" "), q=answer.split(" ");
            if(p.some((v,i)=>i!==3&&i!==4&&v!==q[i])){
                console.log(`mGBA HLE byte mismatch mode=${thumb} bank=${swap} case=${idx}: ${native} != ${answer}`);
                oracleMismatch++;
            }else oraclePass++;
            if(p[3]!==q[3]||p[4]!==q[4])oracleRegisterMismatch++;
        }
        run(process.execPath,["tools/recompiler.js",cart,"160","--profile","tools/profile-empty.json",
            "--java-dir",out,"--no-cartridge","--audit",path.join(d,"audit.json")]);
        fs.unlinkSync(cart);
        run(java,[...jvm,"-d",classes,...sources(out),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const actual=run(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.DeltaProbe",...[f.base,f.src,f.dst,f.base,...guards].map(hex)]);
        if(c.reject){assert.ok(actual.startsWith(c.reject),actual);negative++;}
        else {assert.equal(actual,answer,`detached JVM mode=${thumb} bank=${swap} case=${idx}`);positive++;}
    }
    console.log(`Delta SWIs: ${positive} detached ARM/Thumb cases with exact guards and register effects; ${negative} atomic policy refusals`);
    if(oracle) console.log(`mGBA HLE (${nativeFlag?"exact native reference":"libretro diagnostic"}): ${oraclePass} matching byte outputs, ${oracleMismatch} byte mismatches, ${oracleRegisterMismatch} post-call pointer differences`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
