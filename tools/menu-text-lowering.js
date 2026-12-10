"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=v=>"0x"+v.toString(16);
// Layout-transparent semantic tokens for the renderer's character/control ABI.
const ext=new Map([[1,1],[2,1],[3,1],[4,3],[5,1],[6,1],[7,0],[8,1],[9,0],[10,0],[11,2],[12,1],
    [13,1],[14,1],[15,0],[16,2],[17,1],[18,1],[19,1],[20,1],[21,0],[22,0],[23,0],[24,0]]);
function decode(rom,source,limit=ROM+rom.length){
    const start=source-ROM,tokens=[];let p=start;
    const fit=q=>q>=HEADER&&q<rom.length&&q<start+1024&&q<limit-ROM,b=q=>rom.readUInt8(q);
    if(!fit(p))return null;
    while(fit(p)){
        const at=p,code=b(p++);
        const token={address:ROM+at,code,kind:"glyph",operands:[]};
        if(code===255){
            if(p-start<2)return null;
            token.kind="end";tokens.push(token);return tokens;
        }
        if(code===252){
            if(!fit(p))return null;
            token.kind="directive";const cmd=b(p++);token.operands.push(cmd);
            if(!ext.has(cmd))return null;
            for(let i=0;i<ext.get(cmd);i++){if(!fit(p))return null;token.operands.push(b(p++));}
        }else if([247,248,249,253].includes(code)){
            if(!fit(p))return null;
            token.kind=code===248?"button":code===249?"symbol":"placeholder";
            const value=b(p++);
            if(code===248&&value>12||code===249&&value>23&&value<208||code===253&&value>=128)return null;
            token.operands.push(value);
        }else if(code>=250)token.kind="break";
        tokens.push(token);
    }
    return null;
}
// Typed reads of extended-control operands. Each callback starts from
// the verified printer's live stream. Stop at the first control transfer
// or unproved register clobber; still perform the actual pointer updates.
function directiveReads(rom,root){
    const out=new Map(),h=p=>rom.readUInt16LE(p),fits=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!fits(root,28)||![0x6830,0x7803,0x3001,0x6030,0x1e58].every((v,i)=>h(root+2*i)===v)||
        (h(root+10)&0xff00)!==0x2800||h(root+12)!==0xd900)return out;
    const plan=require("./local-thumb-dispatch").inspect(rom,root+22);
    if(!plan||plan.rd!==0||plan.targets.length<2||plan.targets.length>24)return out;
    const {preservesArgument}=require("./sprite-layout");
    const roots=[...new Set(plan.targets)].map(x=>x-ROM).sort((a,b)=>a-b);
    for(const [i,p] of roots.entries()){
        const regs=new Set();
        for(let q=p;q<Math.min(p+40,roots[i+1]??rom.length)&&fits(q,2);q+=2){
            const op=h(q),d=op&7,s=op>>>3&7;
            if((op&0xf000)===0xd000||(op&0xe000)===0xe000||
                (op&0xfc00)===0x4400&&((op>>>8&3)===3||(d|((op>>>4)&8))===15))break;
            if(!preservesArgument(op,6))break;
            if((op&0xfff8)===0x6830){regs.add(d);continue;}
            if((op&0xf800)===0x7800&&regs.has(s))
                out.set(ROM+q,`R[${d}]=NativeMenuText.read(g,R[${s}]+${op>>>6&31});`);
            const immAdd=(op&0xfe00)===0x1c00,
                keepsPointer=immAdd&&regs.has(s)||((op&0xf800)===0x3000&&(op>>>8&7)!==6&&regs.has(op>>>8&7));
            for(const r of [...regs])if(!preservesArgument(op,r))regs.delete(r);
            if(keepsPointer)regs.add(immAdd?d:op>>>8&7);
        }
    }
    return out;
}
// The script catalog supplies only already closed parent/child roles.
// Independently bind their native printer, saved VM context and both
// R5 byte readers. No strings are exported to the generic menu table.
function prepareBackgroundMessageSources(rom,roots){
    const groups=[],sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        fit=(p,n)=>p>=HEADER&&p<=rom.length-n;
    if(!Array.isArray(roots)||roots.length>512)return {groups,sites};
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?{a,v:w(a)}:null;
    };
    const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
    const over=(a,n,b,m)=>a<b+m&&b<a+n;
    const local=[];
    for(const root of roots){
        const {parent,child,source,handler,runner,ctx,base,end,direct,kind,cart,childCursor,continuation}=root??{};
        if(kind!==undefined&&kind!=="compact")continue;
        const compact=kind==="compact",buffered=Number.isInteger(root.bufferedNameProducer),
            extended=(compact&&root.extended===true)||buffered,objectChoice=compact&&root.objectChoice===true;
        if(compact&&direct)continue;
        if(![parent,source,handler,runner].every(Number.isInteger))continue;
        const p=parent-ROM,c=child-ROM,src=source-ROM,msg=handler-ROM,run=runner-ROM;
        if(direct){
            if(![ctx,base,end].every(Number.isInteger)||(ctx&3)||!ram(ctx,124)||
                (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base-ROM,end-base)||
                !fit(p,5)||w(p+1)!==source||base+4*rom.readUInt8(p)>=end||
                w(base-ROM+4*rom.readUInt8(p))!==handler+1||over(p,5,base-ROM,end-base))continue;
        }else if(compact){
            // Native LOADWORD + CALLSTD with an unguarded MESSAGE child.
            // Classification belongs to the script provider, not this text
            // parser. Re-bind its pointer/cursor lanes; nominate, never admit.
            if(![child,cart,base,end].every(Number.isInteger)||(cart&3)||
                (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base-ROM,end-base)||
                !fit(p,8)||!fit(c,8)||!fit(cart-ROM,4)||w(cart-ROM)!==child||
                childCursor!==child+5||continuation!==parent+8||
                rom.readUInt8(p+1)!==0||w(p+2)!==source||w(c+1)!==0||
                base+4*rom.readUInt8(c)>=end||w(base-ROM+4*rom.readUInt8(c))!==handler+1||
                over(p,8,c,8)||[[p,8],[c,8],[cart-ROM,4]].some(([a,n])=>over(a,n,base-ROM,end-base))||
                over(cart-ROM,4,p,8)||over(cart-ROM,4,c,8))continue;
        }else if(!Number.isInteger(child)||!fit(p,9)||!fit(c,10)||
            rom.readUInt8(p+1)!==0||w(p+2)!==source||w(c+2)!==0||over(p,9,c,10))continue;
        if(!fit(src,2)||!eq(msg,0xb510,0x1c04)||
            !eq(msg+8,0x2800,0xd100,0x6e60)||!eq(msg+18,0x2000,0xbc10,0xbc02,0x4708)||
            !eq(run,0xb510,0x1c04,0x7860,0x2801,0xd019)||
            !eq(run+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20)||
            !eq(bl(run+106),0x4708)||!eq(run+110,0x0600,0x0e00,0x2801,0xd1e3))continue;
        const word=bl(msg+4),printer=bl(msg+14),busy=lit(printer+4,4),body=bl(printer+14),
            dest=lit(body+4,0),expand=bl(body+6);
        if(!eq(word,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
            0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708)||
            !busy||!ram(busy.v,1)||!dest||!ram(dest.v,1)||busy.v===dest.v||
            !eq(printer,0xb510,0x1c01)||!eq(printer+6,0x7820,0x2800,0xd109,0x1c08)||
            !eq(printer+18,0x2002,0x7020,0x2001,0xe003,0)||!eq(printer+32,0x2000,0xbc10,0xbc02,0x4708)||
            !eq(body,0xb500,0x1c01)||!eq(body+10,0x2001)||!fit(bl(body+12),2)||!fit(bl(body+16),2)||
            !eq(body+20,0xbc01,0x4700)||
            !eq(expand,0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805)||
            !eq(expand+0x38,0x7828,0x3501)||!eq(expand+0x40,0x1c01,0x1c20)||bl(expand+0x44)!==expand||
            !eq(expand+0x4c,0x7022,0x3401,0x782a,0x3501,0x7022)||
            !eq(expand+0xe0,0x20ff,0x7020,0x1c20,0xbc30,0xbc02,0x4708))continue;
        const control=lit(expand+20,1),resolver=bl(expand+0x3c),vector=lit(resolver+6,1);
        if(!control||control.v!==ROM+expand+0x20||!eq(expand+16,0xd863,0x0080)||
            !eq(expand+22,0x1840,0x6800,0x4687)||
            [0xda,0xda,0x4c,0x38,0xda,0xe0].some((d,i)=>!fit(expand+0x20+4*i,4)||
                w(expand+0x20+4*i)!==ROM+expand+d))continue;
        if(!vector||(vector.v&3)||!fit(vector.v-ROM,56)||
            !eq(resolver,0xb500,0x280d,0xd808)||!eq(resolver+8,0x0080,0x1840,0x6800)||
            !eq(bl(resolver+14),0x4700)||!eq(resolver+18,0xe002)||!eq(resolver+26,0xbc02,0x4708))continue;
        // Only resolver #1 is proved here: load current RAM name pointer,
        // return it unchanged. Don't recognize other callbacks by address.
        const tagged=w(vector.v-ROM+4),leaf=tagged-ROM-1,pointer=lit(leaf,0);
        if(!(tagged&1)||!pointer||(pointer.v&3)||!ram(pointer.v,4)||!eq(leaf+2,0x6800,0x4770))continue;
        const bytes=[];
        let terminated=false;
        for(let j=0;j<(extended?512:128)&&fit(src+j,1);j++){
            const b=rom.readUInt8(src+j);bytes.push(b);
            if(b===255){terminated=j>0;break;}
            if(extended)continue; // Native transport validates the entire bounded grammar below.
            if(direct&&b>246&&b!==254)break;
            if(b===253){
                if(j>=127||!fit(src+j+1,1)||rom.readUInt8(src+j+1)!==1)break;
                bytes.push(1);j++;
            }else if(b>246&&b!==251&&b!==254)break;
        }
        if(!terminated)continue;
        const spans=[...(direct?[[p,5],[base-ROM,end-base]]:compact?[[p,8],[c,8],[base-ROM,end-base],[cart-ROM,4]]:[[p,9],[c,10]]),[run,120],[msg,26],[word,48],[printer,40],[body,24],
            [expand,0xec],[resolver,30],[vector.v-ROM,56],[leaf,6],[pointer.a,4],[busy.a,4],[dest.a,4]];
        if(spans.some(([a,n])=>over(src,bytes.length,a,n)))continue;
        const row={parent,child,source,bytes,expand:ROM+expand,busy:busy.v,spans,
            ...(direct?{direct:true,ctx,base,end,runner,handler,word:ROM+word}:{}),
            ...(compact?{kind,cart,base,end,runner,handler,childCursor,continuation}:{}),
            links:[ROM+body+11,ROM+printer+19,ROM+msg+19,ROM+run+111],
            ...(buffered?{bufferedNameProducer:root.bufferedNameProducer}:{}),
            ...(root.mixedRival!==undefined||root.mixedRivalBuffer!==undefined?
                {mixedRival:root.mixedRival,mixedRivalBuffer:root.mixedRivalBuffer}:{})};
        if(extended){
            const transport=require("./native-placeholder-transport");
            const proposed=transport.prepare(rom,row,()=>false);
            if(!proposed)continue;
            row.extended=true;
            row.defaultSpans=proposed.buffered&&!proposed.mixedRival?[]:[proposed.proof.defaultMale,proposed.proof.defaultOther]
                .map(r=>[r.source,r.source+r.bytes.length]);
        }
        if(objectChoice)row.objectChoice=true;
        if(compact&&root.postRemove===true)row.postRemove=true;
        local.push(row);
    }
    // No candidate may claim a distinct root's interior, or any of its
    // independently classified native/parser/script spans.
    for(const x of local){
        if(local.some(y=>y!==x&&(y.spans.some(([a,n])=>over(x.source-ROM,x.bytes.length,a,n))||
            y.source!==x.source&&over(x.source,x.bytes.length,y.source,y.bytes.length))))continue;
        let group=groups.find(y=>y.expand===x.expand);
        if(!group){
            group={expand:x.expand,rows:[],admitted:[]};
            const id=groups.push(group)-1;
            sites.set(x.expand+6,`R[2]=NativeMenuText.backgroundMessage${id}(g,R[5]);`);
            sites.set(x.expand+0x38,`R[0]=NativeMenuText.backgroundMessage${id}(g,R[5]);`);
        }
        if(!group.rows.some(y=>x.parent===y.parent&&x.child===y.child&&x.source===y.source&&x.direct===y.direct&&x.kind===y.kind&&x.extended===y.extended&&x.bufferedNameProducer===y.bufferedNameProducer&&x.objectChoice===y.objectChoice&&x.postRemove===y.postRemove&&
            (x.kind!=="compact"||["cart","base","end","runner","handler","childCursor","continuation"].every(k=>x[k]===y[k]))&&
            (!x.direct||["ctx","base","end","runner","handler","word"].every(k=>x[k]===y[k]))))group.rows.push(x);
    }
    return {groups,sites};
}

function backgroundMessageMethod(id,rows){
    const direct=rows.filter(r=>r.direct),ordinary=rows.filter(r=>!r.direct);
    if(direct.length){
        const old=id+"_background",parts=[];
        const out=[`    static int backgroundMessage${id}(Game g,int p){`,
            "        int sp=g.R[13];",
            "        if((sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-32)||(sp>=0x03000000&&sp<=0x03008000-32)))return read(g,p);",
            "        int c=g.copyStackWord(16);",
            "        if(c!=g.copyStackWord(24)||(c&3)!=0||!((c>=0x02000000&&c<=0x02040000-124)||(c>=0x03000000&&c<=0x03008000-124)))return read(g,p);",
            "        int cursor=g.copyStackWord(c-sp+8);"];
        for(let j=0;j<direct.length;j+=16){
            const name=id+"_direct"+(j>>>4);
            out.push(`        int p${j}=messageDirect${name}(g,p,sp,c,cursor);if(p${j}>=0)return p${j};`);
            parts.push(`    private static int messageDirect${name}(Game g,int p,int sp,int c,int cursor){switch(cursor){`);
            direct.slice(j,j+16).forEach(r=>{
                const bytes=r.bytes.map(x=>x.toString(16).padStart(2,"0")).join("");
                // Two equal saved live context values, mode, cursor,
                // exact native callers and table bounds bind execution.
                // The reset launcher can initialize a separate VM instance.
                parts.push(`        case ${hex(r.parent+5)}:if(`+
                    `(g.copyStackWord(c-sp)&65535)==256&&g.copyStackWord(c-sp+92)==${hex(r.base)}&&`+
                    `g.copyStackWord(c-sp+96)==${hex(r.end)}&&g.copyStackWord(0)==${hex(r.busy)}&&`+
                    `g.copyStackWord(8)==${hex(r.links[0])}&&g.copyStackWord(12)==${hex(r.links[1])}&&`+
                    `g.copyStackWord(20)==${hex(r.links[2])}&&g.copyStackWord(28)==${hex(r.links[3])}&&`+
                    `p>=${hex(r.source)}&&p<${hex(r.source+r.bytes.length)}){`,
                    `            int i=2*(p-${hex(r.source)});String b="${bytes}";`,
                    "            return g.readProvedCartByte(p,(Character.digit(b.charAt(i),16)<<4)|Character.digit(b.charAt(i+1),16));",
                    "        }break;");
            });
            parts.push("        }return -1;}");
        }
        out.push(`        return backgroundMessage${old}(g,p);`,"    }",...parts);
        return out.concat(backgroundMessageMethod(old,ordinary));
    }
    const ordered=rows.slice().sort((a,b)=>a.parent-b.parent);
    if(ordered.length<=16)return backgroundMessagePart(id,ordered);
    const out=[`    static int backgroundMessage${id}(Game g,int p){`,
        "        int sp=g.R[13], c=g.copyStackWord(16);",
        "        if(c!=g.copyStackWord(24)||(c&3)!=0||!((c>=0x02000000&&c<=0x02040000-104)||(c>=0x03000000&&c<=0x03008000-104)))return read(g,p);",
        "        int depth=g.copyStackWord(c-sp)&255;",
        "        if(depth<1||depth>19)return read(g,p);",
        "        int caller=g.copyStackWord(c-sp+8+4*depth);"];
    const parts=[];
    for(let j=0;j<ordered.length;j+=16){
        const part=ordered.slice(j,j+16),name=id+"_"+(j>>>4);
        out.push(`        if(caller<=${hex(part.at(-1).parent+8)})return backgroundMessage${name}(g,p);`);
        parts.push(...backgroundMessagePart(name,part));
    }
    out.push("        return read(g,p);","    }",...parts);
    return out;
}

function backgroundMessagePart(id,rows){
    const out=[`    static int backgroundMessage${id}(Game g,int p){`];
    if(rows.length)out.push(
        "        int sp=g.R[13];",
        "        if((sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-32)||(sp>=0x03000000&&sp<=0x03008000-32)))return read(g,p);",
        "        int c=g.copyStackWord(16);",
        "        if(c!=g.copyStackWord(24)||(c&3)!=0||!((c>=0x02000000&&c<=0x02040000-104)||(c>=0x03000000&&c<=0x03008000-104)))return read(g,p);",
        "        int depth=g.copyStackWord(c-sp)&255;",
        "        if(depth<1||depth>19)return read(g,p);",
        "        switch(g.copyStackWord(c-sp+8+4*depth)){");
    for(const r of rows){
        const bytes=r.bytes.map(x=>x.toString(16).padStart(2,"0")).join("");
        const extra=r.scriptOwner?`NativeScriptRecords.ownerMatches${r.scriptOwner.plan}(g,${r.scriptOwner.index})&&`:"";
        out.push(`        case ${hex(r.parent+8)}:if(${extra}g.copyStackWord(0)==${hex(r.busy)}&&`+
            `g.copyStackWord(8)==${hex(r.links[0])}&&g.copyStackWord(12)==${hex(r.links[1])}&&`+
            `g.copyStackWord(20)==${hex(r.links[2])}&&g.copyStackWord(28)==${hex(r.links[3])}&&`+
            (r.kind==="compact"?`(g.copyStackWord(c-sp)&0xff00)==0x100&&`+
                `g.copyStackWord(c-sp+92)==${hex(r.base)}&&g.copyStackWord(c-sp+96)==${hex(r.end)}&&`:"")+
            `g.copyStackWord(c-sp+8)==${hex(r.kind==="compact"?r.childCursor:r.child+6)}&&g.copyStackWord(c-sp+100)==${hex(r.source)}&&`+
            `p>=${hex(r.source)}&&p<${hex(r.source+r.bytes.length)}){`,
            `            int i=2*(p-${hex(r.source)});String b="${bytes}";`,
            "            return g.readProvedCartByte(p,(Character.digit(b.charAt(i),16)<<4)|Character.digit(b.charAt(i+1),16));",
            "        }break;");
    }
    if(rows.length)out.push("        }");
    out.push("        return read(g,p);","    }");
    return out;
}

