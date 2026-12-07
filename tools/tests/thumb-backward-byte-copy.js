"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {inspect}=require("../thumb-backward-byte-copy");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-backwards-copy-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function fixture(chunks,second){
    const rom=Buffer.alloc(0x720),copy=second?0x236:0x184,pool=0x300,src=second?0x505:0x490,
        dst=second?0x02001203:0x03001500;
    const [s,d,r]=second?[7,3,5]:[1,0,2];
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f6000);w(0xc4,0xe12fff16);w(0xc8,B+0x101);
    const branch=copy-0x104;
    h(0x100,0xf000+((branch>>12)&2047));h(0x102,0xf800+((branch>>1)&2047));h(0x104,0xe7fe);
    for(const [i,reg,val] of (second?[[0,d,dst],[1,s,B+src]]:[[0,s,B+src],[1,d,dst]])){
        const p=copy+2*i,slot=pool+4*i;
        h(p,0x4800|(reg<<8)|((slot-((p+4)&~3))>>2));w(slot,val);
    }
    const data=Array.from({length:4*chunks},(_,i)=>(i*43+(second?51:146))&255);
    rom.set(data,src);
    let p=copy+4;
    for(let c=0;c<chunks;c++)for(let l=3;l>=0;l--){
        const off=4*c+l;
        h(p,0x7800|(off<<6)|(s<<3)|r);h(p+2,0x7000|(off<<6)|(d<<3)|r);p+=4;
    }
    h(p,0x4770);
    const entry=B+copy+1,owner={start:B+src,bytes:data.length,type:"immutable-copy-source",owner:"independent-fixture-data"};
    return {rom,copy,p,entry,data,src,dst,s,d,r,owner};
}
function live(f,plan){
    const d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"f.gba"),classes=path.join(d,"classes");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"64","--java-dir",d,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--cart-fetch-timing"],{stdio:"pipe"});
    fs.unlinkSync(cart);
    const counts=new Map(),kept=new Set();
    for(const file of sources(d)){
        if(!/JavaBlock\d+\.java$/.test(file))continue;
        let pc=-1;
        const lines=fs.readFileSync(file,"utf8").split("\n").map(s=>{
            const m=/^\s*g\.fetchTick\(0x([\da-f]+),2\);$/.exec(s);
            if(m){pc=parseInt(m[1],16);return s;}
            const row=plan.rows.find(x=>x.key===pc+1);
            if(!row)return s;
            const out=row.lower(s,pc+1);
            if(out!==s)counts.set(row.key,(counts.get(row.key)??0)+1);
            else if(s.includes("g.rb")&&s.includes("else")&&s.includes("0x"+(B+f.src).toString(16)))kept.add(row.key);
            return out;
        });
        fs.writeFileSync(file,lines.join("\n"));
    }
    assert.equal(counts.size+kept.size,f.data.length);
    assert(counts.size>=3);
    assert([...counts.values()].every(x=>x===1));
    const witness=plan.rows.find(row=>row.offset===2);
    const original=`R[${f.r}]=(int)g.rb((R[${f.s}]+2));`;
    const alternate=witness.lower(original,witness.key);
    assert.notEqual(alternate,original);
    assert.equal(witness.lower(original,witness.key+2),original);
    fs.writeFileSync(path.join(d,"Check.java"),`
package com.gba2apk.game;
final class Check {
  static void oneLoad(Game g){
    int[] R=g.R;
    ${alternate}
  }
  public static void main(String[] t){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge present");
    Game g=new Game(new byte[0]);int dst=${f.dst};int[] wanted={${f.data.join(",")}};
    for(int i=-1;i<=wanted.length;i++)g.wb(dst+i,0x69);
    g.stepFrame(700000);
    if(g.rb(dst-1)!=0x69 || g.rb(dst+wanted.length)!=0x69)throw new AssertionError("guards");
    for(int i=0;i<wanted.length;i++)if(g.rb(dst+i)!=wanted[i])throw new AssertionError("lane "+i);
    if(g.R[${f.s}]!=${B+f.src}||g.R[${f.d}]!=dst||g.R[${f.r}]!=wanted[wanted.length-4]||
       g.R[15]!=${B+0x104}||g.R[14]!=${B+0x105})throw new AssertionError("register/return effects");
    g.R[${f.s}]=dst;g.wb(dst+2,0x5b);oneLoad(g);
    if(g.R[${f.r}]!=0x5b)throw new AssertionError("alternate RAM did not use original read");
    g.R[${f.s}]=${B+0x650};g.R[${f.r}]=0x67;
    try {oneLoad(g);throw new AssertionError("unowned ROM byte returned");}
    catch(IllegalStateException e) {
      if(!e.getMessage().contains("lectura de cartucho no traducida")||g.R[${f.r}]!=0x67)throw e;
    }
  }
}
`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
      "-source","8","-target","8","-d",classes,...sources(d),...sources(path.join(root,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"pipe"});
}
try{
    for(const second of [false,true])for(const n of [1,2,4]){
        const f=fixture(n,second),opt={claims:[f.owner],protectedRanges:[]};
        const plan=inspect(f.rom,f.entry,opt);
        assert.equal(plan.status,"guarded-backward-byte-copy");
        assert.equal(plan.admission,false);
        assert.equal(plan.bytes,4*n);
        assert.deepEqual(plan.rows.map(r=>r.offset),Array.from({length:4*n},(_,i)=>(i&~3)+3-(i&3)));
        assert.equal(inspect(f.rom,f.entry,{...opt,claims:[]}).reason,"exact-source-owner");
        assert.equal(inspect(f.rom,f.entry,{...opt,claims:[{...f.owner,bytes:f.owner.bytes+1}]}).reason,"exact-source-owner");
        assert.equal(inspect(f.rom,f.entry,{...opt,claims:[f.owner,{...f.owner,owner:"different"}]}).reason,"exact-source-owner");
        assert.equal(inspect(f.rom,f.entry,{...opt,protectedRanges:[{start:f.owner.start+1,bytes:1}]}).reason,"protected-overlap");
        const wrong=Buffer.from(f.rom);
        wrong.writeUInt16LE(wrong.readUInt16LE(f.copy+4)^0x40,f.copy+4);
        assert.equal(inspect(wrong,f.entry,opt).reason,"lane-order-or-width");
        wrong.writeUInt16LE(f.rom.readUInt16LE(f.copy+4),f.copy+4);
        wrong.writeUInt16LE(0x4730,f.p);
        assert.notEqual(inspect(wrong,f.entry,opt).status,plan.status);
        if(process.argv.includes("--jvm"))live(f,plan);
    }
    console.log("PASS six backward byte copy layouts and 36 independent ownership/shape refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
