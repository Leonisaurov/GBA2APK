"use strict";

const {inspect}=require("./thumb-counted-install-audit");
const {sourcePlan}=require("./thumb-counted-copy-source");
const {translateThumb}=require("./arm.js");
const ROM=0x08000000;
const stamp=/^\s*\/\* 0x([0-9a-f]+):/i;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// This opt-in bridge has no user-provided interval. A separately validated
// BIOS asset must consume the very same source bytes, at an independently
// rooted original service site whose lowering survives through emission.
function lower(rom,blocks,boot,assets,ownerSites,installedBanks){
    const rows=[];
    if(!boot||boot.reason||blocks.length>32768)return rows;
    const rooted=new Set(boot.rootedExamples.map(s=>s.key));
    const actual=new Set();
    for(const block of blocks)if(block.aliasOf===undefined)for(let i=1;i<block.lines.length;i++){
        const m=stamp.exec(block.lines[i-1]),op=/^NativeBiosVisual\.apply(\d+)\(g\);$/.exec(block.lines[i].trim());
        if(!m||!op)continue;
        const site=parseInt(m[1],16)+(block.key&1);
        if(ownerSites.get(Number(op[1]))===site&&rooted.has(site))actual.add(Number(op[1]));
    }
    for(const entry of rooted){
        if(!(entry&1))continue;
        const copy=inspect(rom,entry);
        if(!copy)continue;
        const start=entry-1,end=start+20,source=copy.source,bytes=copy.bytes;
        const result={entry,source,bytes,width:copy.width,status:"missing-independent-owner"};
        rows.push(result);
        const owners=assets.map((p,i)=>({p,i})).filter(({p})=>overlap(source,bytes,p.source,p.sourceEnd-p.source));
        if(owners.length!==1)continue;
        const {p:asset,i:owner}=owners[0];
        if(!actual.has(owner)||asset.source!==source||asset.sourceEnd!==source+bytes||asset.direct)continue;
        // Fixed-source CpuFastSet reads one aligned word regardless of its
        // output length. That does not type the bytes after this word.
        if(asset.fast){
            if(bytes!==4||(source&3)||asset.info||asset.data.length||
                (asset.control&0xfff00000)!==0x01000000||
                asset.fill!==rom.readUInt32LE(source-ROM))continue;
        }else if(asset.info||!asset.data.length)continue;
        if(installedBanks.some(b=>Number.isSafeInteger(b.source)&&Number.isSafeInteger(b.bytes)&&
            overlap(source,bytes,b.source,b.bytes))){
            result.status="installed-code-overlap";continue;
        }
        if(assets.some(p=>p.info&&overlap(source,bytes,p.info,8))){
            result.status="asset-metadata-overlap";continue;
        }
        const originalLoad=start+6, opcode=rom.readUInt16LE(originalLoad-ROM);
        const expected=translateThumb(opcode,originalLoad,null);
        const edits=[];
        let rejected=null;
        const speculative=new Set();
        for(const block of blocks){
            if(block.aliasOf===undefined&&block.succs.some(edge=>edge.addr>=source&&edge.addr<source+bytes)){
                rejected="encoded-source-ingress";break;
            }
            if(block.auditLiteralReads?.some(a=>overlap(source,bytes,a,4))){
                rejected="literal-overlap";break;
            }
            const thumb=block.key&1;
            if(block.key>entry&&block.key<end&&(!thumb||block.key!==originalLoad+1)){
                rejected="alternate-entry";break;
            }
            if(block.key===originalLoad+1&&block.auditRoot){
                rejected="alternate-entry";break;
            }
            if(block.aliasOf===undefined&&block.succs.some(edge=>edge.addr>start&&edge.addr<end&&
                (edge.addr!==originalLoad||!edge.thumb||
                  !(edge.auditDirect?.site===start+16&&edge.auditRoute?.kind==="encoded-target"||
                    edge.local&&block.key===entry)))){
                rejected="alternate-ingress";break;
            }
            for(let at=0;at<block.lines.length;at++){
                const m=stamp.exec(block.lines[at]);if(!m)continue;
                const pc=parseInt(m[1],16);
                if(pc<ROM+0xc0||pc>=ROM+rom.length)continue;
                const off=pc-ROM, unit=thumb?2:4;
                if(off+unit>rom.length)continue;
                const raw=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
                const width=thumb&&(raw&0xf800)===0xf000&&off+4<=rom.length?4:unit;
                const pool=thumb?(raw&0xf800)===0x4800?((pc+4)&~3)+4*(raw&255):null:
                    (raw&0x0f3f0000)===0x051f0000?pc+8+((raw&0x00800000)?1:-1)*(raw&4095):null;
                if(pool!==null&&overlap(source,bytes,pool&~3,4)){
                    rejected="literal-overlap";break;
                }
                if(overlap(source,bytes,pc,width)){
                    if(block.auditRoot!=="pointer-scan"||(block.key&~1)<source||
                        (block.key&~1)>=source+bytes){rejected="decoded-overlap";break;}
                    // We retain this pre-existing isolated raw guess, but it
                    // cannot justify a source claim or any executable entry.
                    speculative.add(block.key);
                }
                if(pc===originalLoad&&thumb&&block.aliasOf===undefined){
                    const command=block.lines[at+1]?.trim();
                    const value=rom.readUIntLE(source-ROM,copy.width);
                    const hex=v=>`0x${v.toString(16)}u`;
                    const base=(opcode>>>3)&7,dst=opcode&7;
                    // A preexisting exact first-cell constant fast path may
                    // already be emitted. Preserve it byte-for-byte; only
                    // specialize its original bus-read fallback.
                    const first=`if ((R[${base}]==${hex(source)})) { R[${dst}]=${hex(value)}; } else { ${expected} }`;
                    if(command!==expected&&command!==first){rejected="load-not-stock";break;}
                    edits.push([block,at+1,command]);
                }
            }
            if(rejected)break;
        }
        if(rejected||!edits.length){result.status=rejected??"missing-load";continue;}
        const claim={start:source,bytes,owner:"guarded-bios-asset",type:"immutable-copy-source"};
        const plan=sourcePlan(rom,entry,{claims:[claim],protectedRanges:[]});
        if(plan.status!=="guarded-source-plan"){result.status=plan.reason;continue;}
        const lowered=plan.lower(expected,originalLoad+1);
        if(lowered===expected){result.status="load-not-exact";continue;}
        for(const [block,line,command] of edits)block.lines[line]=`  ${command.replace(expected,lowered)}`;
        result.status="guarded-source-reads";
        result.owner=ownerSites.get(owner);
        result.sites=edits.length;
        result.retainedSpeculativeBlocks=speculative.size;
    }
    return rows;
}
module.exports={lower};
