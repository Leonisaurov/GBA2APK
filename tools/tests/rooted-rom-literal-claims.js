"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createHash}=require("node:crypto"),{spawnSync}=require("node:child_process");

const ROM=0x08000000,root=fs.mkdtempSync(path.join(os.tmpdir(),"rooted-rom-literal-claims-"));
function run(name,...args){
    const p=spawnSync(process.execPath,[path.join(__dirname,"..",name),...args],{encoding:"utf8"});
    assert.equal(p.status,0,p.stderr||p.stdout);
    return p.stdout;
}
try{
    const profile=path.join(root,"empty.json");
    fs.writeFileSync(profile,JSON.stringify({seeds:[],relocations:[]}));
    for(const offset of [0,0x40]){
        const rom=Buffer.alloc(0x240),a=x=>ROM+offset+x;
        const w=(x,v)=>rom.writeUInt32LE(v>>>0,offset+x);
        const h=(x,v)=>rom.writeUInt16LE(v,offset+x);
        rom.writeUInt32LE((0xea000000|((a(0xc0)-ROM-8)>>>2))>>>0,0);
        w(0xc0,offset===0?0xe59f0018:0x151f000c); // ARM LDR/conditional negative offset LDR.
        w(0xc4,0xe59f3000); w(0xc8,0xe12fff13); w(0xcc,a(0x100)|1);
        w(0xe0,0x12345678); if(offset)w(0xbc,0x12345678);
        h(0x100,0x4807); h(0x102,0xe7fe); w(0x120,0x11223344);
        const armPool=offset===0?a(0xe0):a(0xbc);
        const file=path.join(root,`fixture-${offset}.gba`),dir=file+"-java",json=file+".json";
        fs.writeFileSync(file,rom);
        run("recompiler.js",file,"96","--java-dir",dir,"--no-cartridge","--profile",profile);
        const javaDigest=()=>fs.readdirSync(dir).sort().filter(name=>name.endsWith(".java")).map(name=>
            [name,createHash("sha256").update(fs.readFileSync(path.join(dir,name))).digest("hex")]);
        const beforeAudit=javaDigest();
        const emitted=(key,...sites)=>({key,sites:sites.map(([pc,width])=>({pc,width})),provenance:"emitted-decoder-sites"});
        const edge=(from,to,site,kind)=>({from,to,site,kind,provenance:"authenticated-native-edge"});
        const block=emitted(a(0xc0),[a(0xc0),4],[a(0xc4),4],[a(0xc8),4]);
        const thumb=emitted(a(0x100)|1,[a(0x100),2],[a(0x102),2]);
        const spin=emitted(a(0x102)|1,[a(0x102),2]);
        const claims=[
            {id:"arm",start:armPool,bytes:4},
            {id:"branch",start:a(0xcc),bytes:4},
            {id:"thumb",start:a(0x121),bytes:1},
            {id:"before",start:a(0x11f),bytes:1},
            {id:"after",start:a(0x124),bytes:1},
        ].map(c=>({...c,owner:c.id,type:"immutable-table"}));
        const witness={version:1,romSha256:createHash("sha256").update(rom).digest("hex"),
            blocks:[block,thumb,spin],roots:[{key:block.key,provenance:"authenticated-rom-header"}],
            edges:[edge(block.key,thumb.key,a(0xc8),"literal-bx"),
                edge(thumb.key,spin.key,a(0x102),"encoded"),edge(spin.key,spin.key,a(0x102),"encoded")],
            claims};
        fs.writeFileSync(json,JSON.stringify(witness));
        const report=JSON.parse(run("check-typed-rom-claims.js",file,json,dir));
        assert.equal(report.status,"closed-within-model");
        assert.equal(report.admission,false);
        assert.equal(report.claimsWith.rootedLiterals,3);
        assert.equal(report.claimsWith.rootedBranchLiterals,1);
        const [arm,branch,thumbRead,before,after]=report.claims;
        assert.deepEqual(arm.rootedLiteralReadExamples,[{loadSite:a(0xc0),start:armPool,bytes:4,mode:"arm"}]);
        assert.equal(arm.rootedBranchOperandReads,0);
        assert.equal(branch.rootedLiteralReads,1);
        assert.equal(branch.rootedBranchOperandReads,1);
        assert.deepEqual(thumbRead.rootedLiteralReadExamples,[{loadSite:a(0x100),start:a(0x120),bytes:4,mode:"thumb"}]);
        assert.equal(before.rootedLiteralReads,0);
        assert.equal(after.rootedLiteralReads,0);

        // A missing incoming edge leaves the scanner-emitted Thumb entry
        // present in Java but not authenticated by the diagnostic.
        witness.edges.shift();
        fs.writeFileSync(json,JSON.stringify(witness));
        const open=JSON.parse(run("check-typed-rom-claims.js",file,json,dir));
        assert.equal(open.status,"indeterminate");
        assert.equal(open.claims[2].rootedLiteralReads,0);
        assert.equal(open.claimsWith.rootedBranchLiterals,1);
        assert.deepEqual(javaDigest(),beforeAudit);
    }
    console.log("Rooted ARM/Thumb literal claims: 4 CLI audits against authentic detached outputs");
}finally{
    fs.rmSync(root,{recursive:true,force:true});
}
