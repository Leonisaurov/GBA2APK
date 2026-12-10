"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
  path=require("node:path"),{execFileSync}=require("node:child_process"),mod=require("../local-thumb-dispatch");
const ROM=0x08000000;
for(const [i,a,table] of [[0,0x450,0x1000],[1,0x552,0x1260]]){
    const r=Buffer.alloc(0x1800),b=a+32,fall=a+0x70,helper=a+0x220,pool=(a+0x290)&~3,
        slot=0x03004000+i*4,spSlot=60+4*i,receiver=56+4*i;
    const h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p);
    const seq=(p,...ops)=>ops.forEach((x,j)=>h(p+2*j,x));
    const lit=(p,reg,pos,value)=>{h(p,0x4800|reg<<8|((pos-((p+4)&~3))>>2));w(pos,value);};
    const cond=(p,c,target)=>h(p,0xd000|c<<8|(((target-p-4)>>1)&255));
    const br=(p,target)=>h(p,0xe000|(((target-p-4)>>1)&2047));
    const bl=(p,to)=>{const d=(to-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(a-10,0x9b00|spSlot/4,0x2b04);cond(a-6,8,fall);
    lit(a-4,2,pool,ROM+table);
    seq(a-2,0x009b,0x58d3,0x469f,0x4643,0x681a,0x23a6,0x011b,0x58d3,0x2b04);
    cond(b-16,1,fall);
    lit(b-14,3,pool+4,slot);seq(b-12,0x681b,0x3b01,0x2b04);cond(b-6,8,fall);
    lit(b-4,2,pool+8,ROM+table+20);seq(b-2,0x009b,0x58d3,0x469f);
    const targets=[fall-8,a+0x100,a+0x10a,a+0x114,a+0x11e];
    h(fall,0x46c0);h(helper,0xb510);
    targets.forEach((p,j)=>{
        lit(p,1,pool+12+4*j,ROM+table+0x100+j);
        h(p+2,0x9800|receiver/4);bl(p+4,helper);
        if(j)br(p+8,fall);
        w(table+j*4,ROM+p);w(table+20+j*4,ROM+p);
    });
    const plans=[mod.inspect(r,a),mod.inspect(r,b)];
    assert.deepEqual(plans.map(x=>x.targets),[targets,targets].map(t=>t.map(x=>ROM+x)));
    assert.equal(plans[0].selectorStack,spSlot);assert.equal(plans[1].selectorWord,slot);
    for(const p of plans)assert.ok(p.originalReadOnMiss&&p.movOffset===2&&p.fallback===ROM+fall);
    const mutations=[
        [a+2,0x4718,2], [b-6,0xd800,2],[b-10,0x3b02,2],
        [table+20,ROM+targets[1],4],[pool+4,0x040000d4,4],
        [table+12,ROM+targets[3]+1,4],[table+32,ROM+targets[3]+1,4],
        [targets[1]+2,0x9800|(receiver/4+1),2],
        [targets[2]+8,0xe000,2],[targets[3]+6,r.readUInt16LE(targets[3]+6)^1,2],
        [pool+16,ROM+targets[2],4],
    ];
    // Word alias is tested using the pool itself, not the unrelated
    // effective argument address, since arguments can be arbitrary data.
    mutations.pop();mutations.push([targets[2],0x4800,2]);
    for(const [at,x,bytes] of mutations){
        const changed=Buffer.from(r);changed["writeUInt"+(bytes*8)+"LE"](x,at);
        assert.equal(mod.inspect(changed,a)?.selectorStack,undefined);
        assert.equal(mod.inspect(changed,b)?.selectorWord,undefined);
    }
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"paired-draw-switch."));
    try{
        mod.emit(temp,plans);
        const src=fs.readFileSync(path.join(temp,"NativeLocalThumbDispatch.java"),"utf8").replace(/^package .*;\n/,"");
        const file=path.join(temp,"Probe.java");
        fs.writeFileSync(file,`
class Probe {
 public static void main(String[] args) { Test.run(); }
}
class Game {
 int[] R=new int[16]; int word,stack,miss;
 int rw(int address){if(address==${slot})return word;miss=address;return 0x87654321;}
 int copyStackWord(int off){if(off!=${spSlot})throw new AssertionError();return stack;}
}
class Test {
 static void check(boolean v){if(!v)throw new AssertionError();}
 static void run() {
   Game g=new Game();g.R[13]=0x03006000;
   int[] expect={${targets.map(x=>ROM+x)}};
   for(int i=0;i<5;i++) {
     g.R[2]=${ROM+table};g.R[3]=4*i;g.stack=i;NativeLocalThumbDispatch.B0.target0(g);check(g.R[3]==expect[i]);
     g.R[2]=${ROM+table+20};g.R[3]=4*i;g.word=i+1;NativeLocalThumbDispatch.B0.target1(g);check(g.R[3]==expect[i]);
   }
   g.R[2]=${ROM+table};g.R[3]=16;g.stack=5;NativeLocalThumbDispatch.B0.target0(g);check(g.miss==g.R[2]+16);
   g.R[3]=20;NativeLocalThumbDispatch.B0.target0(g);check(g.R[3]==0x87654321&&g.miss==g.R[2]+20);
   g.R[2]=${ROM+table+20};g.R[3]=12;g.word=3;NativeLocalThumbDispatch.B0.target1(g);check(g.miss==g.R[2]+12);
 }
}
${src}`);
        execFileSync(process.env.JAVA??"java",[file],{stdio:"inherit"});
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
console.log("PASS paired Thumb draw tables, exact even JVM values, guarded lanes 0–4 and fallback");
