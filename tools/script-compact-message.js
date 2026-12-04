"use strict";
const ROM=0x08000000;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const widths={"literal-word":34,standard:38,message:26,"message-wait":14,"button-wait":50,return:12};

// Prove aggregate script structure, not native routines or text assets.
// catalog must be produced by script-records' native handler matcher, and
// wait must be the independently discovered preceding staged effect. Neither
// selecting a standard slot nor seeing this byte pattern confers read access.
function discover(rom,{catalog,wait}={}){
    if(!catalog||!wait)return null;
    const {base,end,runner,offset,frontier:parent,records}=wait;
    const {kinds,stds,opcodes}=catalog;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    if(!fit(base,end-base)||end<=base||(base&3)||(end&3)||!fit(runner-16,136)||
        records?.length!==1||records[0].kind!=="wait-frames"||records[0].offset!==offset||
        parent!==offset+3||!fit(offset,11)||records[0].opcode!==b(offset)||
        base+4*b(offset)>=end||records[0].target!==w(base+4*b(offset))||b(parent+1)!==0)return null;
    const match=(p,role)=>{
        if(!fit(p,1))return null;
        const opcode=b(p),entry=(role==="return"?opcodes:kinds).get(opcode);
        if(entry?.kind!==role||!Number.isInteger(entry.target)||!(entry.target&1)||
            !fit(entry.target-1,widths[role])||base+4*opcode>=end||w(base+4*opcode)!==entry.target)return null;
        return {offset:p,opcode,...entry,params:entry.params??[]};
    };
    const load=match(parent,"literal-word"),call=match(parent+6,"standard");
    if(!load||!call)return null;
    // Catalog reader addresses are ROM-relative physical offsets.
    const {first,end:last,at}=stds.get(call.opcode)??{};
    if(!fit(first,last-first)||last-first<8||last-first>128||(first&3)||(last&3)||
        at!==call.target-ROM-1+24)return null;
    const selector=b(parent+7),cart=first+4*selector;
    if(cart>=last)return null;
    const child=w(cart),source=w(parent+2),continuation=parent+8;
    if(!fit(child,8)||!fit(source,1)||!fit(continuation,1)||w(child+1)!==0)return null;
    const msg=match(child,"message"),busy=match(child+5,"message-wait"),button=match(child+6,"button-wait"),
        ret=match(child+7,"return");
    if(!msg||!busy||!button||!ret||!busy.nativeYield||!button.nativeYield||
        busy.nativeYield.width!==26||button.nativeYield.width!==164)return null;
    const cb=[busy.nativeYield,button.nativeYield];
    if(cb.some(y=>!Number.isInteger(y.tag)||!(y.tag&1)||!fit(y.tag-1,y.width)))return null;
    const commands=[load,call,msg,busy,button,ret];
    const excluded=[[base,end-base],[runner-16,136],[first,last-first],
        ...commands.map(r=>[r.target-1,widths[r.kind]]),...cb.map(y=>[y.tag-1,y.width])];
    const operands=[[0,source],[selector],[0],[],[],[]],params=[[1,4],[1],[4],[],[],[]];
    if(commands.some((r,i)=>r.params.length!==params[i].length||r.params.some((n,j)=>n!==params[i][j])))return null;
    if([[offset,12],[child,8],[source,1]].some(([p,n],i,spans)=>
        excluded.some(([q,m])=>overlap(p,n,q,m))||spans.slice(i+1).some(([q,m])=>overlap(p,n,q,m))))return null;
    return {base,end,runner,parent,continuation,child,source,cart,standardSite:ROM+at,
        messageHandler:msg.target-1,childCursor:child+5,buttonReturnCursor:child+7,
        records:commands.map((r,i)=>({...r,operands:operands[i]})),nativeYields:cb};
}
module.exports={discover};
