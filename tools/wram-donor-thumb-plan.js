"use strict";

// Build-time candidate for the closed, rooted single-image experiment.
// No flattened ROM twin: each byte refers to the exact original STRH
// initializer and its actual literal lane in the supplied ROM.
const {snapshot}=require("./arm-rooted-wram-donor");
const {translateThumb}=require("./arm");
const {createHash}=require("node:crypto");
const B=0x08000000,MAX=256;
const int=Number.isSafeInteger, H=n=>"0x"+n.toString(16);
const sha=x=>createHash("sha256").update(x).digest("hex");
const digest=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
function physical(raw,n){
    if(!int(raw)||raw<0x02000000||raw>=0x04000000||raw%2||!int(n)||n<2||n>MAX||n%2)return null;
    const ext=raw<0x03000000,mask=ext?0x3ffff:0x7fff,base=ext?0x02000000:0x03000000;
    const at=raw&mask,limit=ext?0x40000:0x7ffc;
    return at+n<=limit?base+at:null;
}
function plan(rom,proof){
    const no=reason=>Object.freeze({status:"indeterminate",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>0x02000000||
       proof?.status!=="proved-rooted-wram-dma-paths"||proof.admission!==false)return no("input");
    const originalHash=sha(rom),donor=proof.donorProof, image=proof.image;
    if(donor?.status!=="proved-reset-wram-donors"||donor.admission!==false||
       donor.imageSha256!==originalHash||!Array.isArray(donor.stores))return no("donor");
    const {physicalBase,bytes,virtualStart,launchKey,launchSite,returnAddress,fragments}=image??{};
    const romFit=a=>int(a)&&a%4===0&&a>=B+0xc0&&a+4<=B+rom.length, word=a=>rom.readUInt32LE(a-B);
    if(!int(bytes)||bytes<4||physical(virtualStart,bytes)!==physicalBase||
       physical(physicalBase,bytes)!==physicalBase||launchKey!==(virtualStart|1)||
       !romFit(launchSite)||returnAddress!==launchSite+4||!romFit(returnAddress)||
       word(returnAddress)!==0xeafffffe||!Array.isArray(fragments)||fragments.length<2||
       fragments.length>bytes/2||!Array.isArray(proof.signatures)||proof.signatures.length>64)
        return no("image");

    // Each path must install precisely the agreed disjoint fragments. The
    // producer has independently proved rooting and absence of extra writes.
    const fragmentByDest=new Map(), publicFragments=[];
    let total=0;
    for(const f of fragments){
        if(!int(f?.count)||f.count<1||f.count*2!==f.bytes||
           f.physicalDestination!==physicalBase+total||physical(f.physicalDestination,f.bytes)!==f.physicalDestination||
           physical(f.physicalSource,f.bytes)!==f.physicalSource||!digest(f.beatSha256)||
           !Array.isArray(f.storeSites)||f.storeSites.length!==f.count||
           f.storeSites.some(a=>!romFit(a))||new Set(f.storeSites).size!==f.count||
           total+f.bytes>bytes)return no("fragment");
        fragmentByDest.set(f.physicalDestination,f);
        publicFragments.push(Object.freeze({physicalSource:f.physicalSource,physicalDestination:f.physicalDestination,
            bytes:f.bytes,count:f.count,beatSha256:f.beatSha256,storeSites:Object.freeze(f.storeSites.slice())}));
        total+=f.bytes;
    }
    if(total!==bytes)return no("fragment-coverage");
    const bySite=new Map(), privateWords=new Map();
    for(const r of proof.signatures){
        const {site,source,destination,count,beatSha256}=r??{};
        if(!romFit(site)||bySite.has(site)||!int(count)||count<1||
           (r.control!==undefined&&r.control!==0x8000))return no("signature");
        const dst=physical(destination,count*2),src=physical(source,count*2), f=fragmentByDest.get(dst);
        if(!f||src!==f.physicalSource||dst!==r.physicalDestination||src!==r.physicalSource||
           count!==f.count||beatSha256!==f.beatSha256)return no("signature-fragment");
        const rooted=snapshot(donor,source,count);
        if(rooted.status!=="proved-initial-donor"||rooted.physical!==src||rooted.beatSha256!==beatSha256||
           rooted.storeSites.some((a,i)=>a!==f.storeSites[i]))return no("signature-donor");
        if(!privateWords.has(dst)){
            const cohort=[],raw=Buffer.alloc(count*2);
            for(let i=0;i<count;i++){
                const at=src+i*2, store=rooted.storeSites[i];
                const initializer=donor.stores.find(x=>x.site===store&&x.physical===at);
                if(!initializer||!romFit(initializer.sourceLiteral))return no("missing-store-literal");
                const half=rom.readUInt16LE(initializer.sourceLiteral-B);
                if(half!==initializer.value)return no("store-literal-bytes");
                raw.writeUInt16LE(half,i*2);
                cohort.push({half,storeSite:store,sourceLiteral:initializer.sourceLiteral,donorPhysical:at,fragment:dst});
            }
            if(sha(raw)!==beatSha256)return no("literal-digest");
            privateWords.set(dst,cohort);
        }
        bySite.set(site,Object.freeze({site,source,destination,count,physicalSource:src,
            physicalDestination:dst,beatSha256}));
    }
    const pathSites=new Set();
    for(const path of [proof.paths?.fallthrough,proof.paths?.taken]){
        if(!Array.isArray(path)||path.length!==fragments.length||new Set(path).size!==path.length||
           path.some(site=>!bySite.has(site))||
           new Set(path.map(site=>bySite.get(site).physicalDestination)).size!==fragments.length)return no("path");
        for(const site of path)pathSites.add(site);
    }
    if(pathSites.size!==bySite.size)return no("unused-signature");
    const cells=publicFragments.flatMap(f=>privateWords.get(f.physicalDestination));
    const origin=(row,lane)=>Object.freeze({storeSite:row.storeSite,sourceLiteral:row.sourceLiteral,
        sourceAddress:row.sourceLiteral+lane,donorPhysical:row.donorPhysical+lane,fragment:row.fragment});

    const end=virtualStart+bytes,byHead=new Map(),laneOwners=new Map(),states=new Set();
    let pc=virtualStart,link=null,blCount=0;
    const inImage=a=>int(a)&&a%2===0&&a>=virtualStart&&a<end;
    for(let i=0;i<MAX;i++){
        const state=pc+":"+link;
        if(!inImage(pc)||states.has(state))return no("open-or-cyclic-thumb");
        states.add(state);
        const n=(pc-virtualStart)/2,row=cells[n],low=cells[n+1],hi=row.half;
        let width=2,target=null,continuationKey=null,bind=null,emit,dest,thumb=true;
        if((hi&0xf800)===0xf000){
            // Whether one fragment or two supplies this pair, each halfword
            // was reconstructed from its independently proven donor lanes.
            if(!low||(low.half&0xf800)!==0xf800)return no("bl-pair");
            const upper=hi&2047,targetPc=pc+4+(upper-(upper>=1024?2048:0))*4096+(low.half&2047)*2;
            if(!inImage(targetPc)||!inImage(pc+4)||targetPc===pc+2)return no("bl-window");
            width=4;dest=targetPc;target=dest|1;link=continuationKey=(pc+4)|1;
            emit=translateThumb(hi,pc,low.half);
            if(emit!==`R[14] = ${link}u; R[15] = 0x${dest.toString(16).padStart(8,"0")}; goto gba_dispatch;`)
                return no("bl-translation");
            blCount++;
        }else if((hi&0xf800)===0x2000){
            dest=pc+2;
            emit=translateThumb(hi,pc,null)+` R[15] = ${H(dest)}u;`;
        }else if(hi===0x4770&&link!==null){
            dest=link&~1;bind=Object.freeze({register:14,value:link});
            emit=translateThumb(hi,pc,null);
        }else if(hi===0x4730){
            dest=returnAddress;thumb=false;bind=Object.freeze({register:6,value:dest});
            emit=translateThumb(hi,pc,null);
        }else return no("unsupported-thumb");
        for(let j=0;j<width/2;j++){
            const past=laneOwners.get(pc+2*j);
            if(past!==undefined&&past!==pc)return no("interior-entry");
            laneOwners.set(pc+2*j,pc);
        }
        const key=pc|1,edge=Object.freeze({address:dest,thumb}),
            h=Object.freeze({address:pc,width,isa:"Thumb",key,dest:dest|Number(thumb),edge,bind,emit,
                origins:Object.freeze([origin(row,0),origin(row,1),...(width===4?[origin(low,0),origin(low,1)]:[])]),
                ...(width===4?{targetKey:target,continuationKey}:{})});
        if(byHead.has(pc)&&JSON.stringify(h)!==JSON.stringify(byHead.get(pc)))return no("ambiguous-thumb");
        byHead.set(pc,h);
        if(!thumb)break;
        pc=dest;
    }
    if(!blCount||laneOwners.size!==bytes/2||![...byHead.values()].some(h=>!h.edge.thumb)||
       [...byHead.values()].some(h=>h.width===4&&(!byHead.has(h.targetKey&~1)||!byHead.has(h.continuationKey&~1))))
        return no("incomplete-thumb");
    const heads=Object.freeze([...byHead.values()].sort((a,b)=>a.address-b.address));
    const outImage=Object.freeze({kind:"arm-strh-origin",physicalBase,bytes,virtualStart,virtualEnd:end,
        launchKey,launchSite,returnAddress,fragments:Object.freeze(publicFragments)});
    const signatures=Object.freeze([...bySite.values()].sort((a,b)=>a.site-b.site));
    const imageId=createHash("sha256").update("GBA2APK rooted STRH Thumb image v1\0")
        .update(originalHash).update(JSON.stringify([outImage,heads,signatures,proof.paths.fallthrough,proof.paths.taken])).digest("hex");
    return Object.freeze({status:"candidate-strh-donor-thumb-plan",reason:null,admission:false,
        imageId,image:outImage,heads,signatures});
}
module.exports={plan};
