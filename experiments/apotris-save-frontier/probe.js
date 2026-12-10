"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    crypto=require("node:crypto"),Module=require("node:module");
const [rom,out]=process.argv.slice(2).map(p=>path.resolve(p));
const repo=path.resolve(__dirname,"../.."),cli=path.join(repo,"tools/recompiler.js");
const hash=crypto.createHash("sha256").update(fs.readFileSync(rom)).digest("hex");
assert.equal(hash,"4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
const target=0x08023a71, source=0x08022241, site=0x0802225e;
const attempts="__frontierAttempts";
const pre=`let ${attempts}=0;
function buildBlockTop(addr, thumb, queue, auditRoot, rootedSwitchRoot=false) {
  if(keyAt(addr,thumb)===${target})${attempts}++;`;
const stop=`  drain(top,undefined,"entry-and-proven-roots");
  require(${JSON.stringify(__filename)}).finishFrontier({
    blocks,top,entryTarget,abiCallbacks,pendingDirectAtLimit,visited,discarded,keyAt,
    romU16,thumbFlow,profile,maxBlocks,attempts:${attempts}
  },${JSON.stringify(out)});
  process.exit(0);`;
const before="function buildBlockTop(addr, thumb, queue, auditRoot, rootedSwitchRoot=false) {";
const after='  drain(top,undefined,"entry-and-proven-roots");';
function once(s,at,change){
    assert.equal(s.split(at).length,2,"expected one diagnostic hook");
    return s.replace(at,change);
}
exports.finishFrontier=function(q,output){
    const {blocks,top,entryTarget,abiCallbacks,pendingDirectAtLimit,visited,discarded,keyAt,
        romU16,thumbFlow,profile,maxBlocks,attempts}=q;
    const map=new Map(blocks.map(b=>[b.key,b]));
    function search(starts,withHints){
        const prev=new Map(starts.map(key=>[key,null])),todo=[...starts];
        for(let i=0;i<todo.length;i++){
            const from=todo[i],b=map.get(from);
            if(!b)continue;
            for(const e of b.succs){
                const to=keyAt(e.addr,e.thumb),isContinuation=b.continuation?.addr===e.addr;
                if(!e.auditDirect&&!isContinuation&&!withHints)continue;
                if(prev.has(to)||!map.has(to))continue;
                prev.set(to,{from,to,site:e.auditDirect?.site??null,
                    receipt:e.auditRoute?.kind??(isContinuation?"emitted-continuation":"unattributed-successor")});
                todo.push(to);
            }
        }
        const route=(to)=>{
            if(!prev.has(to))return null;
            const words=[];
            for(let e=prev.get(to);e;e=prev.get(e.from))words.push(e);
            return words.reverse();
        };
        return {visited:todo.length,route};
    }
    assert.equal(maxBlocks,12000);
    assert.equal(blocks.length,maxBlocks);
    assert.equal(attempts,0);
    assert.ok(!visited.has(target)&&!discarded.has(target));
    assert.deepEqual(profile,{seeds:[],relocations:[]});
    const directSearch=search([entryTarget],false),bothSearch=search([entryTarget],true);
    const entryRoots=top.map(s=>keyAt(s.addr,s.thumb));
    const callbackRoots=[...abiCallbacks].map(t=>keyAt(t&~1,!!(t&1)));
    const automaticSearch=search([...new Set([...entryRoots,...callbackRoots])],false);
    const pending=[...pendingDirectAtLimit.values()].filter(e=>e.target===target);
    const chosen=pending.find(e=>e.from===source&&e.site===site);
    assert.ok(chosen&&chosen.phase==="entry-and-proven-roots"&&chosen.limit===maxBlocks);
    const raw=(addr)=>romU16(addr-0x08000000);
    const instructionAt=addr=>{const op=raw(addr);return {op,flow:thumbFlow(op,raw(addr+2))};};
    const branch=instructionAt(0x08023a76);
    assert.ok(branch.flow.term==="bcond"||(branch.op&0xff00)===0xd000);
    const cond=0x08023a76+4+(branch.op<<24>>23);
    assert.equal(cond,0x08023a7c);
    const prefix=[0x08023a70,0x08023a72,0x08023a74,0x08023a76,cond,cond+2,cond+4];
    assert.equal(prefix.at(-1),0x08023a80);
    const lowerMask=[0x4800,0x7800,0x2800,0xd000,0x4800,0x4800,0x6800];
    for(const [i,a] of prefix.entries()){
        const mask=i===3?0xff00:0xf800;
        assert.equal(raw(a)&mask,lowerMask[i]);
    }
    const directRoute=directSearch.route(source),entryRouteWithHints=bothSearch.route(source),
        automaticRootRoute=automaticSearch.route(source);
    fs.writeFileSync(output,JSON.stringify({
        scope:"diagnostic immediately after unchanged production phase A; no Java emitted",
        maxBlocks,usedBlocks:blocks.length,attempts,targetVisited:visited.has(target),
        targetDiscarded:discarded.has(target),pending,entryTarget,source,
        entryStrictReach:directSearch.visited,entryAllSuccessorsReach:bothSearch.visited,
        automaticRootReach:automaticSearch.visited,
        automaticRootsAreNotProfileRoots:entryRoots.length+callbackRoots.length,
        directRoute,entryRouteWithHints,automaticRootRoute,prefix,
    },null,2)+"\n");
};
if(require.main===module){
    const original=Module._extensions[".js"];
    Module._extensions[".js"]=(module,filename)=>{
        if(filename!==cli)return original(module,filename);
        const text=fs.readFileSync(filename,"utf8");
        return module._compile(once(once(text,before,pre),after,stop),filename);
    };
    process.argv=[process.execPath,cli,rom,"12000","--profile",path.join(repo,"tools/profile-empty.json"),
        "--no-cartridge","--java-dir",path.join(path.dirname(out),"not-emitted-java"),
        "--audit",path.join(path.dirname(out),"not-emitted-audit.json")];
    require(cli);
}
