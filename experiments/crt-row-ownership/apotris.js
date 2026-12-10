"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path"),Mod=require("node:module");
const [checkout,input]=process.argv.slice(2),p=path.resolve(checkout,"tools/crt-resource-audit.js"),rom=fs.readFileSync(input);
a.equal(crypto.createHash("sha256").update(rom).digest("hex"),"4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
const ordinary=require(p),baseline=ordinary.closedPlans(rom,true,true);
const observed=new Map();
exports.note=(row,k,owner)=>{
    let page=observed.get(row.tableRow);
    if(!page)observed.set(row.tableRow,page=new Map());
    let sources=page.get(k);
    if(!sources)page.set(k,sources=new Set());
    sources.add(owner);
};
function instrument(src){
    function once(from,to){a.equal(src.split(from).length,2,"owner instrumentation: "+from);src=src.replace(from,to);}
    once('const data=new Map(),add=(a,v)=>data.set(a-row.destination,v),at=a=>w(row.source-ROM+a-row.destination);',
        `let owner="none";const data=new Map(),add=(addr,v)=>{const k=addr-row.destination;
            data.set(k,v);require(${JSON.stringify(__filename)}).note(row,k,owner);},at=a=>w(row.source-ROM+a-row.destination);`);
    once("            if(choices.length===1){",'            owner="timed-frame-duration-duty";if(choices.length===1){');
    once("            for(const base of xoshiroStartupStates(rom,row))",'            owner="xoshiro-state";for(const base of xoshiroStartupStates(rom,row))');
    once("            for(const slot of lastSelectionStartupSlots(rom,row))",'            owner="selection-slot";for(const slot of lastSelectionStartupSlots(rom,row))');
    once("            for(const slot of smoothingShiftStartupSlots(rom,row))",'            owner="smoothing-shift-slot";for(const slot of smoothingShiftStartupSlots(rom,row))');
    once("            for(const base of keyRepeatStartupRecords(rom,row)){",'            owner="key-repeat-record";for(const base of keyRepeatStartupRecords(rom,row)){');
    once("            for(const slot of reentrancy){",'            owner="reentrancy-record";for(const slot of reentrancy){');
    return src;
}
const extra=new Mod(p,module);extra.filename=p;extra.paths=module.paths;
// Preserve the original module's relative imports without a repository write.
extra.require=Mod.createRequire(p);
extra._compile(instrument(fs.readFileSync(p,"utf8")),p);
a.deepEqual(extra.exports.closedPlans(rom,true,true),baseline);
a.equal(ordinary.closedPlans(rom,false).length,0);
const rows=baseline.flatMap(x=>x.rows),row=rows.find(x=>x.partialData),owners=observed.get(row.tableRow);
a.equal(row.bytes,2524);a.equal(row.offsets.length,558);a.equal(owners.size,558);
a.ok(row.offsets.every(k=>owners.has(k)));
const ownerCounts={};
for(const src of owners.values())for(const owner of src)ownerCounts[owner]=(ownerCounts[owner]??0)+1;
a.deepEqual(ownerCounts,{"timed-frame-duration-duty":541,"xoshiro-state":8,"selection-slot":1,
    "smoothing-shift-slot":1,"key-repeat-record":2,"reentrancy-record":5});
const gap=[],categories={zero:0,nonzero:0};
const valueAt=off=>rom.readUInt32LE(row.source-0x08000000+off);
for(let at=0;at<row.bytes;at+=4)if(!owners.has(at)){gap.push(at);categories[valueAt(at)?"nonzero":"zero"]++;}
a.equal(gap.length,73);a.deepEqual(categories,{zero:18,nonzero:55});
const runs=[];
for(const off of gap){
    const cur=runs.at(-1);
    if(cur&&cur.end===off)cur.end+=4;
    else runs.push({start:off,end:off+4});
}
const bool=(row.booleanBytes??[]).map(x=>x[0]);
a.deepEqual(bool,[16,17]);a.ok(bool.every(k=>gap.includes(k&~3)));

// Only a local adjacent literal/use witness inside an already installed
// bank. Ignore every unverified branch, mixed entry, computed pointer and
// anything beyond this pair. A witness is not ownership or global coverage.
const accesses=[];
for(const code of rows.filter(x=>x.bank)){
    const bank=code.bank,ins=new Map(bank.instructions.map(k=>[k.offset,k]));
    const lits=new Map(bank.literals.map((k,i)=>[k,bank.values[i]])),
        entries=new Set([...(bank.entries??[]),...(bank.entryPoints??[])]);
    const src=bank.source-0x08000000;
    for(const [off,i] of ins){
        const next=ins.get(off+i.width);
        if(!next||next.thumb!==i.thumb||next.width!==i.width||
            entries.has((bank.dest+off+i.width)|Number(i.thumb)))continue;
        let pool,kind,width,useOffset,reg;
        if(i.thumb&&i.width===2){
            const op=rom.readUInt16LE(src+off),use=rom.readUInt16LE(src+off+2);
            if((op&0xf800)!==0x4800||(use>>>3&7)!==(op>>>8&7))continue;
            const bits=use&0xf000;
            width=bits===0x6000?4:bits===0x7000?1:bits===0x8000?2:0;
            if(!width)continue;
            pool=((bank.dest+off+4)&~3)-bank.dest+(op&255)*4;
            useOffset=(use>>>6&31)*width;
            kind=use&0x0800?"read":"write";
        }else if(!i.thumb&&i.width===4){
            const op=rom.readUInt32LE(src+off),use=rom.readUInt32LE(src+off+4);
            reg=op>>>12&15;
            if(((op&0xff7f0000)>>>0)!==0xe51f0000||reg>=13||
                (use>>>16&15)!==reg||((use&0xff200000)>>>0)!==0xe5000000)continue;
            pool=off+8+((op&0x800000)?1:-1)*(op&4095);
            useOffset=((use&0x800000)?1:-1)*(use&4095);
            width=use&0x400000?1:4;kind=use&0x100000?"read":"write";
        }else continue;
        const pointer=lits.get(pool);
        if(pointer===undefined)continue;
        const offInRow=pointer+useOffset-row.destination;
        if(offInRow<0||offInRow+width>row.bytes||(width!==1&&offInRow%width))continue;
        const holes=gap.filter(k=>k<offInRow+width&&offInRow<k+4);
        if(holes.length)accesses.push({mode:i.thumb?"thumb":"arm",kind,width,offset:offInRow,holes,
            bank:bank.dest===0x03000000?"IWRAM-startup":"other-proved-bank"});
    }
}
const distinct=[...new Map(accesses.map(k=>[JSON.stringify(k),k])).values()];
a.deepEqual(new Set(distinct.map(k=>[k.mode,k.kind,k.width,k.offset].join(":"))),
    new Set(["thumb:read:1:16","thumb:read:1:17"]));
console.log(JSON.stringify({scope:"owners of fixed public CRT row; no ROM words or runtime claims",
    bytes:row.bytes,wholeWordOwners:ownerCounts,ownedWords:owners.size,unownedWords:gap.length,
    unownedBitClasses:categories,relativeHalfOpenGaps:runs,independentByteOnlyOffsets:bool,
    boundedAdjacentAccessClues:distinct},null,2));
