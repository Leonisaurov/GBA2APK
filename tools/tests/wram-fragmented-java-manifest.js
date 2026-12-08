"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process"),{createHash}=require("node:crypto");
const {emit}=require("../wram-fragmented-java-manifest");
const {stage}=require("../wram-fragmented-thumb-aot");
const {inspect}=require("../arm-rooted-fragment-install");
const {inspect:donors}=require("../arm-rooted-wram-donor");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000,sha=x=>createHash("sha256").update(x).digest("hex");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const run=(args)=>{
    const r=spawnSync(java,args,{encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
};
const unchanged=emit(null,undefined);
assert.deepEqual(unchanged,{status:"unchanged",reason:null,admission:false,file:null,source:null});
let passes=0,declines=0;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fragment-reg-"));
try{
    for(const s of layouts)for(const shift of [0,s.mirror]){
        const basis=fixture(s,"complete"),live=fixture(s,"complete",true),r=live.rom,
            v=s.ram+shift,target=(v+8)|1;
        const ldr=live.labels.join+4,pool=ldr+8+(r.readUInt32LE(ldr)&0xfff);
        r.writeUInt32LE(v|1,pool);
        const original=inspect(basis.rom,{romSha256:sha(basis.rom),bytes:12,destination:s.ram,
            thumbBl:[{address:s.ram,target:(s.ram+8)|1}],
            owners:[{id:"lo",source:B+s.prefix,bytes:2},{id:"hi",source:B+s.suffix,bytes:10}]
                .map(x=>({...x,provenance:"attested-immutable-rom-owner"}))});
        assert.equal(original.status,"composed-image-at-attested-launch",JSON.stringify(original));
        // This fixture supplies its independent, explicitly known site
        // inventory; product integration must use its rooted proof instead.
        const image={...original,virtualStart:v,virtualEnd:v+12,launchKey:v|1,
            pairs:[{address:v,target,link:(v+4)|1,sourceHalves:[B+s.prefix,B+s.suffix]}]};
        const heads=[0,4,6,8,10].map(n=>({address:v+n,width:n?2:4,isa:"Thumb",
            origins:Array.from({length:n?2:4},(_,i)=>{
                const o=n+i, p=o<2;
                return {owner:p?"lo":"hi",source:B+(p?s.prefix+o:s.suffix+o-2),
                    writer:s.ram+(p?0:2),writerBytes:p?2:10};
            }),...(n?{}:{target,link:(v+4)|1})}));
        const proof=donors(r);
        assert.equal(proof.status,"proved-reset-wram-donors",JSON.stringify(proof));
        const sites=[proof.selector.fallthrough, B+live.labels.prefixSeen,B+live.labels.reverse,
            B+live.labels.suffixSeen].map(x=>x+24);
        const plan={image,heads,donorProof:proof,sites}, p=emit(r,plan);
        assert.equal(p.status,"candidate-java-registration",JSON.stringify(p));assert.equal(p.admission,false);
        assert.equal(p.file,"FragmentedThumbCodeRegistration.java");assert.equal(p.signatureCount,4);
        assert.equal(p.imageId,stage(r,image,heads).imageId);
        assert.equal(emit(r,{...plan,heads:[...heads].reverse(),sites:[...sites].reverse()}).source,p.source);
        const lo=sha(r.subarray(s.prefix,s.prefix+2)),hi=sha(r.subarray(s.suffix,s.suffix+10));
        assert(p.source.includes(lo));assert(p.source.includes(hi));
        // No transfer payload, duplicated latch opcode, or hand-coded
        // hidden reader appears in the source; only numeric geometry/keys.
        assert(!p.source.includes("0xf000"));assert(!p.source.includes("0x47704770"));
        assert(!p.source.includes("new byte"));
        const out=fs.mkdtempSync(path.join(tmp,"java-")), f=path.join(out,p.file), classes=path.join(out,"classes");
        fs.writeFileSync(f,p.source);
        const exact=process.env.GBA_FRAGMENTED_RUNTIME_CLASS;
        const sources=[f];
        if(exact){
            sources.push(exact);
            fs.writeFileSync(path.join(out,"Probe.java"),`package com.gba2apk.game;
final class Probe {
    public static void main(String[] arg) {
        FragmentedThumbCode c=FragmentedThumbCodeRegistration.create();
        if(c==null||c.check("${p.imageId}",${v},4))throw new AssertionError("no receipts initially");
        FragmentedThumbCode.Ticket first=c.begin(${sites[0]},3,${live.donor.prefix},${s.ram+s.mirror},0x8000,1,true);
        if(first==null)throw new AssertionError("first declared signature");
        c.abort(first);
    }
}`);
        }else{
            // Isolated renderer ABI test. Full Game is purposely not on
            // this harness classpath.
            const stub=path.join(out,"FragmentedThumbCode.java");
            fs.writeFileSync(stub,`package com.gba2apk.game;
final class FragmentedThumbCode {
    static final class Signature {
        final int pc,src,dst,n;final String digest;
        Signature(int pc,int src,int dst,int n,String digest){
            this.pc=pc;this.src=src;this.dst=dst;this.n=n;this.digest=digest;
        }
    }
    FragmentedThumbCode(String id,int physical,int size,int virtual,int[] heads,Signature... signatures){
        if(!id.equals("${p.imageId}")||physical!=${s.ram}||size!=12||virtual!=${v}||
           heads.length!=10||heads[0]!=virtual||heads[1]!=4||signatures.length!=4)
            throw new AssertionError("registration geometry");
        for(int i=0;i<4;i++){
            Signature sig=signatures[i];boolean first=i==0||i==3;
            if(sig.pc!=new int[]{${sites.join(",")}}[i]||
               sig.n!=(first?1:5)||
               sig.src!=(first?${live.donor.prefix}:${live.donor.suffix})||
               sig.dst!=(first?${s.ram+s.mirror}:${s.ram+2*s.mirror+2})||
               !sig.digest.equals(first?"${lo}":"${hi}"))throw new AssertionError("signature "+i);
        }
    }
}`);
            sources.push(stub);
            fs.writeFileSync(path.join(out,"Probe.java"),"package com.gba2apk.game; final class Probe { public static void main(String[] a){ FragmentedThumbCodeRegistration.create(); } }");
        }
        run(["-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,...sources,path.join(out,"Probe.java")]);
        run(["-cp",classes,"com.gba2apk.game.Probe"]);passes++;
        function deny(p0=plan,r0=r){
            const o=emit(r0,p0);assert.equal(o.status,"indeterminate",JSON.stringify(o));
            assert.equal(o.file,null);assert.equal(o.source,null);assert.equal(o.admission,false);declines++;
            return o.reason;
        }
        deny({...plan,sites:sites.slice(1)});
        deny({...plan,sites:[...sites.slice(0,3),sites[2]]});
        deny({...plan,image:{...image,virtualStart:v+2}});
        assert.equal(deny({...plan,donorProof:{...proof}}),"donor-digest");
        const changed=Buffer.from(r);changed[changed.length-1]^=1;
        assert.equal(deny(plan,changed),"rooted-donor-or-sites");
        // Reprove the same initializer prefix with a donor literal changed:
        // identical final latch is not enough to change the expected hash.
        const mutate=Buffer.from(r), row=proof.stores.find(x=>x.raw===live.donor.suffix);
        assert(row);mutate[row.sourceLiteral-B]^=1;
        assert.equal(deny({...plan,donorProof:donors(mutate)},mutate),"donor-digest");
        const withRom=Buffer.from(r), site=sites[0], sad=site-B-20;
        const sd=sad+8+(withRom.readUInt32LE(sad)&0xfff);
        withRom.writeUInt32LE(B+s.prefix,sd);
        assert.equal(deny({...plan,donorProof:donors(withRom)},withRom),"dma3-ram-signature");
        const wrong=Buffer.from(r);wrong.writeUInt32LE(0xe5801004,sites[0]-B);
        assert.equal(deny({...plan,donorProof:donors(wrong)},wrong),"dma3-ram-signature");
    }
    console.log("WRAM Java registration: "+passes+" "+(process.env.GBA_FRAGMENTED_RUNTIME_CLASS?"runtime-class":"ABI-stub")+
        " compilations, "+declines+" no-output declines, RAM-only and digest-only");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
