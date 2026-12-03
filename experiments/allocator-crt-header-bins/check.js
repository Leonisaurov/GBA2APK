"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const ROM=0x08000000,bytes=fs.readFileSync(process.argv[2]);
const s=Object.fromEntries(fs.readFileSync(process.argv[3],"utf8").trim().split(/\n/).map(line=>{
    const [addr,,name]=line.trim().split(/\s+/);return [name,parseInt(addr,16)-ROM];
}));
const HEADER=0x03001180,BINS=HEADER+8,END=BINS+1032;
function prove(b){
    const h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const fit=(p,n)=>p>=0xc0&&p+n<=b.length;
    const seq=(p,a)=>fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const lit=(p,r)=>{
        if(!fit(p,2)||h(p)>>>8!==(0x48|r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const branch=(p,c)=>h(p)>>>8===(0xd0|c)?p+4+((h(p)<<24)>>23):-1;
    const bl=p=>(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const tuple=(p,ret,src,dst,end)=>{
        if(!fit(p,10)||ret!==p+10||lit(p,1)!==ROM+src||lit(p+2,2)!==dst||
            lit(p+4,4)!==end||bl(p+6)!==s.copy_words||!fit(src,end-dst)||
            !seq(s.copy_words,[0x1aa3,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]))return null;
        return {src:ROM+src,dst,end};
    };
    // The machine writer derives both the allowed pointer domain and
    // the threshold. No "looks like -1" neighboring word is admitted.
    const a=s.begin_heap,t=s.should_trim,r=s.reset_threshold,c=s.check_bins;
    const hp=tuple(s.header_tuple,s.after_header_copy,s.header_image,HEADER,BINS);
    const bp=tuple(s.bins_tuple,s.after_bins_copy,s.bins_image,BINS,END);
    const u=s.refuse_heap;
    const threshold=128<<10;
    const owner=hp&&lit(a,3)===0x02000000&&lit(a+6,3)===0x02040000&&
        seq(a+2,[0x4298])&&branch(a+4,3)===u&&seq(a+8,[0x4298])&&branch(a+10,2)===u&&
        seq(a+12,[0x2307,0x4218])&&branch(a+16,1)===u&&lit(a+18,3)===HEADER&&
        seq(a+20,[0x681a,0x3201])&&branch(a+24,1)===u&&seq(a+26,[0x6018,0x4770])&&
        lit(t,3)===HEADER&&seq(t+2,[0x6859,0x4288])&&branch(t+6,3)===s.no_trim&&
        seq(t+8,[0x2001,0x4770])&&seq(s.no_trim,[0x2000,0x4770])&&
        lit(r,3)===HEADER&&seq(r+2,[0x2180,0x0289,0x6059,0x4770])&&
        w(s.header_image)===0xffffffff&&w(s.header_image+4)===threshold;
    const l=s.bins_loop,wrong=s.bins_wrong;
    const recurrence=bp&&lit(c+2,2)===BINS&&lit(c+10,3)===BINS&&
        seq(c,[0xb510])&&seq(c+4,[0xca18,0x4323])&&branch(c+8,1)===wrong&&
        seq(c+12,[0x2100])&&seq(l,[0xca11,0x4298])&&branch(l+4,1)===wrong&&
        seq(l+6,[0x429c])&&branch(l+8,1)===wrong&&seq(l+10,[0x3308,0x3102,0x0a08])&&
        branch(l+16,0)===l&&seq(l+18,[0x2000,0xbd10])&&seq(wrong,[0x2001,0x2100,0xbd10])&&
        Array.from({length:258},(_,i)=>w(s.bins_image+i*4)===(i<2?0:BINS+8*((i-2)>>>1))).every(Boolean);
    return {header:owner?{...hp,initialHeap:-1,trimThreshold:threshold}:null,
        bins:recurrence?{...bp,kind:"bin-pair-recurrence",words:258}:null};
}
const yes=prove(bytes);
assert.equal(yes.header.initialHeap,-1);
assert.equal(yes.header.trimThreshold,0x20000);
assert.equal(yes.bins.words,258);
assert.equal(yes.header.end,yes.bins.dst);
const cell=p=>((p+4)&~3)+4*(bytes.readUInt16LE(p)&255);
const headerNeg=[
    x=>x.writeUInt32LE(0,s.header_image),
    x=>x.writeUInt32LE(0x30000,s.header_image+4),
    x=>x.writeUInt16LE(0x3202,s.begin_heap+22),
    x=>x.writeUInt16LE(0x2000,s.begin_heap+12),
    x=>x.writeUInt16LE(0x6058,s.begin_heap+26),
    x=>x.writeUInt32LE(0x02080000,cell(s.begin_heap+6)),
    x=>x.writeUInt16LE(0x6819,s.should_trim+2),
    x=>x.writeUInt16LE(0x4281,s.should_trim+4),
    x=>x.writeUInt16LE(0x0289^0x40,s.reset_threshold+4),
    x=>x.writeUInt32LE(0x03009180,cell(s.header_tuple+2))
];
for(const mutate of headerNeg){const x=Buffer.from(bytes);mutate(x);const no=prove(x);assert.equal(no.header,null);assert.deepEqual(no.bins,yes.bins);}
const binsNeg=[
    x=>x.writeUInt32LE(0x20,s.bins_image),
    x=>x.writeUInt32LE(BINS+8,s.bins_image+8),
    x=>x.writeUInt32LE(BINS,s.bins_image+1028),
    x=>x.writeUInt16LE(0xca01,s.bins_loop),
    x=>x.writeUInt16LE(0x3304,s.bins_loop+10),
    x=>x.writeUInt32LE(END-4,cell(s.bins_tuple+4))
];
for(const mutate of binsNeg){const x=Buffer.from(bytes);mutate(x);const no=prove(x);assert.equal(no.bins,null);assert.deepEqual(no.header,yes.header);}
const clipped=prove(bytes.subarray(0,s.bins_image+1028));
assert.equal(clipped.bins,null);
assert.deepEqual(clipped.header,yes.header);
console.log(`PASS independent header/bins proof and ${headerNeg.length+binsNeg.length+1} isolated negative checks`);
