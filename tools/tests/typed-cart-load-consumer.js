"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {translateARM,translateThumb}=require("../arm");
const {lower}=require("../typed-cart-load-consumer"),emit=require("../java_backend");
const B=0x08000000;
const op=(reg,rd,offset,thumb,width)=>{
    if(thumb)return ({1:0x7800,2:0x8800,4:0x6800}[width])|((offset/width)<<6)|(reg<<3)|rd;
    const positive=offset>=0?0x00800000:0,n=Math.abs(offset);
    return ((width===2?0xe15000b0:width===1?0xe5500000:0xe5100000)|positive|(reg<<16)|(rd<<12)|
        (width===2?((n&0xf0)<<4)|(n&15):n))>>>0;
};
const stock=(opcode,pc,thumb)=>thumb?translateThumb(opcode,pc,null):translateARM(opcode,pc);
const put=(rom,phys,t,opcode)=>t?rom.writeUInt16LE(opcode,phys-B):rom.writeUInt32LE(opcode,phys-B);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-load-consumer-"));
const runtime=path.resolve(__dirname,"../../java/src/com/gba2apk/game");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
function fixture(layout){
    const rom=Buffer.alloc(0xc00,0xff),address=B+(layout?0x980:0x754),word=layout?0x92e17346:0xf3916627;
    rom.writeUInt32LE(word,address-B);rom[0xb2]=0x96;
    const owner={id:"cell",owner:"typed provider",type:"immutable-descriptor",start:address,bytes:4,aliases:[1,2],
        cells:[{address,width:4,value:word}]};
    const options=[0,0x2000000,0x4000000].map(offset=>({id:"cell",address:address+offset}));
    const fixtures=[];
    for(const thumb of [false,true])for(const width of [1,2,4]){
        const pc=B+(layout?0x384:0x180)+(thumb?0x100:0)+0x10*width+(thumb&&layout?2:0);
        const base=layout?2:5,dst=width===4?base:layout?6:1;
        const bias=thumb?width*3:layout?-40:20;
        const opcode=op(base,dst,bias,thumb,width);
        put(rom,pc,thumb,opcode);
        const key=pc+Number(thumb),original=stock(opcode,pc,thumb),parameters={key,original,claims:[owner],options};
        const proof=lower(rom,parameters);
        assert.equal(proof.status,"guarded-typed-cart-load");assert.deepEqual(
            [proof.width,proof.dst,proof.base,proof.delta,proof.accepted,proof.admission],
            [width,dst,base,bias,3,false]);
        assert(proof.code.includes(`default: { ${original} }`));
        assert(proof.code.includes("readProvedCartMirror"));
        assert.equal(lower(rom,{...parameters,original:original+" R[1]=0;"}).reason,"stock-effect");
        for(const [changes,reason] of [
            [{options:[{id:"missing",address}]},"no-proved-cell"],
            [{options:[{id:"cell",address:0x0d000000}]},"no-proved-cell"],
            [{options:[{id:"cell",address:address+4}]},"no-proved-cell"],
            [{options:[{id:"cell",address:address+0x2000000}],claims:[{...owner,aliases:[]}]},"no-proved-cell"],
            [{protectedSpans:[{start:address+0x2000000,bytes:1}]},"no-proved-cell"],
            [{claims:[owner,{...owner,id:"other",owner:"conflict"}]},"no-proved-cell"],
            [{claims:[{...owner,cells:[]}]},"ledger"],
            [{options:Array(33).fill(options[0])},"input"],
            ...width===1?[]:[[{options:[{id:"cell",address:address+1}]},"no-proved-cell"]]
        ]){
            const deny=lower(rom,{...parameters,...changes});
            assert.equal(deny.code,original);assert.equal(deny.reason,reason);
        }
        const covered=pc&~3;
        const codeOwner={...owner,start:covered,cells:[{address:covered,width:4,value:rom.readUInt32LE(covered-B)}]};
        const selfClaim=lower(rom,{...parameters,claims:[codeOwner],options:[{id:"cell",address:width===4?covered:pc}]});
        assert.equal(selfClaim.code,original);assert.equal(selfClaim.reason,"no-proved-cell");
        if(thumb){
            for(const bad of [0x4800,0x5800,0x5600,0x5e00,0x6000]){
                const altered=Buffer.from(rom);put(altered,pc,true,bad);
                assert.equal(lower(altered,{...parameters,original:stock(bad,pc,true)}).reason,"encoding");
            }
        }else{
            for(const [bad,reason] of [[0x15952004,"encoding"],[0xe5b52004,"encoding"],[0xe4952004,"encoding"],
                [0xe7952004,"encoding"],[0xe1d520d4,"encoding"],[0xe59f2004,"register"],[0xe595f004,"register"],
                [0xe595d004,"register"],[0xe59d2004,"register"]]){
                const altered=Buffer.from(rom);put(altered,pc,false,bad);
                assert.equal(lower(altered,{...parameters,original:stock(bad,pc,false)}).reason,reason);
            }
        }
        fixtures.push({key,pc,thumb,width,base,dst,bias,proof});
    }
    return {rom,fixtures,address,word,options};
}
function detached(f,layout){
    const d=path.join(temp,"test"+layout),classes=path.join(d,"classes");
    fs.mkdirSync(d);
    const blocks=f.fixtures.map(x=>({key:x.key,ninstr:1,lines:[
        ...x.thumb?[]:[`R[15] = 0x${(x.pc+8).toString(16)};`],x.proof.code,
        stock(x.thumb?0x4770:0xe12fff1e,x.pc+(x.thumb?2:4),x.thumb).replace(/goto gba_dispatch;/g,"return;")
    ]}));
    emit(d,f.rom,f.fixtures[0].key,blocks,true,false);
    const hex=n=>"0x"+(n>>>0).toString(16);
    const row=x=>[x.key,x.thumb?1:0,x.width,x.base,x.dst,x.bias].map(hex).join(",");
    const driver=path.join(d,"TypedCartConsumer.java");
    fs.writeFileSync(driver,`package com.gba2apk.game;
final class TypedCartConsumer {
  static final int[][] S={${f.fixtures.map(x=>"{"+row(x)+"}").join(",")}};
  static final int[] A={${f.options.map(a=>hex(a.address)).join(",")}};
  static void check(boolean w,String why){if(!w)throw new AssertionError(why);}
  static void exec(Game g,int[] s,int effective,int want,boolean pass){
    final int flags=0xa000001f|s[1]*32,ret=0x080000c0|s[1];
    g.R[15]=s[0]&~1;g.CPSR=flags;g.R[14]=ret;
    g.R[s[4]]=0x45567788;g.R[s[3]]=effective-s[5];
    try{
      check(Program.run(g,s[0])!=0,"stock consumer");
      check(pass&&g.R[s[4]]==want&&g.R[15]==(ret&~1)&&g.CPSR==flags,"load or native PC/flags");
      if(s[3]!=s[4])check(g.R[s[3]]==effective-s[5],"base writeback");
    }catch(IllegalStateException e){
      check(!pass&&e.getMessage().contains("lectura de cartucho no traducida"),"stock fallback");
      check(g.R[s[4]]==(s[3]==s[4]?effective-s[5]:0x45567788),"failed load wrote destination");
    }
  }
  public static void main(String[] args){
    check(Program.NO_CARTRIDGE,"detached");
    for(int[] s:S){
      int mask=s[2]==1?255:s[2]==2?65535:-1;
      for(int address:A){
        Game g=new Game(new byte[0]);
        final int[] observed={0};
        g.wordObserver=(read,at,v)->{if(read){check(s[2]==4&&at==address,"raw bus address");observed[0]++;}};
        exec(g,s,address,${hex(f.word)}&mask,true);
        g.beginPrint(address,0x080000c0,"AZ19");
        exec(g,s,address,0x39315a41&mask,true);
        check(observed[0]==(s[2]==4?2:0),"word observation");
      }
      Game ram=new Game(new byte[0]);
      ram.ww(0x03000040,0x712345ff);
      exec(ram,s,0x03000040,0x712345ff&mask,true);
      exec(ram,s,A[0]+4,0,false);
    }
  }
}
`);
    const src=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "--release","8","-d",classes,...src(d),...src(runtime)],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.TypedCartConsumer"],{stdio:"inherit"});
}
try{
    for(const layout of [0,1]){
        const f=fixture(layout);
        if(process.argv.includes("--jvm"))detached(f,layout);
    }
    console.log("PASS typed cart consumers: 12 exact ARM/Thumb loads, two layouts, aliases/conflicts, stock fallback and no admission");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
