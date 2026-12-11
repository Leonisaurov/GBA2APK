"use strict";

// Original ARM/Thumb SWIs 0x16–0x18 with ROM-owned original assets and WRAM outputs.
// Optional independent HLE comparison: pass a trusted mGBA libretro core or
// --native-oracle with the compiled delta-mgba-oracle runner.
// The optional trusted mGBA HLE must match output, guards and pointer effects.
// Malformed and unowned routes are compiler-policy controls, not hardware tests.
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"),
    path=require("node:path"), {spawnSync}=require("node:child_process");
const nativeFlag=process.argv[2]==="--native-oracle";
if(nativeFlag&&!process.argv[3])throw new Error("pass the compiled native mGBA runner");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java", oracle=process.argv[2]&&path.resolve(process.argv[nativeFlag?3:2]);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-static-delta-"));
const MARK=0x7c592ab1, GUARD=0x13579bdf;
function run(cmd,args){
    const flags=cmd===java?["-XX:-UsePerfData",...args]:args;
    const r=spawnSync(cmd,flags,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout.trim();
}
const {inspect}=require("../bios-visual-lowering");
const baseline=process.env.DELTA_EXPECT_OLD==="1";
function fixture(thumb,swap,c){
    const srcOff=swap?0x1118:0x920, src=0x08000000+srcOff,
        base=c.video?0x06000b20:swap?0x020025d0:0x030019a0,
        dst=base+(c.odd?1:0), sink=0x02000400, rom=Buffer.alloc(0x40100);
    const boot=swap?0x240:0xc0, entry=swap?0x342:0x360, post=0x400, pool=0x500;
    let pc=boot, lp=pool, at=0, srcCell=0, dstCell=0;
    const w=(o,v)=>rom.writeUInt32LE(v>>>0,o), h=(o,v)=>rom.writeUInt16LE(v,o),
        ins=v=>{w(pc,v);pc+=4;};
    const ldr=(reg,val)=>{
        const literal=lp;
        if(thumb&&pc>=entry&&pc<post){h(pc,0x4800|(reg<<8)|((lp-((pc+4)&~3))>>2));pc+=2;}
        else ins(0xe59f0000|(reg<<12)|(lp-pc-8));
        w(lp,val);lp+=4;
        return literal;
    };
    const store=(base,reg,offset)=>ins((offset<0?0xe5000000:0xe5800000)|(base<<16)|(reg<<12)|Math.abs(offset));
    const load=(base,reg,offset)=>ins((offset<0?0xe5100000:0xe5900000)|(base<<16)|(reg<<12)|Math.abs(offset));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    ins(0xe321f09f);
    ldr(2,base);ldr(4,sink);ldr(3,GUARD);
    for(const offset of [-4,0,4,8,12,16])store(2,3,offset);
    if(thumb){ldr(3,0x08000001+entry);ins(0xe12fff13);pc=entry;}
    srcCell=ldr(0,src);dstCell=ldr(1,dst);at=pc;
    if(thumb){
        h(pc,0xdf00|c.service);pc+=2;ldr(3,0x08000000+post);h(pc,0x4718);
    }else{
        ins(0xef000000|(c.service<<16));ins(0xea000000|((post-pc-8)>>2));
    }
    pc=post;
    ldr(5,base);
    for(const [from,to] of [[-4,0],[8,4],[16,8],[0,0x3c],[4,0x40],[12,0x44]]){
        load(5,3,from);store(4,3,to);
    }
    store(4,0,12);store(4,1,16);ldr(3,MARK);store(4,3,20);
    ins(0xe3a03000);ins(0xef030000);ins(0xeafffffe);
    w(srcOff,(c.bytes.length<<8)|(c.service===0x18?0x82:0x81));
    Buffer.from(c.bytes).copy(rom,srcOff+4);
    return {rom,src,srcOff,dst,base,at,srcCell,dstCell};
}
const cases=[
    {service:0x16,bytes:[0x82],odd:true,newRule:true},
    {service:0x18,bytes:[0xfe,0xff,4,0,0xff,0xff],newRule:true},
    {service:0x16,bytes:[0xff,2,0xfe,4,0xfa]},
    {service:0x17,bytes:[0x1f,0xe1,0xe0,0x23,0x1c,0x60],video:true},
    {service:0x18,bytes:[0xfe,0xff,4,0,0xff,0xff],video:true}
];
function refused(f,thumb,c){
    const mut=fn=>{const copy=Buffer.from(f.rom);fn(copy);return copy;};
    const inputs=[
        mut(b=>{b[f.srcOff]^=1;}),
        mut(b=>{b.fill(0,f.srcOff+1,f.srcOff+4);}),
        f.rom.subarray(0,f.srcOff+3+c.bytes.length),
        mut(b=>{b.writeUInt32LE(f.src+1,f.srcCell);}),
        mut(b=>{b.writeUInt32LE(0x04000000,f.dstCell);}),
        mut(b=>{b.writeUInt32LE(c.video?0x06018000:0x02040000,f.dstCell);}),
        mut(b=>{b.writeUInt32LE(c.video?0x06017ffe:c.bytes.length===1?0x03007f00:0x0203ffff,f.dstCell);}),
        mut(b=>{b.writeUInt32LE(f.srcCell+0x08000000,f.srcCell);}),
        mut(b=>{if(thumb)b.writeUInt16LE(0x460a,f.at-2);else b.writeUInt32LE(0xe1a02001,f.at-4);})
    ];
    if(c.service===0x18||c.service===0x17){
        inputs.push(mut(b=>{b[f.srcOff+1]--;}),
            mut(b=>{b.writeUInt32LE(f.base+1,f.dstCell);}));
    }
    for(const [i,b] of inputs.entries())assert.equal(inspect(b,f.at,thumb),null,`bad tuple ${i}`);
    return inputs.length;
}
function expected({service,odd,bytes}){
    const width=service===0x18?2:1;
    const input=Buffer.from(bytes), result=Buffer.alloc(8);
    for(const offset of [0,4])result.writeUInt32LE(GUARD,offset);
    const values=[];
    for(let n=0;n<input.length;n+=width)
        if(n+width<=input.length)values.push(input.readUIntLE(n,width));
    for(let n=0;n<values.length;n++){
        const sum=values.slice(0,n+1).reduce((a,b)=>a+b,0)%(256**width);
        result.writeUIntLE(sum,n*width+(odd?1:0),width);
    }
    return [result.readUInt32LE(0),result.readUInt32LE(4)];
}
let positives=0, negatives=0, oraclePass=0, gates=0;
const javaSource=`
package com.gba2apk.game;
final class DeltaProbe {
    static int raw(Game g,int base,int off){
        byte[] b=base==3?g.iwram:g.ewram;
        if(base==6)return g.rw(0x06000000+off);
        return (b[off]&255)|((b[off+1]&255)<<8)|((b[off+2]&255)<<16)|((b[off+3]&255)<<24);
    }
    private static void forgedIngress(int src,int dst,int base) throws Exception {
        java.lang.reflect.Method apply=Class.forName("com.gba2apk.game.NativeBiosVisual")
                .getDeclaredMethod("apply0",Game.class);
        for(int forged=0;forged<2;forged++){
            Game g=new Game(new byte[0]);
            int from=src+(forged==0?4:0),to=dst+(forged==1?2:0);
            g.R[0]=from;g.R[1]=to;g.R[2]=0x22334455;
            for(int i=-4;i<=16;i+=4)g.ww(base+i,0x13579bdf);
            try{
                apply.invoke(null,g);
                throw new AssertionError("different live tuple accepted");
            }catch(java.lang.reflect.InvocationTargetException e){
                if(!(e.getCause() instanceof IllegalStateException)||
                        !e.getCause().getMessage().contains("traducido"))throw e;
            }
            if(g.R[0]!=from||g.R[1]!=to||g.R[2]!=0x22334455)
                throw new AssertionError("refusal changed registers");
            for(int i=-4;i<=16;i+=4)
                if(g.rw(base+i)!=0x13579bdf)throw new AssertionError("refusal changed destination");
        }
    }
    public static void main(String[] args) throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached AOT");
        if(args.length==11)forgedIngress(Integer.parseInt(args[1],16),Integer.parseInt(args[2],16),
                Integer.parseInt(args[0],16));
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
        const d=fs.mkdtempSync(path.join(temp,"case-")), cart=path.join(d,"synth.gba"),
            out=path.join(d,"generated"), classes=path.join(d,"classes");
        fs.mkdirSync(classes);
        const f=fixture(thumb,swap,c);
        fs.writeFileSync(cart,f.rom);
        const words=expected(c);
        const hex=n=>(n>>>0).toString(16).padStart(8,"0");
        const guards=Array(6).fill(GUARD);
        const answer=[GUARD,GUARD,GUARD,f.src+4+c.bytes.length,f.dst+c.bytes.length,MARK,
            words[0],words[1],GUARD,0].map(hex).join(" ");
        if(oracle){
            assert.equal((nativeFlag?run(oracle,[cart]):run("python3",["java/tests/holdout/snapshot_mgba.py",oracle,cart])),answer,
                `mGBA HLE mode=${thumb} layout=${swap} case=${idx}`);
            oraclePass++;
        }
        const plan=inspect(f.rom,f.at,thumb);
        assert.equal(!!plan,!(baseline&&c.newRule),`static contract mode=${thumb} layout=${swap} case=${idx}`);
        if(plan){
            assert.equal(plan.source,f.src);assert.equal(plan.sourceEnd,f.src+4+c.bytes.length);
            assert.equal(plan.dest,f.dst);assert.equal(plan.destEnd,f.dst+c.bytes.length);
        }
        negatives+=refused(f,thumb,c);
        run(process.execPath,["tools/recompiler.js",cart,"160","--profile","tools/profile-empty.json",
            "--java-dir",out,"--no-cartridge","--bios-visual","--audit",path.join(d,"audit.json")]);
        fs.unlinkSync(cart);
        run(java,[...jvm,"-d",classes,...sources(out),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        const actual=run(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.DeltaProbe",...[f.base,f.src,f.dst,f.base,...guards].map(hex),...(plan?["guard"]:[])]);
        if(baseline&&c.newRule){
            assert.match(actual,/cartucho no traducida/);gates++;
        }else{
            assert.equal(actual,answer,`detached mode=${thumb} layout=${swap} case=${idx}`);positives++;
        }
    }
    console.log(`Static delta SWIs: ${positives} full detached, ${gates} old fallback refusals, ${negatives} static negatives, ${positives*2} forged live tuple refusals, ${oraclePass} independent HLE references`);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
