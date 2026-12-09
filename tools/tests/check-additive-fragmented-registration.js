#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {spawnSync} = require("node:child_process");
const emit = require("../java_backend");
const {compareAdditiveJavaRetention:compare} = require("../check-additive-java-retention");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(),"wram-registration-retention-"));
const registration = "FragmentedThumbCodeRegistration.java";
const source = `package com.gba2apk.game;
final class FragmentedThumbCodeRegistration {
  static FragmentedThumbCode create() { return null; }
}
`; // Synthetic descriptor placeholder: this test checks preservation, not Java semantics.
const digest = data => createHash("sha256").update(data).digest("hex");
const option = {fragmentedThumbRegistrationSha256:digest(source)};
const rom = Buffer.alloc(512), entry = 0x080000c0, key = 0x02000001;
const baseline = [{key:entry,ninstr:1,lines:["R[0] = 42;"]}];
const add = [{key,ninstr:1,lines:[`g.requireFragmentedThumbCode("fixture", 0x02000000, 2);`, "R[0] = 24;"]}];
function image(name,blocks=baseline.concat(add),file=source) {
    const dir=path.join(temporary,name);
    emit(dir,rom,entry,blocks,true,false);
    fs.writeFileSync(path.join(dir,"NativeUnrelated.java"),"unchanged");
    if(file!==null) fs.writeFileSync(path.join(dir,registration),file);
    return dir;
}

