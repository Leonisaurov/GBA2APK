#!/usr/bin/env node
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const emit=require("../java_backend");
const {compareAdditiveJavaRetention:compare}=require("../check-additive-java-retention");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"java-retention-"));
const rom=Buffer.alloc(512), entry=0x080000c0;
const keys=Array.from({length:127},(_,i)=>entry+4*i).concat(0x80000000);
const newKey=entry+2;
const helper="public final class NativeFixture { static int get(Game g,int site){ return site; } }\n";
const lines=key=>key===entry?[
    '  if (g.R[1] == 1) {',
    '  {int t=NativeFixture.get(g,0x42);if(t>=0)R[0]=t;else{R[0]=0;}}',
    '}',
    '  // braces should not change nesting: } {',
    '  if (R[0] == 0) g.unsupported("literal } and \\"quoted\\"");'
]:key===keys[1]?[]:[`  R[1] = ${key|0};`];
const backend=path.resolve(__dirname,"../check-additive-java-retention.js");
function image(name,inventory,options={}) {
    const dir=path.join(temp,name);
    emit(dir, options.rom??rom, entry,inventory.map(key=>({key,lines:lines(key),ninstr:1})),
        options.detached??true,false,options.flash??false);
    fs.writeFileSync(path.join(dir,"NativeFixture.java"),helper);
    fs.writeFileSync(path.join(dir,"generated-table.bin"),Buffer.from([0,1,2,255]));
    return dir;
}
function alter(dir,name,from,to) {
    const file=path.join(dir,name),text=fs.readFileSync(file,"utf8");
    assert(text.includes(from),`fixture mutation anchor missing in ${name}: ${from}`);
    fs.writeFileSync(file,text.replace(from,to));
}
try {
    const halt=image("base",keys), all=[...keys,newKey];
    const proposed=image("new",all);
    const cli=(...args)=>spawnSync(process.execPath,[backend,...args],{encoding:"utf8"});
    const result=compare(halt,proposed);
    assert.equal(result.baselineCount,128); assert.equal(result.candidateCount,129);
    assert.deepEqual(result.added,["0x080000c2"]);
    assert(result.retained && result.additive);
    assert.equal(cli(halt,proposed).status,0);
    assert.equal(cli(halt,halt).status,1);
    assert.equal(cli(halt).status,2);
    const removed=compare(halt,image("remove",all.slice(1)));
    assert.deepEqual(removed.removed,["0x080000c0"]); assert.equal(removed.additive,false);

    const regressions=[
        ["cycles", "JavaBlock0.java","case 0x80000c0: f0(g); return 1;","case 0x80000c0: f0(g); return 2;","changedCycleCosts"],
        ["guard-site", "JavaBlock0.java","get(g,0x42)","get(g,0x43)","changedBlockBodies"],
        ["body-whitespace", "JavaBlock0.java","get(g,0x42)","get(g, 0x42)","changedBlockBodies"],
        ["body-shape", "JavaBlock0.java","static void f2(Game g) { int[] R = g.R;\n\n}","static void f2(Game g) { int[] R = g.R;\n\n\n}","changedBlockBodies"],
        ["program-save-kind", "Program.java","SAVE_KIND=0","SAVE_KIND=4","changedAncillaryJava"],
        ["program-resource", "Program.java","stringResourceByte(int address){return -1;}","stringResourceByte(int address){return 0;}","changedAncillaryJava"],
        ["helper", "NativeFixture.java","return site;","return site+1;","changedAncillaryJava"]
    ];
    for(const [name,file,from,to,field] of regressions) {
        const dir=image(name,all);
        alter(dir,file,from,to);
        const report=compare(halt,dir);
        assert(report[field].length===1 && !report.additive,name);
        assert.equal(cli(halt,dir).status,1,name);
    }
    const raw=image("changed-data",all);
    fs.writeFileSync(path.join(raw,"generated-table.bin"),"new");
    assert.deepEqual(compare(halt,raw).changedAncillaryJava,["generated-table.bin"]);
    const extra=image("extra-data",all);
    fs.writeFileSync(path.join(extra,"file.txt"),"new");
    assert.deepEqual(compare(halt,extra).addedAncillaryJava,["file.txt"]);
    const omitted=image("omitted-data",all);
    fs.unlinkSync(path.join(omitted,"generated-table.bin"));
    assert.deepEqual(compare(halt,omitted).removedAncillaryJava,["generated-table.bin"]);

    const fork=image("extra-guard",all,{flash:true});
    assert.deepEqual(compare(halt,fork).changedAncillaryJava,["Program.java"]);
    assert(compare(image("flash-before",keys,{flash:true}),fork).additive);

    const malformed=[
        ["cutoff","Program.java","compareUnsigned(k,0x80002b8)","compareUnsigned(k,0x80002bc)",/router/],
        ["cmp-signed","Program.java","compareUnsigned","compare",/router/],
        ["wrong-route","Program.java","JavaBlock1.run","JavaBlock0.run",/router/],
        ["route-side-effect","Program.java","return JavaBlock1.run","g.R[0]=0;return JavaBlock1.run",/router/],
        ["hidden-router","Program.java","  static int run","/*\n  static int run",/boundary/],
        ["count","Program.java","BLOCKS=129","BLOCKS=128",/count/],
        ["method-rename","JavaBlock0.java","f2(g); return","f3(g); return",/dispatch/],
        ["out-of-body","JavaBlock0.java","  // braces","} { // braces",/boundary/],
        ["comment-open","JavaBlock0.java","  // braces","  /* braces",/unterminated/],
        ["unicode","JavaBlock0.java","  // braces","  // \\u000a braces",/encoding/],
        ["extra-shard-member","JavaBlock1.java","\n}\n}","\n}\nstatic int x;\n}",/members/],
        ["dynamic-cost","JavaBlock0.java","f0(g); return 1;","g.startFetchBlock(); f0(g); return g.endFetchBlock();",/dispatch/]
    ];
    // The real 128-key lower shard ends at the largest ordinary ROM key.
    assert.equal(keys.at(-2),0x080002b8);
    for(const [name,file,from,to,reason] of malformed) {
        const dir=image(name,all);alter(dir,file,from,to);
        assert.throws(()=>compare(halt,dir),reason,name);
        assert.equal(cli(halt,dir).status,2,name);
    }
    const link=image("symlink",all);
    fs.symlinkSync(path.join(halt,"generated-table.bin"),path.join(link,"link.bin"));
    assert.throws(()=>compare(halt,link),/non-regular/);
    assert.throws(()=>compare(halt,image("cartridge",all,{detached:false})),/detached/);
    assert.throws(()=>compare(halt,image("different-rom",all,{rom:Buffer.alloc(512,1)})),/different source/);
    console.log("PASS additive Java retention: real backend reshard, guard/body/cycle/resource preservation, exact router and malformed-output controls");
} finally {
    fs.rmSync(temp,{recursive:true,force:true});
}
