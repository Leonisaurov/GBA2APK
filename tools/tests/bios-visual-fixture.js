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
for(const [i,f] of fixtures.concat(fixtures.map(f=>Object.assign({},f,{veneer:true}))).entries()){
    const b=Buffer.alloc(0x41000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
          thumb=f.thumb,gbaSrc=0x1400+i*0x40,relative=i*0x22,dest=VIDEO+relative;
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
    for(let k=0;k<6;k++)op(0xe1c460b0|2*k,0x8026|(k<<6));
    if(f.veneer){
        lit(4,mirror);
        for(let k=0;k<6;k++)op(0xe1c460b0|2*k,0x8026|(k<<6));
    }
    op(0xe3a03033,0x2333);
    const sourceLiteral=lit(0,ROM+gbaSrc),destLiteral=lit(1,dest);
    const swi=pc,stub=0x340;
    const callStub=()=>{
        const delta=stub-pc-(thumb?4:8);
        if(thumb){
            h(pc,0xf000|((delta>>12)&0x7ff));h(pc+2,0xf800|((delta>>1)&0x7ff));pc+=4;
            h(stub,f.rle?0xdf15:0xdf12);h(stub+2,0x4770);
        }else{
            w(pc,0xeb000000|((delta>>2)&0xffffff));pc+=4;
            w(stub,f.rle?0xef150000:0xef120000);w(stub+4,0xe12fff1e);
        }
    };
    if(f.veneer)callStub();
    else op(f.rle?0xef150000:0xef120000,f.rle?0xdf15:0xdf12);
    lit(4,0x02000000);op(0xe5840000,0x6020);op(0xe5841004,0x6061);op(0xe5843008,0x60a3);
    let secondCall=-1;
    if(f.veneer){
        lit(0,ROM+gbaSrc);lit(1,mirror);
        secondCall=pc;callStub();
    }
    op(0xeafffffe,0xe7fe);
    w(gbaSrc,(f.size<<8)|(f.rle?0x30:0x10));Buffer.from(f.stream).copy(b,gbaSrc+4);
    const prove=rom=>{
        if(!f.veneer)return inspect(rom,swi,thumb);
        const hit=veneers(rom).get(2*stub+Number(thumb));
        const row=hit&&hit.rows.find(r=>r.link===ROM+swi+4+Number(thumb));
        return row?row.plan:null;
    };
    const p=prove(b);
    assert.ok(p);
    if(f.veneer){
        const rows=veneers(b).get(2*stub+Number(thumb)).rows;
        assert.deepEqual(rows.map(r=>r.link),[ROM+swi+4+Number(thumb),ROM+secondCall+4+Number(thumb)]);
        assert.deepEqual(rows.map(r=>r.plan.dest),[dest,mirror]);
        const noReturn=Buffer.from(b);noReturn.fill(0,stub+(thumb?2:4),stub+(thumb?4:8));
        assert.equal(prove(noReturn),null);
    }
    assert.equal(p.sourceEnd,ROM+gbaSrc+4+f.stream.length);
    const wram=Buffer.from(b);wram.writeUInt32LE(0x02000000,destLiteral);assert.equal(prove(wram),null);
    const bad=Buffer.from(b);bad[gbaSrc]^=1;assert.equal(prove(bad),null);
    const clobber=Buffer.from(b);clobber.fill(0,swi-(thumb?2:4),swi);assert.equal(prove(clobber),null);
    const over=Buffer.from(b);over.writeUInt32LE(VIDEO+0x17ffe,destLiteral);assert.equal(prove(over),null);
    const short=Buffer.from(b);short.writeUInt32LE(ROM+b.length-4,sourceLiteral);
    short.writeUInt32LE((f.size<<8)|(f.rle?0x30:0x10),b.length-4);
    assert.equal(prove(short),null);
    if(!f.rle){
        const pending=Buffer.from(b);pending[gbaSrc+11]=0;pending[gbaSrc+4+f.stream.length-1]=0;
        assert.equal(prove(pending),null);
    }
    fs.writeFileSync(dir+"/bios-"+i+".gba",b);
    const exp=[dest,p.sourceEnd,p.destEnd,f.rle?0x33:0,f.veneer?mirror:0,
        p.source,ROM+swi+4+Number(thumb),...f.want];
    fs.writeFileSync(dir+"/bios-"+i+".expect",exp.map(n=>n.toString(16)).join(" ")+"\n");
}
