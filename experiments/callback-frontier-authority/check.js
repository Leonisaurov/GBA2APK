"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),cp=require("node:child_process");
const root=path.resolve(__dirname,"../.."),w=fs.mkdtempSync(path.join(os.tmpdir(),"callback-frontier-"));
const {analyze}=require(path.join(root,"tools/rooted-rom-cfg"));
const BOOT=0x08000000;
function fixture(offset,variant){
    const rom=Buffer.alloc(0x1000),base=BOOT+offset,
        boot=base+0xc4, publish=base+(offset?0x192:0x180),
        get=base+(offset?0x124:0x240), target=base+0x302,
        slot=offset?0x03000124:0x02000140,space=offset?slot-12:slot;
    const h=(p,v)=>rom.writeUInt16LE(v,p-BOOT),word=(p,v)=>rom.writeUInt32LE(v>>>0,p-BOOT);
    const b=(p,to)=>h(p,0xe000|((to-p-4)>>1&2047));
    const literal=(at,r,pool,v)=>{
        const words=(pool-((at+4)&~3))/4;
        a.ok(words>=0&&words<=255&&Number.isInteger(words));
        h(at,0x4800|r<<8|words);word(pool,v);
    };
    const to=variant==="unrooted"?target:publish;
    word(BOOT,0xea000000|((boot-BOOT-8)>>2&0xffffff));
    word(boot,0xe59fc000);word(boot+4,0xe12fff1c);word(boot+8,to|1);
    const ptr=offset?4:1, value=offset?7:0, dest=offset?2:0, readBase=offset?3:1;
    const writerRam=variant==="bad-ram"?0x03007ff8:space,
        loadedRam=variant==="bad-ram"?0x03007ff8:variant==="wrong-slot"?slot+4:slot;
    const ptrAt=offset?publish+2:publish,ptrPool=base+0x360,cbAt=offset?publish:publish+2,cbPool=ptrPool+4;
    literal(ptrAt,ptr,ptrPool,writerRam);
    literal(cbAt,value,cbPool,variant==="arm-target"?target&~3:target|1);
    h(publish+4,(variant==="partial-write"?0x7000:0x6000)|((slot-space)/4)<<6|ptr<<3|value);
    if(variant==="wrong-jump")b(publish+6,get+2);else b(publish+6,get);
    literal(get,readBase,base+0x350,loadedRam);
    h(get+2,0x6800|readBase<<3|dest);h(get+4,0x2800|dest<<8);
    h(get+6,(variant==="wrong-guard"?0xd100:0xd000)|1);
    h(get+8,0x4700|(variant==="wrong-register"?(dest^1):dest)<<3);
    b(get+12,get+12);
    h(target,variant==="dangling-thumb"?0xf000:0x4770);
    // Additional emitted pointer-only code is not part of the rooted proof.
    const row=(key,sites,more={})=>({key,lines:sites.map(p=>"  /* 0x"+p.toString(16)+": independently emitted */"),...more});
    const blocks=[row(boot,[boot,boot+4]),row(publish|1,[publish,publish+2,publish+4,publish+6]),
        row(get|1,[get,get+2,get+4,get+6,get+8],variant==="pointer-only-reader"?{auditRoot:"pointer-scan"}:{}),
        row(target|1,[target])];
    if(variant==="unseen-reader")blocks.pop(),blocks.pop(),blocks.push(row(target|1,[target]));
    return {rom,root:boot,blocks,expected:{start:publish|1,publish:(publish+4)|1,read:(get+2)|1,
        from:(get+8)|1,key:target|1,slot,kind:"ordered-thumb-slot-publication",admission:false}};
}
try{
    for(const offset of [0,0x424]){
        for(const variant of ["positive","unrooted","bad-ram","wrong-slot","arm-target","partial-write","wrong-jump",
            "wrong-guard","wrong-register","dangling-thumb","unseen-reader","pointer-only-reader"]){
            const {rom,root:entry,blocks,expected}=fixture(offset,variant);
            const r=analyze(rom,entry,blocks,{observePublishedSlots:true,sparseInventory:!!offset});
            a.equal(r.admission,false);
            a.deepEqual(r.slotPublicationExamples,variant==="positive"?[expected]:[]);
            a.equal(r.slotPublicationCandidates,r.slotPublicationExamples.length);
            if(variant==="positive"){
                // Actual CLI decodes the independent fixture; the diagnostic
                // cannot change even one generated Java byte or audit route.
                const toy=path.join(w,offset+".gba");fs.writeFileSync(toy,rom);
                const baseline=()=>["--audit-rooted-rom-cfg","--audit-rooted-sparse-inventory"];
                const emit=(scope,flags)=>{
                    const dir=path.join(w,scope),out=dir+".json";
                    cp.execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),toy,"48",
                        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge",
                        "--java-dir",dir,"--audit",out,...flags],{stdio:"pipe"});
                    return {dir,report:JSON.parse(fs.readFileSync(out))};
                };
                const x=emit("off-"+offset,baseline()),y=emit("on-"+offset,[...baseline(),"--audit-rooted-slot-publication"]);
                const got=y.report.codeDiscovery.rootedRomCfg;
                a.deepEqual(got.slotPublicationExamples,[expected]);
                delete got.slotPublicationCandidates;delete got.slotPublicationExamples;
                a.deepEqual(x.report,y.report);
                a.deepEqual(fs.readdirSync(x.dir),fs.readdirSync(y.dir));
                for(const file of fs.readdirSync(x.dir))
                    a.deepEqual(fs.readFileSync(path.join(x.dir,file)),fs.readFileSync(path.join(y.dir,file)));
            }
        }
    }
    console.log("THUMB_SLOT_PUBLICATION_ROOTED_TWO_LAYOUTS_NEGATIVES_INERT_CLI_OK");
}finally{fs.rmSync(w,{recursive:true,force:true});}
