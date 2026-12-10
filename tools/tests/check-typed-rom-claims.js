"use strict";
const assert=require("node:assert/strict"),crypto=require("node:crypto"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const {readDetachedDispatch}=require("../check-detached-dispatch-delta");
const {reportTypedRomClaims}=require("../check-typed-rom-claims");
const ROM=0x08000000,temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-typed-rom-claims-"));
try{
    const profile=path.join(temp,"empty.json");
    fs.writeFileSync(profile,'{"seeds":[],"relocations":[]}');
    for(const offset of [0,0x120]){
        const root=ROM+0xc0+offset,pool=root+0x24,leaf=root+0x40,art=root+0x90;
        const img=Buffer.alloc(0x400);
        const put=(a,x)=>img.writeUInt32LE(x>>>0,a-ROM);
        put(ROM,0xea000000|(root-ROM-8)/4);
        // Actual compiler sees the original ARM literal branch veneer.
        put(root,0xe59f6000|(pool-root-8));put(root+4,0xe12fff16);put(pool,leaf);
        put(leaf,0xeafffffe);put(art,0x12345678);
        const file=path.join(temp,"rom-"+offset+".gba"),java=path.join(temp,"java-"+offset),
            audit=path.join(temp,"audit-"+offset+".json"),receipt=path.join(temp,"receipt-"+offset+".json");
        fs.writeFileSync(file,img);
        const run=spawnSync(process.execPath,[path.join(__dirname,"../recompiler.js"),file,"64",
            "--java-dir",java,"--no-cartridge","--profile",profile,"--audit",audit,"--audit-rooted-rom-cfg"],{encoding:"utf8"});
        assert.equal(run.status,0,run.stderr);
        const compiler=JSON.parse(fs.readFileSync(audit,"utf8")).codeDiscovery.rootedRomCfg;
        assert.equal(compiler.admission,false);
        assert(compiler.rootedExamples.some(e=>e.key===leaf));
        const key=(address,widths)=>{
            let pc=address;return {key:address,provenance:"emitted-decoder-sites",
                sites:widths.map(width=>{const site={pc,width};pc+=width;return site;})};
        };
        const edge=(from,to,site,kind)=>({from,to,site,kind,provenance:"authenticated-native-edge"});
        const claim=(id,owner,type,start,bytes)=>({id,owner,type,start,bytes});
        const witness={version:1,romSha256:crypto.createHash("sha256").update(img).digest("hex"),
            roots:[{key:root,provenance:"authenticated-rom-header"}],
            blocks:[key(root,[4,4]),key(leaf,[4])],
            edges:[edge(root,leaf,root+4,"literal-bx"),edge(leaf,leaf,leaf,"encoded")],
            claims:[claim("script","ui","bytecode",leaf,4),claim("pointer","loader","literal",pool,4),
                claim("sprite","gfx","palette",art,4),claim("wave","audio","pcm",art+2,2),
                claim("next","gfx","palette",art+4,2)]};
        fs.writeFileSync(receipt,JSON.stringify(witness));
        const script=path.join(__dirname,"../check-typed-rom-claims.js");
        const task=spawnSync(process.execPath,[script,file,receipt,java],{encoding:"utf8"});
        assert.equal(task.status,0,task.stderr);
        const r=JSON.parse(task.stdout);
        assert.equal(r.status,"closed-within-model");assert.equal(r.admission,false);
        assert.equal(r.fullEmittedInventoryVerified,false);
        assert.deepEqual(r.declared,{owners:1,types:0,duplicates:0});
        assert.deepEqual(r.claimsWith,{rootedCode:1,rootedLiterals:1,rootedBranchLiterals:1,unrootedCode:0,unresolvedCode:0});
        const dispatch=readDetachedDispatch(java);
        const incomplete=reportTypedRomClaims(img,{...witness,edges:[]},dispatch);
        assert.equal(incomplete.status,"indeterminate");
        assert.equal(incomplete.declared.owners,1);
        assert(incomplete.openEdges>0);
        assert.throws(()=>reportTypedRomClaims(img,{...witness,romSha256:"a".repeat(64)},dispatch),/different cartridge/);
        assert.throws(()=>reportTypedRomClaims(img,witness,{...dispatch,hash:"b".repeat(64)}),/different cartridge/);
        assert.throws(()=>reportTypedRomClaims(img,{...witness,blocks:[...witness.blocks,key(art,[4])]},dispatch),
            /absent from detached Java/);
        const wrongEdge=reportTypedRomClaims(img,{...witness,edges:[edge(root,art,root+4,"literal-bx")]},dispatch);
        assert.equal(wrongEdge.reason,"native-edge-mismatch");
        assert.equal(wrongEdge.admission,false);
    }
    console.log("Typed ROM claims CLI: matched actual detached compiler outputs in two layouts, overlaps and missing/forged evidence tested");
} finally {fs.rmSync(temp,{recursive:true,force:true});}
