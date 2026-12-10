"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2],
    {inspect,veneers}=require("../bios-visual-lowering"), ROM=0x08000000, VIDEO=0x06000000;
const red=31,green=31<<5,blue=31<<10,white=0x7fff;
const fixtures=[
    {thumb:false,rle:false,size:10,stream:[8,31,0,224,3,0x30,3],want:[red,green,red,green,red,white]},
    {thumb:true,rle:false,size:9,stream:[8,31,0,224,3,0x20,3],want:[red,green,red,green,white,white]},
    {thumb:false,rle:true,size:6,stream:[0x82,0,0,124],want:[0,0,blue,0,white,white]},
    {thumb:true,rle:true,size:5,stream:[4,0,124,31,0,222],want:[blue,red,white,0,white,white]},
];
const ramFixtures=[
    {thumb:false,rle:false,size:5,stream:[0x40,31,0x10,0],want:[31,31,31,31,31,255,255,255]},
    {thumb:true,rle:false,size:3,stream:[0,11,22,33],want:[11,22,33,255,255,255,255,255]},
    {thumb:false,rle:true,size:6,stream:[0x82,9,0,124],want:[9,9,9,9,9,124,0,0]},
    {thumb:true,rle:true,size:5,stream:[4,0,124,31,0,222],want:[0,124,31,0,222,0,0,0]},
].map(f=>Object.assign(f,{wram:true}));
const huffFixtures=[
    {thumb:false,huff:4,tree:[3,0x80,1,0x80,7,0xc0,2,14],bits:"110111".repeat(8),
        want:[226,226,226,226,226,226,226,226,255,255]},
    {thumb:true,huff:8,tree:[3,0x80,9,0xc0,31,124,0,0],bits:"01011111001011",
        want:[9,31,124,124,31,9,31,124,255,255]},
].map(f=>Object.assign(f,{wram:true,size:8}));
const deltaFixtures=[
    {thumb:false,delta:0x16,wram:true,stream:[255,2,254,4,250],want:[255,1,255,3,253,255,255,255]},
    {thumb:true,delta:0x17,stream:[31,225,224,35,28,96],want:[red,green,0x7f1f,white,white]},
    {thumb:false,delta:0x18,stream:[255,255,32,0,193,3,31,120],want:[0xffff,red,green,0x7bff,white]},
].map(f=>Object.assign(f,{size:f.stream.length}));
const bitFixtures=[
    {thumb:false,pack:[1,4,2],stream:[170],want:[48,48,48,48,255,255]},
    {thumb:true,pack:[2,8,0x80000007],stream:[228,27],want:[7,8,9,10,10,9,8,7,255,255]},
    {thumb:false,pack:[8,32,0x7fffffff],stream:[255],want:[254,0,0,128,255,255]},
].map(f=>Object.assign(f,{wram:true,size:f.stream.length}));
const fastFixtures=[
    {thumb:false,fast:8,fill:0x7c00001f,want:[red,blue,red,blue,red,blue]},
    {thumb:true,fast:16,wram:true,fill:0x804201ff,want:[255,1,66,128,255,1,66,128]},
];
const wrap=cases=>cases.map(f=>Object.assign({},f,{veneer:true}));
const stackWrap=[fixtures[0],ramFixtures[3],bitFixtures[1],fastFixtures[0]]
    .map(f=>Object.assign({},f,{veneer:true,stack:true}));
const crossWrap=[fixtures[0],fixtures[1]].map(f=>Object.assign({},f,{veneer:true,cross:true}));
const aliases=[fixtures[0],ramFixtures[3],bitFixtures[0],fastFixtures[1]]
    .map((f,i)=>({...f,alias:true,veneer:i>=2}));
const innerRam=[ramFixtures[0],ramFixtures[3],fastFixtures[1]].map(f=>({...f,iwram:true}));
const leafWrap=[fixtures[1],ramFixtures[3],huffFixtures[1],deltaFixtures[1],bitFixtures[1],fastFixtures[1]]
    .map((f,i)=>({...f,veneer:true,leaf:0x360-2*i}));
