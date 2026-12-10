"use strict";
// Compile-only regression: inject certificates at native text discovery,
// never any data or instructions from a real cartridge.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),t=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const tools=process.env.GBA_TEST_TOOLS??path.join(__dirname,"..");
const B=0x08000000,addr=o=>B+o,at=0x900,boundary=at+8;
const source=Buffer.alloc(0x2000,255),W=(r,p,v)=>r.writeUInt32LE(v>>>0,p),
    BRA=(r,p,q)=>W(r,p,0xea000000|(((q-p-8)>>2)&0xffffff));
const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-name-typed-seeds-"));
const loader=path.join(root,"preload.cjs");
// Preserve production discovery, Java generation and role fence. Only
// substitute the output of the independently tested native name proof.
fs.writeFileSync(loader,[
    'const fs=require("node:fs"),p=require("node:path"),root=process.env.GBA_TEST_TOOLS;',
    'const menu=require(p.join(root,"menu-text-lowering.js"));',
    'const old=menu.prepare;',
    'menu.prepare=(...args)=>{const result=old(...args);',
    '(result.backgroundMessageScopes??=[]).push({expand:0,admitted:[],rows:[{defaultSpans:[['+addr(at)+','+addr(at+5)+']]}]});',
    'result.finalizeBackgroundMessageSources??=()=>{};',
    'return result;};',
    'const role=require(p.join(root,"cart-interval-fence.js")),make=role.cartridgeFence;',
    'const fences=[];role.cartridgeFence=(...args)=>{const f=make(...args);fences.push(f);return f;};',
    'process.on("exit",()=>fs.writeFileSync(process.env.GBA_TEST_FENCES,JSON.stringify(fences.map(f=>',
    '[f.intersects('+addr(at)+',5),f.intersects('+addr(at-4)+',4),f.intersects('+addr(boundary)+',4)]))));'
].join("\n"));
BRA(source,0,0xc0);W(source,0xc0,0xe12fff1e);
W(source,at-4,0xe1a00000);W(source,at,0xe1a00000);source[at+4]=255;
W(source,boundary,0xe12fff1e);
W(source,0x600,addr(at));W(source,0x604,addr(at-4));W(source,0x608,addr(boundary));
const raw=Buffer.from(source);
// An explicit branch from the cartridge entry has a stronger role
// than the speculative address occurrence; its fence defeats text.
const direct=Buffer.from(source);BRA(direct,0xc0,at);
// An authoritative path can also fall through into the data.
const directFallthrough=Buffer.from(source);BRA(directFallthrough,0xc0,at-4);
function compile(name,rom){
    const file=path.join(root,name+".gba"),audit=path.join(root,name+".json"),log=path.join(root,name+".fence");
    fs.writeFileSync(file,rom);
    const args=["--max-old-space-size=320","--require",loader,path.join(tools,"recompiler.js"),file,"1200",
        "--java-dir",path.join(root,name),"--profile",path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",audit,
        "--audit-pointer-targets",[at,at-4,boundary].map(o=>"0x"+addr(o).toString(16)).join(",")];
    execFileSync(process.execPath,args,{env:{...process.env,GBA_TEST_TOOLS:tools,GBA_TEST_FENCES:log},stdio:"pipe",timeout:15000});
    const result=JSON.parse(fs.readFileSync(audit,"utf8")),rows=(result.codeDiscovery.pointerSchedule??result.pointerSchedule).targets;
    return {rows,role:JSON.parse(fs.readFileSync(log,"utf8"))};
}
try{
    const guessed=compile("speculative",raw),authoritative=compile("direct",direct),
        fallthrough=compile("direct-fallthrough",directFallthrough);
    const cooked=x=>x.rows.map(r=>[r.rawAttempts,r.emitted]);
    t.deepEqual(cooked(guessed),[[0,false],[1,true],[1,true]]);
    t.deepEqual(cooked(authoritative),[[0,true],[1,true],[1,true]]);
    t.deepEqual(cooked(fallthrough),[[0,false],[1,true],[1,true]]);
    t.deepEqual(guessed.role,[[false,true,true]]);
    t.deepEqual(authoritative.role,[[true,true,true]]);
    t.deepEqual(fallthrough.role,[[true,true,true]]);
    console.log("PASS synthetic typed name spans suppress naked ARM starts and guessed fall-through, never authoritative targets");
}finally{fs.rmSync(root,{recursive:true,force:true});}
