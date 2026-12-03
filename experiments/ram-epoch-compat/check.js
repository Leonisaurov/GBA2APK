"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {attribute}=require("../ram-epoch-dataflow/audit"),r=require("./reducer");
const [romFile,gen,runtime,oldGame,work]=process.argv.slice(2);
const rom=fs.readFileSync(romFile),proof=attribute(rom);
const {policy,manifest}=r.publish(proof,rom,gen,runtime);
const valid=r.admit(policy,manifest,gen,runtime);
let decoderCalls=0;
const secondStage=()=>++decoderCalls;
const [id,image,installer]=valid.images[1];
const header={snapshot:1,identity:1,build:valid.build,rom:valid.rom,active:{id,image,installer}};
const missing={...manifest,version:{...manifest.version,identity:0}};
assert.throws(()=>r.admit(policy,missing,gen,runtime),/manifest versions/);
const changed=JSON.parse(JSON.stringify(manifest));
changed.images[1][1]="0".repeat(64);
assert.throws(()=>r.admit(policy,changed,gen,runtime),/published build/);
const stale=path.join(work,"legacy-runtime");
fs.mkdirSync(stale);for(const f of fs.readdirSync(runtime))fs.copyFileSync(path.join(runtime,f),path.join(stale,f));
fs.copyFileSync(oldGame,path.join(stale,"Game.java"));
assert.throws(()=>r.admit(policy,manifest,gen,stale),/runtime sources changed/);
assert.throws(()=>r.publish(proof,rom,gen,stale),/bridge ABI absent/);
const cloned=path.join(work,"tampered-generated");
fs.mkdirSync(cloned);for(const f of fs.readdirSync(gen))fs.copyFileSync(path.join(gen,f),path.join(cloned,f));
const bank=path.join(cloned,"EpochBank.java");
fs.writeFileSync(bank,fs.readFileSync(bank,"utf8").replace(image,"0".repeat(64)));
assert.throws(()=>r.admit(policy,manifest,cloned,runtime),/generated sources changed/);
assert.throws(()=>r.publish(proof,rom,cloned,runtime),/does not match generated descriptor/);
for(const bad of [{...header,snapshot:0},{...header,identity:0},
    {...header,build:"0".repeat(64)},{...header,rom:"0".repeat(64)},
    {...header,active:{id,image,installer:valid.images[0][2]}}, {...header,unexpected:true}])
    assert.throws(()=>r.beforeUse(valid,bad,secondStage),/snapshot/);
assert.throws(()=>r.beforeUse({...valid},header,secondStage),/requires admitted bundle/);
assert.equal(decoderCalls,0);
assert.equal(r.beforeUse(valid,header,secondStage),1);
assert.equal(r.beforeUse(valid,{...header,active:null},secondStage),2);
console.log("PASS generated archive + runtime + snapshot schema: incompatible old Game, altered descriptor bytes/claims, swapped installer, old/cross-build/cross-ROM headers denied before decoder");
