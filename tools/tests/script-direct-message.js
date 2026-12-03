"use strict";
const assert=require("node:assert/strict"),{prepareBackgroundMessageSources:prepare,backgroundMessageMethod,emit}=require("../menu-text-lowering");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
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
    const scriptText=[0x21,0x30,0xfe,0x31,0xff];r.set(scriptText,src);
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
    const cmd=p+0x20,opcode=9,table=0x1300+bias,end=table+128;
    r[cmd]=opcode;w(cmd+1,B+src);w(table+4*opcode,B+m+1);
    const root={direct:true,parent:B+cmd,source:B+src,
        handler:B+m,runner:B+run,base:B+table,end:B+end,ctx};
    const report=prepare(r,[root]),candidate=report.groups[0].rows[0];
    assert.equal(report.sites.size,2);
    assert.equal(report.groups[0].admitted.length,0);
    assert.deepEqual(candidate.bytes,scriptText);
    assert.equal(prepare(r,[{...root,direct:false}]).groups.length,0);
    for(const control of [0xf7,0xfa,0xfb,0xfc,0xfd]){
        const bad=Buffer.from(r);bad[src+1]=control;
        assert.equal(prepare(bad,[root]).groups.length,0);
    }
    const missingTerm=Buffer.from(r);missingTerm[src+4]=0;
    assert.equal(prepare(missingTerm,[root]).groups.length,0);
    for(const wrong of [{source:B+src+1},{handler:B+m+2},{ctx:ctx+1},
        {base:B+table+4},{parent:B+cmd+2},{parent:B+cmd+1}]){
        assert.equal(prepare(r,[{...root,...wrong}]).groups.length,0);
    }
    for(const [at,opcode] of [[m+10,0xd000],[run+110,0x0400],[printer+10,0xd108],
        [exp+0x38,0x7829],[exp+0x4c,0x7023]]){
        const bad=Buffer.from(r);bad.writeUInt16LE(opcode,at);
        assert.equal(prepare(bad,[root]).groups.length,0);
    }
    const offset=ctx-sp,scope=candidate,
        stack={0:busy,8:scope.links[0],12:scope.links[1],16:ctx,20:scope.links[2],24:ctx,28:scope.links[3],
            [offset]:0x100,[offset+8]:B+cmd+5,[offset+92]:B+table,[offset+96]:B+end,[offset+100]:123};
    const compile=rows=>{
        const lines=backgroundMessageMethod(0,rows).join(String.fromCharCode(10));
        const js=lines.replace(/(?:private )?static int ([^(]+)\(([^)]*)\)/g,(_all,name,args)=>
            "function "+name+"("+args.split(",").map(x=>x.trim().split(" ").at(-1)).join(",")+")")
            .replace(/\b(?:int|String) /g,"let ");
        return new Function("g","p","read","Character",js+";return backgroundMessage0(g,p);");
    };
    const typed=compile([scope]),denied=compile([]);
    const session=(code,addr,patch={},overlay)=>code({R:{13:sp},
        copyStackWord:k=>({...stack,...patch})[k]??-1,readProvedCartByte:(_p,v)=>overlay??v},
        addr,()=>-99,{digit:(c,n)=>parseInt(c,n)});
    scriptText.forEach((value,i)=>assert.equal(session(typed,B+src+i),value));
    assert.equal(session(denied,B+src),-99);
    assert.equal(session(typed,B+src+scriptText.length),-99);
    assert.equal(session(typed,B+src,{},0x34),0x34);
    // A different live VM may share the verified registry. Its saved
    // contexts and all fields must travel together, not use reset's address.
    const liveCtx=ctx+0x280,otherOff=liveCtx-sp;
    const live={16:liveCtx,24:liveCtx,[otherOff]:0x100,[otherOff+8]:B+cmd+5,
        [otherOff+92]:B+table,[otherOff+96]:B+end};
    assert.equal(session(typed,B+src,live),scriptText[0]);
    assert.equal(session(typed,B+src,{...live,[otherOff+92]:B+table+4}),-99);
    for(const [off,bad] of [[offset,0],[offset,0x101],[offset,0x200],[offset+8,B+cmd+6],
        [offset+92,B+table+4],[offset+96,B+end+4],[16,ctx+4],[24,ctx+4],
        [0,busy+1],[8,scope.links[0]+2],[12,scope.links[1]+2],[20,scope.links[2]+2],[28,scope.links[3]+2]]){
        assert.equal(session(typed,B+src,{[off]:bad}),-99);
    }
    // Same bytes and parent; distinct runner/ctx/table must survive the
    // early catalog so the final renderer can explicitly reject ambiguity.
    const r2=run+0x100,table2=table+0x100,ctx2=ctx+0x40;
    r.copy(r,r2,run,run+120);bl(r2+106,veneer+4);
    r.copy(r,table2,table,end);
    const other={...root,runner:B+r2,base:B+table2,end:B+table2+128,ctx:ctx2};
    const next=cmd+12;r[next]=opcode;w(next+1,B+src);
    const independent={...root,parent:B+next};
    assert.equal(prepare(r,[root,{...root}]).groups[0].rows.length,1,"exact duplicate was not coalesced");
    for(const roots of [[root,other,independent],[other,root,independent]]){
        const pair=prepare(r,roots).groups;
        assert.equal(pair.length,1,"controls must share the physical expander");
        const group=pair[0],colliding=group.rows.filter(x=>x.parent===root.parent);
        assert.equal(colliding.length,2,"different context was hidden by early dedup");
        assert.deepEqual(colliding.map(x=>x.ctx).sort((a,b)=>a-b),[ctx,ctx2]);
        for(const row of colliding)assert.equal(row.source,B+src);
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),"direct-ambiguity-"));
        try{
            // Model both candidates surviving the separate generic
            // ownership phase: final emission must withhold both.
            emit(dir,new Map(),new Map(),new Map(),new Map(),...Array(9).fill(undefined),[{...group,admitted:group.rows}]);
            const java=fs.readFileSync(path.join(dir,"NativeMenuText.java"),"utf8");
            assert(!java.includes("case 0x"+(root.parent+5).toString(16)+":"),"ambiguous cursor emitted");
            assert(java.includes("case 0x"+(independent.parent+5).toString(16)+":"),"independent same-source cursor lost");
        }finally{fs.rmSync(dir,{recursive:true,force:true});}
    }
}
console.log("PASS two direct MESSAGE relocations; glyph/newline and overlays, pre-admission fallback, exact live mode/cursor/links/table, fail closed");
console.log("PASS identical direct proof coalesces; same-source different owners withheld in both orders and independent cursor retained");
