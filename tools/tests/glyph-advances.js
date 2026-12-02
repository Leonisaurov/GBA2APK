"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const api=require("../menu-text-lowering"),ROM=0x08000000;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"glyph-advances-"));
try{
    for(const [p,start] of [[0x200,0x492],[0x302,0x1a0]]){
        const b=Buffer.alloc(0x1700),base=ROM+start,pool=(p+0x60)&~3;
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
            x=>x.writeUInt32LE(ROM+0x1650,pool), // truncated extent
            x=>x[start+189]=0,               // invalid final printable width
        ]){
            const bad=Buffer.from(b);edit(bad);
            assert.equal(api.prepareGlyphAdvances(bad).sites.size,0);
        }
        const renderA=0x710+(p&0x3e), renderB=0x890+(p&0x3e), atlas=ROM+0xb00;
        function writeRenderer(origin,ops,literals,tail=[]){
            ops.forEach((op,i)=>h(origin+2*i,op));
            const pool=(origin+0x100)&~3;
            literals.forEach(([pc,rd,value],i)=>{
                const at=origin+pc, target=pool+4*i;
                h(at,0x4800|(rd<<8)|((target-((at+4)&~3))/4));w(target,value);
            });
            tail.forEach((op,i)=>h(origin+0xda+2*i,op));
        }
        const shifts=Array.from({length:94},(_,i)=>i%4);
        shifts.forEach((x,i)=>{b[start+2+2*i]=x;});
        writeRenderer(renderA,[0,0x920a,0,0x9211,0x2207,0x2700,0x9316,0x464b,0x4692,0,0x2400,0x4693,0x9114,0x3a,0x9515,0x9317,0xe004,0x9b09,0x3401,0x3206,0x42a3,0xd073,0x6873,0x42a3,0xd200,0xe0ad,0x6833,0x5d1b,0x1f,0x3f20,0x2b20,0xd0f0,0x9d0a,0x7f,0x19e9,0x7849,0x4688,0x9911,0x468c,0x3b21,0x15b,0x990f,0x449c,0x9b10,0x8,0x4699,0x5ded,0x3108,0xad,0x9506],
            [[0,2,base],[4,2,atlas]]);
        writeRenderer(renderB,[0,0x9307,0,0x9304,0xe004,0x9b03,0x3201,0x3706,0x4293,0xd06d,0x4643,0x685b,0x4293,0xd200,0xe166,0x4643,0x681b,0x5c9b,0x19,0x3920,0x2b20,0xd0ee,0x9807,0x4684,0x9804,0x49,0x5c44,0x3b21,0x9806,0x15b,0x2607,0x4463,0x4684,0x2507,0x9105,0x10f9,0x403e,0,0x4461,0x46b3,0x149,0xa6,0x9600],
            [[0,3,atlas],[4,3,base]],[0x9904,0x468c,0x9b05,0x4463,0x785b,0x3301,0x18ff,0x9b03,0x3201,0x4293]);
        const combined=api.prepareGlyphAdvances(b);
        assert.equal(combined.sites.size,5);
        for(const [address,kind] of [[renderA+0x46,"glyphAdvance"],[renderA+0x5c,"glyphShift"],
            [renderB+0x34,"glyphShift"],[renderB+0xe2,"glyphAdvance"]])
            assert.match(combined.sites.get(ROM+address),new RegExp(kind));
        const bank={source:ROM+renderB-8,dest:0x03000be0|(renderB&3),bytes:0x118};
        const inst={thumb:true,width:2,offset:8+0x34};
        assert.equal(api.relocatedGlyphMetric(combined,bank,inst),combined.sites.get(ROM+renderB+0x34));
        assert.equal(api.relocatedGlyphMetric(combined,{...bank,dest:bank.dest+0x104},inst),
            combined.sites.get(ROM+renderB+0x34)); // different RAM address, same proven owner
        for(const [wrongOwner,wrongInst] of [
            [{...bank,source:bank.source+4},inst], // same runtime PC, different ROM opcode
            [{...bank,source:bank.source+12},{...inst,offset:inst.offset-12}], // same ROM opcode, clipped owner
            [{...bank,bytes:0x100},inst], // excludes the literal pool
            [{...bank,dest:bank.dest+2},inst], // changed PC alignment
            [bank,{...inst,thumb:false}],[bank,{...inst,width:4}],
        ])assert.equal(api.relocatedGlyphMetric(combined,wrongOwner,wrongInst),null);
        assert.deepEqual(combined.offsets.get(base),shifts);
        for(const [address,value,count] of [[renderA+0x40,0x9d0b,3],[renderB+0xda,0x9906,3],
            [renderA+0x5c,0x5dad,3],[renderB+0x34,0x5c45,3],[start+188,0x0804,1]]){
            const bad=Buffer.from(b);bad.writeUInt16LE(value,address);
            assert.equal(api.prepareGlyphAdvances(bad).sites.size,count);
        }
        const out=path.join(dir,String(p));fs.mkdirSync(out);
        api.emit(out,new Map(),new Map(),new Map(),new Map(),
            new Map(),new Map(),new Map(),new Map(),new Map(),new Map(),combined.banks,combined.offsets);
        const java=fs.readFileSync(path.join(out,"NativeMenuText.java"),"utf8");
        assert.match(java,/base==expected&&d>=2&&d<=188&&\(d&1\)==0/);
        assert.match(java,/return g\.rb\(address\+1\)/);
        assert.match(java,new RegExp(widths.join("")));
        assert.match(java,/return g\.rb\(address\)/);
        assert.match(java,new RegExp(shifts.join("")));
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
console.log("PASS relocated printable glyph widths, guarded emitted lane, and rejected variants");
