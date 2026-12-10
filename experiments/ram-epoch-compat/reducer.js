"use strict";
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const hash=x=>createHash("sha256").update(x).digest("hex");
const canonical=x=>JSON.stringify(x);
const fail=m=>{throw Error("incompatible experimental epoch bundle: "+m);};
const digest=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const eq=(a,b)=>canonical(a)===canonical(b);
const permits=new WeakSet();
const version=Object.freeze({archive:1,runtime:1,identity:1,snapshot:1});
function plain(x,keys){
    return x!==null&&typeof x==="object"&&!Array.isArray(x)&&
        eq(Object.keys(x).sort(),keys.slice().sort());
}
function fileBytes(dir,name){
    if(!/^[A-Za-z][A-Za-z0-9_]*\.java$/.test(name))fail("unexpected source filename");
    const file=path.join(dir,name),st=fs.lstatSync(file);
    if(!st.isFile()||st.size>2*1024*1024)fail("unexpected source type or bound");
    return fs.readFileSync(file);
}
function sourceSet(dir,must){
    const names=fs.readdirSync(dir).sort();
    if(names.length<2||names.length>64||must.some(f=>!names.includes(f)))fail("required sources missing");
    return names.map(name=>[name,hash(fileBytes(dir,name))]);
}
// Producer runs against clean staged trees. The returned build policy is
// kept independent of incoming bundle/manifest/snapshot content.
function publish(proof,rom,generated,runtime){
    if(!proof||proof.reject!==null||!Array.isArray(proof.proofs)||proof.proofs.length!==2)
        fail("no exact attribution evidence");
    const g=sourceSet(generated,["Program.java","EpochBank.java"]);
    const r=sourceSet(runtime,["EpochDescriptor.java","Game.java"]);
    const java=fileBytes(generated,"EpochBank.java").toString("utf8");
    if(!fileBytes(runtime,"Game.java").toString("utf8").includes("EPOCH_RUNTIME_ABI=1"))
        fail("runtime bridge ABI absent");
    const images=proof.proofs.map(({image,identity,installer,installerIdentity},i)=>{
        if(!digest(identity)||!digest(installerIdentity)||hash(canonical(image))!==identity||
            hash(canonical(installer))!==installerIdentity||installer.image!==identity)fail("descriptor evidence");
        const descriptor=[i+1,installer.site+8,installer.source,image.dest,installer.control|0,
            image.span[1],installer.base,...installer.list,image.tag,JSON.stringify(identity),JSON.stringify(installerIdentity)];
        const complete="private static final EpochDescriptor D"+(i+1)+"=new EpochDescriptor("+descriptor.join(",")+");";
        if(java.split(complete).length!==2)fail("proof does not match generated descriptor");
        return [i+1,identity,installerIdentity];
    });
    if(images[0][1]===images[1][1]||images[0][2]===images[1][2])fail("ambiguous descriptors");
    const body={version:{...version},rom:hash(rom),images,generated:g,runtime:r};
    const manifest={...body,build:hash(canonical(body))};
    // Strings, not mutable manifest objects, are the trust anchor.
    const policy=canonical(manifest);
    return {policy,manifest:JSON.parse(policy)};
}
function admit(policy,candidate,generated,runtime){
    const expected=JSON.parse(policy);
    if(!plain(candidate,["version","rom","images","generated","runtime","build"])||
        !plain(candidate.version,Object.keys(version))||
        Object.keys(version).some(k=>candidate.version[k]!==version[k]))fail("manifest versions");
    if(!digest(candidate.build)||!eq(candidate,expected))fail("manifest differs from published build");
    if(!eq(sourceSet(generated,["Program.java","EpochBank.java"]),expected.generated))fail("generated sources changed");
    if(!eq(sourceSet(runtime,["Game.java","EpochDescriptor.java"]),expected.runtime))fail("runtime sources changed");
    // Return only whitelisted identities; do not return unvalidated input.
    const permit=Object.freeze({build:expected.build,rom:expected.rom,images:Object.freeze(expected.images.map(x=>Object.freeze(x)))});
    permits.add(permit);
    return permit;
}
function beforeUse(permit,header,dispatch){
    if(!permits.has(permit))fail("snapshot requires admitted bundle");
    if(!plain(header,["snapshot","identity","build","rom","active"])||
        header.snapshot!==version.snapshot||header.identity!==version.identity||
        header.build!==permit.build||header.rom!==permit.rom)fail("snapshot schema/build");
    if(header.active!==null&&(!plain(header.active,["id","image","installer"])||
        !permit.images.some(x=>x[0]===header.active.id&&x[1]===header.active.image&&x[2]===header.active.installer)))
        fail("snapshot identity is not published");
    // No restore semantics here: call only a second-stage bounded payload
    // decoder, never unconditionally set a live image from this header.
    return dispatch();
}
module.exports={publish,admit,beforeUse};
