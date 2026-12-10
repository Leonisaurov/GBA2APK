"use strict";
const fs=require("node:fs"),crypto=require("node:crypto");
const {readDetachedDispatch}=require("./check-detached-dispatch-delta");
// The witness is a versioned {romSha256, blocks, roots, edges, claims}
// object in emitted-rom-provenance-interval format. The compiler's audit
// samples are not a witness: Java exposes keys, not all instruction stamps.
// This consumer cross-checks key presence and separately re-decodes
// original-byte edges; it never grants ownership from caller labels.
const {inspectTypedClaims}=require("./emitted-rom-provenance-interval");

const ROM=0x08000000;
const MAX=4*1024*1024;

function reportTypedRomClaims(rom, witness, dispatch){
    const scope="Diagnostic only: declared owners, original bytes and submitted graph; no executable or resource admission";
    if(!Buffer.isBuffer(rom)||rom.length>0x02000000||rom.length<0xc4||
        !witness||witness.version!==1||
        typeof witness.romSha256!=="string"||!/^[0-9a-f]{64}$/.test(witness.romSha256))
        throw new Error("invalid cartridge or versioned witness");
    const sourceHash=crypto.createHash("sha256").update(rom).digest("hex");
    if(sourceHash!==witness.romSha256)throw new Error("witness belongs to a different cartridge");
    if(!dispatch||dispatch.hash!==sourceHash||!(dispatch.keys instanceof Set))
        throw new Error("detached Java belongs to a different cartridge");
    if(!Array.isArray(witness.blocks)||!witness.blocks.length||witness.blocks.length>2048)
        throw new Error("invalid witness block count");
    if(witness.blocks.some(b=>!b||!Number.isInteger(b.key)||b.key<ROM+0xc0||
        b.key>=ROM+rom.length||!dispatch.keys.has(b.key)))
        throw new Error("witness references a block absent from detached Java");
    const evidence=inspectTypedClaims(rom,witness);
    if(!evidence.claims)throw new Error("invalid typed claims: "+evidence.reason);
    const declared={owners:0,types:0,duplicates:0};
    const risks={rootedCode:0,rootedLiterals:0,rootedBranchLiterals:0,unrootedCode:0,unresolvedCode:0};
    for(const claim of evidence.claims){
        // Symmetric pair reports are kept beside each owner; totals count their intersection once.
        for(const item of claim.declaredOverlaps)if(claim.id<item.with){
            if(item.kind==="owner-conflict")declared.owners++;
            else if(item.kind==="type-conflict")declared.types++;
            else declared.duplicates++;
        }
        if(claim.rootedCodeSites>0)risks.rootedCode++;
        if(claim.rootedLiteralReads>0)risks.rootedLiterals++;
        if(claim.rootedBranchOperandReads>0)risks.rootedBranchLiterals++;
        if(claim.unrootedCodeSites>0)risks.unrootedCode++;
        if(claim.codeStatus==="indeterminate")risks.unresolvedCode++;
    }
    return {version:1,scope,identityMatched:true,submittedBlockKeysPresent:true,
        fullEmittedInventoryVerified:false,declared,claimsWith:risks,...evidence};
}
if(require.main===module){
    try{
        const [romFile,witnessFile,javaDir,...extra]=process.argv.slice(2);
        if(!romFile||!witnessFile||!javaDir||extra.length)
            throw new Error("usage: node tools/check-typed-rom-claims.js ROM WITNESS.json DETACHED_JAVA");
        if(fs.statSync(romFile).size>0x02000000||fs.statSync(witnessFile).size>MAX)
            throw new Error("diagnostic input exceeds size limit");
        const witness=JSON.parse(fs.readFileSync(witnessFile,"utf8"));
        const report=reportTypedRomClaims(fs.readFileSync(romFile),witness,readDetachedDispatch(javaDir));
        process.stdout.write(JSON.stringify(report,null,2)+"\n");
    }catch(e){console.error("typed ROM claims: "+e.message);process.exitCode=2;}
}
module.exports={reportTypedRomClaims};
