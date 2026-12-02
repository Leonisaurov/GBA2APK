"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const api=require("../menu-text-lowering"),ROM=0x08000000;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"glyph-advances-"));
try{
    for(const [p,start] of [[0x200,0x492],[0x302,0x1a0]]){
        const b=Buffer.alloc(0x1900),base=ROM+start,pool=(p+0x60)&~3;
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
            x=>x.writeUInt32LE(ROM+0x1850,pool), // truncated extent
            x=>x[start+189]=0,               // invalid final printable width
        ]){
            const bad=Buffer.from(b);edit(bad);
            assert.equal(api.prepareGlyphAdvances(bad).sites.size,0);
        }
        const renderA=0x710+(p&0x3e), renderB=0x890+(p&0x3e), atlas=ROM+0xc00;
        function writeRenderer(origin,ops,literals,tail=[]){
            ops.forEach((op,i)=>h(origin+2*i,op));
            const pool=(origin+(tail.length?0x300:0x100))&~3;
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
        const bank={source:ROM+renderB-8,dest:0x03000be0|(renderB&3),bytes:0x318};
        const inst={thumb:true,width:2,offset:8+0x34};
        assert.equal(api.relocatedGlyphMetric(combined,bank,inst),combined.sites.get(ROM+renderB+0x34));
        assert.equal(api.relocatedGlyphMetric(combined,{...bank,dest:bank.dest+0x104},inst),
            combined.sites.get(ROM+renderB+0x34)); // different RAM address, same proven owner
        for(const [wrongOwner,wrongInst] of [
            [{...bank,source:bank.source+4},inst], // same runtime PC, different ROM opcode
            [{...bank,source:bank.source+12},{...inst,offset:inst.offset-12}], // same ROM opcode, clipped owner
            [{...bank,bytes:0x300},inst], // excludes the literal pool
            [{...bank,dest:bank.dest+2},inst], // changed PC alignment
            [bank,{...inst,thumb:false}],[bank,{...inst,width:4}],
        ])assert.equal(api.relocatedGlyphMetric(combined,wrongOwner,wrongInst),null);
        assert.deepEqual(combined.offsets.get(base),shifts);
        for(const [address,value,count] of [[renderA+0x40,0x9d0b,3],[renderB+0xda,0x9906,3],
            [renderA+0x5c,0x5dad,3],[renderB+0x34,0x5c45,3],[start+188,0x0804,1]]){
            const bad=Buffer.from(b);bad.writeUInt16LE(value,address);
            assert.equal(api.prepareGlyphAdvances(bad).sites.size,count);
        }
        const setOps=(at,ops)=>ops.forEach((op,i)=>h(renderB+at+2*i,op));
        const source=atlas-ROM;
        for(let i=0;i<94*8;i++)w(source+4*i,(0xe1f030ba*(i+1))>>>0);
        w(source+94*32,0xdeadf00d);
        setOps(0x56,[0x1808,0x423d,0xd152,0x6819,0x2900,0xd003,0x4131,0x6804,0x4321,0x6001]);
        setOps(0xca,[0x69db,0x2b00,0xd004,0x9900,0x410b,0x69c1,0x430b,0x61c3]);
        setOps(0x12e,[0x681c,0x3d01,0x4449,0x9502,0x46a1,0x44d4,0x2c00,0xd017,0x9d00,0x412c,0x4665,0x402c,0x40b4,0x46a2,0x6804,0x46a3,0x4654,0x465d,0x432c,0x6004,0x464c,0x9d01,0x412c,0x9d02,0x402c,0x46a1,0x680c,0x46a2,0x464c,0x4655,0x432c,0x600c]);
        setOps(0x2be,[0x69db,0x2b00,0xd100,0xe709,0x1d,0x9c00,0x4125,0x4664,0x402c,0x25,0x40b5,0x69c6,0x432e,0x61c6,0x9801,0x4103,0x9802,0x4018,0x3,0x69c8,0x4303,0x61cb,0xe6f6]);
        for(let row=1;row<7;row++){
            const n=row*0x40;
            setOps(0x6a+(row-1)*16,[0x6819+n,0x2900,0xd004,0x9c00,0x4121,0x6804+n,0x4321,0x6001+n]);
            setOps(0x16e+(row-1)*56,[0x681c+n,0x46a1,0x2c00,0xd017,0x9d00,0x412c,0x4665,0x402c,0x40b4,0x46a2,0x6804+n,0x46a3,0x4654,0x465d,0x432c,0x6004+n,0x464c,0x9d01,0x412c,0x9d02,0x402c,0x46a1,0x680c+n,0x46a2,0x464c,0x4655,0x432c,0x600c+n]);
        }
        const withAtlas=api.prepareGlyphAdvances(b);
        assert.equal(withAtlas.sites.size,21);
        assert.equal(withAtlas.atlasRows.get(atlas).length,94*8);
        assert.equal(withAtlas.atlasRows.get(atlas).at(-1),b.readUInt32LE(source+94*32-4));
        for(const [off,value] of [[0x58,0x423c],[0x6a,0x6819],[0x2be,0x69cb],[0xd8,0x6000]]){
            const bad=Buffer.from(b);bad.writeUInt16LE(value,renderB+off);
            const p=api.prepareGlyphAdvances(bad);
            assert.equal(p.sites.size,5);assert.equal(p.atlasRows.size,0);
        }
        for(const [off,row,split] of [[0x5c,0,false],[0xca,7,false],[0x12e,0,true],[0x2be,7,true]]){
            const copied={thumb:true,width:2,offset:8+off};
            assert.match(api.relocatedGlyphMetric(withAtlas,bank,copied),new RegExp(`,${row},${split}\\);`));
        }
        const onlyFirst=Buffer.from(b);
        // Independent atlas-loop fixture: silence the second renderer so
        // no static row can leak in through its unrolled consumers.
        onlyFirst.writeUInt16LE(0,renderB+2);
        const loopOps=[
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
        loopOps.forEach((op,i)=>onlyFirst.writeUInt16LE(op,renderA+0x64+2*i));
        const loopPool=(renderA+0x120)&~3;
        for(const [pc,literal,value] of [[renderA,loopPool,base],[renderA+4,loopPool+4,atlas]]){
            onlyFirst.writeUInt16LE(0x4a00|((literal-((pc+4)&~3))/4),pc);
            onlyFirst.writeUInt32LE(value,literal);
        }
        const loop=api.prepareGlyphAdvances(onlyFirst);
        assert.equal(loop.sites.size,5);
        assert.match(loop.sites.get(ROM+renderA+0x84),/glyphLoopRow\(g,R\[6\],R\[2\],/);
        assert.match(loop.sites.get(ROM+renderA+0x100),/glyphAdvance\(g,R\[7\],R\[12\],/);
        assert.equal(loop.atlasRows.get(atlas).length,752);
        assert.equal(loop.atlasRows.get(atlas).at(-1),b.readUInt32LE(source+752*4-4));
        for(const [at,op] of [[0x7e,0x3608],[0x84,0x6873],[0xf6,0xd1c6],[0x100,0x783b]]){
            const bad=Buffer.from(onlyFirst);bad.writeUInt16LE(op,renderA+at);
            const rejected=api.prepareGlyphAdvances(bad);
            assert.equal(rejected.sites.has(ROM+renderA+0x84),false);
            assert.equal(rejected.atlasRows.size,0);
            assert.equal(rejected.sites.size,3,"width and shift readers still proved");
        }
        const loopBank={source:ROM+renderA-8,dest:0x03004800|(renderA&3),bytes:0x130};
        const loopIns={thumb:true,width:2,offset:8+0x84};
        assert.match(api.relocatedGlyphMetric(loop,loopBank,loopIns),/glyphLoopRow/);
        assert.equal(api.relocatedGlyphMetric(loop,{...loopBank,bytes:0x12c},loopIns),null);
        const out=path.join(dir,String(p));fs.mkdirSync(out);
        api.emit(out,new Map(),new Map(),new Map(),new Map(),
            new Map(),new Map(),new Map(),new Map(),new Map(),new Map(),withAtlas.banks,withAtlas.offsets,withAtlas.atlasRows);
        const java=fs.readFileSync(path.join(out,"NativeMenuText.java"),"utf8");
        assert.match(java,/base==expected&&d>=2&&d<=188&&\(d&1\)==0/);
        assert.match(java,/return g\.rb\(address\+1\)/);
        assert.match(java,new RegExp(widths.join("")));
        assert.match(java,/return g\.rb\(address\)/);
        assert.match(java,new RegExp(shifts.join("")));
        assert.match(java,/row>=0&&row<8&&\(\(cursor&7\)!=0\)==split&&d>=0&&d<3008&&\(d&31\)==0/);
        assert.match(java,/return g\.rw\(address\+\(row<<2\)\)/);
        assert.match(java,/row>=0&&row<8&&d>=0&&d<3008&&\(d&31\)==\(row<<2\)/);
        assert.match(java,/return g\.rw\(address\);/);
        assert.doesNotMatch(java,/deadf00d/i);
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
console.log("PASS relocated printable glyph widths, guarded emitted lane, and rejected variants");
