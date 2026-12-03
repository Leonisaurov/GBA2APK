"use strict";
// This consumes *already decoded* Thumb semantic nodes with an exhaustive
// predecessor inventory. The caller of this diagnostic, not this module, must
// authenticate discovery of external entries, indirect targets and instruction
// boundaries. No callable entries, roots, or APK artifacts come out of here.
function proveCaller({nodes, entries, entry, site, writer}) {
    try {
        const thumb = x => Number.isInteger(x) && x >= 0x080000c0 && x < 0x0a000000 && !(x&1);
        if (![entry,site,writer].every(thumb) || !Array.isArray(entries) ||
            entries.length!==1 || entries[0]!==entry || !Array.isArray(nodes) ||
            nodes.length>96 || !nodes.length) return null;
        const graph=new Map(), occupied=new Set();
        for(const n of nodes){
            if(!n||!thumb(n.pc)||graph.has(n.pc))return null;
            graph.set(n.pc,n);
            for(let i=0;i<(n.op==="call"?4:2);i+=2){
                if(occupied.has(n.pc+i))return null;
                occupied.add(n.pc+i);
            }
        }
        let attempts=0, admitted=0;
        const seen=new Set();
        // owner: follows the incoming pointer in R4; r0 tracks live producer.
        // frame: local bytes and saved frame, never a guessed live SP.
        function walk(pc,{owner=false,r0="entryOwner",frame=0,locals=0,ret=false,called=false}={},trail=new Set()){
            if(++attempts>512||trail.has(pc)||!graph.has(pc))throw Error("unclosed graph");
            const n=graph.get(pc), after=pc+2, path=new Set(trail).add(pc);
            seen.add(pc);
            function go(target=after, change={}){
                walk(target,{owner,r0,frame,locals,ret,called,...change},path);
            }
            if(ret && n.op!=="return")throw Error("restored link not used directly");
            if(pc===site&&n.op!=="call")throw Error("writer call missing");
            switch(n.op){
            case "push":
                if(pc!==entry||frame||n.mask!==0x130)throw Error("unexpected prologue");
                go(after,{frame:12});break;
            case "alloc":
                if(frame!==12||locals||!Number.isInteger(n.bytes)||n.bytes<4||
                    n.bytes>32||n.bytes%4)throw Error("invalid local frame");
                go(after,{locals:n.bytes});break;
            case "saveOwner":
                if(frame!==12||!locals||r0!=="entryOwner"||owner)throw Error("owner not incoming");
                go(after,{owner:true});break;
            case "selectOwnerByte":
                if(!owner||!Number.isInteger(n.offset)||n.offset<0||n.offset>63)
                    throw Error("selector not owner-derived");
                go(after,{r0:"ownerSelector"});break;
            case "conditional":
                if(n.target===after)throw Error("degenerate condition");
                go();go(n.target);break;
            case "switch":
                if(r0!=="ownerSelector"||!Array.isArray(n.targets)||n.targets.length<2||
                    n.targets.length>16||new Set(n.targets).size!==n.targets.length||
                    n.targets.includes(n.fallback))throw Error("unknown switch ingress");
                for(const target of [...n.targets,n.fallback])go(target,{r0:"other"});
                break;
            case "branch": go(n.target);break;
            case "argument":
                if(!owner||!locals||frame!==12)throw Error("argument not dominated by owner");
                go(after,{r0:"writerOwner"});break;
            case "clobberR0":
                go(after,{r0:"other"});break;
            case "call":
                if(pc!==site||n.target!==writer||!owner||r0!=="writerOwner"||
                    frame!==12||!locals||called)throw Error("writer lane not authenticated");
                for(const source of nodes){
                    // The continuation is physically reached only by this BL.
                    if(source.target===pc+4||source.fallback===pc+4||
                        (Array.isArray(source.targets)&&source.targets.includes(pc+4)))throw Error("alternate return edge");
                }
                admitted++;go(pc+4,{r0:"other",called:true});break;
            case "free":
                if(!locals||n.bytes!==locals||frame!==12)throw Error("wrong local frame");
                go(after,{locals:0});break;
            case "restoreRegs":
                if(frame!==12||locals||n.mask!==0x30)throw Error("wrong saved frame");
                go(after,{frame:4,owner:false});break;
            case "restoreLink":
                if(frame!==4||locals||n.reg!==2)throw Error("wrong saved link");
                go(after,{frame:0,ret:true});break;
            case "return":
                if(!ret||frame||locals||n.reg!==2)throw Error("unproved return");
                break;
            default: throw Error("unsupported effect");
            }
        }
        walk(entry);
        if(!admitted||seen.size!==graph.size)return null;
        return Object.freeze({kind:"mid-function-writer-caller-diagnostic/v1",entry,site,writer,
            savedLink:(site+4)|1,requiresIndependentIngressClosure:true,
            globalRoots:Object.freeze([])});
    } catch (_) { return null; }
}
module.exports={proveCaller};
