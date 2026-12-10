"use strict";
const {discover}=require("./constructor-walker-root");
const BASE=0x08000000;
function prove(rom){
    const plans=discover(rom);
    const fail=reason=>({ok:false,reason});
    if(plans.length!==2)return fail("root or returning loops");
    const entry=8+((rom.readUInt32LE(0)<<8)>>6),call=rom.readUInt32LE(entry+4);
    // discover already checked ARM header, canonical stack and MOV LR,PC/BX.
    const start=(rom.readUInt32LE(entry+12+((call&0x800000)?1:-1)*(call&4095))&~1)-BASE;
    const end=Math.min(...plans.map(p=>p.lo))-BASE;
    const h=p=>rom.readUInt16LE(p),sx=(v,b)=>v<<(32-b)>>(32-b);
    const literal=p=>rom.readUInt32LE(((p+4)&~3)+4*(h(p)&255));
    if((h(start)&0xff00)!==0xb500)return fail("no stack/link save");
    const saved=h(start)&255,veneer=plans[0].thunk-BASE;
    // Clang's returning walker adds an R7 frame pointer and reserves a
    // word for alignment. Allow only this paired, saved-register form.
    const frame=start+6<=end&&(saved&0x80)!==0&&h(start+2)===0xaf03&&h(start+4)===0xb081;
    const pBySite=new Map(plans.map(p=>[p.site-BASE,p]));
    const parents=new Map(), width=new Map(), edgeTable=new Map(), pending=[start];
    const returns=[];
    let unsafe="";
    function edge(from,to){
        if(to<start||to+2>end||(to&1)){unsafe="edge escapes bounded walker";return;}
        if(!parents.has(to))parents.set(to,new Set());
        parents.get(to).add(from);
        edgeTable.get(from).add(to);
        pending.push(to);
    }
    for(let i=0;i<pending.length;i++){
        const p=pending[i];if(width.has(p))continue;
        if(width.size>=256)return fail("node cap");
        width.set(p,2);edgeTable.set(p,new Set());
        const ins=h(p);
        if(p===start||frame&&(p===start+2||p===start+4)){edge(p,p+2);continue;}
        if((ins&0xff00)===0xd200||(ins&0xff00)===0xd300){
            edge(p,p+2);edge(p,p+4+2*sx(ins&255,8));
        }else if((ins&0xf800)===0xe000){
            edge(p,p+4+2*sx(ins&2047,11));
        }else if((ins&0xf800)===0xf000){
            const plan=pBySite.get(p-2);
            if(!plan||p+4>end||(h(p+2)&0xf800)!==0xf800)return fail("unexpected call");
            const q=p+4+(sx(ins&2047,11)<<12)+2*(h(p+2)&2047);
            if(q!==veneer||plan.returnAt!==BASE+p+4)return fail("call link mismatch");
            // The veneer and leaf execute normally, but their only returning
            // path is a real BX LR; summarize that balanced call as one edge.
            for(const t of plan.rows){
                const q=(t&~1)-BASE,a=literal(q);
                if(a<0x02000000||a>=0x02040000)return fail("callback touches stack domain");
            }
            width.set(p,4);edge(p,p+4);
        }else if((ins&0xff87)===0x4700){
            if(ins!==0x4700||p-4<start||h(p-4)!==(0xbc00|saved)||h(p-2)!==0xbc01)
                return fail("unexpected indirect or return");
            returns.push(p);
        }else if((ins&0xff00)===0xbc00){
            edge(p,p+2);
        }else if(frame&&ins===0xb001&&p+6<end&&h(p+2)===(0xbc00|saved)&&h(p+4)===0xbc01&&h(p+6)===0x4700){
            edge(p,p+2);
        }else if((ins&0xf800)===0x4800||(ins&0xf800)===0x2000||
                (ins&0xf800)===0x6800||(ins&0xf800)===0x6000||
                (ins&0xffc0)===0x4280||pBySite.has(p)){
            edge(p,p+2);
        }else return fail("unsupported instruction");
        if(unsafe)return fail(unsafe);
    }
    const only=(node,prior)=>parents.get(node)?.size===1&&parents.get(node).has(prior);
    if(parents.has(start)||width.has(veneer)||returns.length!==1)return fail("root/veneer/outer return count");
    const epilogue=returns[0];
    if(!only(epilogue,epilogue-2)||!only(epilogue-2,epilogue-4))return fail("side entry to outer epilogue");
    if(frame){
        if(!only(start+2,start)||!only(start+4,start+2)||!only(start+6,start+4)||
            epilogue-6<start||h(epilogue-6)!==0xb001||!only(epilogue-4,epilogue-6))
            return fail("unbalanced frame or side entry");
        if([...width.keys()].some(p=>h(p)===0xb001&&p!==epilogue-6))
            return fail("unexpected frame adjustment");
    }
    if([...width.keys()].some(p=>(h(p)&0xff00)===0xbc00&&p!==epilogue-4&&p!==epilogue-2))return fail("unexpected stack unwind");
    for(const [pc,n] of width)if(n===4&&width.has(pc+2))return fail("branch into BL continuation");
    for(const p of plans){
        const site=p.site-BASE,cmp=p.compare-BASE,branch=cmp+(p.cur===5?4:2);
        if(!only(site,branch))return fail("side entry to cursor");
        if(!only(branch,branch-2))return fail("side entry after compare");
        if(p.cur===5&&!only(cmp+2,cmp))return fail("side entry to unsigned comparator");
        if(!only(site+2,site)||!only(site+6,site+2))return fail("side entry to call or return");
    }
    // This result proves local edge structure only. The ordinary stores
    // are decoded as falls-through, not granted effects or stack ownership.
    return {ok:true,start,reachable:width.size,plans};
}
module.exports={prove,java:require("./constructor-walker-shape").java};
