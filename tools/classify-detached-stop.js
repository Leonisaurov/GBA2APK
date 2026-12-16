"use strict";

// Classify a bounded JVM failure, rather than treating all missing code/data
// as an instruction decoder or address-space budget problem. The supplied
// log and audit must come from the same invocation/input; there is no identity
// receipt in a JVM exception. Do not include trace bytes or copy raw log text.
const fs=require("node:fs");
const known=/^Exception in thread "main" java\.lang\.IllegalStateException: (.+?) PC=([a-f0-9]{1,8}) modo=(ARM|Thumb) CPSR=[a-f0-9]{1,8} historial=/;
const hex=n=>"0x"+n.toString(16).padStart(8,"0");
const reasons=new Set(["budget-truncated","decoder-rejected","discarded"]);
function classify(log,audit=null){
    if(typeof log!=="string")throw new Error("expected JVM log text");
    if(audit!==null&&(audit.version!==1||audit.completeGameProven!==false))
        throw new Error("expected a static AOT audit");
    const lines=log.split(/\r?\n/);
    const entries=lines.map((line,index)=>({m:known.exec(line),index})).filter(x=>
        x.m&&lines[x.index+1]?.startsWith("\tat com.gba2apk.game.Game.unsupported("));
    const claims={scope:"JVM stop only; audit and log identity not authenticated",
        detachedReady:lines.includes("GBA2APK_DETACHED_READY"),certifiesCompatibility:false};
    if(entries.length!==1)return {...claims,classification:entries.length?"multiple-stops":"no-recognized-stop"};
    const [{m,index}]=entries;
    const [,label,at,mode]=m,pc=Number.parseInt(at,16);
    if(pc%(mode==="ARM"?4:2)!==0)return {...claims,classification:"unaligned-stop"};
    const key=pc+Number(mode==="Thumb"),place={pc:hex(pc),key:hex(key),mode};
    const read=/^lectura de cartucho no traducida: 0x([a-f0-9]{1,8})$/.exec(label);
    if(read){
        const access=Number.parseInt(read[1],16);
        const stack=lines.slice(index+1,index+40);
        const bios=stack.some(l=>/^\tat com\.gba2apk\.game\.Game\.swi\(/.test(l));
        // Java reports the translated block's entry, not the individual
        // instruction PC. Require an audit link to that exact Thumb block
        // as well as a unique matching unrepresented source interval.
        const rows=audit?.gnuStartupWordCopies?.rows;
        if(!bios&&mode==="Thumb"&&Array.isArray(rows)){
            const parents=rows.filter(r=>r&&Number.isInteger(r.source)&&Number.isInteger(r.bytes)
                &&r.source>=0x08000000&&r.bytes>0&&r.bytes<=0x0a000000-r.source
                &&(r.source%4)===0&&(r.bytes%4)===0
                &&access>=r.source&&access<r.source+r.bytes
                &&Array.isArray(r.loadBlockKeys)&&r.loadBlockKeys.includes(key));
            if(parents.length===1){
                const r=parents[0];
                if(["data","iwram","ewram"].includes(r.section)&&r.representedBytes===0
                    &&r.unrepresentedBytes===r.bytes)
                    return {...claims,...place,classification:"gnu-startup-source-unrepresented",
                        address:hex(access),section:r.section,sourceOffset:access-r.source,sectionBytes:r.bytes};
            }
        }
        return {...claims,...place,classification:bios?"bios-cart-data-untranslated":"cart-data-untranslated",
            address:hex(access)};
    }
    if(label==="lectura de opcode CRT traducido")
        return {...claims,...place,classification:"translated-ram-opcode-read-as-data"};
    if(label!=="bloque sin traducir")
        return {...claims,...place,classification:"other-guest-stop"};
    const exact=new Set();
    if(audit){
        for(const e of audit.coverage?.missingRoutes?.examples??[])
            if(e.target===key&&reasons.has(e.reason))exact.add(e.reason);
        for(const e of audit.coverage?.directBudgetFrontier?.examples??[])
            if(e.target===key)exact.add("budget-truncated");
        for(const e of audit.examples?.rejectedDecoderTargets??[])
            if(e.target===key)exact.add("decoder-rejected");
    }
    let classification="block-missing-unclassified";
    if(exact.size===1)classification=Array.from(exact)[0];
    else if(exact.size>1)classification="conflicting-audit-samples";
    const region=pc>>>24;
    return {...claims,...place,classification,domain:region===2?"ewram":region===3?"iwram":
        region>=8&&region<=13?"cartridge":"other",auditSamplesProvided:audit!==null};
}
if(require.main===module){
    try{
        const argv=process.argv.slice(2);
        if(!argv.length||argv.length>2)throw Error("usage: node tools/classify-detached-stop.js JVM.log [audit.json]");
        for(const f of argv) if(fs.statSync(f).size>16*1024*1024)throw Error("input exceeds size limit");
        const [log,report]=argv.map(f=>fs.readFileSync(f,"utf8"));
        process.stdout.write(JSON.stringify(classify(log,report?JSON.parse(report):null),null,2)+"\n");
    }catch(e){
        console.error(e.message);
        process.exitCode=2;
    }
}
module.exports={classify};
