"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const bundle=process.argv[2],root=path.resolve(__dirname,"../..");
const read=p=>fs.readFileSync(p,"utf8");
const unique=(values,label)=>{
    const out=new Set(values);assert.equal(out.size,values.length,label+" has duplicates");return out;
};
const shim=read(path.join(bundle,"node-shim.js"));
const loader=shim.match(/if\(\[(.*?)\]\.indexOf\(n\)>=0\)/s);
assert.ok(loader,"packaged module loader list");
const modules=unique(JSON.parse("["+loader[1]+"]").map(name=>{
    assert.match(name,/^\.\/[a-z0-9_.-]+$/i);
    return name.slice(2)+(name.endsWith(".js")?"":".js");
}),"loader list");
const java=read(path.join(root,"factory/src/com/gba2apk/factory/CompilerFiles.java"));
const inputs=java.match(/String\[\] INPUTS=\{([^}]+)\};/s);
assert.ok(inputs,"packaged Java input list");
const platform=unique([...inputs[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]),"Java inputs");
// build.sh appends these actual source files after staging the compiler.
const javaRuntimeFiles=["java/src","java/android"].flatMap(tree=>
    fs.readdirSync(path.join(root,tree,"com/gba2apk/game"))
        .filter(name=>name.endsWith(".java")));
const runtimeRule=java.match(/String\[\] BUNDLE_RUNTIME=\{([^}]+)\};/s);
assert.ok(runtimeRule,"packaged child runtime list");
const extractRuntime=unique([...runtimeRule[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]),"extract runtime list");
assert.deepEqual(extractRuntime,unique(["node-shim.js","android.jar","ChildManifest.xml",...javaRuntimeFiles],
    "actual child runtime"),"build.sh runtime inputs and CompilerFiles.extract allowlist differ");
assert.ok([...extractRuntime].every(name=>!platform.has(name)),"input/runtime names must be disjoint");
const staged=new Set(fs.readdirSync(bundle));
const expected=new Set(platform);
expected.add("node-shim.js");
assert.deepEqual(staged,expected,"stage-compiler.sh and CompilerFiles.java disagree");
assert.deepEqual(modules,new Set([...staged].filter(f=>f.endsWith(".js")&&f!=="node-shim.js"&&f!=="recompiler.js")),
    "the JS loader must permit precisely the staged source modules");

// These paths require CLI-only audit or trace flags that node-shim never
// passes. Keep the exceptions scoped to their importing file.
const cliOnly=new Set(["staged-rooted-wram","rooted-fastset-cli","staged-thumb-add-pc","closed-thumb-called-crt-cli","thumb-called-crt-stage",
    "translation-audit","closed-thumb-recovery-cli","closed-startup-data-fence","closed-startup-crt-cli","rooted-rom-cfg","thumb-counted-bios-source","thumb-rooted-descriptor-bios","arm-rooted-descriptor-bios","thumb-backward-byte-copy","palette-copy-lowering","tile-copy-lowering","startup-data-lowering",
    "mixer-table-lowering","screen-map-lowering","ui-text-lowering","rooted-arm-switch-proof","bounded-direct-frontier","arm-cpuset-frontier","constructor-walker-cfg","arm-burst-audit","queued-tile-checkpoint-metadata"].map(name=>"recompiler.js:"+name+".js"));
assert.ok(!shim.includes("--arm-rooted-switch"),"experimental rooted ARM switch proof must stay CLI-only");
assert.ok(!shim.includes("--reserve-direct-frontier"),"frontier reservation must stay CLI-only");
assert.ok(!shim.includes("--rooted-init-walkers"),"rooted constructor walkers must stay CLI-only");
assert.ok(!shim.includes("--audit-pointer-targets"),"pointer scheduling diagnostics must stay CLI-only");
assert.ok(!shim.includes("--typed-thumb-counted-bios-source"),"counted Thumb asset bridge must stay CLI-only");
assert.ok(!shim.includes("--typed-thumb-backward-bios-copy"),"backward Thumb asset bridge must stay CLI-only");
assert.ok(!shim.includes("--typed-arm-rooted-descriptor"),"rooted ARM descriptor bridge must stay CLI-only");
assert.ok(!shim.includes("--typed-thumb-rooted-descriptor"),"rooted Thumb descriptor bridge must stay CLI-only");
assert.ok(!shim.includes("--closed-thumb-startup-recovery"),"closed Thumb recovery must stay CLI-only");
assert.ok(!shim.includes("--closed-startup-data-fence"),"closed startup data fencing must stay CLI-only");
assert.ok(!shim.includes("--closed-startup-crt-copy"),"closed startup CRT translation must stay CLI-only");
for(const flag of ["--prove-rooted-fragmented-wram","--typed-rooted-bios-fastset-copy","--rooted-fragmented-wram-unpublished-base","--rooted-fragmented-wram-unpublished-trial","--prove-thumb-add-pc-slice","--thumb-add-pc-unpublished-trial","--closed-thumb-called-crt-copy","--closed-thumb-called-crt-elf","--trusted-called-crt-elf-sha256","--called-crt-registers"])
    assert.ok(!shim.includes(flag),"experimental desktop flag must stay CLI-only: "+flag);
for(const file of ["staged-rooted-wram.js","rooted-fastset-cli.js","rooted-fastset-java.js","rooted-bios-fastset-copy.js","staged-thumb-add-pc.js","closed-thumb-called-crt-cli.js","thumb-called-crt-stage.js",
    "elf32-arm-initialized-data.js","closed-startup-data-fence.js","closed-startup-crt-cli.js","closed-startup-byte-roles.js","closed-thumb-crt-copy.js","typed-cart-load-consumer.js"])
    assert.ok(!staged.has(file),"Node-only startup proof must not be staged in Factory: "+file);
assert.ok(!shim.includes("--audit-rooted-rom-cfg"),"ROM CFG diagnostics must stay CLI-only");
for(const flag of ["--typed-crt-scalar-gain","--typed-crt-palette-sentinel","--typed-crt-oversize-legacy","--typed-crt-tonc-packed","--typed-crt-newlib-header","--typed-crt-newlib-bins"])
    assert.ok(!shim.includes(flag),"diagnostic CRT option must stay CLI-only: "+flag);
const used=new Set();
const nativeOutputs=new Set();
for(const file of [...modules,"recompiler.js"]){
    const source=read(path.join(bundle,file));
    for(const [name] of source.matchAll(/\bNative[A-Za-z0-9]+\.java\b/g))nativeOutputs.add(name);
    for(const [,name] of source.matchAll(/\brequire\(\s*["']\.\/([\w.-]+)["']\s*\)/g)){
        const dep=name.endsWith(".js")?name:name+".js";
        const edge=file+":"+dep;
        if(cliOnly.has(edge)){used.add(edge);continue;}
        assert.ok(modules.has(dep),`missing dependency ${file} → ${dep}`);
    }
}
assert.deepEqual(used,cliOnly,"stale CLI-only dependency exception");
const outputRule=java.match(/\bNATIVE\s*=\s*"Native\(([A-Za-z0-9|]+)\)/);
assert.ok(outputRule,"packaged Java output list");
const permitted=unique(outputRule[1].split("|").map(t=>`Native${t}.java`),"Java outputs");
assert.deepEqual(nativeOutputs,permitted,"packaged Java native output names differ from staged emitters");
console.log(`PASS staged compiler registry and static imports agree (${modules.size} modules, ${permitted.size} native outputs)`);
