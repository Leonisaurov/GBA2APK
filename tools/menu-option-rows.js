"use strict";
const find=require("./halfword-candidates"),{translateThumb}=require("./arm.js");
const BASE=0x08000000, HEADER=0xc0, hex=x=>"0x"+x.toString(16);

// Paired {text, action} rows are used by two independent consumers of
// the same menu IDs. The allocation ends at the next descriptor, and
// all four producers emit constant IDs through the same RAM append leaf.
function prepare(rom,expanders,decode){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,...ops)=>!(p&1)&&fits(p,ops.length*2)&&ops.every((op,i)=>h(p+2*i)===op);
    const bl=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800
        ?p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const literal=(p,r)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const pool=((p+4)&~3)+4*(h(p)&255);
        return fits(pool,4)?w(pool):null;
    };
    const isRam=(addr,count=1)=>addr!==null&&addr>=0x02000000&&addr+count<=0x02040000;
    const sites=new Map(),targets=new Map(),roots=new Set(),colors=new Map(),colorSites=new Map();
    if(!expanders.size)return {sites,targets,roots,colors,colorSites};
    let bles;
    for(const p of find(rom,0xffff,0x6801,HEADER+106,rom.length-1200)){
        const f=p-106,alt=p-36,c=p+1074,publish=c-164,recv=publish-260;
        if(!eq(f,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb083,0x4680,0x0609,0x0e0e,0x7800,0x0600,0x1600,0x0400,0x0c02)||
            !eq(f+30,0x4682)||(h(f+32)&0xff00)!==0x4900||!eq(f+34,0x4689)||
            !eq(f+38,0x0410,0x1405,0x186c,0x7821,0x1c07,0x2903,0xd001,0x2908,0xd115)||
            !eq(p-6,0x7820,0x00c0,0x4450,0x6801,0x4648)||!expanders.has(bl(p+4))||
            !eq(alt-6,0x7821,0x00c9,0x4451,0x6809,0x012b,0x1b5b,0x041b,0x0c1b,0x2208)||
            !eq(bl(alt+12),0xb5f0,0x4647,0xb480,0xb085,0x0600,0x0e00))continue;
        const base=literal(f+28,0),list=literal(f+36,1),at=base-BASE,countSlot=literal(p+54,0);
        if(base===null||(base&3)||!fits(at,24)||!isRam(list,9)||!isRam(countSlot)||!eq(p+56,0x7800,0x4281,0xda0b))continue;
        if(!eq(c-20,0xb500)||(h(c-18)&0xff00)!==0x4900||
            !eq(c-12,0x7800,0x1880,0x7800,0x00c0,0x3104,0x1840,0x6801)||
            literal(c-18,1)!==base||literal(c-16,2)!==list||
            !eq(c+4,0x4281,0xd10f))continue;
        if(!eq(publish+8,0x7800,0x1880,0x7800,0x00c0,0x3104,0x1840,0x6800,0x6018)||
            literal(publish+2,1)!==base||literal(publish+4,2)!==list||
            literal(publish+6,0)!==literal(c-14,0))continue;
        // R0 is first loaded by a literal at c-14; the following byte load
        // and both consumers agree on the exact cursor and vector slots.
        const cursor=literal(publish+6,0),active=literal(publish,3);
        if(!isRam(cursor)||!isRam(active,4)||(active&3)||
            literal(recv,0)!==active||!eq(recv+2,0x6800)||!eq(bl(recv+4),0x4700)||
            !eq(recv+8,0x0600,0x0e00,0x2801,0xd102))continue;
        const init=f-496,append=f-432,normal=append+28,mode1=append+112,mode2=append+160,mode3=append+196;
        if(!eq(init,0xb500)||literal(init+2,0)!==countSlot||!eq(init+4,0x2100,0x7001)||
            !eq(init+12,0x2801,0xd105)||bl(init+16)!==mode2||
            !eq(init+32,0x2801,0xd102)||bl(init+36)!==mode3||
            !eq(init+46,0x2801,0xd102)||bl(init+50)!==mode1||bl(init+56)!==normal||
            !eq(init+60,0xbc01,0x4700))continue;
        if(!eq(append,0xb500,0x1c02,0x0612,0x0e12)||
            literal(append+8,0)!==list||literal(append+10,1)!==countSlot||
            !eq(append+16,0xbc01,0x4700)||
            !eq(bl(append+12),0x780b,0x18c0,0x7002,0x7808,0x3001,0x7008,0x4770))continue;
        const producerSites=[normal+18,normal+38,normal+44,normal+50,normal+56,normal+62,normal+68,
            ...Array.from({length:7},(_,i)=>mode1+4+6*i),
            ...Array.from({length:5},(_,i)=>mode2+4+6*i),
            ...Array.from({length:5},(_,i)=>mode3+4+6*i)];
        const calls=(bles??=Array.from(find(rom,0xf800,0xf000,HEADER,rom.length-3))).filter(q=>bl(q)===append);
        if(calls.length!==producerSites.length||calls.some((q,i)=>q!==producerSites[i])||
            calls.some(q=>(h(q-2)&0xff00)!==0x2000)||!eq(normal,0xb500)||
            !eq(normal+12,0x2801,0xd102)||!eq(normal+32,0x2801,0xd102)||!eq(normal+72,0xbc01,0x4700)||
            ![mode1,mode2,mode3].every((q,i)=>eq(q,0xb500)&&eq(q+2+6*(i===0?7:5),0xbc01,0x4700)))continue;
        const ids=new Set(calls.map(q=>h(q-2)&255)),len=ids.size;
        if(len<3||len>16||Math.max(...ids)!==len-1||!fits(at,8*len+8)||!isRam(list,len)||countSlot>=list&&countSlot<list+len)continue;
        const window=f-194;
        if(literal(window,0)!==base+8*len||!eq(bl(window+2),0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081)||
            !eq(window+6,0x7020,0x7820))continue;
        const end=at+8*len,labels=[],actions=[];
        const labelStarts=[...new Set(Array.from({length:len},(_,i)=>w(at+8*i)))].sort((a,b)=>a-b);
        if(at<c+778&&init<end+8)continue;
        for(let i=0;i<len;i++){
            const text=w(at+8*i),action=w(at+8*i+4),off=action-BASE-1;
            const limit=labelStarts[labelStarts.indexOf(text)+1]??text+64,t=decode(rom,text,Math.min(text+64,limit));
            if(!t||!t.some(x=>x.kind==="placeholder"||x.kind==="glyph"&&x.code!==0)||t.some(x=>x.address>=base&&x.address<BASE+end)||
                !(action&1)||!fits(off,10)||off<c+48||off>c+768||
                !(eq(off,0xb500)||literal(off,1)===active&&(h(off+2)&0xff00)===0x4800&&eq(off+4,0x6008,0x2000,0x4770)))break;
            labels.push(text);actions.push(action);
        }
        if(labels.length!==len||new Set(actions).size!==len||literal(c+2,0)!==actions[0]||
            [p,alt,c,publish+20].some(q=>sites.has(BASE+q)))continue;

        // Menu action adapters may publish a replacement into the very
        // same proved callback slot; keep stores intact and add only the
        // verified successor entries of the short structured handoff.
        const managed=[...actions];
        for(const callback of actions){
            const leaf=callback-BASE-1;
            if(literal(leaf,1)!==active||!eq(leaf+4,0x6008,0x2000,0x4770))continue;
            const next=literal(leaf+2,0),f=next-BASE-1;
            if(next===null||!(next&1)||f<=leaf||f>leaf+256||!eq(f,0xb500)||
                ![2,8,12].every(off=>fits(bl(f+off),2))||
                (h(f+6)&0xff00)!==0x2000||!(h(f+6)&31)||literal(f+16,1)!==active||
                !eq(f+20,0x6008,0x2000,0xbc02,0x4708))continue;
            const after=literal(f+18,0),g=after-BASE-1;
            if(after===null||!(after&1)||g<=f||g>f+128||!eq(g,0xb500)||!fits(bl(g+2),2)||
                !eq(g+6,0x0600,0x0e00,0x2801,0xd016,0x2801,0xdd20,0x2802,0xd002,0x2803,0xd010,0xe01b)||
                literal(g+44,1)!==active||!eq(g+48,0x6008,0xe00f))continue;
            managed.push(next,after);
            // A nested interaction has its own callback and busy byte.
            // Link the initializer's publication and busy reset to the
            // update wrapper which reads precisely that slot before BX.
            const initDialog=bl(f+12),tick=bl(g+2),dialogSlot=literal(initDialog+6,1),
                busy=literal(initDialog+12,1),startDialog=literal(initDialog+8,0),first=startDialog-BASE-1;
            if(dialogSlot===null||busy===null||(dialogSlot&3)||(busy>=dialogSlot&&busy<dialogSlot+4)||
                !(dialogSlot>=0x03000000&&dialogSlot<=0x03007ffc&&busy>=0x03000000&&busy<0x03008000)||
                !eq(initDialog,0xb500)||!fits(bl(initDialog+2),2)||
                !eq(initDialog+10,0x6008)||!eq(initDialog+14,0x2000,0x7008,0xbc01,0x4700)||
                !eq(tick,0xb500)||!fits(bl(tick+2),2)||
                !eq(tick+6,0x0400,0x0c00,0x2801,0xd00e)||literal(tick+14,1)!==busy||
                !eq(tick+16,0x2000,0x7008)||literal(tick+20,0)!==dialogSlot||
                !eq(tick+22,0x6800)||!eq(bl(tick+24),0x4700)||!eq(tick+28,0x0600,0x0e00,0xe005)||
                startDialog===null||!(startDialog&1)||first<=initDialog||first>initDialog+0x200||
                !eq(first,0xb500)||!eq(first+6,0x0600,0x0e00,0x2100)||
                ![2,12,16,22,26].every(off=>fits(bl(first+off),2))||
                !eq(first+20,0x2000)||!eq(first+38,0x2000,0xbc02,0x4708))continue;
            const writerDialog=bl(first+34),returnDialog=literal(first+32,1),second=returnDialog-BASE-1;
            if(!eq(writerDialog,0xb510,0x1c02,0x1c0c)||!isRam(literal(writerDialog+6,0),192)||!eq(writerDialog+8,0x1c11)||
                !expanders.has(bl(writerDialog+10))||!eq(writerDialog+14,0x2000,0x2101)||
                !eq(writerDialog+22,0x2001)||literal(writerDialog+28,1)!==busy||
                !eq(writerDialog+30,0x2001,0x7008)||literal(writerDialog+34,0)!==dialogSlot||
                !eq(writerDialog+36,0x6004,0xbc10,0xbc01,0x4700)||
                returnDialog===null||!(returnDialog&1)||second<=first||second>first+128||
                !eq(second,0xb500)||!fits(bl(second+2),2)||literal(second+6,1)!==dialogSlot||
                !eq(second+10,0x6008,0x2000,0xbc02,0x4708))continue;
            const prompt=literal(first+30,0),promptTokens=decode(rom,prompt,prompt+192);
            if(!promptTokens||!promptTokens.some(tok=>tok.kind==="glyph"&&tok.code!==0)||
                promptTokens.some(tok=>tok.address>=base&&tok.address<BASE+end+16+4*len))continue;
            managed.push(startDialog,returnDialog);
            roots.add(prompt);
            const decision=literal(second+8,0),third=decision-BASE-1;
            if(decision===null||!(decision&1)||third<=second||third>second+72||
                !eq(third,0xb500)||!fits(bl(third+2),2)||
                !eq(third+6,0x0600,0x1601,0x2900,0xd009,0x2900,0xdc04,0x2001,0x4240,0x4281,0xd022,0xe027,
                    0x2901,0xd01f,0xe024))continue;
            managed.push(decision);
            // Follow only executable control flow of admitted children.
            // A successor has to come either from a live direct literal
            // store into this same callback slot or from a call to the
            // independently proved text+callback writer.
            const children=new Set([startDialog,returnDialog,decision]),queue=[third];
            const accept=entry=>{
                const t=entry-BASE-1;
                if(entry===null||!(entry&1)||t<first||t>=first+1024||
                    !eq(t,0xb500)&&!eq(t,0xb510)||children.size>=16||children.has(entry))return false;
                children.add(entry);queue.push(t);managed.push(entry);return true;
            };
            while(queue.length){
                const entry=queue.shift(),todo=[[entry,0]],seen=new Set();
                const visit=(addr,follow=0)=>{
                    const key=addr*3+follow;
                    if(addr>=entry&&addr<entry+192&&fits(addr,4)&&!seen.has(key))todo.push([addr,follow]);
                };
                while(todo.length&&seen.size<288){
                    const [pc,follow]=todo.pop(),key=pc*3+follow;
                    if(seen.has(key))continue;
                    seen.add(key);
                    const op=h(pc);
                    if((op&0xf800)===0xf000){
                        const callee=bl(pc);
                        if(callee<0)continue;
                        if(callee===writerDialog&&follow===2){
                            const message=literal(pc-4,0),next=literal(pc-2,1),tokens=decode(rom,message,message+192);
                            if(tokens&&tokens.some(t=>t.kind==="glyph"&&t.code!==0)&&
                                tokens.every(t=>t.address<base||t.address>=BASE+end+16+4*len)){
                                const admitted=accept(next)||children.has(next);
                                if(admitted)roots.add(message);
                            }
                        }
                        visit(pc+4);continue;
                    }
                    if(op===0x6008&&follow===2&&literal(pc-4,1)===dialogSlot)
                        accept(literal(pc-2,0));
                    if((op&0xf800)===0xe000){visit(pc+4+((op<<21)>>20));continue;}
                    if((op&0xf000)===0xd000){
                        if((op>>>8&15)<14){visit(pc+4+((op<<24)>>23));visit(pc+2);}
                        continue;
                    }
                    if((op&0xff87)===0x4700||(op&0xff00)===0xbd00||
                        (op&0xff87)===0x4687||translateThumb(op,BASE+pc,h(pc+2))===null)continue;
                    visit(pc+2,Math.min(follow+1,2));
                }
            }
        }
        function lower(q,to,addr,offset,values,table=base,stride=8){
            const r=`R[${addr}]`,expr=values.reduceRight((s,v,i)=>`${r}==${hex(table+stride*i+offset)}?${hex(v)}:${s}`,`g.rw(${r})`);
            sites.set(BASE+q,`R[${to}]=${expr};`);
            if(offset)targets.set(BASE+q,[...new Set(managed)]);
        }
        lower(p,1,0,0,labels);lower(alt,1,1,0,labels);
        lower(c,1,0,4,actions);lower(publish+20,0,0,4,actions);
        for(const label of labels)roots.add(label);
        // The same validated IDs select the separate description table.
        // Both readers agree on the underlying WRAM cursor/ID vector and
        // the renderer ABI. The next independently used descriptor fences
        // the exact allocation at one word per ID.
        const d1=publish-554,d2=publish-36;
        const table=literal(d1-14,2),dAt=table-BASE,dNext=dAt+4*len;
        const select=[0x7820,0x1840,0x7800,0x0080,0x1880,0x6800];
        if(table===null||table!==BASE+end+8||!fits(dAt,4*len+8)||
            literal(d2-14,2)!==table||literal(d1-12,1)!==list||literal(d2-12,1)!==list||
            literal(d1-60,4)!==cursor||literal(d2-46,4)!==cursor||
            !eq(d1-10,...select)||!eq(d2-10,...select)||!eq(d2+2,0x2102)||
            sites.has(BASE+d1)||sites.has(BASE+d2))continue;
        const adapter=bl(d1+2),render=bl(d2+4);
        if(!eq(adapter,0xb510,0x1c04)||!eq(adapter+8,0x0600,0x0e00,0x2180,0x0089,0x22f0)||
            !eq(adapter+22,0x1c20,0x2102)||bl(adapter+26)!==render||
            !eq(adapter+30,0xbc10,0xbc01,0x4700)||
            !eq(render,0xb530,0x1c04,0x0609,0x0e0d)||!eq(render+12,0x1c20)||
            !eq(render+18,0x2d00,0xd004))continue;
        const print=bl(render+14),paint=bl(print+34);
        if(!eq(print,0xb500,0xb085,0x1c02)||(h(print+6)&0xff00)!==0x4800||
            !eq(print+8,0x7800,0x2101,0x9100,0x9101)||(h(print+16)&0xff00)!==0x4900||
            !eq(print+18,0x9102,0x2101,0x4249,0x9103,0x9204,0x2102,0x2202,0x2305)||
            !eq(print+38,0xb005,0xbc01,0x4700)||
            !eq(paint,0xb570,0x464e,0x4645,0xb460,0xb084,0x1c0d,0x990a,0x4688,0x990b,0x4689,
                0x9e0c,0x990d,0x9c0e,0x9400))continue;
        const neighbor=c+1848;
        if(literal(neighbor,1)!==BASE+dNext||!eq(neighbor+2,0x2000,0x2201)||
            !eq(bl(neighbor+6),0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb084,0x1c0d)||
            literal(neighbor+10,0)!==BASE+dNext+4||
            !eq(bl(neighbor+12),0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x1c05))continue;
        const desc=Array.from({length:len},(_,i)=>w(dAt+4*i));
        const starts=[...new Set([...desc,...labels])].sort((a,b)=>a-b);
        if(desc.some(text=>{
            const limit=starts[starts.indexOf(text)+1]??text+192,t=decode(rom,text,Math.min(text+192,limit));
            return !t||t.filter(x=>x.kind==="glyph"&&x.code!==0).length<2||
                t.some(x=>x.address>=base&&x.address<BASE+dNext+8);
        }))continue;
        lower(d1,0,0,0,desc,table,4);lower(d2,0,0,0,desc,table,4);
        for(const text of desc)roots.add(text);
        // The interaction task publishes its input handler into the
        // previously proved action slot, then advances its own phase.
        // Seed the exact stored Thumb entry at the already reachable
        // description site; never replace the real store.
        const runner=recv-72,writer=recv-24,activeHandler=literal(writer+2,0),
            handler=activeHandler-BASE-1,taskArena=literal(runner+12,1);
        if(activeHandler!==null&&(activeHandler&1)&&fits(handler,190)&&
            taskArena!==null&&(taskArena&3)===0&&
            (taskArena>=0x02000000&&taskArena+40*256<=0x02040000||
             taskArena>=0x03000000&&taskArena+40*256<=0x03008000)&&
            eq(runner,0xb530,0x0600,0x0e05,0x00a8,0x1940,0x00c0)&&
            eq(runner+14,0x1844,0x2100,0x5e60,0x2800,0xd005,0x2801,0xd015,0xe01f)&&
            fits(bl(writer-12),2)&&bl(writer-12)===bl(init+28)&&eq(writer-8,0x2801,0xd101)&&fits(bl(writer-4),2)&&
            literal(writer,1)===active&&eq(writer+4,0x6008,0x8820,0x3001,0x8020,0xe00f)&&
            eq(recv+22,0xbc30,0xbc01,0x4700)&&
            eq(handler,0xb510)&&(h(handler+2)&0xff00)===0x4800&&
            eq(handler+4,0x8dc1,0x2040,0x4008,0x2800,0xd021)&&
            literal(handler+2,0)===literal(handler+82,0)&&
            eq(handler+84,0x8dc1,0x2080,0x4008,0x2800,0xd020)){
            targets.set(BASE+d1,[activeHandler]);
            // The separate Up branch uses the same proved table and live
            // option byte as Down. Both call the very same help renderer.
            const up=d2-78;
            if(up===handler+74&&literal(up-14,2)===table&&literal(up-12,1)===list&&
                literal(up-46,4)===cursor&&eq(up-10,...select)&&eq(up+2,0x2102)&&bl(up+4)===render&&
                !sites.has(BASE+up))lower(up,0,0,0,desc,table,4);
        }

        // print forwards a palette pointer in its third stack argument.
        // After the painter's pushes/frame, that exact slot is SP+48
        // (R6); prove all three byte loads and their nibble stores before
        // adding this independently owned triplet to the shared emitter.
        const style=literal(print+16,1),palette=style-BASE;
        if(style===null||!fits(palette,3)||(palette<dNext+8&&at<palette+3)||
            [f,adapter,render,print,paint].some(q=>palette<q+0x88&&q<palette+3)||
            !eq(paint+28,0x466c,0x7120,0x4668,0x7145,0x7182,0x71c3,0x466a,0x7980,
                0x7210,0x4668,0x79c0,0x7250,0x4668,0x4642,0x7282,0x464a,0x72c2,
                0x7b23,0x2210,0x4252,0x1c10,0x4018,0x7320,0x466b,0x7870,
                0x0100,0x250f,0x7318,0x7833,0x1c28,0x4018,0x7b63,0x401a,0x4302,0x7362,
                0x466b,0x78b0,0x0100,0x402a,0x4302,0x735a))continue;
        const entries=Array.from({length:3},(_,i)=>rom.readUInt8(palette+i));
        if(entries.some(v=>v>15)||colors.size>=32)continue;
        if(starts.some(text=>{
            const limit=starts[starts.indexOf(text)+1]??text+192,t=decode(rom,text,Math.min(text+192,limit));
            return t&&t[0].address<style+3&&style<=t.at(-1).address;
        }))continue;
        colors.set(style,entries);
        for(const [off,rd,channel] of [[0x4c,0,1],[0x54,3,0],[0x64,0,2]])
            colorSites.set(BASE+paint+off,`R[${rd}]=NativeMenuText.color(g,R[6],${channel});`);


    }
    return {sites,targets,roots,colors,colorSites};
}
module.exports={prepare};
