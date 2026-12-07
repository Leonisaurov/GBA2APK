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
function multiple(layout){
    const d=path.join(temp,"multiple"+layout),classes=path.join(d,"classes");
    fs.mkdirSync(d);
    const rom=Buffer.alloc(0x1100,0xff),pc=B+(layout?0x366:0x140),a=B+(layout?0xd84:0x590);
    const words=layout?[0x9736adcf,0x5421faca,0xa437e15d,0x92362389,0x93847261,0xf1b3c551,0x3899c691,0xa2b64394]:
        [0x4589a271,0x7268f337,0xbe38a839,0xff89c837,0xab573918,0x354b8491,0x435dcdb9,0x994acdc7];
    const cells=words.map((value,i)=>({address:a+4*i,width:4,value}));
    cells.forEach(x=>rom.writeUInt32LE(x.value,x.address-B));
    const claim={id:"source",owner:"external authority",type:"immutable-copy-source",start:a,bytes:32,aliases:[1,2],cells};
    const opt=[0,0x2000000,0x4000000].map(m=>({id:claim.id,address:a+m}));
    const shapes=layout?[[0,0x96],[7,0xff],[2,4]]:[[3,0xa1],[4,0x5a],[6,0xff],[0,0x80]];
    const sites=shapes.map(([base,list],i)=>{
        const site=pc+16*i,key=site+1,opcode=0xc800|(base<<8)|list;
        put(rom,site,true,opcode);
        const original=stock(opcode,site,true),opts={key,original,claims:[claim],options:opt};
        const proof=lower(rom,opts),regs=Array.from({length:8},(_,r)=>r).filter(r=>list&(1<<r));
        assert.equal(proof.status,"guarded-typed-cart-load-multiple");
        assert.deepEqual([proof.base,proof.registers,proof.writeback,proof.accepted,proof.denied,proof.admission],
            [base,regs,!(list&(1<<base)),3,0,false]);
        assert(proof.code.includes(`default: { ${original} }`));
        const deny=(changes,reason)=>{
            const result=lower(rom,{...opts,...changes});
            assert.deepEqual([result.status,result.reason,result.code],["unchanged",reason,changes.original??original]);
        };
        deny({original:original+" R[7]=0;"},"stock-effect");
        deny({options:[{id:claim.id,address:a+1}]},"no-proved-cell");
        deny({options:[{id:claim.id,address:a+32}]},"no-proved-cell");
        deny({options:[{id:claim.id,address:0x0d000000}]},"no-proved-cell");
        deny({options:[opt[1]],claims:[{...claim,aliases:[2]}]},"no-proved-cell");
        deny({protectedSpans:[{start:a+4*(regs.length-1)+0x2000000,bytes:1}]},"no-proved-cell");
        if(regs.length>1){
            const left={...claim,bytes:4,cells:cells.slice(0,1)};
            const right={...claim,id:"adjacent",start:a+4,bytes:28,cells:cells.slice(1)};
            deny({claims:[left,right]},"no-proved-cell");
            const late={...claim,id:"conflict",owner:"different owner",start:a+4,bytes:4,cells:cells.slice(1,2)};
            deny({claims:[claim,late]},"no-proved-cell");
        }
        for(const invalid of [0xc800|(base<<8),0xc000|(base<<8)|list,0xbc01]){
            const alt=Buffer.from(rom);put(alt,site,true,invalid);
            assert.equal(lower(alt,{...opts,original:stock(invalid,site,true)}).reason,"encoding");
        }
        return {key,site,base,regs,proof,original};
    });
    if(!process.argv.includes("--jvm"))return;
    const hex=n=>"0x"+(n>>>0).toString(16);
    const blocks=sites.flatMap(x=>[false,true].map(staged=>({
        key:x.key+(staged?0:4),ninstr:1,lines:[staged?x.proof.code:x.original,
            stock(0x4770,x.site+2,true).replace(/goto gba_dispatch;/g,"return;")]
    })));
    emit(d,rom,sites[0].key,blocks,true,false);
    fs.writeFileSync(path.join(d,"MultipleCartConsumer.java"),`package com.gba2apk.game;
import java.util.Arrays;
final class MultipleCartConsumer {
  static final int[][] S={${sites.map(x=>"{"+[x.key,x.base,...x.regs].map(hex).join(",")+"}").join(",")}};
  static final int[] A={${opt.map(x=>hex(x.address)).join(",")}};
  static final int[] W={${words.map(hex).join(",")}};
  static void check(boolean w,String why){if(!w)throw new AssertionError(why);}
  static void setup(Game g,int[] s,int input,int key){
    for(int i=0;i<8;i++)g.R[i]=0x5d680000+i;
    g.R[s[1]]=input;g.R[15]=key&~1;g.R[14]=0x080000c1;g.CPSR=0xa000003f;
  }
  static void cart(int[] s,int a,int unaligned,boolean overlay,int failLane){
    Game g=new Game(new byte[0]); final int[] reads={0};
    final int base=a+unaligned,len=s.length-2,key=s[0];
    final int[] want=W.clone();
    if(overlay){ g.beginPrint(a+4*(len-1),0x080000c0,"AZ19");want[len-1]=0x39315a41; }
    setup(g,s,base,key);
    final int[] expected=g.R.clone();
    g.wordObserver=(isRead,at,value)->{
      check(isRead&&reads[0]<len&&at==a+4*reads[0]&&value==want[reads[0]],"bus addresses/order/data");
      for(int i=0;i<8;i++)check(g.R[i]==expected[i],"earlier writes and original base");
      if(reads[0]==failLane)throw new IllegalStateException("observer stop");
      expected[s[2+reads[0]]]=value;reads[0]++;
    };
    try{
      check(Program.run(g,key)!=0,"found");
      check(failLane<0&&reads[0]==len&&g.R[15]==0x080000c0&&g.CPSR==0xa000003f,"return");
      boolean loaded=false;
      for(int n=2;n<s.length;n++)loaded|=s[n]==s[1];
      if(!loaded)expected[s[1]]=base+4*len;
    }catch(IllegalStateException e){
      check(e.getMessage().equals("observer stop")&&reads[0]==failLane,"partial failure");
    }
    for(int i=0;i<8;i++)check(g.R[i]==expected[i],"final registers");
  }
  static void fallback(int[] s,int input,boolean fail){
    int[][] states=new int[2][];
    for(int j=0;j<2;j++){
      Game g=new Game(new byte[0]);int key=s[0]+j*4;
      if(!fail)for(int i=0;i<8;i++){
        g.ww(0x03000040+4*i,W[i]^0x45ff5345);
        g.wb(0x0e000040+4*i,41+i);
      }
      setup(g,s,input,key);
      try{check(Program.run(g,key)!=0&&!fail,"fallback result");}
      catch(IllegalStateException ex){
        check(fail&&ex.getMessage().contains("lectura de cartucho no traducida"),"detached failure");
      }
      states[j]=g.R.clone();
    }
    // Program sets PC to the used block before an unhandled read.
    if(fail){check(states[1][15]==states[0][15]+4,"stock trap site");states[1][15]-=4;}
    check(Arrays.equals(states[0],states[1]),"stock fallback parity");
  }
  public static void main(String[] argv){
    check(Program.NO_CARTRIDGE,"detached");
    for(int[] s:S){
      for(int a:A)for(int low=0;low<4;low++){
        cart(s,a,low,false,-1);cart(s,a,low,true,-1);
        cart(s,a,low,false,s.length-3);
      }
      fallback(s,0x03000043,false);
      fallback(s,0x0e000040,false);
      fallback(s,A[0]+32,true);
    }
  }
}
`);
    const src=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "--release","8","-d",classes,...src(d),...src(runtime)],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.MultipleCartConsumer"],{stdio:"inherit"});
}
try{
    for(const layout of [0,1]){
        const f=fixture(layout);
        if(process.argv.includes("--jvm"))detached(f,layout);
        multiple(layout);
    }
    console.log("PASS typed cart consumers: 12 exact ARM/Thumb single loads, 7 Thumb LDMIA shapes, two layouts, aliases/conflicts, stock fallback and no admission");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
