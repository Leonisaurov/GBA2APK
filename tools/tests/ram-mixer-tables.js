"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{prepare}=require("../ram-mixer-tables"),ROM=0x08000000;
const fixtures=[];
for(const [n,read,bridge,source] of [[3,0x230,0x298,0x500],[4,0x2aa,0x380,0x630]]){
    const rom=Buffer.alloc(0xe00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        base=source-24*n,pool=(read+24)&~3,entry=source+20,ram=0x03000200+n*0x100;
    const sizes=Array.from({length:n},(_,i)=>32+16*n+64*i);
    [true,false,false,true,true,false,false,true].forEach((r,g)=>sizes.forEach((x,i)=>w(base-8*n+4*(g*n+i),x*(r?512:1))));
    w(entry,0xe92d4ff0);w(entry+4,0xe3a07000);w(entry+8,0xe3a08080);w(entry+16,0xe1a04002);
    w(entry+20,0xe8b10268);w(entry+0xa8,0xe7803004);w(entry+0xac,0xe480c004);
    [0x2120+n,0x5c69,0x0089,0x4a00|((pool-((read+2)&~3))/4),0x5852,0x9905+n].forEach((v,i)=>h(read-8+2*i,v));
    w(pool,ROM+base);
    const rel=bridge-read-8;h(read+4,0xf000|(rel>>12&2047));h(read+6,0xf800|(rel>>1&2047));
    h(bridge,0x4778);h(bridge+2,0xe7fd);w(bridge+4,0xe51ff004);w(bridge+8,ram+20);
    const bank={source:ROM+source,dest:ram,bytes:0x100,spans:[0,0xd0],instructions:[{offset:20,thumb:false}]};
    const proof=prepare(rom,[bank]);
    assert.deepEqual(proof.tables.get(ROM+base),sizes);
    assert.match(proof.sites.get(ROM+read),new RegExp(`R\\[1\\]==${(n-1)*4}\\?${sizes[n-1]}`));
    assert.equal(prepare(rom,[]).sites.size,0);
    assert.equal(prepare(rom,[{...bank,spans:[0,0xaf]}]).sites.size,0);
    for(const m of [
        x=>x.writeUInt32LE(0xe1a04003,entry+16),
        x=>x.writeUInt32LE(ram+24,bridge+8),
        x=>x.writeUInt32LE(512*(sizes[0]+1),source-4),
        x=>x.writeUInt16LE(0x0049,read-4),
        x=>x.writeUInt32LE(ROM+base+4,pool)
    ]){
        const bad=Buffer.from(rom);m(bad);assert.equal(prepare(bad,[bank]).sites.size,0);
    }
    const alt=0xb40+(n-3)*0x80,pools=alt+0x68,short=0xd34+(n-3)*16,annex=base-8*n;
    const put=(p,ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const call=(p,t)=>{const d=t-p-4;put(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    const load=(p,r,cell,val)=>{h(p,0x4800|r<<8|((cell-((p+4)&~3))/4));w(cell,val);};
    put(alt-14,[0x000c,0x0005,0x2024,0x5c28,0x0081]);
    load(alt-4,0,pools,ROM+annex+16*n);
    put(alt-2,[0x9102,0x5840,0x6861,0x68a6,0x1980,0x0a00,0x68bb,0x4281,0xd804,0x7e20,0x2800]);
    put(alt+38,[0x1109,0x9101,0x2b00,0xd007]);
    load(alt+46,1,pools+4,ROM+annex+24*n);put(alt+48,[0x9b02,0x58cb,0x0011,0x9a01]);call(alt+56,bridge);h(alt+60,0xe006);
    load(alt+62,1,pools+8,ROM+annex+20*n);put(alt+64,[0x9b02,0x58cb,0x0011,0x9a01]);call(alt+72,short);
    put(alt+76,[0x7828,0x0080]);load(alt+80,1,pools+12,ROM+annex+28*n);put(alt+82,[0x5808,0x1830,0x60a0]);
    put(short,[0x4778,0xe7fd]);w(short+4,0xe51ff004);w(short+8,ram+0xc0);
    const shared={...bank,instructions:bank.instructions.concat({offset:0xc0,thumb:false})},extra=prepare(rom,[shared]);
    assert.equal(extra.sites.size,5);
    for(const edit of [x=>x.writeUInt32LE(ROM+annex+4,pools+8),x=>x.writeUInt32LE(ram+0xc4,short+8),
        x=>x.writeUInt16LE(0x9b03,alt+48),x=>x.writeUInt32LE(0,annex+16*n)]) {
        const bad=Buffer.from(rom);edit(bad);
        assert.equal(prepare(bad,[shared]).sites.has(ROM+alt),false);
    }
    fixtures.push([extra,[[alt,0,1,0,16,true],[alt+50,1,3,3,24,false],[alt+66,1,3,3,20,false],[alt+82,1,0,0,28,true]]
        .map(([pc,b,i,d,g,rate])=>({pc:ROM+pc,b,i,d,base:ROM+annex+g*n,values:sizes.map(x=>rate?512*x:x)}))]);

}
console.log("PASS mirrored mixer dimensions, full/short wrappers and rejecting mutations");
if(process.argv[2]){
    const out=["final class MixerRateFixture {",
        "static final class Game{int reads;int rw(int p){reads++;return p^0x76154209;}}"];
    let id=0;
    for(const [proof,rows] of fixtures)for(const {pc,b,i,d,base,values} of rows){
        out.push(`static int read${id}(Game g,int[] R){${proof.sites.get(pc)} return R[${d}];}`);
        out.push(`static void check${id}(){Game g=new Game();int[] r=new int[16];int[] expected={${values}};`,
            `for(int k=0;k<expected.length;k++){r[${b}]=${base};r[${i}]=4*k;if(read${id}(g,r)!=expected[k]||g.reads!=0)throw new AssertionError("rate "+k);}`,
            `for(int k:new int[]{-4,1,${values.length*4}}){r[${b}]=${base};r[${i}]=k;if(read${id}(g,r)!=((${base}+k)^0x76154209))throw new AssertionError("range");}`,
            `r[${b}]=0x02000800;r[${i}]=4;if(read${id}(g,r)!=(0x02000804^0x76154209)||g.reads!=4)throw new AssertionError("ordinary memory");}`);
        id++;
    }
    out.push("public static void main(String[] args){"+Array.from({length:id},(_,i)=>`check${i}();`).join("")+
        'System.out.println("PASS all 28 mixer sizing values, invalid indices and ordinary memory");}}');
    fs.writeFileSync(process.argv[2]+"/MixerRateFixture.java",out.join("\n")+"\n");
}
