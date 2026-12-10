"use strict";
const assert=require("node:assert/strict"),{prepareBackgroundMessageSources:prepare,backgroundMessageMethod,finalizeBackgroundMessageSources:finalize}=require("../menu-text-lowering");
const B=0x08000000;
for(const [bias,ram] of [[0,0x02000000],[0x600,0x03000000]]){
    const r=Buffer.alloc(0x3000),p=0xc0+bias,c=p+0x20,src=p+0x60,m=p+0x100,reader=m+0x24,printer=m+0x80,
        body=m+0xc0,exp=m+0x100,resolver=exp+0x110,leaf=resolver+0x30,vector=resolver+0x80,veneer=resolver+0x70,run=resolver+0xc0,
        busy=ram+0x200,ctx=ram+0x300,sp=ram+0x500;
    const h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        op=(p,...a)=>a.forEach((x,i)=>h(p+2*i,x)),
        bl=(p,q)=>{const d=q-p-4;op(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,reg,q,v)=>{const d=q-((p+4)&~3);assert(d>=0&&d<1024&&(d&3)===0);h(p,0x4800|reg<<8|d/4);w(q,v);};
    r[p+1]=0;w(p+2,B+src);
    const scriptText=[0x21,253,1,251,0x30,254,255];r.set(scriptText,src);
    op(m,0xb510,0x1c04,0,0,0x2800,0xd100,0x6e60,0,0,0x2000,0xbc10,0xbc02,0x4708);
    bl(m+4,reader);bl(m+14,printer);
    op(reader,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708);
    op(printer,0xb510,0x1c01,0,0x7820,0x2800,0xd109,0x1c08,0,0,0x2002,0x7020,0x2001,0xe003,0,0,0,
        0x2000,0xbc10,0xbc02,0x4708);
    lit(printer+4,4,printer+28,busy);bl(printer+14,body);
    op(body,0xb500,0x1c01,0,0,0,0x2001,0,0,0,0,0xbc01,0x4700);
    lit(body+4,0,body+24,ram+0x210);bl(body+6,exp);bl(body+12,veneer);bl(body+16,veneer);
    op(exp,0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805,0xd863,0x0080,0,0x1840,0x6800,0x4687);
    lit(exp+20,1,exp+28,B+exp+0x20);
    [0xda,0xda,0x4c,0x38,0xda,0xe0].forEach((d,i)=>w(exp+0x20+4*i,B+exp+d));
    op(exp+0x38,0x7828,0x3501,0,0,0x1c01,0x1c20,0,0,0,0,0x7022,0x3401,0x782a,0x3501,0x7022);
    bl(exp+0x3c,resolver);bl(exp+0x44,exp);
    op(exp+0xe0,0x20ff,0x7020,0x1c20,0xbc30,0xbc02,0x4708);
    op(resolver,0xb500,0x280d,0xd808,0,0x0080,0x1840,0x6800,0,0,0xe002,0,0,0,0xbc02,0x4708);
    lit(resolver+6,1,resolver+20,B+vector);bl(resolver+14,veneer);w(vector+4,B+leaf+1);
    op(leaf,0,0x6800,0x4770);
    lit(leaf,0,leaf+8,ram+0x280);
    op(veneer,0x4700);op(veneer+4,0x4708);
    op(run,0xb510,0x1c04,0x7860,0x2801,0xd019);
    op(run+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(run+106,veneer+4);op(run+110,0x0600,0x0e00,0x2801,0xd1e3);
    const root={parent:B+p,child:B+c,source:B+src,handler:B+m,runner:B+run},q=prepare(r,[root]);
    assert.equal(q.sites.size,2);assert.equal(q.groups[0].admitted.length,0);
    const rows=q.groups[0].rows;
    assert.deepEqual(rows[0].bytes,scriptText);
    for(const [o,v] of [[p+1,1],[c+2,1],[src+2,2],[src+6,246],[src,252]]){
        const bad=Buffer.from(r);bad[o]=v;assert.equal(prepare(bad,[root]).groups.length,0);
    }
    for(const [o,v] of [[printer+10,0xd108],[exp+0x38,0x7829],[leaf+2,0x6840],[run+110,0x0400]]){
        const bad=Buffer.from(r);bad.writeUInt16LE(v,o);assert.equal(prepare(bad,[root]).groups.length,0);
    }
    assert.equal(prepare(r,[{...root,source:B+src+1}]).groups.length,0);
    const method=backgroundMessageMethod(0,rows).slice(1,-1).join("\n").replace(/\bint /g,"let ").replace(/\bString /g,"let ");
    const read=new Function("g","p","read","Character",method);
    const off=ctx-sp,r1=rows[0];
    const stack={0:busy,8:r1.links[0],12:r1.links[1],16:ctx,20:r1.links[2],24:ctx,28:r1.links[3],
        [off]:1,[off+12]:B+p+8,[off+8]:B+c+6,[off+100]:B+src};
    const session=(addr,patch={},ordinary=()=>-5,overlay)=>read({
        R:{13:sp},copyStackWord:o=>({...stack,...patch})[o]??-1,readProvedCartByte:(a,v)=>overlay??v
    },addr,(_g,a)=>ordinary(a),{digit:(c,n)=>parseInt(c,n)});
    scriptText.forEach((v,i)=>assert.equal(session(B+src+i),v));
    assert.equal(session(B+src+scriptText.length),-5);
    assert.equal(session(B+src,{},undefined,0x78),0x78);
    const pages=backgroundMessageMethod(0,Array.from({length:33},(_,i)=>({...r1,parent:r1.parent+16*i}))).join("\n");
    assert.equal((pages.match(/static int backgroundMessage0_\d\(/g)??[]).length,3);
    for(const part of pages.split(/static int backgroundMessage0_\d\(/).slice(1))
        assert((part.match(/case 0x/g)??[]).length<=16);
    for(const [slot,v] of [[8,exp+0x49],[24,ctx+4],[off,0],[off,20],[off+12,B+p+9],[off+8,B+c+7],[off+100,B+src+1]])
        assert.equal(session(B+src,{[slot]:v}),-5);
    // A compact child has no leading lock, and its handler's zero pointer
    // sits one byte earlier. Nomination may not publish text without a
    // confirmed script provider, even when text and command spans fit.
    const table=p+0x800,cart=p+0x910,opMsg=7;
    const compact={...root,kind:"compact",base:B+table,end:B+table+128,cart:B+cart,
        childCursor:B+c+5,continuation:B+p+8};
    r[c]=opMsg;r[c+5]=0x31;w(cart,B+c);w(table+4*opMsg,B+m+1);
    const compactPlan=prepare(r,[compact]);
    const group=compactPlan.groups[0],compactRow=group.rows[0];
    assert.equal(compactPlan.sites.size,2);assert.deepEqual(group.admitted,[]);
    assert.equal(compactRow.kind,"compact");assert.deepEqual(compactRow.bytes,scriptText);
    assert.equal(prepare(r,[root]).groups.length,0); // old pointer lane crosses the first wait
    for(const [o,v] of [[c+1,1],[c+4,1],[cart,0],[table+4*opMsg,0],[p+1,1]]){
        const bad=Buffer.from(r);bad[o]=v;assert.equal(prepare(bad,[compact]).groups.length,0);
    }
    for(const bad of [{childCursor:B+c+6},{continuation:B+p+7},{cart:B+table},{kind:"unknown"},{direct:true}]){
        assert.equal(prepare(r,[{...compact,...bad}]).groups.length,0);
    }
    finalize([group],new Map(),()=>false);assert.deepEqual(group.admitted,[]);
    finalize([group],new Map(),()=>false,()=>true,()=>1);assert.deepEqual(group.admitted,[]);
    finalize([group],new Map(),()=>true,undefined,()=>true);assert.deepEqual(group.admitted,[]);
    finalize([group],new Map([[B+src,0]]),()=>false,undefined,()=>true);assert.deepEqual(group.admitted,[]);
    finalize([group],new Map(),()=>false,undefined,r=>r===compactRow);
    assert.deepEqual(group.admitted,[compactRow]);
    const compactMethod=backgroundMessageMethod(1,group.admitted).slice(1,-1).join("\n")
        .replace(/\bint /g,"let ").replace(/\bString /g,"let ");
    const compactRead=new Function("g","p","read","Character",compactMethod);
    const compactStack={...stack,[off]:0x101,[off+8]:B+c+5,[off+92]:compact.base,[off+96]:compact.end};
    const play=(addr,patch={},overlay)=>compactRead({
        R:{13:sp},copyStackWord:o=>({...compactStack,...patch})[o]??-1,readProvedCartByte:(a,v)=>overlay??v
    },addr,()=>-5,{digit:(c,n)=>parseInt(c,n)});
    scriptText.forEach((v,i)=>assert.equal(play(B+src+i),v));
    assert.equal(play(B+src+scriptText.length),-5);
    assert.equal(play(B+src,{},0x40),0x40);
    for(const [slot,v] of [[0,0],[8,0],[12,0],[16,0],[20,0],[24,0],[28,0],
        [off,1],[off,0x201],[off+8,B+c+6],[off+12,B+p+7],[off+92,compact.base+4],
        [off+96,compact.end-4],[off+100,B+src+1]])
        assert.equal(play(B+src,{[slot]:v}),-5);
    // Stub only the existing native FD resolver: two live names produce
    // different expansion. A recursive RAM read does not borrow source.
    const expandName=name=>{
        const out=[];
        for(let i=0;i<scriptText.length;i++){
            const tok=session(B+src+i);
            if(tok!==253){out.push(tok);continue;}
            assert.equal(session(B+src+(++i)),1);
            for(let j=0;j<name.length;j++)out.push(session(ram+0x280+j,{8:B+exp+0x49},a=>name[a-ram-0x280]));
        }
        return out;
    };
    assert.deepEqual(expandName([0x12,0x13]),[0x21,0x12,0x13,251,0x30,254,255]);
    assert.deepEqual(expandName([0x74]),[0x21,0x74,251,0x30,254,255]);
}
console.log("PASS live native background-message source scope: two layouts, FD RAM alias, guards, original fallback");
