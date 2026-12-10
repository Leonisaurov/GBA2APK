"use strict";
const ROM=0x08000000;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const widths={"literal-word":34,standard:38,message:26,"message-wait":14,"button-wait":50,return:12};

// Prove aggregate script structure, not native routines or text assets.
// catalog must be produced by the native handler matcher. The preceding
// staged wait or music pair only nominates this structure; it doesn't
// confer access until the scene and renderer both admit the message.
function discover(rom,{catalog,wait,after,movement,previousMessage,removed}={}){
    if(!catalog||[wait,after,movement,previousMessage,removed].filter(Boolean).length!==1)return null;
    const prior=wait??after??movement??previousMessage??removed.remove??{},{base,end,runner,records}=prior,parent=previousMessage?previousMessage.continuation:prior.frontier;
    const {kinds,stds,opcodes}=catalog;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const owns=(r,p)=>fit(p,1)&&r?.offset===p&&r.opcode===b(p)&&base+4*b(p)<end&&r.target===w(base+4*b(p));
    if(!fit(base,end-base)||end<=base||(base&3)||(end&3)||!fit(runner-16,136)||
        !fit(parent,9)||b(parent+1)!==0||!Array.isArray(records))return null;
    let offset;
    if(wait){
        offset=wait.offset;
        if(records.length!==1||records[0].kind!=="wait-frames"||parent!==offset+3||!owns(records[0],offset))return null;
    }else if(after){
        const [set,resume]=records.slice(-2);
        offset=parent-4;
        if(!fit(offset,4)||!owns(set,offset)||!owns(resume,offset+3)||
            set.kind!=="set-map-music-override"||set.params?.length!==1||set.params[0]!==2||
            set.operands?.length!==1||set.operands[0]!==h(offset+1)||
            resume.kind!=="resume-native-map-music"||resume.params?.length!==0||resume.operands?.length!==0)return null;
    }else if(movement){
        const [start,finish]=records;
        offset=movement.offset;
        if(records.length!==2||parent!==offset+10||!fit(offset,10)||!owns(start,offset)||!owns(finish,offset+7)||
            start.kind!=="apply-lifecycle-followup"||start.params?.length!==2||
            start.params[0]!==2||start.params[1]!==4||start.operands?.length!==2||
            start.operands[0]!==h(offset+1)||start.operands[1]!==w(offset+3)||
            finish.kind!=="wait-lifecycle-followup"||finish.params?.length!==1||finish.params[0]!==2||
            finish.operands?.length!==1||finish.operands[0]!==h(offset+8))return null;
    }else if(removed){
        offset=removed.remove?.offset;
        const r=records[0];
        if(removed.kind!=="starter-post-remove-custody"||removed.remove?.choice!==removed.choice||
            removed.remove?.hide?.answer!==1||removed.offset!==parent||records.length!==1||
            !fit(offset,3)||parent!==offset+3||!owns(r,offset)||
            r.kind!=="remove-selected-starter-object"||r.params?.length!==1||r.params[0]!==2||
            r.operands?.length!==1||r.operands[0]!==h(offset+1))return null;
    }else{
        const {parent:earlier,child:oldChild,source:oldSource,cart:oldCart,childCursor,buttonReturnCursor}=previousMessage;
        offset=earlier;
        if(parent!==earlier+8||records.length!==6||!fit(earlier,8)||!fit(oldChild,8)||!fit(oldCart,4)||
            !fit(oldSource,1)||w(earlier+2)!==oldSource||w(oldCart)!==oldChild||
            childCursor!==oldChild+5||buttonReturnCursor!==oldChild+7||
            records.some((r,i)=>!owns(r,i<2?earlier+[0,6][i]:oldChild+[0,5,6,7][i-2]))||
            records.map(r=>r.kind).join(",")!=="literal-word,standard,message,message-wait,button-wait,return")return null;
    }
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
    if([[offset,parent+9-offset],[child,8],[source,1]].some(([p,n],i,spans)=>
        excluded.some(([q,m])=>overlap(p,n,q,m))||spans.slice(i+1).some(([q,m])=>overlap(p,n,q,m))))return null;
    return {base,end,runner,parent,continuation,child,source,cart,standardSite:ROM+at,
        messageHandler:msg.target-1,childCursor:child+5,buttonReturnCursor:child+7,
        records:commands.map((r,i)=>({...r,operands:operands[i]})),nativeYields:cb};
}
// Link two independent parent receipts that reuse the same physical
// standard child. The terminal comes from its own native proof.
function linkedRecords(left,right,terminal){
    if(!left||!right||!terminal||left.continuation!==right.parent||
        right.continuation!==terminal.offset||
        !["base","end","runner"].every(k=>left[k]===right[k]&&left[k]===terminal[k])||
        !["child","cart","childCursor","standardSite","buttonReturnCursor"].every(k=>left[k]===right[k])||
        left.records?.length!==6||right.records?.length!==6||!terminal.records?.length)return null;
    const same=(a,b)=>["offset","opcode","target","kind"].every(k=>a[k]===b[k])&&
        ["params","operands"].every(k=>Array.isArray(a[k])&&Array.isArray(b[k])&&
            a[k].length===b[k].length&&a[k].every((v,i)=>v===b[k][i]));
    if(!left.records.slice(2).every((r,i)=>same(r,right.records[i+2])))return null;
    const records=[...left.records,...right.records.slice(0,2),...terminal.records];
    return new Set(records.map(r=>r.offset)).size===records.length?records:null;
}
module.exports={discover,linkedRecords};
