"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const ROM=0x08000000,bytes=fs.readFileSync(process.argv[2]);
const s=Object.fromEntries(fs.readFileSync(process.argv[3],"utf8").trim().split(/\n/).map(line=>{
    const [addr,,name]=line.trim().split(/\s+/);return [name,parseInt(addr,16)-ROM];
}));
function prove(b){
    const h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const fit=(p,n)=>p>=0xc0&&p+n<=b.length;
    const seq=(p,a)=>fit(p,2*a.length)&&a.every((op,i)=>h(p+i*2)===op);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)>>>8)!==(0x48|r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const cb=(p,c)=>fit(p,2)&&h(p)>>>8===(0xd0|c)?p+4+((h(p)<<24)>>23):-1;
    const br=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const ram=(p,n)=>p!==null&&!(p&3)&&p>=0x03000000&&n<=0x03007f00-p;
    const a=s.copy_tuple,slot=lit(a+2,2),len=28,ctxOff=8,prefix=16;
    if(!ram(slot,len)||lit(a,1)!==ROM+s.initialized||lit(a+4,4)!==slot+len||
        bl(a+6)!==s.copy_words||!seq(s.copy_words,[0xc901,0xc201,0x42a2,0xd1fb,0x4770])||
        !fit(s.initialized,len)||w(s.initialized)!==slot+ctxOff||
        ctxOff+prefix>len)return null;
    const g=s.get_ctx;
    if(lit(g,3)!==slot||!seq(g+2,[0x6818,0x4770])||bl(a+10)!==g||
        !seq(a+14,[0x6030,0x6801,0x6071,0x2119,0x6001])||
        w(s.initialized+ctxOff)!==0)return null;

    const c=s.clear_tuple,streams=lit(c,2),stride=120,streamCount=3,span=streamCount*stride;
    if(!ram(streams,span)||streams<slot+len&&slot<streams+span||
        lit(c+2,4)!==streams+span||bl(c+4)!==s.clear_cells||c+8!==a||
        !seq(s.clear_cells,[0x2000,0xc201,0x42a2,0xd1fc,0x4770]))return null;
    const setup=s.configure_streams,m=s.configure_loop;
    if(lit(setup,2)!==streams||!seq(setup+2,[0x2100])||
        !seq(m,[0x2304,0x2900])||cb(m+4,0)!==s.configure_put||!seq(m+6,[0x2308])||
        !seq(s.configure_put,[0x8193,0x81d1,0x3200|stride,0x3101,0x2900|streamCount])||
        cb(s.configure_put+10,1)!==m||!seq(s.configure_put+12,[0x4770]))return null;

    const f=s.check_stream;
    if(!seq(f,[0xb500,0x2c02])||cb(f+4,8)!==s.invalid||bl(f+6)!==g||
        !seq(f+10,[0x00a1,0x3104,0x5842,0x89d1,0x42a1])||
        cb(f+20,1)!==s.invalid||!seq(f+22,[0x8990,0x2c00])||
        cb(f+26,1)!==s.output_flags||!seq(f+28,[0x2804])||
        cb(f+30,1)!==s.invalid||br(f+32)!==s.checked||
        !seq(s.output_flags,[0x2808])||cb(s.output_flags+2,1)!==s.invalid||
        !seq(s.checked,[0xbc02,0x4708])||!seq(s.invalid,[0x2000])||br(s.invalid+2)!==s.checked)
        return null;
    const values=[{address:slot,value:slot+ctxOff},{address:slot+ctxOff,value:0}];
    for(let i=0;i<streamCount;i++){
        const address=slot+ctxOff+4+4*i,value=streams+stride*i;
        if(w(s.initialized+ctxOff+4+4*i)!==value)return null;
        values.push({address,value});
    }
    // Runtime flags/fds are not ROM materialization; clear and configure
    // remain executable independently. Do not license unmodeled fields.
    return {values,clear:{start:streams,end:streams+span},stride,streamCount};
}
const good=prove(bytes);
assert.deepEqual(good.values.map(x=>x.address),[0x03001280,0x03001288,0x0300128c,0x03001290,0x03001294]);
assert.equal(good.values.find(x=>x.address===0x03001284),undefined);
assert.equal(good.values.find(x=>x.address===0x03001298),undefined);
const cell=p=>((p+4)&~3)+4*(bytes.readUInt16LE(p)&255);
const negatives=[
    x=>x.writeUInt32LE(0x0300128c,s.initialized), // interior context
    x=>x.writeUInt32LE(0x03001380,s.initialized), // escaped copy
    x=>x.writeUInt32LE(0x03009288,s.initialized), // RAM mirror
    x=>x.writeUInt32LE(0x03001298,cell(s.copy_tuple+4)), // clipped ctx
    x=>x.writeUInt32LE(0x03001284,cell(s.get_ctx)),
    x=>x.writeUInt32LE(1,s.initialized+8), // errno not contractual zero
    x=>x.writeUInt32LE(0x03001704,s.initialized+12), // interior stream
    x=>x.writeUInt32LE(0x03001700,s.initialized+16), // alias stdin to stdout
    x=>x.writeUInt32LE(0x030097f0,s.initialized+20), // stream mirror
    x=>x.writeUInt32LE(0x03001868,s.initialized+20), // escaped stream
    x=>x.writeUInt16LE(0x8194,s.configure_put), // wrong flag source
    x=>x.writeUInt16LE(0x3274,s.configure_put+4), // wrong stride
    x=>x.writeUInt16LE(0x89d0,s.check_stream+16), // wrong descriptor reg
    x=>x.writeUInt16LE(0x8910,s.check_stream+22), // wrong flag offset
    x=>x.writeUInt16LE(0x2804,s.output_flags), // wrong writer/reader flag family
    x=>x.writeUInt32LE(0x03001864,cell(s.clear_tuple+2)), // missing tail of clear
    x=>x.writeUInt16LE(0x2001,s.clear_cells) // zero is only known if executed
];
for(const mutate of negatives){const b=Buffer.from(bytes);mutate(b);assert.equal(prove(b),null);}
const opaque=Buffer.from(bytes);opaque.writeUInt32LE(0xffffffff,s.initialized+4);opaque.writeUInt32LE(0,s.initialized+24);
assert.deepEqual(prove(opaque),good);
console.log(`PASS exact synthetic stream graph, ${negatives.length} errors refused, opaque fields unchanged/unadmitted`);