function prepareBase(rom,fontPlans=[]){
    const sites=new Map(),targets=new Map(),exports=new Map(),icons=new Map(),colors=new Map(),pages=new Map(),keyboards=new Map(),cursorAtlases=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,ops)=>!(p&1)&&good(p,2*ops.length)&&ops.every((x,i)=>h(p+2*i)===x);
    const bl=p=>!good(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800?-1:p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const lit=p=>{
        const at=((p+4)&~3)+4*(h(p)&255);return good(at,4)?w(at):null;
    };
    const widths=new Set(),buttons=new Map(),roots=new Set();
    if(!good(HEADER,512))return {sites,exports,icons,glyphWidths:new Map(),attributes:new Map()};
    for(const p of find(rom,0xffff,0xb5f0,HEADER,rom.length-0x24e)){
        if(!shape(p,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb083,0x1c0c,0x0600,0x0e00,0x9000,0x0412,0x0c15])||
            !shape(p+0x58,[0x7821,0x1c08,0x38f7,0x2807,0xd900,0xe0d3])||
            !shape(p+0x22a,[0x7820,0x28ff,0xd000,0xe712])||
            !shape(p+0x248,[0xbcf0,0xbc02,0x4708]))continue;
        widths.add(p);
    }
    if(!widths.size)return {sites,exports,icons,glyphWidths:new Map(),attributes:new Map()};
    // Measuring a static string is another independently proved text
    // consumer. Include both direct and high-register-forwarded literals.
    for(const p of find(rom,0xf800,0xf000,HEADER+10,rom.length-3)){
        if(!widths.has(bl(p))||(h(p-2)&0xff00)!==0x2200)continue;
        let address=null;
        for(const [r0,r1] of [[p-6,p-4],[p-4,p-6]])
            if((h(r0)&0xff00)===0x2000&&(h(r1)&0xff00)===0x4900)address=lit(r1);
        const store=h(p-8),load=h(p-4),low=store>>>3&15,hi=(store&7)|(store>>>4&8);
        if(address===null&&(store&0xff00)===0x4600&&(load&0xff00)===0x4600&&
            low<8&&hi>=8&&hi<=12&&((load&7)|(load>>>4&8))===1&&(load>>>3&15)===hi&&
            (h(p-10)&0xff00)===(0x4800|(low<<8))&&(h(p-6)&0xff00)===0x2000)address=lit(p-10);
        if(address!==null&&decode(rom,address))roots.add(address);
    }
    const helpLabels=new Set();
    for(const p of find(rom,0xf800,0xf000,HEADER+36,rom.length-60)){
        const f=p-36;
        if(!widths.has(bl(p))||!shape(p-6,[0x2000,0x1c29,0x2200])||
            !shape(f,[0xb570,0xb083,0x1c05,0x0612,0x0e16])||
            !shape(p+4,[0x7821,0x2314,0x425b,0x1c1a,0x1a12,0x0612,0x0e12])||
            !shape(p+50,[0xb003,0xbc70,0xbc01,0x4700]))continue;
        helpLabels.add(f);
        if((h(p+18)&0xff00)!==0x4800||!shape(p+20,[0x9000,0x2000,0x9001,0x9502,0x1c08,0x2100,0x2301]))continue;
        const printer=bl(p+34),style=lit(p+18),a=style-ROM;
        if(!good(a,3)||!shape(printer,[0xb570,0xb084,0x1c0c,0x9e08,0x9d09,0x990a])||
            !shape(printer+82,[0x466a,0x7870,0x0100,0x240f,0x7310,0x7832,0x1c20])||
            !shape(printer+106,[0x466a,0x78b0,0x0100,0x4021,0x4301,0x7351])||
            !shape(bl(printer+124),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]))continue;
        const rgb=Array.from({length:3},(_,i)=>rom.readUInt8(a+i));
        if(rgb.some(x=>x>=16)||colors.size>=128)continue;
        colors.set(style,rgb);
        for(const [off,rd,i] of [[84,0,1],[92,2,0],[108,0,2]])
            sites.set(ROM+printer+off,`R[${rd}]=NativeMenuText.color(g,R[6],${i});`);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-3)){
        if(!helpLabels.has(bl(p))||(h(p-6)&0xff00)!==0x4800||
            !shape(p-4,[0x2100,0x2201]))continue;
        const v=lit(p-6);if(v!==null)roots.add(v);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+0x58,rom.length-3)){
        if(!widths.has(bl(p))||!shape(p-10,[0x2d00,0xd015,0x2000,0x1c29,0x2200]))continue;
        const start=p-0x58;
        if(!shape(start,[0xb5f0,0x4647,0xb480,0xb086,0x4680,0x1c0d,0x980c,0x0612,0x0e12,0x0600,0x0e07]))continue;
        buttons.set(start,bl(p));
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+12,rom.length-3)){
        if(!buttons.has(bl(p))||!shape(p-10,[0x2501,0x9500,0x2200,0x2300])&&
            !shape(p-8,[0x2501,0x9500,0x2200,0x2300]))continue;
        // The saved stack color setting is not a string. Each source is a
        // direct argument to the independently checked label renderer.
        for(let d=10;d<=12;d+=2){
            const q=p-d;
            if(!good(q,2)||(h(q)&0xfe00)!==0x4800)continue;
            const addr=lit(q);
            if(addr!==null)roots.add(addr);
        }
    }
    // A three-channel style passed alongside a static text string to a
    // printer initializer. Anchor both literals to two verified callees.
    for(const p of find(rom,0xf800,0xf000,HEADER+24,rom.length-3)){
        const f=bl(p);if(!good(f,136))continue;
        if(!shape(f,[0xb570,0x464e,0x4645,0xb460,0xb084,0x1c0d,0x990a,0x4688,0x990b,0x4689,0x9e0c])||
            !shape(f+74,[0x466b,0x7870,0x0100,0x250f,0x7318,0x7833,0x1c28,0x4018])||
            !shape(f+98,[0x466b,0x78b0,0x0100,0x402a,0x4302,0x735a])||
            !shape(bl(f+118),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]))continue;
        const direct=good(p-20,24)&&(h(p-16)&0xff00)===0x4900&&(h(p-10)&0xff00)===0x4900&&
            shape(p-20,[0x9500,0x9501])&&shape(p-14,[0x9102,0x9603])&&
            shape(p-8,[0x9104,0x2102,0x2202,0x2300]);
        const indexed=good(p-36,40)&&shape(p-36,[0x2101,0x9100,0x9101])&&(h(p-30)&0xff00)===0x4900&&
            shape(p-28,[0x9102,0x2100,0x9103])&&(h(p-22)&0xff00)===0x4a00&&
            shape(p-20,[0x464b,0x19d9,0x1871,0x0089,0x1889,0x6809,0x9104,0x2102,0x2206,0x2300])&&
            shape(p+18,[0x1c70,0x0600,0x0e06,0x2e02,0xd9c1]);
        const standalone=good(p-24,28)&&(h(p-18)&0xff00)===0x4900&&(h(p-12)&0xff00)===0x4900&&
            shape(p-24,[0x2101,0x9100,0x9601])&&shape(p-16,[0x9102,0x9603])&&
            shape(p-10,[0x6809,0x9104,0x2102,0x2203,0x2305]);
        const selected=good(p-36,40)&&(h(p-28)&0xff00)===0x4900&&(h(p-22)&0xff00)===0x4a00&&
            (h(p-20)&0xff00)===0x4c00&&shape(p-36,[0x2101,0x9100,0x2200,0x9201])&&
            shape(p-26,[0x9102,0x9203])&&
            shape(p-18,[0x6821,0x8a49,0x0089,0x1889,0x6809,0x9104,0x2102,0x2203,0x2305]);
        if(!direct&&!indexed&&!standalone&&!selected)continue;
        if(selected){
            const state=lit(p-20);
            if(state===null||(state&3)||!(state>=0x02000000&&state+4<=0x02040000||
                state>=0x03000000&&state+4<=0x03008000))continue;
        }
        const style=lit(p-(direct?16:indexed?30:standalone?18:28)),a=style-ROM;
        if(!good(a,3)||colors.size>=128)continue;
        const rgb=Array.from({length:3},(_,i)=>rom.readUInt8(a+i));
        if(rgb.some(x=>x>=16))continue;
        if(direct){
            const text=lit(p-10);if(text===null||!decode(rom,text))continue;
            roots.add(text);
        }else{
            const table=lit(standalone?p-12:p-22),off=table-ROM,entries=[];
            if(table===null||(table&3)||!good(off,24))continue;
            let next=null;
            for(let i=0;i<24&&good(off+4*i,4);i++){
                const text=w(off+i*4),tokens=decode(rom,text);
                if(!tokens||tokens.length<8||next!==null&&text!==next)break;
                entries.push(text);next=tokens.at(-1).address+1;
            }
            if(entries.length<3||entries.length%3||entries.length===24||pages.size>=16||
                (standalone||selected)&&entries.length!==3)continue;
            entries.forEach(v=>roots.add(v));pages.set(table,entries);
            sites.set(ROM+p-10,"R[1]=NativeMenuText.page(g,R[1]);");
        }
        colors.set(style,rgb);
        for(const [off,rd,i] of [[76,0,1],[84,3,0],[100,0,2]])
            sites.set(ROM+f+off,`R[${rd}]=NativeMenuText.color(g,R[6],${i});`);
    }
    function legacyPrinter(f){
        return shape(f,[0xb570,0xb084,0x1c0c,0x9e08,0x9d09,0x990a])&&
            shape(f+20,[0x9100,0x4669,0x7108,0x4668,0x7144,0x7182,0x71c3])&&
            shape(f+82,[0x466a,0x7870,0x0100,0x240f,0x7310,0x7832,0x1c20])&&
            shape(f+106,[0x466a,0x78b0,0x0100,0x4021,0x4301,0x7351])&&
            shape(f+118,[0x4668,0x1c29,0x2200])&&
            shape(bl(f+124),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]);
    }
    // This short wrapper passes text in R2, not in a stack argument.
    // Its first descriptor word is preserved through the checked consumer.
    // Select all literals that reach that argument unchanged, including
    // one-character labels, without importing neighboring ROM strings.
    const registerPrinters=new Set(),registerTexts=new Set(),
        preserve=require("./sprite-layout").preservesArgument;
    for(const f of find(rom,0xffff,0xb5f0,HEADER,rom.length-168)){
        if(!shape(f,[0xb5f0,0x4647,0xb480,0xb084,0x9c0a,0x9d0b,0x9f0c])||
            !shape(f+30,[0x46a8,0x9200,0x466a,0x7110,0x4668,0x7141,0x7183,0x71c4,0x7203,0x7244])||
            !shape(f+142,[0x4668,0x4641,0x1c3a])||
            !shape(f+152,[0x0400,0x0c00,0xb004,0xbc08,0x4698,0xbcf0,0xbc02,0x4708]))continue;
        const aliased=new Set([2]);
        let keepsText=true;
        for(let q=f+50;q<f+142;q+=2){
            const op=h(q),form=op&0xf800;
            if(form===0x7000){
                if(!aliased.has(op>>>3&7)||(op>>>6&31)<4){keepsText=false;break;}
                continue;
            }
            const high=(op&0xff00)===0x4600,dest=(op&7)|(op>>>4&8),src=op>>>3&15;
            if(high){
                if(dest>=13){keepsText=false;break;}
                if(src===13||aliased.has(src))aliased.add(dest);else aliased.delete(dest);
                continue;
            }
            if(!(form<=0x1800||form===0x2000||form===0x4800||form===0x6800||form===0x7800||
                (op&0xfc00)===0x4000)){keepsText=false;break;}
            for(const r of [...aliased])if(!preserve(op,r))aliased.delete(r);
        }
        if(!keepsText)continue;
        const consumer=bl(f+148);
        if(!shape(consumer,[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d])||
            !shape(consumer+0x3c,[0x1c21,0x1c30,0xc88c,0xc18c,0x6800,0x6008,0x4660,0x6120]))continue;
        registerPrinters.add(f);
    }
    if(registerPrinters.size)for(const p of find(rom,0xf800,0xf000,HEADER+40,rom.length-3)){
        if(!registerPrinters.has(bl(p)))continue;
        let args=0;
        for(let q=p-2;q>=p-40;q-=2){
            const op=h(q);
            if((op&0xf800)===0x9000&&(op&255)<3)args|=1<<(op&255);
            if((op&0xff00)===0x4a00){
                const source=lit(q),tokens=source===null?null:decode(rom,source);
                if(args===7&&tokens?.some(t=>t.kind==="glyph"&&t.code!==0))registerTexts.add(source);
                break;
            }
            if(!preserve(op,2))break;
        }
    }
    // The older printer ABI passes text at stack offset 8. A literal in
    // that slot is text only if the caller builds the other printer args
    // and the callee consumes that exact stack slot as its text stream.
    for(const p of find(rom,0xf800,0xf000,HEADER+18,rom.length-3)){
        if(!shape(p-18,[0x6821,0x311c,0x9100])||(h(p-12)&0xf8ff)!==0x9001||
            (h(p-10)&0xff00)!==0x4900||!shape(p-8,[0x9102])||
            (h(p-6)&0xff00)!==0x2100||(h(p-4)&0xff00)!==0x2200||(h(p-2)&0xff00)!==0x2300)continue;
        const f=bl(p);
        if(!legacyPrinter(f))continue;
        const address=lit(p-10),text=address===null?null:decode(rom,address);
        if(text&&text.length>=3&&text.some(t=>t.kind==="glyph"&&t.code!==0))roots.add(address);
    }
    const localDispatch=require("./local-thumb-dispatch").inspect;
    function readOnlyAttribute(f){
        if(!shape(f,[0xb500,0x0600,0x0e02,0x0609,0x0e09]))return false;
        const model=localDispatch(rom,f+22);
        if(!model||model.rd!==0)return false;
        for(const addr of [...model.targets,model.fallback]){
            const visited=new Set();
            let p=addr-ROM,returned=false;
            while(p>=f+26&&p<f+0x120&&good(p,4)&&!visited.has(p)&&visited.size<24){
                if(shape(p,[0xbc02,0x4708])){returned=true;break;}
                visited.add(p);
                const op=h(p);
                if((op&0xf800)===0xe000){p+=4+((op<<21)>>20);continue;}
                if((op&0xe000)!==0&&(op&0xf800)!==0x4800&&(op&0xf800)!==0x7800&&
                    (op&0xf800)!==0x2000)break;
                p+=2;
            }
            if(!returned)return false;
        }
        return true;
    }
    // A menu wrapper builds a printer descriptor on its stack. The
    // leading word is the text pointer; all subsequent edits initialize
    // descriptor bytes, not that word. The checked printer consumes it.
    for(const p of find(rom,0xffff,0x9003,HEADER+84,rom.length-172)){
        const f=p-84,q=p-2,start=f+0xf2,invoke=f+0xfc;
        if(!shape(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb087,0x1c0e,0x4690,0x4699])||
            (h(q)&0xff00)!==0x4800||!shape(p+2,[0xa903,0x7838,0x7108,0x1c08,0x7146])||
            !shape(start,[0xa903,0x72c8,0x1c08,0x21ff,0x2200])||
            !shape(bl(invoke),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]))continue;
        // Prove the descriptor receiver agrees with the stable R6 font
        // selector, and allow calls only to the two scalar font getters.
        const width=bl(f+0x64),attr=bl(f+0x84);
        if(!shape(width,[0x0600,0x0609,0x0e09])||!shape(width+8,[0x0dc0,0x1809,0x1889,0x7808,0x4770])||
            !readOnlyAttribute(attr))continue;
        const frame=new Set(),dataOps=require("./sprite-layout").preservesArgument;
        let safe=true;
        for(let a=p+2;a<start;a+=2){
            const op=h(a),d=op&7,r=op>>>3&7;
            if((op&0xf800)===0xf000){
                const t=bl(a);
                if(t!==width&&t!==attr){safe=false;break;}
                for(let arg=0;arg<4;arg++)frame.delete(arg);
                a+=2;continue;
            }
            if((op&0xf8ff)===0xa803){frame.add(op>>>8&7);continue;}
            if((op&0xf800)===0x7000){
                if(!frame.has(r)||(op>>>6&31)<4){safe=false;break;}
                continue;
            }
            if((op&0xffc0)===0x1c00){
                if(frame.has(r))frame.add(d);else frame.delete(d);
                continue;
            }
            if((op&0xf800)===0x7800||(op&0xf800)===0x2000||
                (op&0xe000)===0&&(op&0x1800)!==0x1800||
                (op&0xfc00)===0x4000||
                (op&0xfc00)===0x4400&&((op>>>8&3)===2&&(op&0x0080)===0||
                    (op>>>8&3)===0&&(op&0x0080)===0)){
                for(let r0=0;r0<8;r0++)if(!dataOps(op,r0))frame.delete(r0);
                continue;
            }
            safe=false;break;
        }
        const address=lit(q),text=safe&&address!==null?decode(rom,address):null;
        if(text&&text.length>=2&&text.some(t=>t.kind==="glyph"&&t.code!==0))roots.add(address);
    }
    // Placeholder expansion proves a second typed text consumer. Its
    // source and destination can come from separate literal loads with
    // a comparison that skips expansion when they are the same buffer.
    const expanders=new Set();
    for(const f of find(rom,0xffff,0xb530,HEADER,rom.length-0xec)){
        if(shape(f,[0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805])&&
            shape(f+0x4c,[0x7022,0x3401,0x782a,0x3501,0x7022])&&
            shape(f+0xe0,[0x20ff,0x7020,0x1c20,0xbc30,0xbc02,0x4708])&&bl(f+0x44)===f)
            expanders.add(f);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+12,rom.length-3)){
        if(!expanders.has(bl(p)))continue;
        let source=null,dest=null;
        const dstIns=h(p-10),destReg=dstIns>>>8&7,skip=h(p-6)&255;
        if((h(p-12)&0xff00)===0x4a00&&(dstIns&0xf800)===0x4800&&destReg>=4&&
            shape(p-8,[0x4282|(destReg<<3)])&&(h(p-6)&0xff00)===0xd000&&
            skip>=3&&skip<128&&good(p-2+2*skip,2)&&shape(p-4,[0x1c00|(destReg<<3),0x1c11])){
            source=lit(p-12);dest=lit(p-10);
        }else for(const [a,b] of [[p-4,p-2],[p-2,p-4]]){
            if((h(a)&0xff00)===0x4900&&(h(b)&0xff00)===0x4800){source=lit(a);dest=lit(b);break;}
        }
        if(source===null)for(const [a,b] of [[p-6,p-4],[p-4,p-6]]){
            const load=h(b),r=load>>>8&7;
            if((h(a)&0xff00)===0x4900&&(load&0xf800)===0x4800&&r>=4&&h(p-2)===(0x1c00|(r<<3))){
                source=lit(a);dest=lit(b);break;
            }
        }
        if(source!==null&&dest!==null&&dest>=0x02000000&&dest<0x02040000&&decode(rom,source))roots.add(source);
    }
    // Two preset-name banks share a bounded random selection, and a
    // third bank supplies explicit choices. The consumer copies at most
    // seven character bytes before terminating the mutable output.
    for(const p of find(rom,0xffff,0x2a06,HEADER+0x72,rom.length-38)){
        const f=p-0x72;
        if(!shape(f,[0xb510,0x0600,0x0609,0x0e0a,0x2800,0xd11f])||
            !shape(f+14,[0x6800,0x7a00,0x2800,0xd106])||!shape(f+24,[0xe005])||
            !shape(f+0x2a,[0x0400,0x0c00])||
            !shape(f+0x34,[0x0400,0x0b80,0x1900,0x6803])||
            !shape(f+0x3e,[0x6804,0xe00c])||!shape(f+0x4e,[0x0090,0x1840,0x6803])||
            !shape(f+0x56,[0x6800])||
            !shape(f+0x5a,[0x1844,0x2200,0x7818,0x28ff,0xd00c,0x18a1,0x1898,0x7800,0x7008,
                0x1c50,0x0600,0x0e02,0x2a06,0xd803,0x1898,0x7800,0x28ff,0xd1f2,0x2a07,0xd807,
                0x21ff,0x18a0,0x7001,0x1c50,0x0600,0x0e02,0x2a07,0xd9f8,0xbc10,0xbc01,0x4700]))continue;
        const lhs=f+22,rhs=f+0x24,other=f+0x4c;
        if((h(lhs)&0xff00)!==0x4c00||(h(rhs)&0xff00)!==0x4c00||(h(other)&0xff00)!==0x4900||
           (h(f+46)&0xff00)!==0x2100||!good(bl(f+0x26),2))continue;
        const count=h(f+46)&255,mod=bl(f+48),left=lit(lhs),right=lit(rhs),explicit=lit(other);
        if(count<2||count>32||(left&3)||right!==left+4*count||explicit!==right+4*count||
            pages.size>13||!shape(mod,[0x2900,0xd058,0x2301,0x4288,0xd200,0x46f7,0xb410,0x2401])||
            !shape(mod+48,[0x2200,0x4288,0xd300,0x1a40,0x084c,0x42a0,0xd305,0x1b00]))continue;
        const groups=[],names=new Set(),validName=ptr=>{
            if(ptr>=left)return false;
            const raw=decode(rom,ptr,ptr+8);
            return !!raw&&raw.every(t=>t.kind==="glyph"||t.kind==="end");
        };
        for(const base of [left,right,explicit]){
            const entries=[],bound=base===explicit?16:count;let stop=false;
            for(let j=0;j<bound&&good(base-ROM+4*j,4);j++){
                const a=w(base-ROM+4*j);
                if(!validName(a)){stop=!good(a-ROM,1);break;}
                entries.push(a);names.add(a);
            }
            if(base===explicit?entries.length<2||!stop:entries.length!==count)break;
            groups.push([base,entries]);
        }
        if(groups.length!==3||roots.size+names.size>256)continue;
        for(const [base,entries] of groups)pages.set(base,entries);
        for(const v of names)roots.add(v);
        for(const off of [0x3a,0x52])sites.set(ROM+f+off,"R[3]=NativeMenuText.page(g,R[0]);");
        sites.set(ROM+f+0x5e,"R[0]=NativeMenuText.read(g,R[3]);");
        for(const off of [0x68,0x78])sites.set(ROM+f+off,"R[0]=NativeMenuText.read(g,R[0]);");
    }
    const keyboardMaps=new Map();
    // Keyboard/layout rows carry a length, option bits and a prompt.
    // The selector is read from a live workspace byte; the resulting ROM
    // record is stored into that same workspace slot. Keep both live.
    for(const p of find(rom,0xffff,0x6018,HEADER+84,rom.length-24)){
        const f=p-84,q=p-14;
        if(!shape(f,[0xb570])||(h(f+2)&0xff00)!==0x4c00||(h(q-4)&0xff00)!==0x4d00||
            (h(q)&0xff00)!==0x4a00||(h(q-46)&0xff00)!==0x4e00||
            !shape(q-6,[0x6821])||!shape(q-2,[0x194b])||
            !shape(q+2,[0x360e,0x1988,0x7800,0x0080,0x1880,0x6800,0x6018,0x7900])||
            !shape(p+10,[0x6822,0x1950,0x6800,0x7841,0x00c9,0x20f0,0x1a40,0x1040,0x3006]))continue;
        const workspace=lit(f+2),offset=lit(q-4),prev=lit(q-46),table=lit(q),base=table-ROM;
        if(workspace===null||(workspace&3)||!(workspace>=0x02000000&&workspace+4<=0x02040000||
            workspace>=0x03000000&&workspace+4<=0x03008000)||offset===null||(offset&3)||offset>0x4000||
            prev+14!==offset||(base&3)||!good(base,12)||pages.size>=16)continue;
        const ptrs=[],rows=new Map();
        for(let j=0;j<16&&good(base+4*j,4);j++){
            const a=w(base+4*j),v=a-ROM;
            if(a===0)break;
            if((a&3)||!good(v,12)||v+12>base)break;
            if(!rows.has(a)){
                const fields=Array.from({length:8},(_,k)=>rom.readUInt8(v+k)),text=w(v+8);
                if(fields[0]!==0||fields[1]<1||fields[1]>16||fields[2]>7||fields[3]>1||fields[4]>1||
                    fields.slice(5).some(Boolean)||!decode(rom,text,text+64))break;
                rows.set(a,{fields,text});
            }
            ptrs.push(a);
        }
        const layout=[...rows.keys()].sort((a,b)=>a-b);
        if(ptrs.length<2||!good(base+4*ptrs.length,4)||w(base+4*ptrs.length)!==0||
            layout.some((a,i)=>a!==table-12*(layout.length-i)))continue;
        pages.set(table,ptrs);
        for(const [a,row] of rows){keyboards.set(a,row);roots.add(row.text);}
        keyboardMaps.set(workspace+":"+offset,rows);
        sites.set(ROM+p-2,"R[0]=NativeMenuText.page(g,R[0]);");
        const set=(at,rd,reg,field,word=false)=>sites.set(ROM+at,
            `R[${rd}]=NativeMenuText.keyboard(g,R[${reg}],${field},${word});`);
        set(p+2,0,0,4);set(p+16,1,0,1);
        // The same initializer can read the layout back after filling
        // the workspace. r5 still holds the offset across the call.
        if(good(p+56,14)&&good(bl(p+56),2)&&
            shape(p+60,[0x6821,0x194d,0x6828,0x7800,0x2800]))set(p+66,0,0,0);
        for(const l of find(rom,0xf800,0x4800,HEADER,rom.length-9)){
            if(lit(l)!==offset)continue;
            const r=h(l)>>>8&7,add=h(l+2),addr=add&7,load=h(l+4),row=load&7;
            if((add&0xfe00)!==0x1800||((add>>>3&7)!==r&&(add>>>6&7)!==r)||
                (load&0xfff8)!==(0x6800|(addr<<3)))continue;
            const field=h(l+6),k=field&7;
            if((field&0xf838)===(0x7800|(row<<3))&&(field>>>6&31)<8)set(l+6,k,row,field>>>6&31);
            if((field&0xfff8)===(0x6880|(row<<3)))set(l+6,k,row,8,true);
        }
    }
    // Closing a keyboard searches the entered string, with both the
    // terminator bound and final insertion position using the same live
    // layout pointer. The register holding its offset is carried across
    // separate branches rather than reloaded immediately before each read.
    if(keyboardMaps.size)for(const p of find(rom,0xffff,0x784a,HEADER+58,rom.length-49)){
        const f=p-58;
        if(!shape(f,[0xb530,0x2200])||(h(f+4)&0xff00)!==0x4900||(h(f+8)&0xff00)!==0x4c00||
            !shape(f+6,[0x6808])||!shape(f+10,[0x1900,0x6800,0x1c0d,0xe026])||
            !shape(f+28,[0x6809,0x20c0,0x0140,0x180b,0x1898,0x7800,0x2800,0xd011,0x28ff,0xd00f])||
            (h(f+48)&0xff00)!==0x4a00||!shape(f+50,[0x1888,0x6800,0x1909,0x6809,0x784a,0x3201,0x0612,0x0e12])||
            !shape(f+80,[0x1c50,0x0600,0x0e02,0x1c29,0x6808])||(h(f+90)&0xff00)!==0x4c00||
            !shape(f+92,[0x1900,0x6800,0x7840,0x4282,0xd3da,0xbc30,0xbc01,0x4700]))continue;
        const offset=lit(f+8),workspace=lit(f+4);
        if(!keyboardMaps.has(workspace+":"+offset)||lit(f+90)!==offset)continue;
        sites.set(ROM+p,"R[2]=NativeMenuText.keyboard(g,R[1],1,false);");
        sites.set(ROM+f+96,"R[0]=NativeMenuText.keyboard(g,R[0],1,false);");
    }
    const keyboardDispatch=(site,table,callbacks)=>{
        pages.set(table,callbacks);
        sites.set(ROM+site,`R[0]=NativeMenuText.callback(g,R[0],${hex(table)},${callbacks.length});`);
        targets.set(ROM+site,callbacks);
    };
    // Load an indirect callback indexed by an already typed layout
    // field. The exact live layout and the BX consumer are independent
    // witnesses; dispatch still uses the game's original register.
    if(keyboardMaps.size)for(const p of find(rom,0xffff,0x6800,HEADER+20,rom.length-12)){
        const f=p-20;
        if(!shape(f,[0xb500])||(h(f+2)&0xff00)!==0x4900||(h(f+4)&0xff00)!==0x4800||
            (h(f+8)&0xff00)!==0x4a00||!shape(f+6,[0x6800])||!shape(f+10,[0x1880,0x6800])||
            (h(f+14)&0xf83f)!==0x7800||!shape(f+16,[0x0080,0x1840,0x6800])||
            !shape(bl(p+2),[0x4700])||!shape(p+6,[0xbc01,0x4700]))continue;
        const layouts=keyboardMaps.get(lit(f+4)+":"+lit(f+8)),field=h(f+14)>>>6&31,table=lit(f+2),b=table-ROM;
        if(!layouts||field<2||field>3||table===null||(table&3)||pages.size>=16)continue;
        const used=new Set([...layouts.values()].map(r=>r.fields[field])),count=Math.max(...used)+1;
        if(used.size<2||count>16||!good(b,4*(count+1))||(w(b+count*4)&1))continue;
        const callbacks=Array.from({length:count},(_,i)=>w(b+4*i));
        if(callbacks.some(a=>!(a&1)||!good(a-ROM-1,4)||
            (h(a-ROM-1)&0xff00)!==0xb500&&h(a-ROM-1)!==0x4770))continue;
        keyboardDispatch(p,table,callbacks);
        // A nearby companion dispatch indexes a byte in the same
        // workspace, with its own table immediately preceding this one.
        // Keep the two address ranges disjoint despite their adjacency.
        for(let q=Math.max(HEADER,f-80);q<=f-28&&pages.size<16;q+=2){
            if(!shape(q,[0xb500])||(h(q+2)&0xff00)!==0x4900||(h(q+4)&0xff00)!==0x4800||
                (h(q+8)&0xff00)!==0x4a00||!shape(q+6,[0x6800])||
                !shape(q+10,[0x1880,0x7800,0x0080,0x1840,0x6800])||
                bl(q+20)!==bl(p+2)||!shape(q+24,[0xbc01,0x4700])||
                lit(q+4)!==lit(f+4)||lit(q+8)!==lit(f+8)+4)continue;
            const start=lit(q+2),n=(table-start)/4;
            if(start===null||!Number.isInteger(n)||n<2||n>16||(start&3)||!good(start-ROM,n*4))continue;
            const list=Array.from({length:n},(_,i)=>w(start-ROM+i*4));
            if(list.some(a=>!(a&1)||!good(a-ROM-1,4)||
                (h(a-ROM-1)&0xff00)!==0xb500&&h(a-ROM-1)!==0x4770))continue;
            keyboardDispatch(q+18,start,list);break;
        }
    }
    // A row printer uses the same page for a fill byte, packed color
    // style, and a rectangular matrix of strings. The loop fixes its row
    // count; the adjacent style table independently fixes its page count.
    for(const p of find(rom,0xffff,0x7801,HEADER+20,rom.length-70)){
        const f=p-20;
        if(!shape(f,[0xb5f0,0x4647,0xb480,0xb083,0x0600,0x0e06,0x0609,0x0e0d])||
            (h(f+16)&0xff00)!==0x4800||!shape(f+18,[0x1828,0x7801,0x1c30])||
            !shape(bl(f+24),[0xb530,0xb081,0x0600,0x0e00,0x0609,0x0e09])||
            !shape(f+28,[0x2400])||(h(f+30)&0xff00)!==0x4900||
            !shape(f+32,[0x00a8,0x1840,0x6807])||(h(f+38)&0xff00)!==0x4800||
            !shape(f+40,[0x4680,0x0123,0x3301,0x061b,0x0e1b,0x9700,0x2000,0x9001,0x00a0,
                0x0129,0x1840,0x4440,0x6800,0x9002,0x1c30,0x2101,0x2200])||
            !legacyPrinter(bl(f+74))||!shape(f+78,[0x1c60,0x0600,0x0e04])||
            (h(f+84)&0xff00)!==0x2c00||(h(f+86)&0xff00)!==0xd900||
            f+90+((h(f+86)<<24)>>23)!==f+42)continue;
        const fill=lit(f+16),style=lit(f+30),strings=lit(f+38),rowCount=(h(f+84)&255)+1;
        if(style===null||fill===null||strings===null||fill>=style||style-fill>8||
            ((style|fill|strings)&3)||rowCount<2||rowCount>8||pages.size>14)continue;
        const styles=[],names=[];let ended=false,next=null;
        for(let i=0;i<=8&&good(style-ROM+4*i,4);i++){
            const a=w(style-ROM+4*i),q=a-ROM;
            if(!good(q,4)||a>=fill||(a&3)||rom.readUInt8(q+3)||
                [0,1,2].some(j=>rom.readUInt8(q+j)>15)){ended=true;break;}
            if(i===8)break;
            styles.push(a);
        }
        if(!ended||styles.length<2||((fill+styles.length+3)&~3)!==style||
            !good(fill-ROM,style-fill)||!good(strings-ROM,4*rowCount*styles.length))continue;
        for(let j=styles.length;j<style-fill;j++)if(rom.readUInt8(fill-ROM+j))ended=false;
        if(!ended)continue;
        for(let i=0;i<styles.length*rowCount;i++){
            const a=w(strings-ROM+4*i),tokens=decode(rom,a,a+64);
            if(!tokens||tokens.length<4||next!==null&&a!==next)break;
            names.push(a);next=tokens.at(-1).address+1;
        }
        if(names.length!==styles.length*rowCount||roots.size+names.length>256)continue;
        const printer=bl(f+74);
        pages.set(style,styles);pages.set(strings,names);
        names.forEach(v=>roots.add(v));
        styles.forEach((v,i)=>{
            colors.set(v,Array.from({length:3},(_,j)=>rom.readUInt8(v-ROM+j)));
            exports.set(fill+i,{expr:rom.readUInt8(fill-ROM+i),kind:"row-fill"});
        });
        for(const [offset,r,j] of [[84,0,1],[92,2,0],[108,0,2]])
            sites.set(ROM+printer+offset,`R[${r}]=NativeMenuText.color(g,R[6],${j});`);
        sites.set(ROM+p,"R[1]=NativeMenuText.read(g,R[0]);");
        sites.set(ROM+f+36,"R[7]=NativeMenuText.page(g,R[0]);");
        sites.set(ROM+f+64,"R[0]=NativeMenuText.page(g,R[0]);");
    }
    if(roots.size>256)return {sites:new Map(),exports,icons,glyphWidths:new Map(),attributes:new Map()};
    // Alternative text lists share a counted row printer. Its three
    // branch-selected bases and the actual loop limit bound every read;
    // each target must independently decode as a complete text stream.
    for(const p of find(rom,0xffff,0x680a,HEADER+80,rom.length-35)){
        const f=p-60,printer=bl(p+22);
        if(!shape(f,[0x4640,0x2800,0xd114])||(h(f+6)&0xff00)!==0x4800||
            !shape(f+8,[0x6800,0x7a00])||(h(f+12)&0xff00)!==0x4e00||
            !shape(f+14,[0x2800,0xd10f])||(h(f+18)&0xff00)!==0x4e00||h(f+20)!==0xe00d||
            (h(p-12)&0xff00)!==0x4e00||!shape(p-10,[0x2400,0x2500,0x7eb8,0x00a1,0x1989,0x680a,0x3401,
                0x0121,0x3101,0x0609,0x0e09,0x9100,0x9501,0x9502,0x2102,0x2308])||
            !shape(p+26,[0x0624,0x0e24])||(h(p+30)&0xff00)!==0x2c00||(h(p+32)&0xff00)!==0xd900||
            p+36+((h(p+32)<<24)>>23)!==p-6||
            !shape(printer,[0xb5f0,0x4647,0xb480,0xb084,0x9c0a,0x9d0b,0x9f0c,0x0609,0x0e09,0x061b,0x0e1b])||
            !shape(printer+32,[0x9200,0x466a,0x7110,0x4668,0x7141,0x7183,0x71c4])||
            !shape(printer+0x8e,[0x4668,0x4641,0x1c3a])||
            !shape(bl(printer+0x94),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]))continue;
        const n=(h(p+30)&255)+1,bases=[lit(f+12),lit(f+18),lit(p-12)];
        if(n<2||n>8||new Set(bases).size!==3||pages.size>13)continue;
        const choices=new Map(),names=new Set(),printerNear=p-64;
        for(const base of bases){
            const at=base-ROM;
            if(base===null||(at&3)||!good(at,4*n)||at<p+36&&at+4*n>p-80||
                at<printer+0x98&&at+4*n>printer)break;
            const entries=Array.from({length:n},(_,i)=>w(at+4*i));
            if(entries.some(name=>{
                const t=decode(rom,name,name+64);
                return !t||!t.some(v=>v.kind==="glyph"&&v.code!==0);
            }))break;
            if(pages.has(base)&&entries.some((x,i)=>x!==pages.get(base)[i]))break;
            if([...choices.keys()].some(x=>x<base+4*n&&base<x+4*n))break;
            entries.forEach(v=>names.add(v));choices.set(base,entries);
        }
        if(choices.size!==3||roots.size+names.size>256)continue;
        for(const [base,entries] of choices)if(!pages.has(base))pages.set(base,entries);
        for(const v of names)roots.add(v);
        const allow=bases.map(base=>`(R[6]==${hex(base)}&&R[1]-R[6]>=0&&R[1]-R[6]<${n*4}&&((R[1]-R[6])&3)==0)`).join("||");
        sites.set(ROM+p,`R[2]=${allow}?NativeMenuText.page(g,R[1]):g.rw(R[1]);`);
        if(bl(printerNear)===printer&&(h(printerNear-16)&0xff00)===0x4a00&&
            shape(printerNear-14,[0x2101,0x9100,0x2100,0x9101,0x9102,0x2102,0x2308])){
            const label=lit(printerNear-16);
            if(label!==null&&decode(rom,label,label+64))roots.add(label);
        }
    }
    // A byte-string copy into a typed RAM record consumes an immutable
    // terminated stream. Preserve its original stores and terminator.
    const stringCopier=f=>shape(f,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,
        0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708]);
    for(const p of find(rom,0xf800,0xf000,HEADER+10,rom.length-3)){
        const copier=bl(p);
        if((h(p-2)&0xff00)!==0x4900||!stringCopier(copier))continue;
        const literalDest=(h(p-4)&0xff00)===0x4800?lit(p-4):null,helper=bl(p-6);
        const ram=addr=>addr>=0x02000000&&addr<0x02040000||addr>=0x03000000&&addr<0x03008000;
        let typed=ram(literalDest);
        if(!typed&&shape(helper,[0xb500,0x0600,0x0e02])&&(h(helper+6)&0xff00)===0x2a00&&
            (h(helper+6)&255)>=2&&(h(helper+6)&255)<=63&&
            shape(helper+8,[0xd901,0x2000,0xe006])&&(h(helper+14)&0xff00)===0x4800&&
            shape(helper+16,[0x00d1,0x1889])&&(h(helper+20)&0xff00)===0x4a00&&
            shape(helper+22,[0x1889,0x6800,0x1840,0xbc02,0x4708])){
            const arena=lit(helper+14),offset=lit(helper+20);
            typed=ram(arena)&&!(arena&3)&&offset!==null&&offset<=0x10000&&!(offset&3);
        }
        const label=lit(p-2),tokens=typed&&label!==null?decode(rom,label,label+128):null;
        if(!tokens||tokens.length<2||!tokens.some(t=>t.kind==="glyph"&&t.code!==0)||roots.size>=256)continue;
        roots.add(label);
        sites.set(ROM+copier+12,"R[2]=NativeMenuText.read(g,R[1]);");
    }
    // A second family initializes an entire contiguous array of string
    // members. Prove the shared live arena and fixed spacing from all
    // calls, then validate each immutable source independently.
    for(const p of find(rom,0xffff,0x6820,HEADER+4,rom.length-32)){
        const f=p-4;
        if(!shape(f,[0xb510])||(h(f+2)&0xff00)!==0x4c00)continue;
        const arena=lit(f+2);
        if(arena===null||(arena&3)||!(arena>=0x02000000&&arena<=0x0203fffc||
            arena>=0x03000000&&arena<=0x03007ffc))continue;
        const copier=bl(p+8);
        if(!stringCopier(copier))continue;
        const rows=[],offsets=[],lengths=[];
        let ended=false,stride=null,next=null;
        for(let j=0;j<=32;j++){
            const a=p+12*j;
            if(shape(a,[0xbc10,0xbc01,0x4700])){ended=j>=3;break;}
            if(j===32||!good(a,12)||!shape(a,[0x6820])||(h(a+2)&0xff00)!==0x4900||
                !shape(a+4,[0x1840])||(h(a+6)&0xff00)!==0x4900||bl(a+8)!==copier)break;
            const dest=lit(a+2),label=lit(a+6),text=label===null?null:decode(rom,label,label+64);
            if(dest===null||dest>0x8000||!text||next!==null&&label!==next||
                !text.some(x=>x.kind==="glyph"&&x.code!==0))break;
            if(j===1)stride=dest-offsets[0];
            if(j>0&&(stride<2||stride>64||dest-offsets[j-1]!==stride))break;
            next=text.at(-1).address+1;
            rows.push(label);offsets.push(dest);lengths.push(next-label);
        }
        if(!ended||lengths.some(n=>n>stride)||rows[0]-ROM<p+12*rows.length+6&&next-ROM>f||
            roots.size+rows.length>256)continue;
        for(const label of rows)roots.add(label);
        sites.set(ROM+copier+12,"R[2]=NativeMenuText.read(g,R[1]);");
    }
    // Decimal formatting combines a table of powers of ten and a
    // glyph alphabet. Verify scales and the bounded digit lookup, not
    // merely a word pattern near a string-copy call.
    for(const p of find(rom,0xffff,0x6818,HEADER+20,rom.length-134)){
        const f=p-20;
        if(!shape(f,[0xb5f0,0x4647,0xb480,0x1c04,0x1c0e,0x061b])||(h(f+12)&0xff00)!==0x4800||
            !shape(f+14,[0x0d9b,0x3b04,0x181b,0x6818])||
            (h(f+42)&0xff00)!==0x4800||!shape(f+44,[0x4680,0x1c30,0x1c29])||
            !shape(f+102,[0x2a09,0xd803,0x4646,0x1990,0x7800,0xe000,0x20ac,0x7018])||
            !shape(f+130,[0x1c28,0x210a])||bl(f+50)!==bl(f+134)||!good(bl(f+50),2)||
            !shape(f+138,[0x1c05,0x2d00,0xdcce,0x20ff,0x7020]))continue;
        const base=lit(f+12),digits=lit(f+42),at=base-ROM,from=digits-ROM;
        if(base===null||digits===null||(at&3)||!good(at,40)||!good(from,10)||digits+16!==base||
            at<f+148&&at+40>f)continue;
        const powers=Array.from({length:10},(_,i)=>10**i),glyphs=Array.from({length:10},(_,i)=>rom.readUInt8(from+i));
        if(powers.some((x,i)=>w(at+4*i)!==x)||glyphs.some((x,i)=>x<0x40||x>=0xf7||x!==glyphs[0]+i))continue;
        const selector=powers.reduceRight((s,x,i)=>`R[3]==${hex(base+4*i)}?${x}:${s}`,"g.rw(R[3])");
        sites.set(ROM+p,`R[0]=${selector};`);
        sites.set(ROM+f+110,`R[0]=R[6]==${hex(digits)}&&R[2]>=0&&R[2]<10&&R[0]==R[6]+R[2]?R[2]+${glyphs[0]}:g.rb(R[0]);`);
    }
    // A fixed-width, named default record is copied into mutable
    // state, then the adjacent fields are cleared independently.
    // Recover the record members, not an untyped ROM interval.
    for(const p of find(rom,0xffff,0xc838,HEADER+18,rom.length-79)){
        const f=p-18;
        if(!good(f,94)||!shape(f,[0xb530])||(h(f+2)&0xff00)!==0x4a00||
            !shape(f+4,[0x6811])||(h(f+6)&0xff00)!==0x4800||(h(f+8)&0xff00)!==0x4b00||
            !shape(f+10,[0x18c9])||(h(f+12)&0xff00)!==0x2400||
            !shape(f+14,[0x00e4,0x1900,0xc838,0xc138,0xc838,0xc138,0x6800,0x6008,
                0x2100,0x1c14,0x1c25])||(h(f+36)&0xff00)!==0x4b00||
            !shape(f+38,[0x2200,0x6828,0x18c0,0x1840,0x7002,0x3101,0x2911,0xddf8]))continue;
        const workspace=lit(f+2),list=lit(f+6),destination=lit(f+8),after=lit(f+36),
            distance=(h(f+12)&255)*8,addr=list+distance,at=addr-ROM;
        if(workspace===null||!(workspace>=0x02000000&&workspace<=0x0203fffc||
            workspace>=0x03000000&&workspace<=0x03007ffc)||(workspace&3)||
            list===null||distance<28||distance%28!==0||(addr&3)||!good(at,28)||
            destination===null||destination<4||after!==destination+28||
            at<f+94&&at+28>f)continue;
        const title=decode(rom,addr,addr+7),a=rom.readUInt8(at+10),b=rom.readUInt8(at+11),
            desc=[w(at+12),w(at+16)];
        if(!title||title.at(-1).address!==addr+6||title.some(t=>t.kind!=="glyph"&&t.kind!=="end")||
            rom.readUInt8(at+7)>8||rom.readUInt16LE(at+8)>4000||b<1||b>a||a>32||
            desc[0]===desc[1]||desc.some(x=>!decode(rom,x,x+96))||
            rom.readUInt8(at+20)===0||rom.readUInt8(at+20)>168||rom.readUInt8(at+27)!==0)continue;
        const packed=Array.from({length:7},(_,j)=>hex(w(at+4*j)));
        for(const n of [0,1]){
            const base=hex(addr+12*n),body=[3,4,5].map((rd,j)=>
                `R[${rd}]=R[0]==${base}?${packed[n*3+j]}:g.rw((R[0]&~3)+${j*4});`);
            sites.set(ROM+p+4*n,body.join("")+"R[0]+=12;");
        }
        sites.set(ROM+p+8,`R[0]=R[0]==${hex(addr+24)}?${packed[6]}:g.rw(R[0]);`);
        if(roots.size+3<=256){roots.add(addr);for(const x of desc)roots.add(x);}
    }
    const menuOptions=require("./menu-option-rows").prepare(rom,expanders,decode);
    if(![...menuOptions.sites].some(([pc])=>sites.has(pc))){
        for(const [pc,code] of menuOptions.sites)sites.set(pc,code);
        for(const [pc,callbacks] of menuOptions.targets)targets.set(pc,callbacks);
        for(const text of menuOptions.roots)roots.add(text);
        const newStyles=[...menuOptions.colors.keys()].filter(style=>!colors.has(style));
        if(colors.size+newStyles.length<=128&&
            ![...menuOptions.colorSites].some(([pc,code])=>sites.has(pc)&&sites.get(pc)!==code)){
            for(const [style,rgb] of menuOptions.colors)colors.set(style,rgb);
            for(const [pc,code] of menuOptions.colorSites)sites.set(pc,code);
        }
    }
    // A bounded identifier-to-label table feeds the same terminated-byte
    // copier. Match the signed bias, unsigned branch and fallback separately;
    // the exact CMP bound owns the pointer words, not arbitrary neighbors.
    for(const p of find(rom,0xffff,0x6809,HEADER+50,rom.length-78)){
        const f=p-50,limit=h(f+18)&255;
        if(!shape(f,[0xb570,0x1c06,0x0409,0x0412,0x0c14,0x0c08])||(h(f+12)&0xff00)!==0x4a00||
            !shape(f+14,[0x1889,0x0c0d])||(h(f+18)&0xff00)!==0x2d00||limit<2||limit>127||
            !shape(f+20,[0xd816])||!shape(f+26,[0x2801,0xd106])||(h(f+30)&0xff00)!==0x4900||
            !shape(f+32,[0xe008])||(h(p-6)&0xff00)!==0x4800||
            !shape(p-4,[0x00a9,0x1809,0x6809,0x1c30])||!shape(p+8,[0x1c01,0xe00b])||
            !shape(f+68,[0x2c00,0xd100,0x2412,0x1c30,0x2100,0x1c22])||
            !shape(f+86,[0x2c00,0xd00e,0x1b88,0x0400,0x0c00,0x42a0,0xd207])||
            !shape(f+122,[0xbc70,0xbc02,0x4708]))continue;
        const mode=bl(f+22),copier=bl(p+4);
        if(!shape(mode,[0xb500,0x0400,0x0c01])||!stringCopier(copier))continue;
        const base=lit(p-6),at=base-ROM,next=at+4*(limit+1),bias=lit(f+12),special=lit(f+30);
        if(base===null||(base&3)||!good(at,4*(limit+1))||(at<f+128&&f<next)||
            bias===null||(bias&65535)||(bias>>>16)<0xff00||
            special===null||pages.has(base)||[...pages].some(([src,rows])=>base<src+4*rows.length&&src<ROM+next))continue;
        const row=Array.from({length:limit+1},(_,i)=>w(at+4*i)),texts=[...new Set([...row,special])].sort((a,b)=>a-b);
        if(texts.length<3||roots.size+texts.length>512||texts.some((text,i)=>{
            const stop=Math.min(text+64,texts[i+1]??text+64),tokens=decode(rom,text,stop);
            return !tokens||!tokens.some(t=>t.kind==="glyph"&&t.code!==0)||
                tokens.some(t=>t.address>=base&&t.address<ROM+next);
        }))continue;
        for(const text of texts)roots.add(text);
        pages.set(base,row);
        sites.set(ROM+p,`R[1]=R[1]>=${hex(base)}&&R[1]<${hex(ROM+next)}&&(R[1]&3)==0?NativeMenuText.page(g,R[1]):g.rw(R[1]);`);
        sites.set(ROM+copier+12,"R[2]=NativeMenuText.read(g,R[1]);");
    }
    // A window-ID printer may receive a literal style stack argument
    // while its string is live in RAM. Verify producer stores and all
    // three palette-channel loads before exporting only the triplet.
    for(const p of find(rom,0xf800,0xf000,HEADER+22,rom.length-3)){
        const printer=bl(p);
        if(!shape(printer,[0xb570,0xb084,0x1c0c,0x9e08,0x9d09,0x990a])||
            !shape(printer+82,[0x466a,0x7870,0x0100,0x240f,0x7310,0x7832,0x1c20])||
            !shape(printer+106,[0x466a,0x78b0,0x0100,0x4021,0x4301,0x7351])||
            !shape(bl(printer+124),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]))continue;
        const cached=p=>good(p,2)&&(h(p)&0xfe07)===0x7800&&((h(p)>>>6)&31)===0&&((h(p)>>>3)&7)>=4;
        const high=p=>good(p,2)&&(h(p)&0xfff8)===0x4688;
        let style=null,source=null;
        if(cached(p-14)&&(h(p-12)&0xff00)===0x4900&&
            shape(p-10,[0x9100,0x9601,0x9402,0x2102,0x2300]))style=lit(p-12);
        if(cached(p-20)&&(h(p-18)&0xff00)===0x4900&&high(p-16)&&
            shape(p-14,[0x9100,0x9601])&&(h(p-10)&0xff00)===0x4900&&
            shape(p-8,[0x9102,0x2100,0x2202])&&(h(p-2)&0xff00)===0x2300){
            style=lit(p-18);source=lit(p-10);
        }
        if(cached(p-18)&&(h(p-16)&0xff00)===0x4900&&high(p-14)&&
            shape(p-12,[0x9100,0x9601,0x9402,0x2100])&&
            (h(p-4)&0xff00)===0x2200&&(h(p-2)&0xff00)===0x2300)style=lit(p-16);
        // Two consecutive fixed-window labels preserve the same
        // palette and clock arguments across the already proved printer.
        if(style===null&&(h(p-22)&0xff00)===0x4d00&&
            shape(p-20,[0x9500,0x2401,0x4264,0x9401])&&(h(p-12)&0xff00)===0x4800&&
            shape(p-10,[0x9002,0x2001,0x2102,0x2202,0x2302])&&
            shape(p+4,[0x9500,0x9401])&&good(p+8,2)&&(h(p+8)&0xff00)===0x4800&&
            shape(p+10,[0x9002,0x2002,0x2102,0x2202,0x2302])&&bl(p+20)===printer){
            style=lit(p-22);source=lit(p-12);
            const other=lit(p+8);
            if(other!==null&&roots.size<512&&decode(rom,other,other+64))roots.add(other);
        }
        // Some card labels have a direct style and clock in alternate
        // registers, but the same three exact outgoing stack slots.
        const s=h(p-22),styleReg=(s>>>8)&7,clock=h(p-18),clockReg=(clock>>>8)&7;
        if(style===null&&(s&0xf800)===0x4800&&(clock&0xf8ff)===0x2001&&
            shape(p-20,[0x9000|(styleReg<<8)])&&shape(p-16,[0x4240|(clockReg<<3)|clockReg,0x9001|(clockReg<<8)])&&
            (h(p-12)&0xff00)===0x4800&&shape(p-10,[0x9002])&&(h(p-8)&0xff00)===0x2000&&(h(p-8)&255)<32&&
            shape(p-6,[0x2102,0x2202])&&(h(p-2)&0xff00)===0x2300){
            style=lit(p-22);source=lit(p-12);
        }
        // The printed stack string can end with a literal suffix that
        // passes through the independently verified append/copy pair.
        const append=bl(p-20),copy=bl(append+16);
        if(source===null&&(h(p-22)&0xff00)===0x4900&&shape(append,[0xb500,0x1c02,0xe000,0x3201,0x7810,
            0x28ff,0xd1fb,0x1c10])&&stringCopier(copy)&&shape(append+20,[0xbc02,0x4708])&&
            shape(p-16,[0x9500,0x9401,0xa803,0x9002,0x2001,0x2102,0x223e])&&(h(p-2)&0xff00)===0x2300){
            source=lit(p-22);
            if(source!==null&&good(source-ROM,1)&&rom.readUInt8(source-ROM)===255)
                exports.set(source,{expr:255,kind:"end"});
            if(source!==null&&(exports.has(source)||decode(rom,source,source+64)))
                sites.set(ROM+copy+12,"R[2]=NativeMenuText.read(g,R[1]);");
        }
        const y=h(p-2),yArgument=(y&0xff00)===0x2300||(y&0xffc7)===0x1c03&&((y>>>3)&7)>=4;
        if(style===null&&cached(p-18)&&[0x4641,0x4649].includes(h(p-16))&&
            shape(p-14,[0x9100,0x9601])&&(h(p-10)&0xff00)===0x4900&&
            shape(p-8,[0x9102,0x2100,0x2202])&&yArgument)source=lit(p-10);
        if(source!==null&&roots.size<512&&decode(rom,source,source+64))roots.add(source);
        if(style===null||!good(style-ROM,3)||colors.size>=128)continue;
        const rgb=Array.from({length:3},(_,i)=>rom.readUInt8(style-ROM+i));
        if(rgb.some(v=>v>15))continue;
        colors.set(style,rgb);
        for(const [off,rd,i] of [[84,0,1],[92,2,0],[108,0,2]])
            sites.set(ROM+printer+off,`R[${rd}]=NativeMenuText.color(g,R[6],${i});`);
    }
    const begins=[...new Set([...roots,...(registerTexts.size<=80?registerTexts:[])])].sort((a,b)=>a-b);
    for(const [i,source] of begins.entries()){
        const t=decode(rom,source,begins[i+1]??ROM+rom.length);if(!t)continue;
        for(const tok of t){
            exports.set(tok.address,{expr:tok.code,kind:tok.kind});
            for(const [i,x] of tok.operands.entries())exports.set(tok.address+1+i,{expr:x,kind:"operand"});
        }
    }
    if(!exports.size)return {sites:new Map(),exports,icons,glyphWidths:new Map(),attributes:new Map()};
    // Two keyboard page selectors use paired permutations of a live
    // state byte. Their shared workspace and adjacent tables bound them.
    const permutations=new Map(),pageFns=new Map();
    for(const p of find(rom,0xffff,0x1840,HEADER+12,rom.length-6)){
        const f=p-12;
        if((h(f)&0xff00)!==0x4900||(h(f+2)&0xff00)!==0x4800||(h(f+6)&0xff00)!==0x4a00||
            !shape(f+4,[0x6800])||!shape(f+8,[0x1880,0x7800,0x1840,0x7800,0x4770]))continue;
        const slot=lit(f+2),delta=lit(f+6),src=lit(f);
        if(slot===null||(slot&3)||!(slot>=0x02000000&&slot<=0x0203fffc||slot>=0x03000000&&slot<=0x03007ffc)||
            delta===null||delta>0x4000||src===null||!good(src-ROM,4))continue;
        const key=slot+":"+delta;
        if(!permutations.has(key))permutations.set(key,new Map());
        permutations.get(key).set(src,ROM+p+2);
    }
    for(const records of permutations.values()){
        if(records.size!==2)continue;
        const [a,b]=[...records.keys()].sort((x,y)=>x-y),n=b-a,end=b+n-ROM;
        if(n<2||n>8||(end&3)||!good(a-ROM,2*n+4)||
            !(w(end)&1)||!good(w(end)-ROM-1,4))continue;
        const groups=[a,b].map(ptr=>Array.from({length:n},(_,i)=>rom.readUInt8(ptr-ROM+i)));
        if(groups.some(v=>new Set(v).size!==n||v.some(x=>x>=n))||
            groups.every((v,i)=>v.every((x,j)=>x===groups[1-i][j])))continue;
        for(const [i,ptr] of [a,b].entries()){
            if(groups[i].some((v,j)=>exports.has(ptr+j)&&exports.get(ptr+j).expr!==v))continue;
            groups[i].forEach((v,j)=>exports.set(ptr+j,{expr:v,kind:"page-state"}));
            sites.set(records.get(ptr),"R[0]=NativeMenuText.read(g,R[0]);");
            pageFns.set(records.get(ptr)-ROM-14,n);
        }
    }
    // A nearby direct-index helper may reorder the same page set without
    // modifying the workspace. Its adjacent third permutation must have
    // the identical arity and share the independent two-table proof.
    for(const records of permutations.values()){
        if(records.size!==2)continue;
        const [a,b]=[...records.keys()].sort((x,y)=>x-y),n=b-a,f=records.get(a)-ROM-14,first=a-n;
        if(pageFns.get(f)!==n||!good(first-ROM,n))continue;
        const v=Array.from({length:n},(_,i)=>rom.readUInt8(first-ROM+i));
        if(new Set(v).size!==n||v.some((x,i)=>x>=n||exports.has(first+i)&&exports.get(first+i).expr!==x))continue;
        for(let p=Math.max(HEADER,f-64);p<=f+32&&good(p,12);p+=2){
            if(!shape(p,[0x0600,0x0e00])||(h(p+4)&0xff00)!==0x4900||
                !shape(p+6,[0x1840,0x7800,0x4770])||lit(p+4)!==first)continue;
            v.forEach((x,i)=>exports.set(first+i,{expr:x,kind:"page-state"}));
            sites.set(ROM+p+8,"R[0]=NativeMenuText.read(g,R[0]);");
        }
    }
    const pageWidths=new Map(),widthReaders=new Map();
    // Cursor geometry: the same proved page selector feeds the column
    // count and the fixed-stride coordinate table. Never export padding.
    for(const p of find(rom,0xffff,0x1900,HEADER+10,rom.length-29)){
        const f=p-10;
        if((h(f)&0xff00)!==0x4c00||(h(p+12)&0xff00)!==0x4900||
            !shape(p-4,[0x0600,0x0e00,0x1900,0x7800,0x4286,0xda13])||
            !shape(p+14,[0x0600,0x0d40,0x1830,0x1840,0x7800,0x3026]))continue;
        const reader=bl(f+2),n=pageFns.get(reader),counts=lit(f),coords=lit(p+12);
        if(!n||bl(p+8)!==reader||coords!==counts+n||!good(counts-ROM,n+8*n))continue;
        const widths=Array.from({length:n},(_,i)=>rom.readUInt8(counts-ROM+i)),values=new Map();
        if(widths.some(x=>x<2||x>8))continue;
        let ok=true;
        for(let i=0;i<n;i++){
            values.set(counts+i,widths[i]);
            let last=-1;
            for(let j=0;j<widths[i];j++){
                const a=coords+8*i+j,x=rom.readUInt8(a-ROM);
                if(x<=last||x>160){ok=false;break;}
                last=x;values.set(a,x);
            }
        }
        if(!ok||[...values].some(([a,x])=>exports.has(a)&&exports.get(a).expr!==x))continue;
        pageWidths.set(counts,{reader,n});
        for(const [a,x] of values)exports.set(a,{expr:x,kind:"page-geometry"});
        for(const a of [p+2,p+22])sites.set(ROM+a,"R[0]=NativeMenuText.read(g,R[0]);");
    }
    // The same page count is queried independently by navigation.
    // Require its checked selector again rather than inferring a read
    // from otherwise unrelated code that happens to load this address.
    if(pageWidths.size)for(const p of find(rom,0xffff,0x1900,HEADER+12,rom.length-9)){
        const f=p-12;
        if(!shape(f,[0xb510])||(h(f+2)&0xff00)!==0x4c00||
            !shape(f+8,[0x0600,0x0e00,0x1900,0x7800,0xbc10,0xbc02,0x4708]))continue;
        const v=pageWidths.get(lit(f+2));
        if(v&&bl(f+4)===v.reader){
            sites.set(ROM+p+2,"R[0]=NativeMenuText.read(g,R[0]);");
            widthReaders.set(f,v);
        }
    }
    // A character matrix has eight bytes per row and four rows per
    // page. Bind it to the independently verified page selector and
    // adjacent column-count bytes, excluding unselectable padding.
    if(pageWidths.size)for(const p of find(rom,0xffff,0x7820,HEADER+38,rom.length-9)){
        const f=p-38;
        if(!shape(f,[0xb570,0x1c04,0x1c0d,0x0424,0x0c24,0x042d,0x0c2d])||
            (h(f+14)&0xff00)!==0x4e00||
            !shape(f+20,[0x0424,0x1424,0x042d,0x136d,0x1964,0x0600,0x0cc0,0x1824,0x19a4,0x7820,
                0xbc70,0xbc02,0x4708]))continue;
        const base=lit(f+14),reader=bl(f+16),n=pageFns.get(reader);
        if(base===null||!n||!good(base-ROM,32*n))continue;
        const counts=base+32*n,proof=pageWidths.get(counts);
        if(!proof||proof.reader!==reader||proof.n!==n)continue;
        const values=new Map();
        let widths=0;
        for(let i=0;i<n;i++){
            const w=rom.readUInt8(counts-ROM+i);
            widths|=w<<(4*i);
            for(let r=0;r<4;r++)for(let c=0;c<w;c++){
                const a=base+32*i+8*r+c;
                values.set(a,rom.readUInt8(a-ROM));
            }
        }
        if([...values].some(([a,v])=>v>=0xf7||exports.has(a)&&exports.get(a).expr!==v))continue;
        for(const [a,v] of values)exports.set(a,{expr:v,kind:"keyboard-cell"});
        sites.set(ROM+p,`R[0]=NativeMenuText.keyCell(g,R[4],R[0],R[5],${hex(base)},${n},${hex(widths>>>0)});`);
    }
    // The extra column maps cursor rows to actions, not characters.
    // The typed width helper distinguishes it from the character grid;
    // a neighboring, independently proved callback catalog ends the enum.
    const {inspectLoopedStateDispatch}=require("./thumb-callback-catalog");
    if(widthReaders.size)for(const p of find(rom,0xffff,0x7808,HEADER+42,rom.length-20)){
        const f=p-42;
        if(!shape(f,[0xb530,0xb081,0x466d,0x3502,0x4668,0x1c29])||
            !shape(f+16,[0x4668,0x2100,0x5e44])||!widthReaders.has(bl(f+22))||
            !shape(f+26,[0x0600,0x0e00,0x4284,0xdb08])||(h(f+34)&0xff00)!==0x4800||
            !shape(f+36,[0x2200,0x5ea9,0x1809,0x7808,0xe003])||
            !shape(f+52,[0x2000,0xb001,0xbc30,0xbc02,0x4708]))continue;
        const getter=bl(f+12),base=lit(f+34);
        if(base===null||(base&3)||!good(base-ROM,4)||!good(getter,30))continue;
        if((h(getter)&0xff00)!==0x4a00||(h(getter+4)&0xff00)!==0x4b00||
            (h(getter+16)&0xff00)!==0x4b00||!shape(getter+2,[0x6812])||
            !shape(getter+6,[0x18d2,0x7813,0x011a,0x18d2,0x0092])||
            !shape(getter+18,[0x18d2,0x8dd3,0x8003,0x8e10,0x8008,0x4770]))continue;
        let boundary=false;
        for(let q=f+64;q<f+0x200&&good(q,16);q+=2){
            if(h(q)!==0xb530||(h(q+4)&0xff00)!==0x4d00||lit(q+4)!==base+4)continue;
            if(inspectLoopedStateDispatch(rom,q+14)){boundary=true;break;}
        }
        if(!boundary)continue;
        const values=Array.from({length:4},(_,i)=>rom.readUInt8(base-ROM+i));
        if(new Set(values).size!==4||values.some((v,i)=>v>=4||exports.has(base+i)&&exports.get(base+i).expr!==v))continue;
        for(const [i,v] of values.entries())exports.set(base+i,{expr:v,kind:"keyboard-action"});
        sites.set(ROM+p,`R[0]=R[1]>=${hex(base)}&&R[1]<${hex(base+4)}?NativeMenuText.read(g,R[1]):g.rb(R[1]);`);
    }
    // Mode crosswalks can use the same pair index as font dimensions,
    // but end at a separately consumed dense scalar map. Prove both.
    for(const p of find(rom,0xffff,0x7808,HEADER+38,rom.length-26)){
        const f=p-14,next=f+24,caller=f-24;
        if(!shape(f,[0x0600,0x0609,0x0e09])||(h(f+6)&0xff00)!==0x4a00||
            !shape(f+8,[0x0dc0,0x1809,0x1889,0x7808,0x4770])||
            !shape(caller,[0xb500,0x0600,0x0e00,0x0609,0x0e09])||bl(caller+10)!==f||
            !shape(caller+14,[0x0600,0x0e00,0xbc02,0x4708])||
            !shape(next,[0x0600,0x0e00])||(h(next+4)&0xff00)!==0x4900||
            !shape(next+6,[0x1840,0x7800,0x4770]))continue;
        const a=lit(f+6),b=lit(next+4),n=(b-a)/2;
        if(!Number.isInteger(n)||n<2||n>16||(b&3)||!good(a-ROM,2*n))continue;
        const bias=rom.readUInt8(a-ROM+1);
        let len=0;
        for(let j=4;j<=32&&good(b-ROM+j,4);j+=4){
            const dst=w(b-ROM+j),d=dst-ROM-1;
            if((dst&1)&&good(d,4)&&((h(d)&0xff00)===0xb500||h(d)===0x4770)){len=j;break;}
        }
        if(!len||bias<n||bias+n>len||Array.from({length:n},(_,i)=>
            rom.readUInt8(a-ROM+2*i)!==i||rom.readUInt8(a-ROM+2*i+1)!==i+bias).some(Boolean))continue;
        const raw=Array.from({length:2*n+len},(_,i)=>rom.readUInt8(a-ROM+i));
        if(raw.some((v,i)=>v>=len||exports.has(a+i)&&exports.get(a+i).expr!==v))continue;
        raw.forEach((v,i)=>exports.set(a+i,{expr:v,kind:"mode-crosswalk"}));
        sites.set(ROM+p,"R[0]=NativeMenuText.read(g,R[1]);");
        sites.set(ROM+next+8,"R[0]=NativeMenuText.read(g,R[0]);");
    }
    function scan(start,end){
        for(let p=start;p<end;p+=2){
            if(!good(p,2))break;
            const op=h(p),rd=op&7,base=(op>>>3)&7;
            if((op&0xf800)===0x7800)sites.set(ROM+p,`R[${rd}]=NativeMenuText.read(g,R[${base}]+${(op>>>6)&31});`);
            else if((op&0xfe00)===0x5c00)sites.set(ROM+p,`R[${rd}]=NativeMenuText.read(g,R[${base}]+R[${(op>>>6)&7}]);`);
        }
    }
    for(const p of widths)scan(p,p+0x24a);
    for(const f of expanders)for(const offset of [6,0x38,0x50,0xc0,0xc8,0xd0]){
        const op=h(f+offset);
        if((op&0xfff8)===0x7828)sites.set(ROM+f+offset,`R[${op&7}]=NativeMenuText.read(g,R[5]);`);
    }
    // Text cursor animation selects one of four X offsets from two
    // bits of its live state. Decode only those four offsets at the
    // proven bitmap consumer, not the neighboring cartridge bytes.
    for(const p of find(rom,0xffff,0x780a,HEADER+12,rom.length-34)){
        if(h(p-12)!==0x7928||(h(p-10)&0xff00)!==0x4a00||
            !shape(p-8,[0x6831,0x0449,0x0f89,0x1889,0x780a,0x2180,0x9100,0x2110,0x9101,
                0x7a29,0x9102,0x7a69,0x9103,0x210a,0x9104,0x210c,0x9105,0x1c19,0x2300]))continue;
        const painter=bl(p+30),atlas=lit(p-10),at=atlas-ROM;
        if(!shape(painter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb089])||
            !good(at,4)||at<p+34&&at+4>p-12)continue;
        const x=Array.from({length:4},(_,i)=>rom.readUInt8(at+i));
        if(x.some(v=>v>112||(v&7))||new Set(x).size<2||x.some((_,i)=>exports.has(atlas+i)))continue;
        x.forEach((v,i)=>exports.set(atlas+i,{expr:v,kind:"text-cursor-x"}));
        sites.set(ROM+p,"R[2]=NativeMenuText.read(g,R[1]);");
        const left=p-24,right=p-14,leaf=bl(painter+158);
        if(!good(left,12)||(h(left)&0xff00)!==0x4b00||(h(right)&0xff00)!==0x4b00||
            !shape(left+2,[0xe003])||!shape(leaf+238,[0x7812,0x1c28,0x2101,0x4008,0x0080])||
            !shape(leaf+404,[0x7812,0x1c28,0x4018,0x0080,0x4102]))continue;
        for(const pix of [lit(left),lit(right)]){
            if(pix===null||(pix&3)||cursorAtlases.size>=8)continue;
            const area=new Map();
            let complete=true;
            for(const start of x)for(let y=0;y<12;y++)for(let k=start;k<start+10;k+=2){
                const offset=((k>>>3)+16*(y>>>3))*32+(y&7)*4+(k>>>1&3),where=pix-ROM+offset;
                if(!good(where,1)||where>=left&&where<p+34||where>=at&&where<at+4){complete=false;continue;}
                area.set(offset,rom.readUInt8(where));
            }
            if(complete){
                cursorAtlases.set(pix,area);
                for(const off of [238,404])sites.set(ROM+leaf+off,"R[2]=NativeMenuText.tilePair(g,R[2]);");
            }
        }
    }
    // Keypad icons use the shared 13-row table of tile number/width/height.
    // Link all three independent accessors before accepting the geometry.
    for(const p of find(rom,0xffff,0x0d80,HEADER+4,rom.length-14)){
        if(!shape(p-4,[0x0600])||(h(p-2)&0xff00)!==0x4900||!shape(p,[0x0d80,0x1840])||h(p+6)!==0x4770)continue;
        const field=h(p+4),slot=lit(p-2),base=slot-ROM;
        if(![0x7800,0x7880,0x78c0].includes(field)||slot===null||!good(base,52))continue;
        const rows=Array.from({length:13},(_,i)=>[0,1,2,3].map(j=>rom.readUInt8(base+i*4+j)));
        if(rows.some(([tile,z,w,h],i)=>z!==0||tile>=128||![8,16,24].includes(w)||h!==12||
            i&&tile<=rows[i-1][0]))continue;
        if(!icons.has(slot))icons.set(slot,{rows,sites:new Map()});
        icons.get(slot).sites.set(field,ROM+p+4);
    }
    for(const [base,r] of icons){
        if(r.sites.size!==3){icons.delete(base);continue;}
        for(const [op,p] of r.sites)sites.set(p,`R[0]=NativeMenuText.icon(g,R[0],${hex(base)},${(op>>>6)&31});`);
    }
    // Link the metrics to a tile sheet only through the proven 4bpp blitter.
    // Materialize the pixels in the occupied portions, not the entire sheet.
    for(const p of find(rom,0xffff,0x880d,HEADER+24,rom.length-50)){
        const f=p-24;
        if(!shape(f,[0xb530,0xb086,0x0600,0x0e00,0x0609,0x0412,0x0c12,0x041b,0x0c1b])||
            (h(f+18)&0xff00)!==0x4c00||!shape(f+20,[0x0d89,0x1909,0x880d,0x016d])||
            (h(f+28)&0xff00)!==0x4c00||
            !shape(f+30,[0x192d,0x2480,0x9400,0x9401,0x9202,0x9303,0x788c,0x9404,0x78c9,0x9105,0x1c29,0x2200,0x2300])||
            !shape(f+60,[0x1c20,0xb006,0xbc30,0xbc02,0x4708]))continue;
        const metric=lit(f+18),atlas=lit(f+28),row=icons.get(metric),wrap=bl(f+56),leaf=bl(wrap+158);
        if(!row||atlas===null||atlas&3||!shape(wrap,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb089,
            0x9c11,0x9d12,0x9e13,0x46b0,0x9e14,0x46b1,0x9e15,0x46b2,0x9e16,0x46b4])||
            !shape(wrap+136,[0x4640,0x9000,0x464e,0x9601,0x4650,0x9002,0x4666,0x9603,0x2000,0x9004,0xa805])||
            !shape(leaf,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb08b,0x9000,0x9101,0x9813,0x9914])||
            !shape(leaf+238,[0x7812,0x1c28,0x2101,0x4008,0x0080])||
            !shape(leaf+404,[0x7812,0x1c28,0x4018,0x0080,0x4102]))continue;
        const area=new Map();
        for(const [tile,,width,height] of row.rows)for(let y=0;y<height;y++)for(let x=0;x<width;x+=2){
            const off=(tile+(x>>>3)+16*(y>>>3))*32+(y&7)*4+(x>>>1&3),i=atlas-ROM+off;
            if(good(i,1))area.set(off,rom.readUInt8(i));
        }
        if(row.rows.some(([tile,,width,height])=>!good(atlas-ROM+32*tile,32)||
            !good(atlas-ROM+32*(tile+(width>>>3)-1+16*((height-1)>>>3)),4*((height-1)%8+1)))||area.size>4096)continue;
        row.atlas=atlas;row.area=area;
        sites.set(ROM+p,`R[5]=NativeMenuText.icon(g,R[1],${hex(metric)},0);`);
        for(const [off,field,rd] of [[42,2,4],[46,3,1]])
            sites.set(ROM+f+off,`R[${rd}]=NativeMenuText.icon(g,R[1],${hex(metric)},${field});`);
        for(const off of [238,404])sites.set(ROM+leaf+off,"R[2]=NativeMenuText.tilePair(g,R[2]);");
    }
    const glyphWidths=new Map();
    for(const row of fontPlans.flat()){
        const fn=row.cb-ROM-1;
        if(!shape(fn,[0xb500,0x0400,0x0c02,0x2901]))continue;
        let candidates=[],at=-1;
        if(shape(fn+8,[0xd006])&&(h(fn+10)&0xff00)===0x4800&&shape(fn+12,[0x1810,0x7800,0xe003])&&
            (h(fn+24)&0xff00)===0x2000&&shape(fn+26,[0xbc02,0x4708])){
            candidates=[lit(fn+10)];at=fn+14;
        }else if(shape(fn+8,[0xd108,0x2a00,0xd101,0x200a,0xe007])&&(h(fn+18)&0xff00)===0x4800&&
            shape(fn+20,[0xe003,0])&&(h(fn+28)&0xff00)===0x4800&&shape(fn+30,[0x1810,0x7800,0xbc02,0x4708])){
            candidates=[lit(fn+18),lit(fn+28)];at=fn+32;
        }
        for(const ptr of candidates){
            const base=ptr-ROM;
            if(ptr===null||!good(base,512)||base<fn+40&&fn<base+512)continue;
            const values=Array.from({length:512},(_,i)=>rom.readUInt8(base+i));
            if(values.some(x=>x>16)||!values.some(Boolean))continue;
            glyphWidths.set(ptr,values);
            sites.set(ROM+at,"R[0]=NativeMenuText.width(g,R[0]);");
        }
    }
    const attributes=new Map(),dispatch=require("./local-thumb-dispatch").inspect;
    for(const p of find(rom,0xffff,0x2907,HEADER+12,rom.length-16)){
        const f=p-12;
        if(!shape(f,[0xb500,0x0600,0x0e02,0x0609,0x0e09,0x2000,0x2907]))continue;
        const sw=dispatch(rom,f+22);
        if(!sw||sw.targets.length!==8||sw.rd!==0)continue;
        const list=sw.targets.map(t=>{
            const q=t-ROM;if(!good(q,14))return null;
            const first=h(q),op=h(q+10),rd=op&7,base=(op>>>3)&7,field=(op>>>6)&31;
            if(rd!==0||field<4||field>9||(op&0xf800)!==0x7800)return null;
            if((first&0xff00)===0x4900&&shape(q+2,[0x0050,0x1880,0x0080,0x1840])&&base===0 ||
              (first&0xff00)===0x4800&&shape(q+2,[0x0051,0x1889,0x0089,0x1809])&&base===1)
                return {p:ROM+q+10,ptr:lit(q),field,base};
            return null;
        });
        if(list.some(x=>x===null)||list[0].ptr===null||list.some(x=>x.ptr!==list[0].ptr))continue;
        const src=list[0].ptr,b=src-ROM,rows=[];
        if((src&3)||!good(b,96))continue;
        for(let i=0;i<8;i++){
            const q=b+12*i,cb=w(q),off=(cb&~1)-ROM,bytes=Array.from({length:8},(_,j)=>rom.readUInt8(q+4+j));
            if(cb&&(!(cb&1)||!good(off,2)||(h(off)&0xf000)!==0xb000)||
                bytes[0]<1||bytes[0]>16||bytes[1]<1||bytes[1]>16||bytes[2]>7||bytes[3]>7||bytes[6]||bytes[7])break;
            rows.push({cb,bytes});
        }
        if(rows.length!==8||attributes.size>=8)continue;
        attributes.set(src,rows);
        for(const t of list)sites.set(t.p,`R[0]=NativeMenuText.attribute(g,R[${t.base}],${hex(src)},${t.field});`);
    }
    const fontMetrics=new Map(),metricReaders=new Map(),uses=new Map();
    // A second reader uses width/height pairs rather than the 12-byte
    // font rows. The two banks are adjacent; geometry and the null font
    // slot must agree before lifting any of the pairs.
    for(const p of find(rom,0xffff,0x7808,HEADER+14,rom.length-4)){
        if(!shape(p-14,[0x0600,0x0609,0x0e09])||(h(p-8)&0xff00)!==0x4a00||
            !shape(p-6,[0x0dc0,0x1809,0x1889,0x7808,0x4770]))continue;
        const source=lit(p-8),rows=attributes.get(source-96),base=source-ROM;
        if(!rows||!good(base,2*rows.length)||metricReaders.size>=16)continue;
        const v=Array.from({length:rows.length*2},(_,i)=>rom.readUInt8(base+i));
        if(rows.some(({cb,bytes},i)=>cb?v[2*i]<1||v[2*i]>bytes[0]||v[2*i+1]!==bytes[1]:v[2*i]||v[2*i+1]))
            continue;
        metricReaders.set(p-14,{p,source,v});
    }
    if(metricReaders.size)for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        const f=bl(p),proof=metricReaders.get(f);
        if(!proof||(h(p-4)&0xff00)!==0x2000||(h(p-2)&0xfffe)!==0x2100||
            (h(p-4)&255)>=proof.v.length/2||!proof.v[2*(h(p-4)&255)+(h(p-2)&1)])continue;
        uses.set(f,proof);
    }
    for(const {p,source,v} of uses.values()){
        fontMetrics.set(source,v);
        sites.set(ROM+p,`R[0]=NativeMenuText.metric(g,R[1],${hex(source)});`);
    }
    // The live font selector is initialized through a setter. Prove the
    // initializer, shared RAM slot, indexed row and indirect consumer together.
    const selectors=new Map();
    for(const p of find(rom,0xffff,0x6008,HEADER+2,rom.length-4)){
        if((h(p-2)&0xff00)!==0x4900||h(p+2)!==0x4770)continue;
        const slot=lit(p-2);
        if(slot===null||(slot&3)||!(slot>=0x02000000&&slot<0x02040000||slot>=0x03000000&&slot<0x03008000))continue;
        selectors.set(p-2,slot);
    }
    const bound=new Map();
    for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-10)){
        // Preserve the initializer's literal load and the mutable RAM slot;
        // never rewrite the whole selector to a fixed font or fixed default.
        const slot=selectors.get(bl(p)),q=p-2;
        if(slot===undefined||(h(q)&0xff00)!==0x4800||!shape(p-4,[0xb500])||
            !shape(p+4,[0xbc01,0x4700]))continue;
        const root=lit(q);if(!attributes.has(root))continue;
        if(!bound.has(slot))bound.set(slot,new Set());
        bound.get(slot).add(root);
    }
    for(const p of find(rom,0xffff,0x7961,HEADER+4,rom.length-40)){
        if(!shape(p-4,[0xb510,0x1c04,0x7961])||(h(p+2)&0xff00)!==0x4800||
            !shape(p+4,[0x6802,0x0048,0x1840,0x0080,0x1880,0x6801,0x1c20])||
            !shape(p+22,[0x0400,0x0c00,0x2802,0xd0f0,0xbc10,0xbc02,0x4708]))continue;
        const roots=bound.get(lit(p+2)),call=bl(p+18);
        if(!roots||!shape(call,[0x4708]))continue;
        const all=[...new Set([...roots].flatMap(root=>attributes.get(root).map(row=>row.cb)).filter(Boolean))];
        if(!all.length)continue;
        sites.set(ROM+p+14,"R[1]=NativeMenuText.renderer(g,R[0],R[2]);");
        targets.set(ROM+p+14,all);
    }
    const defaultPrinters=new Set();
    // A second printer initializer reads packed font defaults directly
    // from the active selector. The setter/arena proof above is reused;
    // the row and each consumed field remain live, including font changes.
    for(const p of find(rom,0xffff,0x7998,HEADER+62,rom.length-92)){
        const f=p-62,q=f+50;
        if((h(q)&0xff00)!==0x4800||!bound.has(lit(q))||
            !shape(f,[0xb5f0,0x4647,0xb480,0xb084,0x9c0a,0x9d0b,0x9f0c,0x0609,0x0e09,0x061b,0x0e1b])||
            !shape(f+38,[0x4668,0x7141,0x7183,0x71c4,0x7203,0x7244])||
            !shape(f+52,[0x6800,0x004b,0x185b,0x009b,0x181b,0x7998,0x7290,0x4669,0x79d8,0x72c8,0x466d,0x7a19])||
            !shape(f+92,[0x4308,0x7328,0x466c,0x7a19,0x0909,0x0109,0x4030,0x4308,0x7320,0x7a58])||
            !shape(f+124,[0x430a,0x7362,0x4669,0x7a58,0x0900,0x0100,0x4032,0x4302,0x734a,0x4668,0x4641,0x1c3a])||
            !shape(bl(f+148),[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]))continue;
        const slot=hex(lit(q));defaultPrinters.add(f);
        for(const [offset,dest,field] of [[62,0,6],[68,0,7],[74,1,8],[98,1,8],[110,0,9],[130,0,9]])
            sites.set(ROM+f+offset,`R[${dest}]=NativeMenuText.attribute(g,R[3],g.rw(${slot}),${field});`);
    }
    if(defaultPrinters.size){
        const {preservesArgument}=require("./sprite-layout");
        for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
            if(!defaultPrinters.has(bl(p))||roots.size>=256)continue;
            let stack=0;
            for(let q=p-2;q>=Math.max(HEADER,p-40);q-=2){
                const op=h(q);
                if((op&0xf800)===0x9000&&(op&255)<3)stack|=1<<(op&255);
                if((op&0xff00)===0x4a00){
                    if(stack!==7)break;
                    const address=lit(q);
                    if(address===null||roots.has(address))break;
                    const cap=Math.min(address+1024,...[...roots].filter(x=>x>address));
                    const text=decode(rom,address,cap);
                    if(!text||text.some(t=>[t.code,...t.operands].some((value,j)=>{
                        const old=exports.get(t.address+j);return old&&old.expr!==value;
                    })))break;
                    roots.add(address);
                    for(const t of text){
                        exports.set(t.address,{expr:t.code,kind:t.kind});
                        for(const [j,value] of t.operands.entries())exports.set(t.address+1+j,{expr:value,kind:"operand"});
                    }
                    break;
                }
                if(!preservesArgument(op,2))break;
            }
        }
    }
    // Newline and scrolling states read the same live row's line height.
    for(const p of find(rom,0xffff,0x7940,HEADER+14,rom.length-8)){
        if(!shape(p-16,[0x7971])||(h(p-14)&0xff00)!==0x4800||
            !shape(p-12,[0x6802,0x0048,0x1840,0x0080,0x1880,0x7af1,0x7940,0x1809])||
            !bound.has(lit(p-14)))continue;
        sites.set(ROM+p,"R[0]=NativeMenuText.attribute(g,R[0],R[2],5);");
    }
    // Decode the stream only at an independently established glyph reader.
    // Its first state pulls and advances the current string pointer from RAM.
    const provedRenders=new Set([...targets.values()].flat());
    for(const p of find(rom,0xffff,0x7f30,HEADER+8,rom.length-34)){
        const f=p-8;
        if(!shape(f,[0xb570,0x1c06,0x1c34,0x3414,0x7f30,0x2806,0xd900])||
            (h(f+14)&0xf800)!==0xe000)continue;
        const state=dispatch(rom,f+22);
        if(!state||state.targets.length!==7||state.rd!==0)continue;
        // Any accepted font front end must call this reader with its original
        // printer pointer, not a different live resource or copied buffer.
        if(![...provedRenders].some(cb=>{
            const c=cb-ROM-1;
            return shape(c,[0xb500,0x1c02,0x1c13,0x3314,0x7859,0x2080,0x4008,0x2800,0xd108])&&
                shape(c+36,[0x1c10])&&bl(c+38)===f;
        }))continue;
        const a=state.targets[0]-ROM,at=a+0x74;
        if(!shape(at,[0x6830,0x7803,0x3001,0x6030,0x1c18,0x38f8,0x2807,0xd900]))continue;
        const tokens=dispatch(rom,at+24);
        if(!tokens||tokens.targets.length!==8||tokens.rd!==0)continue;
        sites.set(ROM+at+2,"R[3]=NativeMenuText.read(g,R[0]);");
        for(const t of tokens.targets){
            const q=t-ROM;
            for(const [at,replacement] of directiveReads(rom,q))sites.set(at,replacement);
            if(!shape(q,[0x6830])||!good(q+2,2))continue;
            const op=h(q+2);
            if((op&0xfff8)!==0x7800||!shape(q+4,[0x3001,0x6030]))continue;
            sites.set(ROM+q+2,`R[${op&7}]=NativeMenuText.read(g,R[0]);`);
        }
    }
    // A 2bpp text tile is sixteen source bytes. Link the two- and four-tile
    // glyph accessors back to the independently proven width-table geometry.
    const glyphTiles=new Map(),codes=new Set([...exports.values()].filter(x=>x.kind==="glyph").map(x=>x.expr));
    for(const p of find(rom,0xffff,0x8810,HEADER+32,rom.length-34)){
        const f=p-32;
        if(!codes.size||!shape(f,[0xb530,0x1c02,0x2300])||(h(f+6)&0xff00)!==0x4d00||(h(f+8)&0xff00)!==0x4c00||
            !shape(f+10,[0x07d8,0x2800,0xd007,0x7810,0x3202,0xe006])||
            !shape(p,[0x8810,0x0a00,0x1900,0x7800,0x0040,0x1940,0x8800,0x8008,0x3102,0x3301,0x2b0f,
                0xdde8,0xbc30,0xbc01,0x4700]))continue;
        const table=lit(f+8),tab=table-ROM,ram=lit(f+6);
        if(!good(tab,256)||!(ram>=0x03000000&&ram<=0x03008000-162)||
            !Array.from({length:256},(_,i)=>i).every(i=>[6,4,2,0].reduce((n,s)=>3*n+((i>>>s)&3)%3,0)===rom.readUInt8(tab+i)))continue;
        let proved=false;
        for(const q of find(rom,0xf800,0xf000,HEADER+12,rom.length-44)){
            if(bl(q)!==f)continue;
            const strideOp=h(q-12),stride=strideOp===0x0171?32:strideOp===0x01b1?64:0;
            const add=h(q-8),r=add&7,s=r===4?5:4;
            if(!stride||![4,5].includes(r)||add!==(0x1808|r)||(h(q-10)&0xff00)!==0x4800||
                (h(q-6)&0xff00)!==(0x4800|(s<<8))||
                !shape(q-4,[0x1c00|(r<<3),0x1c01|(s<<3)])||
                !shape(q+4,[0x1c00|(r<<3),0x3010,0x1c01|(s<<3),stride===32?0x3140:0x3120])||bl(q+12)!==f)continue;
            if(stride===64&&(!shape(q+16,[0x1c00|(r<<3),0x3020,0x1c01|(s<<3),0x3140])||
                !shape(q+28,[0x1c00|(r<<3),0x3030,0x1c01|(s<<3),0x3160])||bl(q+24)!==f||bl(q+36)!==f))continue;
            const after=q+(stride===32?16:40),base=lit(q-10),at=base-ROM;
            if(!good(after,6)||(h(after)&0xff00)!==0x4800||!shape(after+2,[0x1830,0x7801])||
                lit(after)!==base+stride*512||!glyphWidths.has(lit(after))||
                !good(at,stride*512)||glyphTiles.size>=12)continue;
            const dest=lit(q-6);if(!(dest>=0x03000000&&dest+130<=0x03008000))continue;
            const images=new Map();
            for(const code of codes){
                let pixels="";
                for(let i=0;i<stride;i++){
                    const v=rom.readUInt8(at+stride*code+i);
                    for(const shift of [6,4,2,0])pixels+=(v>>>shift)&3;
                }
                images.set(code,pixels);
            }
            glyphTiles.set(base,{images,stride});
            sites.set(ROM+after+4,"R[1]=NativeMenuText.width(g,R[0]);");
            proved=true;
        }
        if(!proved)continue;
        sites.set(ROM+f+16,"R[0]=NativeMenuText.glyphByte(g,R[2]);");
        sites.set(ROM+p,"R[0]=NativeMenuText.glyphHalf(g,R[2]);");
        sites.set(ROM+f+38,`R[0]=NativeMenuText.paletteIndex(g,R[0],${hex(table)});`);
    }
    if(glyphTiles.size)for(const p of find(rom,0xffff,0x7804,HEADER+6,rom.length-32)){
        if(!shape(p-6,[0x0102,0x4302])||(h(p-2)&0xff00)!==0x4800||
            !shape(p,[0x7804,0x2081,0x18c0,0x4684,0x1c1e,0x3680,0x250e,0x18c8,0x7002,
                0x7034,0x4660,0x7005,0x3101,0x297f,0xddf7]))continue;
        const src=lit(p-2);
        if(glyphWidths.has(src)&&glyphTiles.has(src-32768))
            sites.set(ROM+p,"R[4]=NativeMenuText.width(g,R[0]);");
    }
    return {sites,targets,exports,icons,glyphWidths,attributes,glyphTiles,colors,pages,cursorAtlases,fontMetrics,keyboards,rootCount:begins.length};
}