try {
    const before=image("base",baseline,null), after=image("add");
    const run=(...args)=>spawnSync(process.execPath,[path.join(__dirname,
        "../check-additive-java-retention.js"),before,...args],{encoding:"utf8"});
    const rejected=compare(before,after);
    assert.deepEqual(rejected.addedAncillaryJava,[registration]);
    assert(!rejected.retained && !rejected.additive);
    assert.equal(run(after).status,1);

    const r=compare(before,after,option);
    assert(r.retained && r.additive);
    assert.equal(r.approvedNewRegistration,registration);
    assert.deepEqual(r.addedAncillaryJava,[registration]);
    assert.deepEqual(r.added,["0x02000001"]);
    const verified=run(after,"--fragmented-thumb-registration-sha256",digest(source));
    assert.equal(verified.status,0,verified.stderr);
    assert.deepEqual(JSON.parse(verified.stdout),r);
    assert.equal(run(after,"--fragmented-thumb-registration-sha256",digest(source),"extra").status,2);

    assert.throws(()=>compare(before,after,{fragmentedThumbRegistrationSha256:"x"}),/invalid/);
    assert.throws(()=>compare(before,after,{fragmentedThumbRegistrationSha256:"0".repeat(64)}),/mismatch/);
    assert.throws(()=>compare(before,image("modified-registration",undefined,source+" "),option),/mismatch/);
    assert.throws(()=>compare(before,image("no-registration",undefined,null),option),/missing/);
    assert.throws(()=>compare(image("existing-registration",baseline),after,option),/already exists/);

    const disguised=image("disguised",undefined,null);
    fs.writeFileSync(path.join(disguised,"OtherRegistration.java"),source);
    assert.throws(()=>compare(before,disguised,option),/missing/);

    const extra=image("extra");
    fs.writeFileSync(path.join(extra,"manifest.json"),"{}");
    assert.deepEqual(compare(before,extra,option).addedAncillaryJava,[registration,"manifest.json"]);
    assert(!compare(before,extra,option).additive);

    const wrongBody=image("body",[{...baseline[0],lines:["R[0] = 43;"]},...add]);
    assert.deepEqual(compare(before,wrongBody,option).changedBlockBodies,["0x080000c0"]);
    assert(!compare(before,wrongBody,option).additive);

    const otherFile=image("other-file");
    fs.writeFileSync(path.join(otherFile,"NativeUnrelated.java"),"changed");
    assert.deepEqual(compare(before,otherFile,option).changedAncillaryJava,["NativeUnrelated.java"]);
    assert(!compare(before,otherFile,option).additive);
    const empty=image("no-new-dispatch",baseline);
    assert(compare(before,empty,option).retained);
    assert(!compare(before,empty,option).additive);

    const hook = "    if(k==ENTRY) g.initializeFragmentedThumbCodeAtEntry(k, FragmentedThumbCodeRegistration::create);";
    const hookOption = {...option,fragmentedThumbEntryHook:true};
    const editProgram=(dir,fn)=>{
        const file=path.join(dir,"Program.java"), original=fs.readFileSync(file,"utf8"), edited=fn(original);
        assert.notEqual(edited,original,"mutation must reach its intended anchor");
        fs.writeFileSync(file,edited);
        return dir;
    };
    const insert=(dir,line=hook)=>editProgram(dir,text=>text.replace(
        /^  static int run\(Game g,int k\) \{(.*)\}$/m,
        (_,router)=>["  static int run(Game g,int k) {",line,"    "+router,"  }"].join("\n")));
    const hooked=insert(image("hooked"));
    const accepted=compare(before,hooked,hookOption);
    assert(accepted.additive && accepted.verifiedEntryHook);
    assert.deepEqual(accepted.added,["0x02000001"]);
    assert.equal(run(hooked,"--fragmented-thumb-registration-sha256",digest(source),
        "--fragmented-thumb-entry-hook").status,0);
    assert.throws(()=>compare(before,hooked,option),/router/);
    assert.throws(()=>compare(before,hooked,{fragmentedThumbEntryHook:true}),/requires/);
    assert.throws(()=>compare(before,after,hookOption),/entry hook/);
    assert.throws(()=>compare(before,hooked,{...hookOption,fragmentedThumbRegistrationSha256:"0".repeat(64)}),/mismatch/);
    assert.throws(()=>compare(hooked,hooked,hookOption),/router/);
    assert.equal(run(hooked,"--fragmented-thumb-entry-hook").status,2);
    assert.equal(run(hooked,"--fragmented-thumb-registration-sha256",digest(source),"--unknown").status,2);
    for(const [name,change] of [
        ["opposite",line=>line.replace("k==ENTRY","k!=ENTRY")],
        ["different-factory",line=>line.replace("::create","::other")],
        ["duplicate",line=>line+"\n"+line],
        ["side-effect",line=>line+" g.R[15]=0;"],
        ["comment",line=>line.replace("if","// if")],
        ["different-indent",line=>" "+line]
    ]) assert.throws(()=>compare(before,insert(image(name),change(hook)),hookOption),/entry hook/);
    const wrongDispatch=editProgram(insert(image("bad-dispatch")),text=>text.replace(
        "    return JavaBlock0.run(g, k);","    return 0;"));
    assert.throws(()=>compare(before,wrongDispatch,hookOption),/router/);
    const hiddenHook=editProgram(insert(image("hidden-hook")),text=>text.replace(
        "  static int run(Game g,int k) {","/*\n  static int run(Game g,int k) {"));
    assert.throws(()=>compare(before,hiddenHook,hookOption),/helper boundary/);
    const changedHelper=editProgram(insert(image("changed-helper")),text=>text.replace(
        "stringResourceByte(int address){return -1;}","stringResourceByte(int address){return 0;}"));
    assert.deepEqual(compare(before,changedHelper,hookOption).changedAncillaryJava,["Program.java"]);
    assert(!compare(before,changedHelper,hookOption).additive);
    const noNewKeys=insert(image("hook-no-keys",baseline));
    assert(!compare(before,noNewKeys,hookOption).additive);

    const symlink=image("registration-link",undefined,null);
    fs.symlinkSync(path.join(after,registration),path.join(symlink,registration));
    assert.throws(()=>compare(before,symlink,option),/non-regular/);
    console.log("PASS audited new WRAM registration/entry hook, stock generated Java and regressions");
} finally {
    fs.rmSync(temporary,{recursive:true,force:true});
}
