"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const api=require("../menu-text-lowering"),ROM=0x08000000;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"glyph-advances-"));
try{
    for(const [p,start] of [[0x200,0x492],[0x302,0x1a0]]){
        const b=Buffer.alloc(0x700),base=ROM+start,pool=(p+0x60)&~3;
        const h=(n,v)=>b.writeUInt16LE(v,n),w=(n,v)=>b.writeUInt32LE(v,n);
        const ops=[0xb570,0x6844,0x0001,0x2c00,0xdd20,0x2200,0x2000,
            0x4e00|((pool-((p+18)&~3))/4),0x1c65,0xe008,0x3b20,0x005b,0x18f3,0x785b,
            0x3201,0x3301,0x18c0,0x42a2,0xd009,0x4295,0xd00a,0x680b,0x5c9b,0x2b20,
            0xd1f0,0x3201,0x3006,0x42a2,0xd1f5,0xbc70,0xbc02,0x4708];
        ops.forEach((op,i)=>h(p+2*i,op));w(pool,base);
        b.fill(0xfe,start,start+192);
        const widths=Array.from({length:94},(_,i)=>1+(i%8));
        widths.forEach((x,i)=>{b[start+3+2*i]=x;});
        const result=api.prepareGlyphAdvances(b);
        assert.equal(result.sites.size,1);
        assert.match(result.sites.get(ROM+p+26),/glyphAdvance\(g,R\[3\],R\[6\],/);
        assert.deepEqual(result.banks.get(base),widths);
        for(const edit of [
            x=>x.writeUInt16LE(0x785a,p+26), // wrong destination
            x=>x.writeUInt16LE(0x18b3,p+24), // wrong index base
            x=>x.writeUInt16LE(0x2b21,p+46), // wrong space decision
            x=>x.writeUInt32LE(base+1,pool),  // odd source
            x=>x.writeUInt32LE(ROM+p,pool),   // code mistaken for data
            x=>x.writeUInt32LE(ROM+0x650,pool), // truncated extent
            x=>x[start+189]=0,               // invalid final printable width
        ]){
            const bad=Buffer.from(b);edit(bad);
            assert.equal(api.prepareGlyphAdvances(bad).sites.size,0);
        }
        const out=path.join(dir,String(p));fs.mkdirSync(out);
        api.emit(out,new Map(),new Map(),new Map(),new Map(),
            new Map(),new Map(),new Map(),new Map(),new Map(),new Map(),result.banks);
        const java=fs.readFileSync(path.join(out,"NativeMenuText.java"),"utf8");
        assert.match(java,/base==expected&&d>=2&&d<=188&&\(d&1\)==0/);
        assert.match(java,/return g\.rb\(address\+1\)/);
        assert.match(java,new RegExp(widths.join("")));
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
console.log("PASS relocated printable glyph widths, guarded emitted lane, and rejected variants");