// Printable-ASCII spacing from the Thumb counted-string width routine.
// Read only the second byte of the paired record. The space arm of the
// same function uses an immediate +6 and does not consume this resource.
function prepareGlyphAdvances(rom){
    const sites=new Map(), banks=new Map();
    const h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
    const prefix=[0xb570,0x6844,0x0001,0x2c00,0xdd20,0x2200,0x2000];
    const suffix=[0x1c65,0xe008,0x3b20,0x005b,0x18f3,0x785b,0x3201,0x3301,
        0x18c0,0x42a2,0xd009,0x4295,0xd00a,0x680b,0x5c9b,0x2b20,0xd1f0,
        0x3201,0x3006,0x42a2,0xd1f5,0xbc70,0xbc02,0x4708];
    const codeBytes=2*(prefix.length+1+suffix.length)+16;
    for(const p of find(rom,0xffff,0xb570,HEADER,rom.length-codeBytes+1)){
        if(!prefix.every((op,i)=>h(p+2*i)===op))continue;
        const pc=p+2*prefix.length, load=h(pc);
        if((load&0xff00)!==0x4e00||!suffix.every((op,i)=>h(pc+2+2*i)===op))continue;
        const pool=((pc+4)&~3)+4*(load&255);
        if(pool<p+codeBytes||pool+4>rom.length)continue;
        const base=w(pool), start=base-ROM, end=start+190;
        const overlaps=(lo,hi)=>start<hi&&lo<end;
        if(start<HEADER||(start&1)||end>rom.length||overlaps(p,p+codeBytes)||overlaps(pool,pool+4))continue;
        const widths=Array.from({length:94},(_,i)=>rom.readUInt8(start+3+2*i));
        if(widths.some(x=>x<1||x>8)||new Set(widths).size<2)continue;
        banks.set(base,widths);
        sites.set(ROM+p+26,`R[3]=NativeMenuText.glyphAdvance(g,R[3],R[6],${hex(base)});`);
        if(sites.size>16)return {sites:new Map(),banks:new Map()};
    }
    const offsets=new Map(),relocated=new Map(),atlasRows=new Map();
    const renderer=[
        {start:0x920a, pre:2, length:0x64, table:0, atlas:4,
            shape:[null,0x920a,null,0x9211,0x2207,0x2700,0x9316,0x464b,0x4692,null,0x2400,0x4693,0x9114,0x3a,0x9515,0x9317,0xe004,0x9b09,0x3401,0x3206,0x42a3,0xd073,0x6873,0x42a3,0xd200,0xe0ad,0x6833,0x5d1b,0x1f,0x3f20,0x2b20,0xd0f0,0x9d0a,0x7f,0x19e9,0x7849,0x4688,0x9911,0x468c,0x3b21,0x15b,0x990f,0x449c,0x9b10,0x8,0x4699,0x5ded,0x3108,0xad,0x9506],
            loop:true, width:[0x46,1,"R[1]",5], shift:[0x5c,5,"R[5]+R[7]",5]},
        {start:0x9307, pre:2, length:0xf0, table:4, atlas:0,
            shape:[null,0x9307,null,0x9304,0xe004,0x9b03,0x3201,0x3706,0x4293,0xd06d,0x4643,0x685b,0x4293,0xd200,0xe166,0x4643,0x681b,0x5c9b,0x19,0x3920,0x2b20,0xd0ee,0x9807,0x4684,0x9804,0x49,0x5c44,0x3b21,0x9806,0x15b,0x2607,0x4463,0x4684,0x2507,0x9105,0x10f9,0x403e,null,0x4461,0x46b3,0x149,0xa6,0x9600],
            tail:true, width:[0xe2,3,"R[3]",12], shift:[0x34,4,"R[0]+R[1]",0]},
    ];
    const readLiteral=(pc,rd,hi)=>{
        const op=h(pc), pool=((pc+4)&~3)+4*(op&255);
        if((op>>>8)!==(0x48|rd)||pool<hi||pool+4>rom.length)return null;
        return {value:w(pool),end:pool+4};
    };
    if(banks.size)for(const r of renderer){
        for(const x of find(rom,0xffff,r.start,HEADER+2,rom.length-r.length+3)){
            const p=x-r.pre, hi=p+r.length;
            if(!r.shape.every((op,i)=>op===null||h(p+2*i)===op))continue;
            if(r.tail&&!([0x9904,0x468c,0x9b05,0x4463,0x785b,0x3301,0x18ff,0x9b03,0x3201,0x4293]
                .every((op,i)=>h(p+0xda+2*i)===op)))continue;
            const rd=r.table===0?2:3;
            const metrics=readLiteral(p+r.table,rd,hi), tiles=readLiteral(p+r.atlas,rd,hi);
            if(!metrics||!tiles||!banks.has(metrics.value))continue;
            const base=metrics.value,atlas=tiles.value;
            const a=atlas-ROM,b=base-ROM;
            if(a<HEADER||(a&3)||a+94*32>rom.length||
                (a<b+190&&b<a+94*32)||(a<hi&&p<a+94*32)||(b<hi&&p<b+190))continue;
            const values=Array.from({length:94},(_,i)=>rom.readUInt8(b+2+2*i));
            if(values.some(v=>v>3))continue;
            offsets.set(base,values);
            for(const [kind,[at,d,address,reg]] of [["glyphAdvance",r.width],["glyphShift",r.shift]]){
                const site=ROM+p+at;
                sites.set(site,`R[${d}]=NativeMenuText.${kind}(g,${address},R[${reg}],${hex(base)});`);
                relocated.set(site,{start:ROM+p,end:ROM+Math.max(metrics.end,tiles.end)});
            }
            if(r.tail&&p+0x2ec<=rom.length&&proveGlyphRowPainters(h,p)){
                const rows=[];
                for(let i=0;i<94*8;i++)rows.push(w(a+4*i));
                atlasRows.set(atlas,rows);
                for(let row=0;row<8;row++){
                    for(const split of [false,true]){
                        const at=split?(row===0?0x12e:0x16e+(row-1)*56):(row===0?0x5c:0x6a+(row-1)*16);
                        const site=ROM+p+at, rd=row===7?3:split?4:1;
                        sites.set(site,`R[${rd}]=NativeMenuText.glyphRow(g,R[3],R[7],${hex(atlas)},${row},${split});`);
                        relocated.set(site,{start:ROM+p,end:ROM+Math.max(metrics.end,tiles.end)});
                    }
                }
            }
            if(r.loop&&proveGlyphRowLoop(h,p,rom.length)&&metrics.end>=p+0x118&&tiles.end>=p+0x118&&
                !(a<p+0x114&&p<a+94*32)&&!(b<p+0x114&&p<b+190)&&
                [metrics.end,tiles.end].every(end=>a>=end||a+94*32<=end-4)){
                if(!atlasRows.has(atlas))
                    atlasRows.set(atlas,Array.from({length:94*8},(_,i)=>w(a+4*i)));
                for(const [at,code] of [
                    [0x84,`R[3]=NativeMenuText.glyphLoopRow(g,R[6],R[2],${hex(atlas)});`],
                    [0x100,`R[3]=NativeMenuText.glyphAdvance(g,R[7],R[12],${hex(base)});`],
                ]){
                    const site=ROM+p+at;
                    sites.set(site,code);
                    relocated.set(site,{start:ROM+p,end:ROM+Math.max(metrics.end,tiles.end)});
                }
            }
            if(sites.size>128)return {sites:new Map(),banks:new Map(),offsets:new Map()};
        }
    }
    return {sites,banks,offsets,relocated,atlasRows};
}
// The loop renderer establishes the atlas cursor from (glyph-33)*32,
// then walks one word per row. Preserve the whole destination compositor.
function proveGlyphRowLoop(h,p,size){
    const body=[
        0x920b,0x960d,0x4491,0x250f,0x0002,0x4666,0x4640,0x940c,
        0x9104,0x970e,0xe004,0x9b04,0x3201,0x3604,0x429a,0xd039,
        0x6833,0x2b00,0xd0f7,0x9c07,0x10d1,0x4249,0x4021,0x9c08,
        0x46a0,0x4488,0x2800,0xd0ee,0x4654,0x9301,0x4643,0x2100,
        0x4690,0x4014,0x9f06,0x9302,0x9403,0x9605,0x9a01,0x002c,
        0x413a,0x4014,0x4215,0xd012,0x9b02,0x464a,0x469c,0x1856,
        0x9b03,0x10f2,0x4462,0x469c,0x4653,0x401e,0x465b,0x00b6,
        0x40b4,0x00d2,0x4462,0x0092,0x58d6,0x4334,0x50d4,0x3101,
        0x3704,0x4288,0xdce2,0x4642,0x9e05,0x9b04,0x3201,0x3604,
        0x429a,0xd1c5,0x9b0a,0x469c,0x9f0e,0x4467,0x787b,0x9a0b,
        0x3301,0x9c0c,0x18d2,0x9b09,0x3401,0x9e0d,0x42a3,0xd18b,
    ];
    return p+0x64+2*body.length<=size&&body.every((op,i)=>h(p+0x64+2*i)===op);
}
// Keep the original row compositing. These proofs establish only the
// atlas word operands of both branches and their eight row displacements.
function proveGlyphRowPainters(h,p){
    const match=(off,ops)=>ops.every((op,i)=>h(p+off+2*i)===op);
    if(!match(0x56,[0x1808,0x423d,0xd152])||
        !match(0x5c,[0x6819,0x2900,0xd003,0x4131,0x6804,0x4321,0x6001])||
        !match(0xca,[0x69db,0x2b00,0xd004,0x9900,0x410b,0x69c1,0x430b,0x61c3])||
        !match(0x12e,[0x681c,0x3d01,0x4449,0x9502,0x46a1,0x44d4,0x2c00,0xd017,0x9d00,0x412c,0x4665,0x402c,0x40b4,0x46a2,0x6804,0x46a3,0x4654,0x465d,0x432c,0x6004,0x464c,0x9d01,0x412c,0x9d02,0x402c,0x46a1,0x680c,0x46a2,0x464c,0x4655,0x432c,0x600c])||
        !match(0x2be,[0x69db,0x2b00,0xd100,0xe709,0x1d,0x9c00,0x4125,0x4664,0x402c,0x25,0x40b5,0x69c6,0x432e,0x61c6,0x9801,0x4103,0x9802,0x4018,0x3,0x69c8,0x4303,0x61cb,0xe6f6]))return false;
    for(let row=1;row<7;row++){
        const n=row*0x40;
        if(!match(0x6a+(row-1)*16,[0x6819+n,0x2900,0xd004,0x9c00,0x4121,0x6804+n,0x4321,0x6001+n])||
            !match(0x16e+(row-1)*56,[0x681c+n,0x46a1,0x2c00,0xd017,0x9d00,0x412c,0x4665,0x402c,0x40b4,0x46a2,0x6804+n,0x46a3,0x4654,0x465d,0x432c,0x6004+n,0x464c,0x9d01,0x412c,0x9d02,0x402c,0x46a1,0x680c+n,0x46a2,0x464c,0x4655,0x432c,0x600c+n]))return false;
    }
    return true;
}
// RAM PCs are not identities: a copy plan must cover both the renderer and
// its PC-relative metric/atlas literals at the same alignment.
function relocatedGlyphMetric(plan,bank,ins){
    if(!ins.thumb||ins.width!==2||!Number.isInteger(ins.offset)||(ins.offset&1)||ins.offset<0||
        ins.offset+2>bank.bytes||((bank.dest^bank.source)&3))return null;
    const site=bank.source+ins.offset,owner=plan?.relocated?.get(site);
    if(!owner||bank.source>owner.start||bank.source+bank.bytes<owner.end)return null;
    return plan.sites.get(site)??null;
}
function prepare(rom,fontPlans=[],messageSources=[]){
    const base=prepareBase(rom,fontPlans);
    if(!messageSources?.length)return base;
    const {groups,sites}=prepareBackgroundMessageSources(rom,messageSources);
    // Replace only the native expander's existing MenuText read hooks.
    const active=[];
    for(const [i,g] of groups.entries()){
        const a=g.expand+6,b=g.expand+0x38;
        if(base.sites.get(a)!=="R[2]=NativeMenuText.read(g,R[5]);"||
            base.sites.get(b)!=="R[0]=NativeMenuText.read(g,R[5]);")continue;
        active[i]=g;
        if(g.rows?.some(r=>r.extended)){
            base.sites.set(a,`R[2]=NativeMenuText.backgroundMessageAt${i}(g,R[5],${hex(a)});`);
            base.sites.set(b,`R[0]=NativeMenuText.backgroundMessageAt${i}(g,R[5],${hex(b)});`);
        }else{
            base.sites.set(a,sites.get(a));base.sites.set(b,sites.get(b));
        }
    }
    base.backgroundMessageScopes=active;
    base.finalizeBackgroundMessageSources=(intersects,directReady,compactReady)=>
        finalizeBackgroundMessageSources(active,base.exports,intersects,directReady,compactReady,rom);
    return base;
}
function finalizeBackgroundMessageSources(active,exports,intersects,directReady=()=>false,compactReady=()=>false,rom){
    const owned=new Map();
    let bytes=0;
    for(const g of active)if(g){
        g.admitted=typeof intersects!=="function"?[]:g.rows.filter(r=>
            intersects(r.source,r.bytes.length)===false&&(!r.direct||directReady(r))&&
            (r.kind!=="compact"||(typeof compactReady==="function"&&compactReady(r)===true))&&
            !r.bytes.some((_,i)=>exports.has(r.source+i))).flatMap(r=>{
            if(!r.extended)return [r];
            if(!rom)return [];
            const scope=require("./native-placeholder-transport").prepare(rom,r,intersects);
            return scope?[{...r,transport:scope}]:[];
        });
        for(const r of g.admitted)if(!owned.has(r.source)){
            owned.set(r.source,r.bytes.length);bytes+=r.bytes.length;
        }
    }
    if(bytes>32768)for(const g of active)if(g)g.admitted=[];
}

