"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {translateThumb}=require("../arm.js"),{inspect}=require("../thumb-bl-continuation-witness.js");
const B=0x08000000,tmp=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-bl-local-")),root=path.resolve(__dirname,"..");
const stock=(op,site,next=null)=>"  "+translateThumb(op,site,next).replace(/goto gba_dispatch;/g,"return;");
const line=(op,at,next=null)=>[`  /* 0x${at.toString(16)}: fixture */`,stock(op,at,next)];
const encoded=(site,dest)=>{
    const gap=dest-site-4;
    return [0xf000|(gap>>12&2047),0xf800|(gap>>1&2047)];
};
function fixture(backward,leaf){
    const rom=Buffer.alloc(0x900);
    const start=B+(backward?0x696:0x140),site=start+2, dest=B+(backward?0x27a:0x472);
    const [hi,lo]=encoded(site,dest),h=(p,v)=>rom.writeUInt16LE(v,p-B),w=(p,v)=>rom.writeUInt32LE(v>>>0,p-B);
    w(B,0xea00002e);rom[0xb2]=0x96;
    w(B+0xc0,0xe59f3000);w(B+0xc4,0xe12fff13);w(B+0xc8,start+1);
    h(start,0x46c0);h(site,hi);h(site+2,lo);h(site+4,0xe7fe);
    leaf.forEach((op,i)=>h(dest+2*i,op));
    const call={addr:dest,thumb:true,auditDirect:{from:start+1,site},auditRoute:{kind:"encoded-target",condition:null}};
    const successor={addr:site+4,thumb:true,local:true,directThumbReturn:true};
    const source={key:start+1,lines:[...line(0x46c0,start),...line(hi,site,lo)],succs:[call,successor]};
    const callee={key:dest+1,lines:leaf.flatMap((op,i)=>line(op,dest+2*i)),succs:[]};
    const inventory=new Map([[source.key,source],[callee.key,callee]]);
    return {rom,site,dest,source,callee,successor,call,inventory};
}
function copyMutation(reason,change){
    const f=fixture(false,[0x4673,0x4718]);change(f);
    assert.equal(inspect(f.rom,f).reason,reason);
}
function checkLive(f,layout,cap){
    // Instrument only the test subprocess. This wraps a real CLI call and
    // snapshots the same pre-output objects a planner would consume.
    const s=path.join(root,"recompiler.js"),cart=path.join(tmp,"cart"+layout+".gba");
    const report=path.join(tmp,"report-"+layout+"-"+cap),out=report+"-java";
    fs.writeFileSync(cart,f.rom);
    const script=`
        const fs=require("node:fs"),Module=require("node:module"),path=require("node:path");
        const [file,cart,cap,out,report,physical]=process.argv.slice(1);
        const raw=fs.readFileSync(file,"utf8"),mark='  drain(top,undefined,"entry-and-proven-roots");';
        if(raw.split(mark).length!==2)throw Error("pre-output hook drift");
        const patch=\`
            {
               const inventory=new Map(blocks.map(b=>[b.key,b]));
               const source=inventory.get(\${Number(physical)-1});
               const site=\${Number(physical)};
               const successor=source?.succs.find(e=>e.addr===site+4&&e.local===true);
               const witness=require("./thumb-bl-continuation-witness.js").inspect(rom,{source,successor,site,inventory,erasedTail});
               require("node:fs").writeFileSync(\${JSON.stringify(report)},JSON.stringify(witness));
            }
        \`;
        const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));
        process.argv=[process.execPath,file,cart,cap,"--java-dir",out,"--no-cartridge","--profile",
            path.join(path.dirname(file),"profile-empty.json"),"--audit",report+".audit"];
        m._compile(raw.replace(mark,mark+patch),file);
    `;
    execFileSync(process.execPath,["-e",script,s,cart,String(cap),out,report,String(f.site)],{stdio:"pipe"});
    const row=JSON.parse(fs.readFileSync(report,"utf8"));
    assert.equal(row.status,cap===2?"potential":"closed-return",JSON.stringify(row));
    assert.equal(row.lr,f.site+5);
    assert.equal(row.target,f.dest+1);
}
try{
    for(const backward of [false,true]){
        const f=fixture(backward,backward?[0x4673,0x4699,0x46cf]:[0x46c0,0x4770]);
        const before=JSON.stringify([...f.inventory]),bytes=Buffer.from(f.rom);
        const r=inspect(f.rom,f);
        assert.deepEqual(r,{source:f.source.key,site:f.site,target:f.dest+1,resume:f.site+5,lr:f.site+5,
            admission:false,status:"closed-return",returnSite:f.dest+(backward?4:2),returnRegister:backward?9:14,
            mechanism:backward?"mov-pc":"bx"});
        assert.equal(JSON.stringify([...f.inventory]),before);assert.deepEqual(f.rom,bytes);
        for(const cap of [2,24])checkLive(f,Number(backward),cap);
    }
    for(const [reason,fn] of [
        ["caller-inventory",f=>{f.inventory.set(f.source.key,{...f.source});}],
        ["caller-inventory",f=>{f.source.auditRoot="pointer-scan";}],
        ["original-pair",f=>{f.rom.writeUInt16LE(0xe000,f.site+2-B);}],
        ["target-or-resume",f=>{f.rom.writeUInt16LE(0xf800,f.dest-B);}],
        ["target-or-resume",f=>{f.rom.writeUInt16LE(0xf800,f.site+4-B);}],
        ["emitted-call",f=>{f.source.lines[3]=f.source.lines[3].replace(String(f.site+5),String(f.site+7));}],
        ["emitted-call",f=>{f.source.lines[3]=f.source.lines[3].replace(/R\[15\] = 0x[0-9a-f]+;/,"R[15] = 0x08000600;");}],
        ["emitted-call",f=>{f.source.lines[3]=f.source.lines[3].replace(" return;"," R[14] = 0; return;");}],
        ["caller-layout",f=>{f.source.lines[0]=f.source.lines[2];}],
        ["caller-inventory",f=>{f.source.continuation={addr:f.site+4,returns:true};}],
        ["exact-successors",f=>{f.successor={...f.successor};}],
        ["exact-successors",f=>{f.successor.addr+=2;}],
        ["exact-successors",f=>{f.source.succs.push({...f.successor,directThumbReturn:false});}],
        ["exact-successors",f=>{f.source.succs.push({...f.call,addr:f.dest+2});}],
        ["exact-successors",f=>{f.call.auditRoute.kind="pc-derived";}],
        ["exact-successors",f=>{f.call.auditDirect.site-=2;}],
        ["exact-successors",f=>{f.call.thumb=false;}],
        ["callee-not-admitted",f=>{f.inventory.delete(f.callee.key);}],
        ["callee-not-admitted",f=>{f.callee.aliasOf=f.source.key;}],
        ["leaf-emission",f=>{f.callee.lines[1]="  R[3] = R[0];";}],
        ["leaf-layout",f=>{f.callee.lines[0]=f.callee.lines[2];}],
        ["leaf-budget-or-layout",f=>{f.callee.lines.push("  R[14] = 0;");}],
    ])copyMutation(reason,fn);
    for(const [leaf,reason] of [
        [[0x4673,0x4603,0x4718],"unbound-return"], // r3 receives unknown r0
        [[0x469e,0x4770],"unbound-return"], // LR receives unknown r3
        [[0x46c0,0x4720],"unbound-return"], // untracked BX r4
        [[0x4673,0xd000,0x4718],"unsupported-leaf-opcode"],
        [[0xb500,0xbd00],"unsupported-leaf-opcode"],
        [[0x46c0],"no-return"],
    ]){
        const f=fixture(false,leaf),r=inspect(f.rom,f);
        assert.equal(r.status,"potential");assert.equal(r.reason,reason);
    }
    console.log("PASS Thumb BL local witnesses: 4 stock CLI runs, exact pair/link/return, 28 controls, no admission");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
