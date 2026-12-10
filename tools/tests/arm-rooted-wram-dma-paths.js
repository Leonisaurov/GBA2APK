"use strict";

const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {inspect}=require("../arm-rooted-wram-dma-paths");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
const data=[0x00,0xf0,0x02,0xf8,0x5d,0x25,0x30,0x47,0x49,0x24,0x70,0x47];
const h=x=>createHash("sha256").update(Buffer.from(x)).digest("hex");
const write=(rom,a,v)=>rom.writeUInt32LE(v>>>0,a);
const slot=(rom,a)=>a+8+((rom.readUInt32LE(a)&0x800000)?1:-1)*(rom.readUInt32LE(a)&4095);
const branch=(from,to)=>0xea000000|(((to-from-8)>>2)&0xffffff);
function eraseUnused(f,s){
    f.rom.fill(0xff,s.prefix,s.prefix+2);
    f.rom.fill(0xff,s.suffix,s.suffix+10);
    return f;
}
let ok=0,denials=0;
for(const s of layouts){
    const original=fixture(s,"complete",true);
    const reject=(rom,reason)=>{
        const p=inspect(rom);assert.equal(p.status,"indeterminate",JSON.stringify(p));
        assert.equal(p.admission,false);if(reason)assert.equal(p.reason,reason);denials++;
    };
    reject(original.rom,"unclassified-byte");
    const lenient=inspect(original.rom,{strictRoles:false});
    assert.equal(lenient.status,"proved-rooted-wram-dma-paths");assert.equal(lenient.strictRoles,false);ok++;
    const {rom,donor,labels}=eraseUnused(fixture(s,"complete",true),s),first=labels.prefixSeen-32,
        second=labels.prefixSeen,third=labels.suffixSeen-32,fourth=labels.suffixSeen,
        sites=[first+24,second+24,third+24,fourth+24].map(x=>B+x);
    const expect=(rom,virtual,sourceMirror=false)=>{
        const p=inspect(rom);
        assert.equal(p.status,"proved-rooted-wram-dma-paths",JSON.stringify(p));ok++;
        assert.equal(p.admission,false);assert.equal(p.strictRoles,true);assert.equal(p.donorProof.imageSha256,h(rom));
        assert.equal(p.image.physicalBase,s.ram);
        assert.equal(p.image.bytes,12);
        assert.equal(p.image.virtualStart,virtual);
        assert.equal(p.image.launchKey,virtual|1);
        assert.equal(p.image.launchSite,B+labels.join+8);
        assert.equal(p.image.returnAddress,B+labels.returned);
        assert.deepEqual(p.paths,{fallthrough:sites.slice(0,2),taken:sites.slice(2)});
        assert.deepEqual(p.signatures.map(x=>x.site),sites);
        const prefix={physicalSource:donor.prefix,physicalDestination:s.ram,bytes:2,count:1,lastLatch:0xf000f000,
            beatSha256:h(data.slice(0,2)),storeSites:[B+s.start+8]};
        const suffix={physicalSource:donor.suffix,physicalDestination:s.ram+2,bytes:10,count:5,lastLatch:0x47704770,
            beatSha256:h(data.slice(2)),storeSites:[0,1,2,3,4].map(x=>B+s.start+20+8*x)};
        assert.deepEqual(p.image.fragments,[prefix,suffix]);
        for(const [i,x] of p.signatures.entries()){
            const lo=i===0||i===3,row=lo?prefix:suffix;
            assert.deepEqual(x,{...row,site:sites[i],entry:sites[i]-24,channel:3,width:2,control:0x8000,
                source:row.physicalSource+(sourceMirror&&i===2?0x80000:0),destination:row.physicalDestination+s.mirror*(lo?1:2)});
            assert(p.roles.code.some(span=>span.start===x.entry&&span.bytes===28));
        }
        assert(p.roles.literals.includes(B+slot(rom,labels.join+4)));
        assert(Object.isFrozen(p.signatures)&&p.signatures.every(Object.isFrozen));
        return p;
    };
    expect(rom,s.ram);
    const mirror=Buffer.from(rom),virtual=s.ram+3*s.mirror;
    write(mirror,slot(rom,labels.join+4),virtual|1);
    write(mirror,slot(rom,third+4),donor.suffix+0x80000);
    expect(mirror,virtual,true);
    const edited=(at,v)=>{const q=Buffer.from(rom);write(q,at,v);return q;};
    reject(eraseUnused(fixture(s,"missing",true),s).rom,"fragment-count");
    reject(eraseUnused(fixture(s,"overwrite",true),s).rom,"unsupported-arm-effect");
    reject(edited(first+24,0xe5801004),"dma-order");
    reject(edited(slot(rom,first+20),0x80800001),"dma-mode-count");
    reject(edited(slot(rom,first+20),0x80000000),"dma-mode-count");
    reject(edited(slot(rom,first+4),0x08000740),"dma-donor-snapshot-window");
    reject(edited(slot(rom,first+4),donor.prefix+2),"dma-donor-snapshot-hole");
    reject(edited(slot(rom,first+12),s.ram|1),"dma-destination");
    reject(edited(slot(rom,first+12),s.ram+4),"path-fragment-disagreement");
    reject(edited(slot(rom,labels.join+4),s.ram+2|1),"image-window");
    reject(edited(labels.join+8,0xe12fff16),"arm-launch");
    reject(edited(labels.returned,0xe3a01000),"arm-launch");
    reject(edited(labels.prefixSeen-4,branch(labels.prefixSeen-4,third+4)));
    reject(edited(labels.prefixSeen-4,branch(labels.prefixSeen-4,first)),"arm-edge");
    reject(edited(slot(rom,first+4),0x0203fffe),"dma-donor-snapshot-hole");
    const overlap=Buffer.from(rom);
    for(const [i,at] of [first,second,third,fourth].entries())
        write(overlap,slot(rom,at+12),donor.prefix+(i===0||i===3?0:2));
    write(overlap,slot(rom,labels.join+4),donor.prefix|1);
    reject(overlap,"image-donor-overlap");
    const bad=Buffer.from(rom);bad[0x86f]=0x43;reject(bad,"unclassified-byte");
}
console.log("Rooted ARM donor-to-DMA3: "+ok+" graph proofs and "+denials+" refusals; no execution");