function emit(dir,data,icons,glyphWidths,attributes,glyphTiles,colors,pages,cursorAtlases,fontMetrics,keyboards,glyphAdvances,glyphShifts,glyphRows,backgroundMessageScopes){
    const lines=["package com.gba2apk.game;","final class NativeMenuText {"],rows=[...data].sort((x,y)=>x[0]-y[0]),parts=[];
    for(let p=0;p<rows.length;p+=96)parts.push(rows.slice(p,p+96));
    for(const [i,g] of (backgroundMessageScopes??[]).entries())if(g){
        const counts=new Map();
        for(const r of g.admitted)counts.set(r.parent,(counts.get(r.parent)??0)+1);
        const owned=g.admitted.filter(r=>counts.get(r.parent)===1);
        lines.push(...backgroundMessageMethod(i,owned.filter(r=>!r.extended)));
        if(g.rows?.some(r=>r.extended)){
            const extra=owned.filter(r=>r.extended&&r.transport);
            lines.push(`    static int backgroundMessageAt${i}(Game g,int p,int site){`);
            for(const [j,r] of extra.entries()){
                const name=`extendedMessage${i}_${j}`,data=r.bytes.map(b=>b.toString(16).padStart(2,"0")).join("");
                lines.push(`        if(${name}Permit(g,p,site)){`,
                    `            int j=2*(p-${hex(r.source)});String b="${data}";`,
                    "            return g.readProvedCartByte(p,(Character.digit(b.charAt(j),16)<<4)|Character.digit(b.charAt(j+1),16));",
                    "        }",
                    `        int def${j}=${name}ReadDefault(g,p,site);if(def${j}>=0)return def${j};`);
            }
            lines.push(`        return backgroundMessage${i}(g,p);`,"    }");
            for(const [j,r] of extra.entries()){
                const transport=require("./native-placeholder-transport");
                lines.push(...transport.emit(r.transport,`extendedMessage${i}_${j}`,r.scriptOwner));
                if(r.packedTextOption)lines.push(...transport.emitPackedTextOption(r.packedTextOption,r.scriptOwner));
            }
        }
    }
    lines.push("    static int read(Game g,int p){");
    for(const [i,part] of parts.entries())lines.push(`        if(p>=${hex(part[0][0])}&&p<=${hex(part[part.length-1][0])})return row${i}(g,p);`);
    lines.push("        return g.rb(p);","    }");
    for(const [i,part] of parts.entries()){
        lines.push(`    private static int row${i}(Game g,int p){switch(p){`);
        for(const [addr,{expr}] of part)lines.push(`        case ${hex(addr)}:return ${expr};`);
        lines.push("        }return g.rb(p);","    }");
    }
    lines.push("    static int keyCell(Game g,int p,int page,int row,int base,int pages,int widths){",
        "        int col=p-base-page-row;",
        "        return page>=0&&page<32*pages&&(page&31)==0&&row>=0&&row<32&&(row&7)==0",
        "            &&col>=0&&col<((widths>>>(page>>>3))&15)?read(g,p):g.rb(p);","    }");
    if(keyboards?.size){
        lines.push("    static int keyboard(Game g,int p,int field,boolean word){switch(p){");
        for(const [addr,r] of keyboards){
            lines.push(`        case ${hex(addr)}:if(word&&field==8)return ${hex(r.text)};if(!word)switch(field){`);
            for(const [k,v] of r.fields.entries())lines.push(`            case ${k}:return ${v};`);
            lines.push("        }break;");
        }
        lines.push("        }return word?g.rw(p+field):g.rb(p+field);","    }");
    }
    if(glyphAdvances?.size){
        lines.push("    static int glyphAdvance(Game g,int address,int base,int expected){",
            "        int d=address-expected;",
            "        if(base==expected&&d>=2&&d<=188&&(d&1)==0)switch(expected){");
        for(const [bank,widths] of glyphAdvances)
            lines.push(`        case ${hex(bank)}:return "${widths.join("")}".charAt((d>>>1)-1)-'0';`);
        lines.push("        }return g.rb(address+1);","    }");
    }
    if(glyphShifts?.size){
        lines.push("    static int glyphShift(Game g,int address,int base,int expected){",
            "        int d=address-expected;",
            "        if(base==expected&&d>=2&&d<=188&&(d&1)==0)switch(expected){");
        for(const [bank,shifts] of glyphShifts)
            lines.push(`        case ${hex(bank)}:return "${shifts.join("")}".charAt((d>>>1)-1)-'0';`);
        lines.push("        }return g.rb(address);","    }");
    }
    if(glyphRows?.size){
        lines.push("    static int glyphLoopRow(Game g,int address,int row,int atlas){",
            "        int d=address-atlas;",
            "        if(row>=0&&row<8&&d>=0&&d<3008&&(d&31)==(row<<2))switch(atlas){");
        for(const [base] of glyphRows)lines.push(`        case ${hex(base)}:return glyphAtlas${base}(d>>>2);`);
        lines.push("        }return g.rw(address);","    }");
        lines.push("    static int glyphRow(Game g,int address,int cursor,int atlas,int row,boolean split){",
            "        int d=address-atlas;",
            "        if(row>=0&&row<8&&((cursor&7)!=0)==split&&d>=0&&d<3008&&(d&31)==0)switch(atlas){");
        for(const [base,rows] of glyphRows)lines.push(`        case ${hex(base)}:return glyphAtlas${base}((d>>>2)+row);`);
        lines.push("        }return g.rw(address+(row<<2));","    }");
        // Chunk each table so multiple independent fonts cannot inflate
        // the containing class initializer past the JVM method limit.
        for(const [base,rows] of glyphRows){
            lines.push(`    private static int glyphAtlas${base}(int index){switch(index>>>7){`);
            for(let i=0;i<rows.length;i+=128)lines.push(`        case ${i>>>7}:return G${base}Rows${i>>>7}.DATA[index&127];`);
            lines.push("        default:throw new AssertionError();}}");
            for(let i=0;i<rows.length;i+=128)lines.push(`    private static class G${base}Rows${i>>>7}{static final int[] DATA={${rows.slice(i,i+128).map(hex).join(",")}};}`);
        }
    }
    if(fontMetrics?.size){
        lines.push("    static int metric(Game g,int p,int base){int i=p-base;switch(base){");
        for(const [base,v] of fontMetrics)
            lines.push(`        case ${hex(base)}:if(i>=0&&i<${v.length})return M${base}[i];break;`);
        lines.push("        }return g.rb(p);","    }");
        for(const [base,v] of fontMetrics)lines.push(`    private static final int[] M${base}={${v.join(",")}};`);
    }
    if(colors?.size){
        lines.push("    static int color(Game g,int base,int channel){switch(base){");
        for(const [base,row] of colors)
            lines.push(`        case ${hex(base)}:if(channel>=0&&channel<3)return (0x${(row[0]|row[1]<<4|row[2]<<8).toString(16)}>>>(4*channel))&15;break;`);
        lines.push("        }return g.rb(base+channel);","    }");
    }
    if(pages?.size&&keyboards?.size)lines.push(
        "    static int callback(Game g,int p,int base,int count){",
        "        int offset=p-base;return offset>=0&&(offset&3)==0&&offset<count*4?page(g,p):g.rw(p);","    }");
    if(pages?.size){
        lines.push("    static int page(Game g,int p){switch(p){");
        for(const [base,rows] of pages)for(const [i,target] of rows.entries())
            lines.push(`        case ${hex(base+4*i)}:return ${hex(target)};`);
        lines.push("        }return g.rw(p);","    }");
    }
    if(icons.size){
        lines.push("    static int icon(Game g,int p,int base,int field){int d=p-base;",
            "        if(d<0||d>=52||(d&3)!=0||field<0||field>3)return g.rb(p+field);",
            "        switch(base){");
        for(const [addr,{rows}] of icons)lines.push(`        case ${hex(addr)}:return icon${addr}(d+field);`);
        lines.push("        }return g.rb(p+field);","    }");
        for(const [addr,{rows}] of icons)
            lines.push(`    private static final int[] P${addr}={${rows.flat().join(",")}};`,
                `    private static int icon${addr}(int field){return P${addr}[field];}`);
    }
    {
        const atlases=new Map([...icons.values()].filter(r=>r.area).map(r=>[r.atlas,new Map(r.area)]));
        for(const [addr,area] of cursorAtlases??[]){
            if(!atlases.has(addr))atlases.set(addr,new Map());
            for(const [offset,value] of area)atlases.get(addr).set(offset,value);
        }
        if(atlases.size){
            lines.push("    static int tilePair(Game g,int p){int v;");
            for(const [addr] of atlases)lines.push(`        v=atlas${addr}(p-${hex(addr)});if(v>=0)return v;`);
            lines.push("        return g.rb(p);","    }");
            for(const [addr,area] of atlases){
                const ranges=[];let last=-2;
                for(const [off,value] of [...area].sort((a,b)=>a[0]-b[0])){
                    if(off!==last+1)ranges.push({off,image:""});
                    ranges.at(-1).image+=(value&15).toString(16)+(value>>>4).toString(16);last=off;
                }
                lines.push(`    private static int atlas${addr}(int p){`);
                for(const {off,image} of ranges)lines.push(`        if(p>=${off}&&p<${off+image.length/2})return pair("${image}",p-${off});`);
                lines.push("        return -1;","    }");
            }
            lines.push("    private static int pair(String pixels,int i){return Character.digit(pixels.charAt(2*i),16)|Character.digit(pixels.charAt(2*i+1),16)<<4;}");
        }
    }
    if(glyphWidths.size){
        lines.push("    static int width(Game g,int p){");
        for(const [source,pixels] of glyphWidths){
            const widths=pixels.map(x=>x.toString(17)).join("");
            lines.push(`        if(p>=${hex(source)}&&p<${hex(source+512)})return Character.digit("${widths}".charAt(p-${hex(source)}),17);`);
        }
        lines.push("        return g.rb(p);","    }");
    }
    if(attributes.size){
        lines.push("    static int attribute(Game g,int p,int base,int field){int d=p-base;",
            "        if(d<0||d>=96||d%12!=0||field<4||field>11)return g.rb(p+field);",
            "        switch(base){");
        for(const [src,{length}] of attributes)if(length===8)lines.push(`        case ${hex(src)}:return FONT${src}[(d/12)*8+field-4];`);
        lines.push("        }return g.rb(p+field);","    }");
        for(const [src,rows] of attributes)lines.push(
            `    private static final int[] FONT${src}={${rows.flatMap(r=>r.bytes).join(",")}};`);
        lines.push("    static int renderer(Game g,int p,int base){int d=p-base;",
            "        if(d<0||d>=96||d%12!=0)return g.rw(p);","        switch(base){");
        for(const [src] of attributes)lines.push(`        case ${hex(src)}:return RENDER${src}[d/12];`);
        lines.push("        }return g.rw(p);","    }");
        for(const [src,rows] of attributes)lines.push(
            `    private static final int[] RENDER${src}={${rows.map(r=>hex(r.cb)).join(",")}};`);
    }
    if(glyphTiles?.size){
        lines.push("    static int paletteIndex(Game g,int p,int base){int d=p-base;return d<0||d>255?g.rb(p):"+
            "((d>>>6)&3)%3*27+((d>>>4)&3)%3*9+((d>>>2)&3)%3*3+(d&3)%3;}",
            "    static int glyphHalf(Game g,int p){return (p&1)!=0?g.ldrh(p):glyphByte(g,p)|(glyphByte(g,p+1)<<8);}",
            "    static int glyphByte(Game g,int p){int v;");
        for(const [addr,{stride}] of glyphTiles)
            lines.push(`        if(p>=${hex(addr)}&&p<${hex(addr+512*stride)}){v=glyph${addr}(p-${hex(addr)});if(v>=0)return v;}`);
        lines.push("        return g.rb(p);","    }");
        for(const [addr,{stride,images}] of glyphTiles){
            lines.push(`    private static int glyph${addr}(int d){switch(d/${stride}){`);
            for(const [code,pixels] of images)
                lines.push(`        case ${code}:return packGlyph("${pixels}",4*(d%${stride}));`);
            lines.push("        default:return -1;}","    }");
        }
        lines.push("    private static int packGlyph(String pixels,int i){return (pixels.charAt(i)-'0')<<6|"+
            "(pixels.charAt(i+1)-'0')<<4|(pixels.charAt(i+2)-'0')<<2|(pixels.charAt(i+3)-'0');}");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeMenuText.java"),lines.join("\n")+"\n",{flag:"wx"});
}
// The caller supplies the original special-launch receipt from the
// same proved scene lineage, not an address inferred from the new text.
function directRewardMessage(reward,launch){
    const m=reward?.records?.[2],b=reward?.buffer,d=reward?.direct;
    if(reward?.kind!=="starter-reward-suffix"||reward.give?.frontier!==reward.offset||
        b!==reward.records?.[1]||b?.kind!=="buffer-starter-species"||b.operands?.[0]!==0||
        m?.kind!=="message"||m.params?.join()!=="4"||m.operands?.length!==1||!(m.target&1)||
        d?.offset!==m.offset||d?.source!==m.operands[0]||d?.cursor!==m.offset+5||
        !Number.isInteger(b.offset)||b.offset+4!==m.offset||reward.records[3]?.kind!=="message-wait"||
        reward.records[3].offset!==d.cursor||!launch||!["base","end","runner"].every(k=>reward[k]===launch[k])||
        !Number.isInteger(launch.ctx)||(launch.ctx&3)||!(launch.ctx>=0x02000000&&launch.ctx<=0x02040000-124||
          launch.ctx>=0x03000000&&launch.ctx<=0x03008000-124)||!Number.isInteger(launch.offset)||launch.offset>=reward.offset)return null;
    return {direct:true,parent:d.offset,source:d.source,handler:m.target-1,runner:reward.runner,
        base:reward.base,end:reward.end,ctx:launch.ctx,bufferedNameProducer:b.offset};
}
const directRewardFields=["direct","parent","source","handler","runner","base","end","ctx","bufferedNameProducer"];
function sameDirectRewardRow(a,b){return !!a&&!!b&&directRewardFields.every(k=>a[k]===b[k]);}

// Qualify just this row, then restore every pre-existing native renderer
// row by identity. The caller checks installed printer byte sites before
// publishing; qualification does not write any script/data bytes.
function ordinaryDirectRow(a,b){return !a?.mixedRival&&!b?.mixedRival&&sameDirectRewardRow(a,b);}
function qualifyDirectRewardMessage(menuText,nomination,reserved,rendererPresent){
    if(nomination?.direct!==true)return null;
    return qualifyBufferedMessage(menuText,nomination,reserved,rendererPresent,ordinaryDirectRow,true);
}
// Native mixed direct messages require a separate buffer proof and primary
// field VM identity. A direct reward nomination cannot authorize this row.
function directRivalMessage(dialogue,field,bufferProof){
    const r=dialogue?.records,a=dialogue?.approach,b=dialogue?.buffer,m=r?.[6],w=r?.[7],
        d=dialogue?.direct,t=dialogue?.directText,ctx=field?.ctx;
    if(dialogue?.kind!=="starter-rival-dialogue"||a?.kind!=="starter-rival-approach"||
        dialogue.offset!==a.frontier||dialogue.reward!==a.reward||
        !["base","end","runner"].every(k=>dialogue[k]===field?.[k])||
        !Number.isInteger(ctx)||(ctx&3)||!(ctx>=0x02000000&&ctx<=0x02040000-124||
            ctx>=0x03000000&&ctx<=0x03008000-124)||
        r?.length!==8||!b||b!==r[5]||b.kind!=="buffer-rival-starter-species"||
        b.params?.join()!=="1,2"||b.operands?.length!==2||b.operands[0]!==0||b.offset!==dialogue.offset+15||
        b.offset+4!==m?.offset||m.kind!=="message"||m.params?.join()!=="4"||m.operands?.length!==1||!(m.target&1)||
        w?.kind!=="message-wait"||w.offset!==m.offset+5||w.params?.length!==0||w.operands?.length!==0||
        d?.offset!==m.offset||d.source!==m.operands[0]||d.cursor!==w.offset||dialogue.frontier!==w.offset+1||
        t?.source!==d.source||!Number.isInteger(t.width)||t.width<2||t.width>160||t.end!==t.source+t.width||
        t.placeholders?.join()!=="6,2"||
        bufferProof?.kind!=="rival-starter-buffer-copy"||bufferProof.rival!==dialogue||
        bufferProof.base!==dialogue.base||bufferProof.end!==dialogue.end||bufferProof.cursor!==m.offset||
        !Number.isInteger(bufferProof.mode))return null;
    return {direct:true,parent:m.offset,source:d.source,handler:m.target-1,runner:dialogue.runner,
        base:dialogue.base,end:dialogue.end,ctx,bufferedNameProducer:b.offset,
        mixedRival:dialogue,mixedRivalBuffer:bufferProof};
}
function sameDirectRivalRow(a,b){
    return sameDirectRewardRow(a,b)&&a.direct===true&&a.mixedRival?.kind==="starter-rival-dialogue"&&
        a.mixedRival===b.mixedRival&&a.mixedRivalBuffer===b.mixedRivalBuffer;
}
function mixedTransport(r,n){
    return r?.transport?.mixedRival&&r.transport.ctx===n.ctx&&r.transport.cursor===n.parent+5&&
        r.transport.size?.names?.map(x=>x.id).join()==="6,2"&&r.bytes?.length===n.mixedRival.directText.width;
}
function qualifyDirectRivalMessage(menuText,nomination,reserved,rendererPresent){
    if(!sameDirectRivalRow(nomination,nomination))return null;
    return qualifyBufferedMessage(menuText,nomination,reserved,rendererPresent,sameDirectRivalRow,true,r=>mixedTransport(r,nomination));
}
function retainDirectRivalMessage(menuText,dialogue,nomination,selected,plan,owner){
    if(!dialogue||nomination?.mixedRival!==dialogue||!mixedTransport(selected?.r,nomination))return false;
    return retainDirectMessage(menuText,dialogue.records[6],nomination,selected,plan,owner,sameDirectRivalRow);
}
const nicknameFields=["kind","parent","source","handler","runner","base","end","child","cart",
    "childCursor","continuation","bufferedNameProducer"];
function sameNicknameRow(a,b){
    return a?.kind==="compact"&&b?.kind==="compact"&&!a.direct&&!b.direct&&
        Number.isInteger(a.bufferedNameProducer)&&nicknameFields.every(k=>a[k]===b[k]);
}
function qualifyNicknameMessage(menuText,nomination,reserved,rendererPresent){
    if(!sameNicknameRow(nomination,nomination))return null;
    return qualifyBufferedMessage(menuText,nomination,reserved,rendererPresent,sameNicknameRow,false);
}
function qualifyBufferedMessage(menuText,nomination,reserved,rendererPresent,matches,direct,transportReady=r=>r.transport?.buffered){
    const groups=menuText?.backgroundMessageScopes;
    if(!nomination||!groups?.length||typeof reserved!=="function"||typeof rendererPresent!=="function")return null;
    const prior=groups.map(g=>g?.admitted??[]),old=prior.flat();
    if(old.some(r=>r.parent===nomination.parent))return null;
    const fence=(a,n)=>reserved(a,n)!==false||old.some(r=>a<r.source+r.bytes.length&&r.source<a+n);
    let selected=[];
    try{
        const eligible=r=>matches(r,nomination);
        menuText.finalizeBackgroundMessageSources(fence,direct?eligible:()=>false,direct?()=>false:eligible);
        selected=groups.flatMap((g,i)=>(g?.admitted??[]).filter(r=>eligible(r)&&transportReady(r))
            .map(r=>({r,i})));
    }finally{groups.forEach((g,i)=>{if(g)g.admitted=prior[i];});}
    if(selected.length!==1||!rendererPresent(selected[0].r,selected[0].i))return null;
    const bytes=new Map(old.map(r=>[r.source,r.bytes.length]));
    bytes.set(selected[0].r.source,selected[0].r.bytes.length);
    if([...bytes.values()].reduce((a,b)=>a+b,0)>32768)return null;
    return selected[0];
}

// Bind an independently published message to the identical scoped owner
// on opcode AND four pointer bytes. This never admits a command itself.
function retainDirectRewardMessage(menuText,reward,nomination,selected,plan,owner){
    return retainDirectMessage(menuText,reward?.records?.[2],nomination,selected,plan,owner,ordinaryDirectRow);
}
function retainDirectMessage(menuText,m,nomination,selected,plan,owner,matches){
    const r=selected?.r,g=menuText?.backgroundMessageScopes?.[selected?.i];
    if(!matches(r,nomination)||!r.transport?.buffered||!g?.rows?.some(x=>matches(x,r))||
        !Number.isInteger(owner?.plan)||owner.plan<0||!Number.isInteger(owner?.index)||owner.index<0||
        typeof plan?.byteOwnerCode?.[owner.index]!=="function"||!m||m.offset!==r.parent||m.target!==r.handler+1||
        m.kind!=="message"||m.params?.join()!=="4"||m.operands?.length!==1||m.operands[0]!==r.source||
        !plan.commandStarts?.has(r.parent)||plan.callbacks?.get(r.base+4*m.opcode)!==m.target)return false;
    const raw=[m.opcode,...[0,1,2,3].map(i=>(r.source>>>(8*i))&255)];
    if(raw.some((v,i)=>plan.bytes?.get(r.parent+i)!==v||plan.byteOwners?.get(r.parent+i)!==owner.index))return false;
    if(menuText.backgroundMessageScopes.some(g=>g?.admitted.some(x=>x.parent===r.parent||
        x.source<r.source+r.bytes.length&&r.source<x.source+x.bytes.length)))return false;
    g.admitted=[...g.admitted,{...r,scriptOwner:owner}];
    return true;
}

// Parent owns LOADWORD + CALLSTD under the new opening gate. The
// native child keeps its own independently verified shared-byte ownership.
function retainNicknameMessage(menuText,nick,selected,plan,owner){
    const r=selected?.r,g=menuText?.backgroundMessageScopes?.[selected?.i],m=nick?.menu;
    if(nick?.kind!=="starter-nickname-no"||!sameNicknameRow(r,nick.messageSource)||
        !r.transport?.buffered||!g?.rows?.some(x=>sameNicknameRow(x,r))||
        !Number.isInteger(owner?.plan)||owner.plan<0||!Number.isInteger(owner?.index)||owner.index<0||
        typeof plan?.byteOwnerCode?.[owner.index]!=="function"||plan.standard?.get(r.cart)!==r.child||
        !m||m.offset!==r.parent||m.cart!==r.cart||m.child!==r.child||
        !Array.isArray(m.records)||m.records.length!==6)return false;
    const [load,std]=m.records;
    if(load.kind!=="literal-word"||std.kind!=="standard"||load.offset!==r.parent||std.offset!==r.parent+6||
        load.params?.join()!=="1,4"||std.params?.join()!=="1"||load.operands?.[0]!==0||
        load.operands?.[1]!==r.source||std.operands?.length!==1)return false;
    for(const row of [load,std]){
        const raw=[row.opcode];
        row.operands.forEach((v,i)=>{for(let j=0;j<row.params[i];j++)raw.push((v>>>(8*j))&255);});
        if(!plan.commandStarts?.has(row.offset)||plan.callbacks?.get(r.base+4*row.opcode)!==row.target||
            raw.some((v,i)=>plan.bytes?.get(row.offset+i)!==v||plan.byteOwners?.get(row.offset+i)!==owner.index))return false;
    }
    if(menuText.backgroundMessageScopes.some(g=>g?.admitted.some(x=>x.parent===r.parent||
        x.source<r.source+r.bytes.length&&r.source<x.source+x.bytes.length)))return false;
    g.admitted=[...g.admitted,{...r,scriptOwner:owner}];
    return true;
}
module.exports={prepareGlyphAdvances,relocatedGlyphMetric,prepare,decode,emit,directiveReads,prepareBackgroundMessageSources,finalizeBackgroundMessageSources,backgroundMessageMethod,directRewardMessage,qualifyDirectRewardMessage,retainDirectRewardMessage,qualifyNicknameMessage,retainNicknameMessage,directRivalMessage,qualifyDirectRivalMessage,retainDirectRivalMessage};
