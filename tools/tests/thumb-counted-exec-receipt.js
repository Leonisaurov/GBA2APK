"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {inspect,verifyImage}=require("../thumb-counted-exec-receipt");
const {sourcePlan}=require("../thumb-counted-copy-source");
const project=path.resolve(__dirname,"../.."), B=0x08000000;
function fixture(second,width){
    const rom=Buffer.alloc(0x620), p=second?0x232:0x1a8, pool=second?0x2b0:0x208;
    const src=second?0x524:0x484, dst=second?0x020021c0:0x030019a0;
    const [s,d,n,t]=second?[7,4,6,2]:[0,1,2,3];
    const h=(at,v)=>rom.writeUInt16LE(v,at), w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    const lit=(at,slot,r)=>0x4800+(r<<8)+((slot-((at+4)&~3))>>2);
    h(p,lit(p,pool,second?d:s));h(p+2,lit(p+2,pool+4,second?s:d));
    w(pool,second?dst:B+src);w(pool+4,second?B+src:dst);
    const load={1:0x7800,2:0x8800,4:0x6800}[width];
    [0x2000+(n<<8)+8/width,load+(s<<3)+t,load-0x800+(d<<3)+t,
      0x3000+((second?d:s)<<8)+width,0x3000+((second?s:d)<<8)+width,
      0x3801+(n<<8),0xd1f9,0x4770].forEach((v,i)=>h(p+4+2*i,v));
    [second?0x2035:0x201a,0x3009,0x4048,0x4770].forEach((v,i)=>h(src+2*i,v));
    w(0,0xea00002e);rom[0xb2]=0x96;
    [0xe59f7008,0xe1a0e00f,0xe12fff17,0xeafffffe,B+p+1].forEach((v,i)=>w(0xc0+4*i,v));
    return {rom,p,pool,src,dst,s,d,n,t,width};
}
function proof(f,rom=f.rom,romClaims=[{start:B+f.src,bytes:8,kind:"copy-code-owner"}],ramClaims=[]){
    return inspect(rom,B+f.p+1,{romClaims,ramClaims});
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-exec-receipt-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const files=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function live(f,receipt){
    const dir=fs.mkdtempSync(path.join(tmp,"fixture-")), cart=path.join(dir,"fixture.gba"), classes=path.join(dir,"classes");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),cart,"128","--java-dir",dir,
        "--profile",path.join(project,"tools/profile-empty.json"),"--no-cartridge"],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    const width=f.width, r=f.s, t=f.t, site=B+f.p+7;
    const plan=sourcePlan(f.rom,B+f.p+1,{claims:[{owner:"synthetic-payload",type:"immutable-copy-source",
        start:B+f.src,bytes:8}],protectedRanges:[]});
    const original={1:`R[${t}] = (int)g.rb((R[${r}] + 0));`,2:`R[${t}] = g.ldrh((R[${r}] + 0));`,
        4:`R[${t}] = g.rw(R[${r}] + 0);`}[width];
    const generated=plan.lower(original,site);
    assert.notEqual(original,generated);
    let edits=0;
    for(const filename of files(dir).filter(x=>/JavaBlock\d+\.java$/.test(x))){
        // Synthetic-only materialization; ordinary Factory stays untouched.
        const text=fs.readFileSync(filename,"utf8"), parts=text.split(original);
        if(parts.length>1){edits+=parts.length-1;fs.writeFileSync(filename,parts.join(generated));}
    }
    assert.equal(edits,2);
    const expected=[...f.rom.subarray(f.src,f.src+8)], mir=f.dst+(f.dst>>>24===2?0x80000:0x10000);
    fs.writeFileSync(path.join(dir,"Check.java"),`
package com.gba2apk.game;
import java.security.MessageDigest;
final class Check {
    static final int DEST=${f.dst}, MIRROR=${mir};
    static final String DIGEST="${receipt.sha256}";
    static boolean same(Game g) throws Exception {
        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        int originalSp=g.R[13];
        g.R[13]=DEST; // Host-only adapter for the runtime's existing guarded quiet read.
        try{
            for(int i=0;i<8;i+=4){
                if(!g.copyStackWordAvailable(i))return false;
                int word=g.copyStackWord(i);
                for(int j=0;j<4;j++)sha.update((byte)(word>>>(8*j)));
            }
        }finally{g.R[13]=originalSp;}
        StringBuilder hex=new StringBuilder();
        for(byte b:sha.digest())hex.append(String.format("%02x",b&255));
        return DIGEST.equals(hex.toString());
    }
    static void ok(boolean cond,String msg){if(!cond)throw new AssertionError(msg);}
    public static void main(String[] args) throws Exception {
        Game g=new Game(new byte[0]);int[] exp={${expected.join(",")}};
        ok(Program.NO_CARTRIDGE,"not detached");
        for(int i=-1;i<=8;i++)g.wb(DEST+i,0x6d);
        for(int i=0;i<4;i++)g.wb(DEST+i,exp[i]);
        ok(!same(g),"partial image accepted");
        g.stepFrame(700000); // original generated loop and native BX LR
        ok(same(g),"complete image not admitted as a candidate");
        ok(g.R[15]==${B+0xcc}&&g.R[${f.d}]==DEST+8&&g.R[${f.s}]==${B+f.src+8}&&g.R[${f.n}]==0,"copy/return");
        ok(Program.run(g,DEST+1)==0,"diagnostic silently registered code");
        ok(g.rb(DEST-1)==0x6d&&g.rb(DEST+8)==0x6d,"canaries");
        g.wb(MIRROR+8,0xab);ok(same(g),"neighbor write revoked copy");
        for(int i=0;i<8;i++){
            g.wb(MIRROR+i,exp[i]^1);ok(!same(g),"mirrored byte mutation missed");
            g.wb(MIRROR+i,exp[i]);ok(same(g),"matching restored byte not recognized");
        }
        g.installTypedRamBank(DEST,8,new int[]{0,8},new int[0],new int[0]);
        ok(!same(g),"hidden opcode lanes confused with materialized RAM");
    }
}`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(project,"java/src/com/gba2apk/game"))],
        {stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"pipe"});
}
try{
    for(const second of [false,true])for(const width of [1,2,4]){
        const f=fixture(second,width), claim={start:B+f.src,bytes:8,kind:"copy-code-owner"};
        const r=proof(f);
        assert.equal(r.status,"guarded-leaf-candidate");assert.equal(r.admission,false);
        assert.equal(r.copiedThumbKey,f.dst+1);assert.equal(r.returnKind,"original-bx-lr");
        const byte=f.rom.subarray(f.src,f.src+8), readWord=a=>byte.readUInt32LE(a-f.dst);
        assert.ok(verifyImage(r,readWord));
        assert.ok(!verifyImage({...r,start:r.start+(second?0x40000:0x8000)},()=>0));
        assert.ok(!verifyImage(r,a=>a===f.dst?readWord(a):-1));
        assert.ok(!verifyImage(r,a=>a===f.dst?readWord(a):readWord(a)^1));
        assert.equal(proof(f,f.rom,[]).reason,"missing-copy-code-owner");
        assert.equal(proof(f,f.rom,[claim,claim]).reason,"rom-conflict");
        assert.equal(proof(f,f.rom,[claim,{start:claim.start+7,bytes:2,kind:"literal"}]).reason,"rom-conflict");
        assert.equal(proof(f,f.rom,[claim,{start:claim.start+7,bytes:2,kind:"decoded"}]).reason,"rom-conflict");
        const period=second?0x40000:0x8000;
        assert.equal(proof(f,f.rom,[claim],[{start:f.dst+2*period+7,bytes:1}]).reason,"physical-ram-conflict");
        assert.equal(proof(f,f.rom,[claim],[{start:f.dst+2*period+8,bytes:1}]).status,"guarded-leaf-candidate");
        for(const [index,op] of [[0,0x4800],[2,0x4770],[4,0xe000],[6,0x4700],[6,0x2001]]){
            const corrupt=Buffer.from(f.rom);corrupt.writeUInt16LE(op,f.src+index);
            assert.equal(proof(f,corrupt).reason,"not-register-leaf");
        }
        if(process.argv.includes("--jvm"))live(f,r);
    }
    console.log("PASS six Thumb counted-copy image receipts; owner, instruction shape, mirror and return controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