for(const [i,f] of fixtures.concat(wrap(fixtures),ramFixtures,wrap(ramFixtures),huffFixtures,wrap(huffFixtures),
        deltaFixtures,wrap(deltaFixtures),bitFixtures,wrap(bitFixtures),fastFixtures,wrap(fastFixtures),
        stackWrap,crossWrap,aliases,innerRam,leafWrap,leafWrap.map(f=>({...f,veneer:false}))).entries()){
    const b=Buffer.alloc(0x41000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
          thumb=f.thumb,gbaSrc=0x1400+i*0x40,relative=i*0x22,
          dest=f.iwram?(f.fast?0x03007ec0:0x03007ef8):f.fast?(f.wram?0x02010000:VIDEO)+2*relative:
              f.huff||f.pack?0x02010000+2*relative:f.wram?0x02010001+relative:VIDEO+relative,
          service=f.fast?0x0c:f.pack?0x10:f.delta||(f.huff?0x13:(f.rle?0x14:0x11)+(f.wram?0:1)),
          info=f.pack?gbaSrc+0x20:0,contract=f.fast?(0x01000000|f.fast):f.pack?ROM+info:0;
    w(0,0xea00007e);b[0xb2]=0x96;
    let pc=0x200,pool=0x400;
    if(thumb){w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,0x08000221);pc=0x220;}
    const lit=(r,v)=>{
        if(thumb)h(pc,0x4800|(r<<8)|((pool-((pc+4)&~3))>>>2));
        else w(pc,0xe59f0000|(r<<12)|(pool-pc-8));
        const at=pool;w(pool,v);pool+=4;pc+=thumb?2:4;return at;
    };
    const op=(a,b)=>{if(thumb){h(pc,b);pc+=2;}else{w(pc,a);pc+=4;}};
    lit(4,0x04000000);lit(6,0x0403);op(0xe1c460b0,0x8026);
    const mirror=dest+0x200;
    lit(4,dest);lit(6,white);
    const fill=()=>{for(let k=0;k<f.want.length;k++){
        if(f.wram)op(0xe5c46000|k,0x7026|(k<<6));
        else op(0xe1c460b0|2*k,0x8026|(k<<6));
    }};
    fill();
    if(f.veneer){
        lit(4,mirror);
        fill();
    }
    if(f.fast){
        for(const base of f.veneer?[dest,mirror]:[dest]){
            lit(4,base+4*f.fast);lit(6,0x12345678);op(0xe5846000,0x6026);
        }
    }
    op(0xe3a03033,0x2333);
    const contractLiteral=contract?lit(2,contract):0;
    const renamed=f.alias?5:0;
    const sourceLiteral=lit(renamed,ROM+gbaSrc-(f.leaf?4:0)),destLiteral=lit(f.alias?7:1,dest+(f.alias?4:0));
    let moveSource=-1;
    if(f.alias){
        moveSource=pc;op(0xe1a00005,0x4628);
        op(0xe2471004,0x1f39);
    }
    if(f.leaf){
        const delta=f.leaf-pc-4;
        h(pc,0xf000|((delta>>12)&0x7ff));h(pc+2,0xf800|((delta>>1)&0x7ff));pc+=4;
        h(f.leaf,0x3004);h(f.leaf+2,0x4770);
    }
    const swi=pc,stub=0x380,stubThumb=f.cross?!thumb:thumb,
        stubSwi=f.cross?0x3a0:stub+(f.stack?(thumb?2:4):0),
        armSwi=0xef000000+(service<<16),thumbSwi=0xdf00+service;
    const callStub=()=>{
        const delta=stub-pc-(thumb?4:8);
        if(thumb){
            h(pc,0xf000|((delta>>12)&0x7ff));h(pc+2,0xf800|((delta>>1)&0x7ff));pc+=4;
            if(f.cross){h(stub,0x4b00);h(stub+2,0x4718);w(stub+4,ROM+stubSwi);}
        }else{
            w(pc,0xeb000000|((delta>>2)&0xffffff));pc+=4;
            if(f.cross){w(stub,0xe59fc000);w(stub+4,0xe12fff1c);w(stub+8,ROM+stubSwi+1);}
        }
        if(stubThumb){
            if(f.stack)h(stub,0xb500);
            h(stubSwi,thumbSwi);h(stubSwi+2,f.stack?0xbd00:0x4770);
        }else{
            if(f.stack)w(stub,0xe92d4000);
            w(stubSwi,armSwi);w(stubSwi+4,f.stack?0xe8bd8000:0xe12fff1e);
        }
    };
    if(f.veneer)callStub();
    else op(armSwi,thumbSwi);
    lit(4,0x02000000);op(0xe5840000,0x6020);op(0xe5841004,0x6061);op(0xe5843008,0x60a3);
    let secondCall=-1;
    if(f.veneer){
        lit(0,ROM+gbaSrc);lit(1,mirror);
        if(contract)lit(2,contract);
        secondCall=pc;callStub();
    }
    if(f.wram){
        lit(4,VIDEO+relative);lit(5,dest);
        for(let k=0;k<f.want.length;k++){
            op(0xe5d56000|k,0x782e|(k<<6));
            op(0xe1c460b0|2*k,0x8026|(k<<6));
        }
    }
    assert.ok(pc<stub);
    op(0xeafffffe,0xe7fe);
    let sourceEnd;
    if(f.fast){
        w(gbaSrc,f.fill);sourceEnd=gbaSrc+4;
    }else if(f.pack){
        Buffer.from(f.stream).copy(b,gbaSrc);
        h(info,f.size);b[info+2]=f.pack[0];b[info+3]=f.pack[1];w(info+4,f.pack[2]);
        sourceEnd=gbaSrc+f.size;
    }else if(f.huff){
        w(gbaSrc,(f.size<<8)|0x20|f.huff);Buffer.from(f.tree).copy(b,gbaSrc+4);
        sourceEnd=gbaSrc+4+f.tree.length;
        for(let at=0;at<f.bits.length;at+=32){
            w(sourceEnd,parseInt(f.bits.slice(at,at+32).padEnd(32,"0"),2));sourceEnd+=4;
        }
    }else{
        const format=f.delta?(f.delta===0x18?0x82:0x81):f.rle?0x30:0x10;
        w(gbaSrc,(f.size<<8)|format);Buffer.from(f.stream).copy(b,gbaSrc+4);
        sourceEnd=gbaSrc+4+f.stream.length;
    }
    const prove=rom=>{
        if(!f.veneer)return inspect(rom,swi,thumb);
        const hit=veneers(rom).get(2*stubSwi+Number(stubThumb));
        const row=hit&&hit.rows.find(r=>r.link===ROM+swi+4+Number(thumb));
        return row?row.plan:null;
    };
    const p=prove(b);
    assert.ok(p);
    if(f.alias){
        assert.equal(p.source,ROM+gbaSrc);assert.equal(p.dest,dest);
        for(const ins of thumb?[0xe000,0x6800,0x4678]:[0xea000000,0xe5950000,0xe1a0000f]){
            const invalid=Buffer.from(b);
            if(thumb)invalid.writeUInt16LE(ins,moveSource);else invalid.writeUInt32LE(ins,moveSource);
            assert.equal(prove(invalid),null);
        }
    }
    if(f.leaf){
        assert.equal(p.source,ROM+gbaSrc);assert.equal(p.dest,dest);
        if(!f.veneer){
            assert.deepEqual(p.direct,{site:ROM+swi,service,link:ROM+swi+1});
            const overlap=Buffer.from(b);
            // End of the Thumb prefix follows an actual control split.
            overlap.writeUInt16LE(0xd000,f.leaf);
            assert.equal(inspect(overlap,swi,thumb,true),null);
        }
        for(const [offset,op] of [[0,0x6004],[0,0x6800],[0,0xd001],[0,0xe000],[2,0x4700]]){
            const modified=Buffer.from(b);modified.writeUInt16LE(op,f.leaf+offset);
            assert.equal(prove(modified),null,"no resource proof after an impure or nonreturning helper");
        }
        // Fill and BitUnPack accept an arbitrary source word on content
        // alone, but must not repurpose the helper's live pointer cell.
        if(f.fast||f.pack){
            const alias=Buffer.from(b),literal=((f.leaf+4)&~3)+4;
            alias.writeUInt16LE(0x4801,f.leaf);
            alias.writeUInt32LE(ROM+literal,literal);
            assert.equal(prove(alias),null);
        }
        if(f.fast){
            const code=Buffer.from(b);
            code.writeUInt32LE(ROM+(f.leaf&~3)-4,sourceLiteral);
            assert.equal(prove(code),null,"an executable helper instruction is not a fill asset");
        }
    }
    if(f.veneer){
        const rows=veneers(b).get(2*stubSwi+Number(stubThumb)).rows;
        assert.deepEqual(rows.map(r=>r.link),[ROM+swi+4+Number(thumb),ROM+secondCall+4+Number(thumb)]);
        assert.deepEqual(rows.map(r=>r.plan.dest),[dest,mirror]);
        const noReturn=Buffer.from(b);noReturn.fill(0,stubSwi+(stubThumb?2:4),stubSwi+(stubThumb?4:8));
        assert.equal(prove(noReturn),null);
        if(f.stack){
            const noSave=Buffer.from(b);noSave.fill(0,stub,stubSwi);
            assert.equal(prove(noSave),null);
        }
        if(f.cross){
            const wrongIsa=Buffer.from(b);wrongIsa[stub+(thumb?4:8)]^=1;
            assert.equal(prove(wrongIsa),null);
            const wrongReg=Buffer.from(b);wrongReg[stub+(thumb?2:4)]^=8;
            assert.equal(prove(wrongReg),null);
        }
    }
    assert.equal(p.sourceEnd,ROM+sourceEnd);
    const other=Buffer.from(b);other.writeUInt32LE(f.fast||f.delta===0x18?0x04000000:f.wram?VIDEO:0x02000000,destLiteral);assert.equal(prove(other),null);
    const bad=Buffer.from(b);
    if(f.fast)bad.writeUInt32LE(8,contractLiteral);
    else if(f.pack)bad[info+2]=3;else bad[gbaSrc]^=1;
    assert.equal(prove(bad),null);
    if(f.iwram){
        const reserved=Buffer.from(b);reserved.writeUInt32LE(dest+8,destLiteral);
        assert.equal(prove(reserved),null);
        const mirror=Buffer.from(b);mirror.writeUInt32LE(dest+0x8000,destLiteral);
        assert.equal(prove(mirror),null);
    }
    const clobber=Buffer.from(b);clobber.fill(0,swi-(thumb?2:4),swi);assert.equal(prove(clobber),null);
    const over=Buffer.from(b);over.writeUInt32LE((f.wram?0x0203ffff:VIDEO+0x17ffe)+(f.alias?4:0),destLiteral);assert.equal(prove(over),null);
    if(f.wram&&f.rle){
        const padding=Buffer.from(b);padding.writeUInt32LE(0x02040000-f.size+(f.alias?4:0),destLiteral);
        assert.equal(prove(padding),null);
    }
    const short=Buffer.from(b);short.writeUInt32LE(ROM+b.length-(f.fast||f.pack?0:4)-(f.leaf?4:0),sourceLiteral);
    short.writeUInt32LE((f.size<<8)|(f.rle?0x30:0x10),b.length-4);
    assert.equal(prove(short),null);
    if(!f.rle&&!f.wram&&!f.delta&&!f.fast){
        const pending=Buffer.from(b);pending[gbaSrc+11]=0;pending[gbaSrc+4+f.stream.length-1]=0;
        assert.equal(prove(pending),null);
    }
    if(f.wram&&!thumb&&!f.rle&&!f.huff&&!f.delta&&!f.pack&&!f.fast){
        const beforeStart=Buffer.from(b);beforeStart[gbaSrc+7]=1;
        assert.equal(prove(beforeStart),null);
    }
    if(f.huff){
        const invalid=Buffer.from(b);
        invalid[gbaSrc+5]=0xff;assert.equal(prove(invalid),null);
        const odd=Buffer.from(b);odd.writeUInt32LE(dest+1+(f.alias?4:0),destLiteral);assert.equal(prove(odd),null);
        const partial=Buffer.from(b);partial[gbaSrc+1]=7;assert.equal(prove(partial),null);
        const cut=Buffer.from(b.subarray(0,sourceEnd-1));assert.equal(prove(cut),null);
        if(f.huff===4){
            const oversized=Buffer.from(b);oversized[gbaSrc+11]=16;assert.equal(prove(oversized),null);
        }
    }
    if(f.delta){
        const cut=Buffer.from(b.subarray(0,sourceEnd-1));assert.equal(prove(cut),null);
        if(f.delta!==0x16){
            const partial=Buffer.from(b);partial[gbaSrc+1]=f.size-1;
            assert.equal(prove(partial),null);
        }
    }
    if(f.pack){
        const overlap=Buffer.from(b);overlap.writeUInt32LE(ROM+info-(f.leaf?4:0),sourceLiteral);assert.equal(prove(overlap),null);
        const tooNarrow=Buffer.from(b);tooNarrow[info+3]=3;assert.equal(prove(tooNarrow),null);
        if(f.pack[1]!==32){
            const excess=Buffer.from(b);excess.writeUInt32LE(0x80000100,info+4);assert.equal(prove(excess),null);
        }
        if(f.pack[0]===8){
            const partial=Buffer.from(b);partial[info+3]=16;assert.equal(prove(partial),null);
        }
    }
    if(f.fast){
        const tail=Buffer.from(b);tail.writeUInt32LE(contract+1,contractLiteral);assert.equal(prove(tail),null);
        const misaligned=Buffer.from(b);misaligned.writeUInt32LE(ROM+gbaSrc+2-(f.leaf?4:0),sourceLiteral);
        assert.equal(prove(misaligned),null);
    }
    fs.writeFileSync(dir+"/bios-"+i+".gba",b);
    const exp=[dest,f.fast?p.source:p.sourceEnd,p.destEnd,
        f.fast?f.fill:(f.rle||f.huff||f.delta||f.pack)?0x33:0,f.veneer?mirror:0,
        p.source,ROM+swi+4+Number(thumb),f.wram?1:0,service,contract,
        f.stack?(ROM+secondCall+4+Number(thumb)):0,Number(stubThumb),p.direct?p.direct.link:0,...f.want];
    fs.writeFileSync(dir+"/bios-"+i+".expect",exp.map(n=>n.toString(16)).join(" ")+"\n");
}
