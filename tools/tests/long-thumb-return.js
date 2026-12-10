"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),cp=require("node:child_process"),
    dir=process.argv[2],root=path.join(__dirname,".."),ROM=0x08000000;
assert(dir,"isolated output directory required");
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x2000,0xff),d=0x80*i,head=0x200,fn=0x260+d,actual=fn+4,callee=0xc00+d,unowned=0xd00+d,
        fake=0x15c0+d,invalid=0x1700+d;
    b.fill(0,0,0xc0);b[0xb2]=0x96;
    const h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a);
    const link=(a,t)=>{const n=(t-a-4)>>1;h(a,0xf000|((n>>11)&2047));h(a+2,0xf800|(n&2047));};
    // Only the first long region has a real caller and a proved exit.
    w(0,0xea000000|((head-8)>>2));w(head,0xe59fc000);w(head+4,0xe12fff1c);w(head+8,ROM+fn+1);
    w(head+12,ROM+unowned+1);w(head+16,ROM+fake+1);link(fn,callee);h(callee,0x4770);
    for(const from of [actual,unowned]){
        for(let n=0;n<420;n++)h(from+2*n,0x3001);
        h(from+840,0xe7fe);
    }
    link(fake,callee);h(fake+4,0x4770);
    // A real CALL followed by printable-looking data still fails closed.
    link(invalid,callee);w(head+20,ROM+invalid+1);
    for(let n=0;n<420&&invalid+6+n*2<b.length;n++)h(invalid+4+n*2,n<399?0x3001:0);
    const input=path.join(dir,"long-"+i+".gba"),out=path.join(dir,"long-"+i);
    fs.writeFileSync(input,b);
    cp.execFileSync(process.execPath,[path.join(root,"recompiler.js"),input,"1200","--java-dir",out,
        "--no-cartridge","--profile",path.join(root,"profile-empty.json")],{stdio:"pipe"});
    const code=fs.readdirSync(out).filter(f=>/^JavaBlock/.test(f)).map(f=>fs.readFileSync(path.join(out,f),"utf8")).join("\n");
    const seen=a=>code.includes("case 0x"+(ROM+a+1).toString(16)+":");
    assert(seen(actual));assert(seen(actual+800));assert(!seen(unowned));assert(!seen(invalid+4));
}
console.log("PASS capped direct Thumb continuations split at 400; speculative and padded tails stay closed");
