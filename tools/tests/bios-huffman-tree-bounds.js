"use strict";

// Deep finite trees have no 32-edge format limit. Assert both ROM-owned
// lowering and a real guest-written WRAM stream in detached ARM/Thumb Java.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const {inspect}=require("../bios-visual-lowering");
const root=path.resolve(__dirname,"../.."), oracle=process.argv[2]&&path.resolve(process.argv[2]),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-huffman-bounds-"));
const guard=0x195db7a3,mark=0x7c592ab1,sink=0x02000400,romBase=0x08000000;
const hex=n=>(n>>>0).toString(16).padStart(8,"0");
function run(cmd,argv){
    const args=cmd===java?["-XX:-UsePerfData","-XX:ActiveProcessorCount=1",...argv]:argv;
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:45000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function codec(depth,width,layout,late=false){
    // Long, uneven code tree, with alternating left/right paths and a second
    // layout that places an unused pair between internal nodes.
    const end=Math.ceil((6+depth*(layout?4:2))/4)*4,b=Buffer.alloc(end),
        value=d=>width===4?(d*3+2)&15:(d*73+5)&255;
    b.writeUInt32LE((8<<8)|0x20|width);b[4]=(end-6)/2;
    let node=5,prefix=[];
    const paths=[],nodes=[];
    for(let level=0;level<depth;level++){
        const side=(level+layout)&1,off=layout?1:0,first=(node&~1)+2+2*off;
        nodes.push(node);
        b[node]=off|(level===depth-1?0xc0:128>>>(side^1));
        b[first+(side^1)]=value(level);
        paths.push([...prefix,side^1]);prefix.push(side);
        node=first+side;
    }
    b[node]=value(depth);paths.push(prefix);
    const plan=Array.from({length:64/width},(_,i)=>[depth,1,depth-1,0,depth,2,3%depth,depth-1][i%8]);
    if(late)plan.splice(0,4,0,1,2,3); // some valid output precedes the invalid deep edge
    const bits=plan.flatMap(i=>paths[i]);
    const stream=Buffer.alloc(4*Math.ceil(bits.length/32));
    for(let k=0;k<bits.length;k+=32){
        let word=0;
        for(let j=0;j<32;j++)word=word*2+(bits[k+j]??0);
        stream.writeUInt32LE(word,k/8);
    }
    const out=Buffer.alloc(8);
    plan.forEach((p,i)=>{const at=(width*i)>>3;out[at]|=value(p)<<((width*i)&7);});
    return {input:Buffer.concat([b,stream]),out,nodes};
}
function fixture(thumb,layout,kind,asset){
    const rom=Buffer.alloc(0x40100),boot=layout?0x220:0xc0,entry=layout?0xa32:0xa00,
        post=0xb00,sourceOff=layout?0x1d28:0x1b20,
        src=kind==="static"?romBase+sourceOff:layout?0x03001800:0x02001400,
        dst=kind==="static"||layout===0?(layout?0x02001000:0x03002000):0x06001400;
    const w=(off,v)=>rom.writeUInt32LE(v>>>0,off),h=(off,v)=>rom.writeUInt16LE(v,off);
    let pc=boot,pool=0x780,at=0;
    const ins=v=>{w(pc,v);pc+=4;};
    const lit=(reg,v,inThumb=false)=>{
        const diff=pool-(inThumb?((pc+4)&~3):pc+8);
        assert.ok(diff>=0 && diff<=(inThumb?1020:4095));
        if(inThumb){h(pc,0x4800|(reg<<8)|(diff>>2));pc+=2;}
        else ins(0xe59f0000|(reg<<12)|diff);
        w(pool,v);pool+=4;
    };
    const str=(base,r,off)=>ins((off<0?0xe5000000:0xe5800000)|(base<<16)|(r<<12)|Math.abs(off));
    const ldr=(base,r,off)=>ins((off<0?0xe5100000:0xe5900000)|(base<<16)|(r<<12)|Math.abs(off));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    ins(0xe321f0df);lit(5,dst);lit(4,sink);lit(3,guard);
    for(let off=-4;off<=16;off+=4)str(5,3,off);
    if(kind==="dynamic"){
        lit(0,src);
        for(let off=0;off<asset.input.length;off+=4){lit(3,asset.input.readUInt32LE(off));str(0,3,off);}
    }else asset.input.copy(rom,sourceOff);
    if(thumb){
        lit(3,romBase+entry+1);ins(0xe12fff13);
        assert.ok(pc<0x780&&pool<entry);pc=entry;pool=0xa90;
        lit(0,src,true);lit(1,dst,true);at=pc;h(pc,0xdf13);pc+=2;
        lit(3,romBase+post,true);h(pc,0x4718);
    }else{
        lit(0,src);lit(1,dst);at=pc;ins(0xef130000);ins(0xea000000|((post-pc-8)>>2));
        assert.ok(pc<0x780&&pool<entry);
    }
    pc=post;pool=0xc00;
    for(const [from,to] of [[-4,0],[8,4],[16,8],[0,0x3c],[4,0x40],[12,0x44]]){
        ldr(5,3,from);str(4,3,to);
    }
    str(4,0,12);str(4,1,16);lit(3,mark);str(4,3,20);ins(0xe3a03000);ins(0xef030000);ins(0xeafffffe);
    return {rom,at,src,dst};
}
const probe=`
package com.gba2apk.game;
final class HuffBounds {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("guest retains cartridge");
        Game g=new Game(new byte[0]);
        try{g.stepLogicFrame(10000);}
        catch(IllegalStateException e){
            int from=Integer.parseUnsignedInt(args[0],16),to=Integer.parseUnsignedInt(args[1],16);
            if(g.R[0]!=from||g.R[1]!=to)throw new AssertionError("refusal changed pointers");
            for(int i=-4;i<=16;i+=4)if(g.rw(to+i)!=0x195db7a3)throw new AssertionError("refusal changed output");
            if(g.rw(0x02000414)!=0)throw new AssertionError("continued after refusal");
            System.out.print(e.getMessage());return;
        }
        for(int i:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x ",g.rw(0x02000400+i));
    }
}`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
try{
    const p=path.join(tmp,"HuffBounds.java");fs.writeFileSync(p,probe);
    let positive=0,refused=0,ref=0;
    for(const layout of [0,1])for(const thumb of [false,true])for(const kind of ["static","dynamic"]){
        for(const mode of ["deep","shallow","bad-edge","late-bad-edge"]){
            const deep=mode==="deep"||mode==="late-bad-edge",depth=deep?(layout?65:34):4,width=deep?8:4;
            const asset=codec(depth,width,layout,mode==="late-bad-edge");
            if(mode==="bad-edge")asset.input[5]=0x7f; // first chosen child outside declared tree
            if(mode==="late-bad-edge")asset.input[asset.nodes[depth-2]]=0x7f;
            const f=fixture(thumb,layout,kind,asset),bad=mode.endsWith("bad-edge"),
                label=`${mode} ${kind} ${thumb?"Thumb":"ARM"} layout=${layout}`;
            const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"guest.gba"),
                gen=path.join(d,"generated"),classes=path.join(d,"classes");
            fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
            const expected=[guard,guard,guard,f.src+asset.input.length,f.dst+8,mark,
                asset.out.readUInt32LE(0),asset.out.readUInt32LE(4),guard,0].map(hex).join(" ");
            if(oracle&&!bad){
                assert.equal(run("python3",["java/tests/holdout/snapshot_mgba.py",oracle,cart]),expected,"mGBA "+label);
                ref++;
            }
            if(kind==="static"){
                const plan=inspect(f.rom,f.at,thumb);
                assert.equal(!!plan,!bad,"static proof: "+label);
                if(bad){refused++;continue;}
            }
            const args=["tools/recompiler.js",cart,"180","--profile","tools/profile-empty.json","--java-dir",gen,"--no-cartridge"];
            if(kind==="static")args.push("--bios-visual");
            run(process.execPath,args);fs.unlinkSync(cart);
            run(java,["-Xmx320m","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
                "-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),p]);
            const actual=run(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.HuffBounds",hex(f.src),hex(f.dst)]);
            if(bad){
                assert.match(actual,/nodo Huffman BIOS fuera de árbol/,label);
                refused++;
            }else{
                assert.equal(actual,expected,"JVM "+label);
                positive++;
            }
        }
    }
    console.log(`Huffman: ${positive} detached positives, ${refused} bounded proof refusals, ${ref} exact mGBA references.`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
