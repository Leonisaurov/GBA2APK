"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {inspect,emit}=require("../local-thumb-dispatch"),ROM=0x08000000;
for(const {begin,reg,width,pad,prep} of [
    {begin:0xe0,reg:2,width:1,pad:0,prep:[0x230b]},
    {begin:0x182,reg:5,width:2,pad:2,prep:[0x46c0,0x2104]},
    {begin:0x222,reg:0,width:1,pad:2,prep:[]}
]){
    const rom=Buffer.alloc(0x600),put=(a,h)=>rom.writeUInt16LE(h,a);
    let q=begin;
    const shift=0x0040|(reg<<3)|reg,values=[16,12,10,16],count=values.length,scale=width===2?1:0;
    put(q,0x2800|(reg<<8)|(count-1));q+=2;
    const branch=q;q+=2;
    for(const op of prep){put(q,op);q+=2;}
    if(scale){put(q,shift);q+=2;}
    put(q,0x4478|reg);q+=2;
    const p=q,table=p+6+pad,fallback=table+0x70,origin=p+8;
    put(branch,0xd800|((fallback-branch-4)>>1));
    const load=(scale?0x8800:0x7800)|(((table-p-2)/width)<<6)|(reg<<3)|reg;
    put(p,load);put(p+2,shift);put(p+4,0x4487|(reg<<3));put(fallback,0x4770);
    for(const [i,v] of values.entries()){
        if(scale)put(table+i*2,v);else rom[table+i]=v;
        put(origin+2*v,0x4770);
    }
    const plan=inspect(rom,p);
    assert.deepEqual(plan,{rd:reg,table:ROM+table,targets:values.map(v=>ROM+origin+2*v),
        values,scale,indexBias:ROM+p+2,movOffset:4,fallback:ROM+fallback,
        unprovedTransferEntry:true,loadOffset:table-p-2});
    for(const [address,insn] of [[begin,0x2f03^(reg===7?0x100:0)],[branch,0xd000|(rom[branch])],
        [branch,0x4280],[p-2,0x4478|((reg+1)&7)],[p,load^8],[p+2,shift^0x80],
        [p+4,0x4687|(reg<<3)],[table,0],[origin+2*values[0],0xf800]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(insn,address);
        assert.equal(inspect(bad,p),null,`mutation at ${address.toString(16)}`);
    }
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-bounded-thumb-"));
    try{
        emit(dir,[plan]);
        const java=fs.readFileSync(path.join(dir,"NativeLocalThumbDispatch.java"),"utf8");
        assert.match(java,new RegExp(`g\\.R\\[${reg}\\]-0x${(ROM+p+2).toString(16)}`));
        assert.match(java,new RegExp(`g\\.${scale?"ldrh":"rb"}\\(g\\.R\\[${reg}\\]\\+${table-p-2}\\)`));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS bounded PC-relative Thumb tables: 3 layouts plus 27 rejected mutations");
