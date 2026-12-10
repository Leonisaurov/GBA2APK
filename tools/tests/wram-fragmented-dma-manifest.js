"use strict";
const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {prepare,createState}=require("../wram-fragmented-dma-manifest");
const {inspect}=require("../arm-rooted-fragment-install");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
let checks=0;
function eq(x,y){assert.equal(x,y);checks++;}
for(const s of layouts){
    const {rom,labels}=fixture(s,"complete");
    const owner=(id,offset,bytes)=>({id,source:B+offset,bytes,provenance:"attested-immutable-rom-owner"});
    const owners=[owner("prefix",s.prefix,2),owner("suffix",s.suffix,10)];
    const addr=s.ram,target=(addr+8)|1,link=(addr+4)|1;
    const image=inspect(rom,{romSha256:createHash("sha256").update(rom).digest("hex"),destination:addr,
        bytes:12,thumbBl:[{address:addr,target}],owners});
    eq(image.status,"composed-image-at-attested-launch");
    const heads=[0,4,6,8,10].map(n=>{
        const width=n===0?4:2,origins=Array.from({length:width},(_,i)=>{
            const o=n+i,p=o<2;
            return {owner:p?"prefix":"suffix",source:B+(p?s.prefix+o:s.suffix+o-2),
                writer:addr+(p?0:2),writerBytes:p?2:10};
        });
        return {address:addr+n,isa:"Thumb",width,origins,...(!n?{target,link}:{})};
    });
    // Separate evidence: fixture builder determines the exact four DMA
    // blocks and each precedes an encoded successor on the closed graph.
    const entries=[s.start+16,labels.prefixSeen,labels.reverse,labels.suffixSeen].map(o=>B+o);
    const known=new Set(entries);
    const opts={image,heads,entries,attestPath:({entry,end,site})=>known.has(entry)&&end===entry+28&&site===end-4?
        {rooted:true,noInteriorEntry:true,dma3Idle:true}:null,
    attestOwner:({source,bytes})=>owners.find(o=>source===o.source&&bytes===o.bytes)};
    const token=prepare(rom,opts);
    assert.equal(token.status,"verified-dma3-manifest",JSON.stringify(token));eq(token.admission,false);
    eq(token.signatures.length,4);eq(createState({...token}),null);
    eq(prepare(rom,{...opts,entries:entries.slice(1)}).reason,"missing-receipt-sites");
    eq(prepare(rom,{...opts,attestPath:()=>null}).reason,"root-or-idle-unattested");
    eq(prepare(rom,{...opts,attestOwner:()=>null}).reason,"owner-unattested-or-overlapping");
    eq(prepare(rom,{...opts,entries:[...entries.slice(0,3),entries[2]]}).status,"indeterminate");
    eq(prepare(rom,{...opts,entries:[...entries.slice(0,3),entries[3]+2]}).status,"indeterminate");
    const A=token.signatures,values=[0xf000,0xf802,0x255d,0x4730,0x2449,0x4770];
    for(const [i,signature] of A.entries()){
        const lo=i===0||i===3,p=lo?values[0]:values.at(-1);
        eq(signature.site,entries[i]+24);eq(signature.channel,3);eq(signature.width,2);
        eq(signature.control,0x8000);eq(signature.count,lo?1:5);
        eq(signature.destination,addr+(lo?s.mirror:2*s.mirror+2));
        eq(signature.physicalDestination,addr+(lo?0:2));
        eq(signature.lastLatch,(p|(p<<16))>>>0);
    }
    const begin=(st,signature,mutation={})=>st.begin({...signature,idle:true,...mutation});
    const push=(st,t,signature,i,override={})=>st.beat(t,{channel:3,width:2,source:signature.source+i*2,
        destination:signature.destination+i*2,value:values[(signature.bytes===2?0:1)+i],...override});
    const finish=(st,t,a,override={})=>st.finish(t,{idle:true,channel:3,count:a.count,control:0,
        nextSource:a.nextSource,nextDestination:a.nextDestination,latchKnown:true,latch:a.lastLatch|0,...override});
    const install=(st,a)=>{
        const t=begin(st,a);assert(t);
        for(let i=0;i<a.count;i++)eq(push(st,t,a,i),true);
        eq(finish(st,t,a),true);
        eq(finish(st,t,a),false);
    };
    for(const [first,second] of [[A[0],A[1]],[A[2],A[3]]]){
        const st=createState(token),key=addr|1;
        for(const mutation of [{channel:2},{width:4},{control:0x8400},{count:first.count+1},
            {idle:false},{source:first.source+2},{destination:first.destination+s.mirror},{site:first.site+4}])
            eq(begin(st,first,mutation),null);
        eq(st.check(token,key),false);
        install(st,first);eq(st.check(token,key),false);
        install(st,second);eq(st.check(token,key),true);
        eq(st.check(token,addr+s.mirror|1),false);
        eq(st.check(token,addr+3),false);
        for(const [lane,receipt] of [[0,A[0]],[1,A[0]],[2,A[1]],[3,A[1]]]){
            eq(st.invalidate(addr+4*s.mirror+lane,1),true);eq(st.check(token,key),false);
            install(st,receipt);eq(st.check(token,key),true);
        }
        eq(st.invalidate(addr-1,1),true);eq(st.check(token,key),true);
        let t=begin(st,second);assert(t);eq(st.check(token,key),false);
        eq(finish(st,t,second),false); // no observed beats, even if expected latch is supplied
        eq(st.check(token,key),false);
        for(const override of [{latchKnown:false},{latch:0},{control:0x8000},{idle:false},
            {nextSource:second.nextSource+2},{nextDestination:second.nextDestination+s.mirror}]){
            t=begin(st,second);assert(t);
            for(let i=0;i<second.count;i++)eq(push(st,t,second,i),true);
            eq(finish(st,t,second,override),false);eq(st.check(token,key),false);
        }
        install(st,second);t=begin(st,second);assert(t);
        eq(push(st,t,second,0,{destination:second.destination+s.mirror}),false);
        eq(finish(st,t,second),false);
        install(st,second);eq(st.check(token,key),false); // bad beat revoked other fragment's old proof
        install(st,first);eq(st.check(token,key),true);
        t=begin(st,second);assert(t);eq(begin(st,first),null);
        eq(st.invalidate(addr+12,1),true);eq(finish(st,t,second),false);
        eq(st.check(token,key),false);
        eq(st.invalidate(),false);eq(st.check(token,target),false);
    }
}
console.log("DMA3 manifest: "+checks+" diagnostic checks, exact sites/driven beats/latch and invalidation; no WRAM dispatch enabled");
