"use strict";
const path=require("node:path"),fs=require("node:fs"),Mod=require("node:module"),a=require("node:assert/strict");
exports.drain=function(q){
    const {queue,limit,phase,buildBlockTop,notePendingDirect,blocks,visited,discarded,keyAt,entryTarget,romU32}=q;
    const initial=blocks.length,reserve=Math.min(32,Math.floor((limit-initial)/8));
    const fifo=[new Map(),new Map()],stack=queue.map(item=>({item,proved:keyAt(item.addr,item.thumb)===entryTarget})).reverse();
    const byKey=key=>visited.has(key)||discarded.has(key);
    const receipts=[],rejectedLabels=[];
    let remaining=reserve,turn=0;
    function classify(e,parent){
        const r=e.auditDirect, k=e.auditRoute?.kind;
        if(!r||r.from!==parent||((parent&1)||e.thumb)||r.site<0x080000c0||(r.site&3))return -1;
        const op=romU32(r.site-0x08000000),cond=op>>>28;
        if(cond===15||(op&0x0e000000)!==0x0a000000)return -1;
        if(k==="encoded-target"&&e.addr===r.site+8+((op<<8)>>6))return 0;
        if(k==="link-continuation"&&e.addr===r.site+4){
            if(op&0x01000000)return 1;
            if(rejectedLabels.length<32)rejectedLabels.push({from:parent,site:r.site,to:e.addr,reason:"conditional-B-not-BL"});
        }
        return -1;
    }
    function offer(edge,from,lane){
        const key=keyAt(edge.addr,edge.thumb);
        if(!reserve||byKey(key)||fifo[0].has(key)||fifo[1].has(key)||fifo[lane].size>=reserve)return;
        fifo[lane].set(key,{item:edge,proved:true,from,lane});
    }
    const stale=(f)=>{
        for(const [k] of f)if(byKey(k))f.delete(k);
    };
    function choose(){
        if(remaining>0&&blocks.length>=limit-reserve){
            for(const which of [turn,turn^1]){
                stale(fifo[which]);
                const e=fifo[which].values().next().value;
                if(!e)continue;
                turn=which^1; remaining--;
                return {...e,promoted:true};
            }
        }
        return stack.pop()??null;
    }
    while(blocks.length<limit){
        const pick=choose();if(!pick)break;
        const s=pick.item,key=keyAt(s.addr,s.thumb);
        fifo[0].delete(key);fifo[1].delete(key);
        const local=[],before=blocks.length;
        buildBlockTop(s.addr,s.thumb,local,s.auditRoot,s.rootedSwitchRoot);
        const emitted=blocks.length>before;
        if(pick.promoted)receipts.push({key,from:pick.from,site:s.auditDirect.site,lane:pick.lane,emitted});
        const lanes=local.map(e=>pick.proved&&emitted?classify(e,key):-1);
        for(let i=local.length-1;i>=0;i--)stack.push({item:local[i],proved:lanes[i]>=0});
        for(let i=0;i<local.length;i++)if(lanes[i]>=0)offer(local[i],key,lanes[i]);
    }
    notePendingDirect(stack.map(x=>x.item),phase,limit);
    fs.writeFileSync(q.trace,JSON.stringify({initial,limit,used:blocks.length,reserve,receipts,rejectedLabels},null,2)+"\n");
};
if(require.main===module){
    // Off path does not attach a loader hook or replace the compiler source.
    const [repo,mode,trace,...args]=process.argv.slice(2);
    const cli=path.resolve(repo,"tools/recompiler.js");
    a.ok(mode==="on"||mode==="off");
    if(mode==="on"){
        a.ok(args.includes("--audit"),"the experimental scheduler needs actual edge receipts");
        const prior=Mod._extensions[".js"], needle="  if (stop === undefined) stop = maxBlocks;";
        Mod._extensions[".js"]=(module,filename)=>{
            if(filename!==cli)return prior(module,filename);
            const s=fs.readFileSync(filename,"utf8");
            a.equal(s.split(needle).length,2);
            return module._compile(s.replace(needle,needle+`
  if(phase==="entry-and-proven-roots")return require(${JSON.stringify(__filename)}).drain({
    queue,limit:stop,phase,buildBlockTop,notePendingDirect,blocks,visited,discarded,keyAt,entryTarget,
    romU32,trace:${JSON.stringify(trace)}
  });`),filename);
        };
    }
    process.argv=[process.execPath,cli,...args];
    require(cli);
}
