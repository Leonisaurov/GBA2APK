"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{inspect,emit}=require("../local-thumb-dispatch");
const dir=process.argv[2],ROM=0x08000000,plans=[];
for(const [p,rd,ix,state,field,side,spReg] of [[0x182,2,1,4,9,0,5],[0x2e4,0,5,1,13,6,7]]){
    const rom=Buffer.alloc(0x800),h=(i,v)=>rom.writeUInt16LE(v,i),w=(i,v)=>rom.writeUInt32LE(v>>>0,i);
    const table=(p+11)&~3,end=table+16,words=[end+8,end,end+16,end+24],
        store=(f)=>0x7000|(f<<6)|(state<<3)|ix;
    for(let q=p+8;q<table;q+=2)h(q,0x46c0);
    h(p-8,0x7800|(field<<6)|(state<<3)|ix);h(p-6,0x2001|(side<<8));
    h(p-4,0x0080|(ix<<3)|ix);h(p-2,0xa000|(rd<<8)|((table-((p+2)&~3))/4));
    h(p,0x5800|(ix<<6)|(rd<<3)|rd);h(p+2,(side<<3)|ix);
    h(p+4,0x9825|(spReg<<8));h(p+6,0x4687|(rd<<3));
    for(const [i,at] of words.entries()){
        w(table+4*i,ROM+at+1);
        h(at,0x2000|(ix<<8)|i);h(at+2,store(field-1));h(at+4,store(field));
    }
    const plan=inspect(rom,p);
    assert.deepEqual(plan.targets,words.map(v=>ROM+v));
    assert.deepEqual(plan.values,words.map(v=>ROM+1+v));
    assert.equal(plan.indexReg,ix);assert.equal(plan.rd,rd);assert.equal(plan.movOffset,6);plans.push(plan);
    for(const [play,at,value] of [
        [h,p+6,0x4700|(rd<<3)],[h,p+4,0x9825|(state<<8)],[h,p-8,0x6800|ix],
        [w,table+4,ROM+table+5],[w,table+4,ROM+end],[h,words[1],0x2004|(ix<<8)],
        [w,table+4,ROM+end+5],[h,p-4,0x0040|(ix<<3)|ix],
    ]){
        const backup=Buffer.from(rom);play(at,value);assert.equal(inspect(rom,p),null);backup.copy(rom);
    }
}
emit(dir,plans);
const out=["package com.gba2apk.game;","final class Game {final int[] R=new int[16]; void unsupported(String s){throw new IllegalStateException(s);} }",
    "public final class InlinePublishedThumbProbe {public static void main(String[] a){"];
for(const [i,p] of plans.entries()){
    out.push("{Game g=new Game();","for(int j=0;j<"+p.values.length+";j++){g.R["+p.rd+"]="+p.table+
        ";g.R["+p.indexReg+"]=4*j;NativeLocalThumbDispatch.B0.target"+i+"(g);", "switch(j){");
    for(const [n,v] of p.values.entries())out.push("case "+n+":if(g.R["+p.rd+"]!="+v+")throw new AssertionError();break;");
    out.push("}if(g.R["+p.indexReg+"]!=4*j)throw new AssertionError();}",
        "for(int[] c:new int[][]{{-4,0},{1,0},{"+(4*p.values.length)+",0},{0,4}}){",
        "g.R["+p.rd+"]="+p.table+"+c[1];g.R["+p.indexReg+"]=c[0];try{NativeLocalThumbDispatch.B0.target"+i+"(g);",
        "throw new AssertionError(\"Invalid index/base accepted\");}catch(IllegalStateException e){",
        "if(g.R["+p.rd+"]!="+p.table+"+c[1])throw new AssertionError(\"Invalid index clobbered destination\");}}}");
}
out.push('System.out.println("PASS 8 raw Thumb pointers and 8 guarded invalid runtime probes");}}');
fs.writeFileSync(dir+"/InlinePublishedThumbProbe.java",out.join("\n")+"\n");
console.log("PASS 2 relocated/register-varied inline switches and 16 rejected static mutations");
