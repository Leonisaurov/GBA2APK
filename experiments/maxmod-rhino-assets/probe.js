"use strict";
// The same test compiler driver runs in Node and behind Factory's staged
// recompiler.js facade. It explicitly exercises the lazy Maxmod modules
// without claiming whole-ROM owner discovery for this synthetic resource.
const fs=require("node:fs"),path=require("node:path");
const maxmod=require("./maxmod-mas-rows");
const base=0x08000000,len=0x900,raw=fs.readFileSync(process.argv[2]);
const out=typeof process.execPath==="string"?process.argv[3]:"generated";
const owners=[{address:base+0x230,bytes:304},{address:base+0x460,bytes:304},{address:base+0x6a0,bytes:304}];
const valid=maxmod.compileOwnedModules(raw,owners);
if(valid.length!==2||raw.length!==len)throw Error("wrong admitted owners");
const diagnostics=[];
try {
    maxmod.compileEventModule(raw,0x6a0,0x6a0+304,base+0x6a0,{allowAlignedTail:true});
    throw Error("bad asset accepted");
} catch(e) {
    if(e.offset!==1||e.message!=="MAS pattern +0x1: mask reuse before a local definition")throw e;
    diagnostics.push({offset:e.offset,message:e.message});
}
for(let i=0;i<2;i++){
    const pattern=valid[i].patterns[0],a=pattern.rows[0].events[0],b=pattern.rows[1].events[0];
    if(a.fields.note.value!==61+i||b.fields.note.value!==254||b.fields.mask!==undefined||
        b.fields.instrument!==undefined||b.next!==pattern.rows[1].events[1].fields.control.address)
        throw Error("failed typed event or cached mask/cut cursor");
    diagnostics.push({body:valid[i].body,notes:[a.fields.note,b.fields.note],cursor:b.next});
}
const bank={source:base+0x100,dest:0x03000300,bytes:0x20};
const owner={bankSlot:0x03001000,bankCountSlot:0x03001008,bankAddress:base+0x160,moduleCount:3,modules:owners};
const site={bankSource:bank.source,bankDest:bank.dest,offset:4,romAddress:bank.source+4,address:bank.dest+4,
    field:"note",pointerReg:9,delta:0,destination:2,writeback:1,condition:14};
const plan=maxmod.prepareOwnedEventSites(raw,[owner],[site],out);
const route=maxmod.copiedEventLowering(plan,bank,{thumb:false,width:4,offset:4});
if(plan.size!==1||!route||route.assignment.indexOf("R[9]+=1")<0)throw Error("missing proved typed reader");
if(maxmod.copiedEventLowering(plan,{source:bank.source+4,dest:bank.dest,bytes:bank.bytes},{thumb:false,width:4,offset:4}))
    throw Error("wrong source accepted");
fs.writeFileSync(path.join(out,"report.json"),JSON.stringify({diagnostics,route})+"\n");
