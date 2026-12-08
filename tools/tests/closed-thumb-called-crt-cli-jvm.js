"use strict";

// Original-byte holdouts; data is declared independently of the guest pointer.
// Run through the real CLI then delete the ROM before compiling/executing Java.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),{createHash}=require("node:crypto"),{spawnSync}=require("node:child_process");
const root=process.env.GBA_CALLED_CLI_TEST_ROOT||path.resolve(__dirname,"../..");
const B=0x08000000;
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const layouts=[
    {arm:0xc0,armPool:0xe0,main:0x2a2,loop:0x178,pool:0x338,data:0x548,
        dst:0x02001f80,regs:[1,2,3,4,0],bootReg:5,words:3,positiveFirst:false},
    {arm:0x114,armPool:0xf4,main:0x194,loop:0x37a,pool:0x2c0,data:0x670,
        dst:0x03001580,regs:[5,1,2,4,3],bootReg:0,words:35,positiveFirst:true}
];
function fixture(s) {
    const {arm,armPool,main,loop,pool,data,dst,regs,bootReg,words,positiveFirst}=s,
        [source,destination,end,remaining,lane]=regs;
    const rom=Buffer.alloc(0x800,0xff),m=words*4,positive=B+data,empty=dst+0x100;
    const bytes=Buffer.from(Array.from({length:m},(_,i)=>(0xa7+i*71+(i>>>2)*13+words)&255));
    const h=(at,v)=>rom.writeUInt16LE(v,at),w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    w(0,0xea000000|((arm-8)>>2));rom[0xb2]=0x96;
    const armDelta=armPool-arm-8;
    w(arm,0xe51f0000|(armDelta>=0?0x800000:0)|(bootReg<<12)|Math.abs(armDelta));
    w(arm+4,0xe12fff10|bootReg);w(armPool,B+main+1);
    rom.set(bytes,data);
    for(let i=0;i<2;i++){
        const at=main+14*i,call=at+8,isPositive=i===Number(!positiveFirst),
            values=isPositive?[positive,dst,dst+m]:[positive,empty,empty];
        h(at,0x46c0);
        for(const [j,r] of [source,destination,end].entries()){
            const pc=at+2+2*j,p=pool+12*i+4*j,words=(p-((pc+4)&~3))/4;
            assert.ok(Number.isInteger(words)&&words>=0&&words<=255);
            h(pc,0x4800|(r<<8)|words);w(p,values[j]);
        }
        const delta=loop-call-4;
        h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));
        h(call+4,isPositive?0x265d:0x2734);
    }
    h(main+28,0xe7fe);
    [0x1a00|(destination<<6)|(end<<3)|remaining,0x2003|(lane<<8),
        0x1800|(lane<<6)|(remaining<<3)|remaining,0x4380|(lane<<3)|remaining,0xd003,
        0xc800|(source<<8)|(1<<lane),0xc000|(destination<<8)|(1<<lane),
        0x3804|(remaining<<8),0xd1fb,0x4770].forEach((v,i)=>h(loop+2*i,v));
    const layout={romSha256:sha(rom),ranges:[{
        id:"data",start:positive,bytes:m,kind:"initialized-data",hexBytes:bytes.toString("hex")
    }]};
    return {rom,bytes,layout,registers:{source,destination,end,remaining,lane},
        positive,empty,terminal:B+main+28,taggedReturn:B+main+27};
}
function run(bin,args) {
    const r=spawnSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:8*1024*1024,timeout:120000});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r;
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const files=d=>fs.readdirSync(d).sort();
const javaFiles=d=>files(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const snapshot=d=>files(d).map(x=>[x,fs.readFileSync(path.join(d,x)).toString("hex")]);
function checkRuntime(s,f,gen,tmp) {
    const dir=fs.mkdtempSync(path.join(tmp,"jvm-")),probe=path.join(dir,"CalledCliProbe.java"),
        classes=path.join(dir,"classes"),{source,destination,end,remaining,lane}=f.registers;
    fs.mkdirSync(classes);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class CalledCliProbe {
  static void eq(int a,int b,String why){if(a!=b)throw new AssertionError(why+":"+Integer.toHexString(a)+" != "+Integer.toHexString(b));}
  public static void main(String[] args) {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("detached program flag");
    Game g=new Game(new byte[0]); int dst=${s.dst},empty=${f.empty},n=${f.bytes.length};
    int[] expected={${Array.from(f.bytes).join(",")}};
    for(int i=-1;i<=n;i++)g.wb(dst+i,0xa4);
    for(int i=-1;i<=5;i++)g.wb(empty+i,0x6b);
    int[] joins={0,0};
    g.blockObserver=key->{
      int a=${B+s.main+13},b=${B+s.main+27};
      if(key!=a&&key!=b)return;
      int i=key==a?0:1;
      boolean copy=i==${Number(!s.positiveFirst)};
      joins[i]++;
      eq(g.R[14],key,"original tagged LR at continuation "+i);
      eq(g.CPSR&0x20,0x20,"Thumb continuation "+i);
      eq(g.R[${source}],${f.positive}+(copy?n:0),"source at continuation "+i);
      eq(g.R[${destination}],copy?dst+n:empty,"destination at continuation "+i);
      eq(g.R[${end}],copy?dst+n:empty,"bound at continuation "+i);
      eq(g.R[${remaining}],0,"counter at continuation "+i);
      eq(g.R[${lane}],copy?${f.bytes.readInt32LE(f.bytes.length-4)}:3,"lane at continuation "+i);
    };
    int[] words={0};
    g.wordObserver=(read,address,value)->{
      int base=read?${f.positive}:dst;
      if(address<base-4||address>base+n)return;
      eq(read?0:1,words[0]&1,"one ordered read per write");
      int offset=(words[0]>>>1)*4;
      eq(address,base+offset,"word transfer address");
      eq(value,expected[offset]|expected[offset+1]<<8|expected[offset+2]<<16|expected[offset+3]<<24,
          "word transfer payload");
      words[0]++;
    };
    g.stepLogicFrame(700000);
    g.wordObserver=null;
    eq(words[0],n/2,"exact ordered read/write count");
    eq(joins[0],1,"first continuation visited once");
    eq(joins[1],1,"second continuation visited once");
    for(int i=0;i<n;i++)eq(g.rb(dst+i),expected[i],"initialized byte "+i);
    eq(g.rb(dst-1),0xa4,"before initialized interval");eq(g.rb(dst+n),0xa4,"after initialized interval");
    for(int i=-1;i<=5;i++)eq(g.rb(empty+i),0x6b,"empty transfer touched byte "+i);
    eq(g.R[6],0x5d,"positive caller returned");eq(g.R[7],0x34,"empty caller returned");
    eq(g.R[14],${f.taggedReturn},"exact final Thumb BL link");
    eq(g.R[15],${f.terminal},"closed terminal");
    eq(g.R[${source}],${f.positive+(s.positiveFirst?0:f.bytes.length)},"source writeback");
    eq(g.R[${destination}],${s.positiveFirst?f.empty:s.dst+f.bytes.length},"destination writeback");
    eq(g.R[${end}],${s.positiveFirst?f.empty:s.dst+f.bytes.length},"stable end");
    eq(g.R[${remaining}],0,"exact zero count");
    eq(g.R[${lane}],${s.positiveFirst?"3":f.bytes.readInt32LE(f.bytes.length-4)},"exact last lane or zero-copy alignment constant");
    eq(g.CPSR&0x20,0x20,"Thumb mode preserved");
  }
}`);
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaFiles(gen),
        ...javaFiles(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.CalledCliProbe"]);
}
const manifest=(f,layout=f.layout)=>JSON.stringify({
    registers:f.registers,dataLayout:JSON.stringify(layout)
})+"\n";
function compile(cart,gen,flags=[],cap=256){
    return run(process.execPath,["tools/recompiler.js",cart,String(cap),"--profile","tools/profile-empty.json",
        "--java-dir",gen,"--no-cartridge",...flags]);
}
function evidence(dir,text,pin=sha(text)){
    const file=path.join(dir,"evidence.json");
    fs.writeFileSync(file,text);
    return ["--closed-thumb-called-crt-copy",file,"--trusted-called-crt-sha256",pin];
}
function verify(s,tmp){
    const f=fixture(s),dir=fs.mkdtempSync(path.join(tmp,"layout-")),
        cart=path.join(dir,"cart.gba"),normal=path.join(dir,"stock"),positive=path.join(dir,"positive");
    fs.writeFileSync(cart,f.rom);
    compile(cart,normal); const stock=snapshot(normal),text=manifest(f);
    assert.match(compile(cart,positive,evidence(dir,text)).stderr,
        /\[closed-thumb-called-crt\] staged-called-crt-copy\b/);
    assert.notDeepEqual(snapshot(positive),stock,"positive evidence changed stock output");
    function refuse(n,contents,pin){
        const out=path.join(dir,"denied-"+n);
        assert.match(compile(cart,out,evidence(dir,contents,pin)).stderr,
            /\[closed-thumb-called-crt\] unchanged\b/);
        assert.deepEqual(snapshot(out),stock,"declined evidence preserved exact stock Java: "+n);
    }
    refuse("pin",text,"0".repeat(64));
    refuse("rom",manifest(f,{...f.layout,romSha256:"a".repeat(64)}));
    const range=f.layout.ranges[0],wrong=(range.hexBytes.slice(0,-2)+
        (range.hexBytes.endsWith("5a")?"a5":"5a"));
    refuse("data",manifest(f,{...f.layout,ranges:[{...range,hexBytes:wrong}]}));
    refuse("registers",JSON.stringify({registers:{...f.registers,lane:6},dataLayout:JSON.stringify(f.layout)}));
    const capped=path.join(dir,"capped-stock"),cappedDenied=path.join(dir,"capped-denied");
    compile(cart,capped,[],3);
    assert.match(compile(cart,cappedDenied,evidence(dir,text),3).stderr,
        /\[closed-thumb-called-crt\] unchanged: closed-emitted-program\b/);
    assert.deepEqual(snapshot(cappedDenied),snapshot(capped),"low budget preserved exact stock Java");
    // The pin and ranges can be authentic while the ROM has another ingress
    // or opaque exit. A retargeted terminal must be rejected as its own image.
    const open=Buffer.from(f.rom);
    open.writeUInt16LE(0x4770,f.terminal-B); // BX LR, not a terminal self-loop
    fs.writeFileSync(cart,open);
    const openBaseline=path.join(dir,"open-stock"),openDenied=path.join(dir,"open-denied");
    compile(cart,openBaseline);
    assert.match(compile(cart,openDenied,evidence(dir,manifest(f,{...f.layout,romSha256:sha(open)}))).stderr,
        /\[closed-thumb-called-crt\] unchanged\b/);
    assert.deepEqual(snapshot(openDenied),snapshot(openBaseline),"open exit preserved exact stock Java");
    fs.unlinkSync(cart);
    fs.unlinkSync(path.join(dir,"evidence.json"));
    checkRuntime(s,f,positive,tmp);
}
if(require.main===module){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"called-crt-cli-"));
    try {
        for(const s of layouts)verify(s,tmp);
        console.log("Called CRT production CLI: two detached JVM copies (3/35 words), both call orders, 12 exact stock refusals");
    } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}
module.exports={fixture,layouts,manifest,checkRuntime};
