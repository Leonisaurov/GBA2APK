"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),Module=require("node:module"),path=require("node:path");
const cp=require("node:child_process"),os=require("node:os"),{prove}=require("./proof");
const ROM=0x08000000,root=path.resolve(__dirname,"../..");
const inspectorModule=path.join(root,"tools","local-arm-dispatch.js");
// Reuse the exact existing local verifier, but never call its raw scan.
const m=new Module(inspectorModule,module);m.filename=inspectorModule;
m.paths=Module._nodeModulePaths(path.dirname(inspectorModule));
m._compile(fs.readFileSync(inspectorModule,"utf8")+"\nexports.holdoutInspectAt=armSwitchAt;",inspectorModule);
const inspectAt=m.exports.holdoutInspectAt;
function fixture({shift=0,byte=false,alternate=false,dormant=false,unknown=false,earlySwitch=false}={}){
    const b=Buffer.alloc(0x500),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    const branch=(p,to,cond=14)=>w(p,(cond<<28)|0x0a000000|(((to-p-8)>>2)&0xffffff));
    b.writeUInt32LE((0xea000000|((0xc0+shift-8)>>2))>>>0);b[0xb2]=0x96;
    w(0xc0,0xe3570000);branch(0xc4,0x300,0);
    w(0xc8,0xe3570001);branch(0xcc,0x320,0);
    w(0xd0,0xe3570002);
    branch(0xd4,alternate?0x10c:unknown?0x360:0x340,0);
    branch(0xd8,dormant?0x340:0x100);
    if(earlySwitch){
        branch(0xc4,0x100,0);
        branch(0xcc,0x300,0);
        branch(0xd4,0x320,0);
        branch(0xd8,0x340);
    }
    w(0x100,0xe59f6078);w(0x180,ROM+0x200+shift); // materialize true ROM base
    w(0x104,0xe3520001);branch(0x108,0x340,8);
    w(0x10c,byte?0xe7d60002:0xe796f102);
    if(byte){
        w(0x110,0xe08ff100);
        b[0x200+shift]=(0x300-0x118)/4;
        b[0x201+shift]=(0x320-0x118)/4;
    }else{
        w(0x200,ROM+0x300+shift);
        w(0x204,ROM+0x320+shift);
    }
    for(const [p,v] of [[0x300,14],[0x320,29],[0x340,61]]){
        w(p,0xe3a00000|v);branch(p+4,p+4);
    }
    w(0x360,0xe12fff1b); // live unresolved BX r11 when selected
    if(dormant)w(0x380,ROM+0x100+shift); // actual Phase B speculative discovery
    return b;
}
function readFixtureGraph(b,work,name,budget=400){
    const inPath=path.join(work,name+".gba"),out=path.join(work,name+"-out"),receipt=path.join(work,name+".json");
    fs.writeFileSync(inPath,b);
    cp.execFileSync(process.execPath,[path.join(__dirname,"capture.js"),inPath,out,
        path.join(root,"tools","profile-empty.json"),path.join(work,name+"-audit.json"),receipt,String(budget)],{stdio:"pipe"});
    const {entry,early,blocks,pending}=JSON.parse(fs.readFileSync(receipt,"utf8")),earlyKeys=new Set(early);
    const byKey=new Map(),edges=[],seenEdges=new Set();
    let add=(from,to,kind)=>{
        const id=[from,to,kind].join(":");
        if(!seenEdges.has(id)){seenEdges.add(id);edges.push({from,to,kind});}
    };
    for(const block of blocks){
        if(block.aliasOf!==undefined)continue;
        const thumb=block.key&1,width=thumb?2:4;
        const instructions=block.lines.map(line=>/^\s*\/\* 0x([0-9a-f]+):/i.exec(line)?.[1]).filter(Boolean)
            .map(hex=>parseInt(hex,16)|thumb);
        for(const key of instructions){
            if(byKey.has(key))continue; // first actual decoder receipt
            const off=(key&~1)-ROM,origin=earlyKeys.has(block.key)?"rooted":"speculative";
            const op=thumb?b.readUInt16LE(off):b.readUInt32LE(off);
            byKey.set(key,{key,op,origin,unresolved:block.auditExit?.site===(key&~1)});
        }
        for(let i=0;i+1<instructions.length;i++)if(earlyKeys.has(block.key)&&instructions[i+1]===instructions[i]+width)
            add(instructions[i],instructions[i+1],"sequential");
        const last=instructions[instructions.length-1];
        if(earlyKeys.has(block.key)&&last!==undefined&&block.continuation?.addr===(last&~1)+width)
            add(last,last+width,"sequential");
        for(const edge of block.succs){
            if(!edge.auditDirect||edge.auditRoute?.kind!=="encoded-target")continue;
            add(edge.auditDirect.site|thumb,(edge.addr&~1)|Number(edge.thumb),"branch");
        }
    }
    return {entry,sites:[...byKey.values()],edges:edges.filter(e=>byKey.has(e.from)&&byKey.has(e.to)),
        pending:pending.map(x=>x.target),phase:"closed-decoder-transcript"};
}
function checked(b,receipt){
    let probes=0;
    const result=prove(b,receipt,(view,offset)=>{probes++;return inspectAt(view,offset);});
    return {result,probes};
}
const work=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cfg-switch-proof."));
try{
    for(const [shift,byte] of [[0,false],[0x40,true]]){
        const b=fixture({shift,byte}),capture=readFixtureGraph(b,work,byte?"byte":"word"),site=ROM+shift+0x10c;
        // Reject use of a whole ROM map or reader sequence; inspector only
        // sees decodable load sites collected so far.
        const {result,probes}=checked(b,capture);
        assert.deepEqual(result.admitted,[{site,kind:byte?"relative-byte":"absolute-word",
            targets:[ROM+0x300+shift,ROM+0x320+shift],conditionalUnknownsRemain:true}]);
        assert.equal(probes,1);assert.equal(result.defaultReady,false);
        const clone=()=>JSON.parse(JSON.stringify(capture));
        const pending=clone();pending.pending.push(ROM+0x320+shift);
        assert.equal(checked(b,pending).result.blocked[0]?.reason,"budget-truncated-target");
        const spec=clone();spec.sites.find(x=>x.key===ROM+0x320+shift).origin="speculative";
        assert.equal(checked(b,spec).result.blocked[0]?.reason,"target-not-rooted");
        const declaredTarget=clone();
        declaredTarget.sites.find(x=>x.key===ROM+0x320+shift).origin="declared";
        assert.equal(checked(b,declaredTarget).result.blocked[0]?.reason,"target-not-rooted");
        const crossMode=clone();
        crossMode.sites.push({key:site|1,op:b.readUInt16LE(site-ROM),origin:"speculative"});
        assert.equal(checked(b,crossMode).result.blocked[0]?.reason,"mixed-isa-overlap");
        const declared=clone();declared.declaredEntries=[site];
        assert.equal(checked(b,declared).result.blocked[0]?.reason,"declared-interior");
        const incomplete=clone();incomplete.phase="paged-uncertain";
        assert.equal(checked(b,incomplete).result.status,"uncertain-decoder-scope");
        const stale=clone();stale.sites.find(x=>x.key===site).op^=1;
        assert.equal(checked(b,stale).result.status,"inconsistent-decoder-receipt");
        const wrong=clone();wrong.edges.push({from:ROM+0xc0+shift,to:site,kind:"branch"});
        assert.equal(checked(b,wrong).result.status,"unverified-edge-receipt");
    }
    const vb=fixture({alternate:true}),v=readFixtureGraph(vb,work,"alternate");
    assert.equal(checked(vb,v).result.blocked[0]?.reason,"alternate-interior-edge");
    const db=fixture({dormant:true}),dg=readFixtureGraph(db,work,"dormant");
    assert.equal(dg.sites.find(x=>x.key===ROM+0x10c)?.origin,"speculative");
    assert.equal(checked(db,dg).probes,0);
    const tb=fixture({earlySwitch:true}),tg=readFixtureGraph(tb,work,"budget",3);
    assert.ok(tg.pending.includes(ROM+0x300)||tg.pending.includes(ROM+0x320));
    assert.equal(checked(tb,tg).result.blocked[0]?.reason,"budget-truncated-target");
    const ub=fixture({unknown:true}),u=readFixtureGraph(ub,work,"unknown"),un=checked(ub,u).result;
    assert.equal(un.admitted.length,1);
    assert.ok(un.unresolved.includes(ROM+0x360));assert.equal(un.defaultReady,false);
    console.log("PASS two actual CFG-rooted ARM decoder receipts, relocated byte/word, real interior/speculative/unknown controls; no raw scan");
}finally{fs.rmSync(work,{recursive:true,force:true});}
