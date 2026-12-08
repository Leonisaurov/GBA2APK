"use strict";

const assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {inspect,snapshot}=require("../arm-rooted-wram-donor");
const {fixture,layouts}=require("./fragmented-wram-live");
const B=0x08000000;
const little=values=>Buffer.from(values.flatMap(v=>[v&255,v>>>8]));
const hash=b=>createHash("sha256").update(b).digest("hex");
const payload=[0xf000,0xf802,0x255d,0x4730,0x2449,0x4770];
const write=(rom,a,v)=>rom.writeUInt32LE(v>>>0,a);
const slot=(rom,a)=>a+8+((rom.readUInt32LE(a)&0x800000)?1:-1)*(rom.readUInt32LE(a)&4095);
let positives=0,negatives=0;
for(const s of layouts){
    const f=fixture(s,"complete",true),{rom,donor}=f,start=s.start,selector=start+56;
    const p=inspect(rom);
    assert.equal(p.status,"proved-reset-wram-donors",JSON.stringify(p));positives++;
    assert.equal(p.admission,false);
    assert.equal(p.imageSha256,hash(rom));
    assert.deepEqual(p.selector,{at:B+selector,conditional:B+selector+12,
        taken:B+f.labels.reverse,fallthrough:B+selector+16});
    assert.deepEqual(p.roles.code,[{start:B,bytes:4},{start:B+start,bytes:72}]);
    assert.equal(p.roles.literals.length,9);
    assert.deepEqual(p.stores.map(x=>[x.site,x.raw,x.physical,x.value]),payload.map((v,i)=>[
        B+start+(i?12+i*8:8),i?donor.suffix+2*(i-1):donor.prefix,
        i?donor.suffix+2*(i-1):donor.prefix,v]));
    const check=(proof,raw,base,values,sites)=>{
        const out=snapshot(proof,raw,values.length),last=values.at(-1);
        assert.deepEqual(out,{status:"proved-initial-donor",admission:false,source:raw,physical:base,
            count:values.length,lastLatch:(last|(last<<16))>>>0,beatSha256:hash(little(values)),storeSites:sites});
        positives++;
    };
    check(p,donor.prefix,donor.prefix,[0xf000],[B+start+8]);
    check(p,donor.suffix+0x80000,donor.suffix,payload.slice(1),p.stores.slice(1).map(x=>x.site));
    assert.equal(snapshot({...p},donor.prefix,1).reason,"snapshot-input");negatives++;
    assert.equal(snapshot(p,donor.prefix,2).reason,"snapshot-hole");negatives++;
    assert.equal(snapshot(p,donor.prefix+1,1).reason,"snapshot-window");negatives++;
    assert.equal(snapshot(p,0x0203fffe,2).reason,"snapshot-window");negatives++;
    assert.equal(snapshot(p,donor.suffix,129).reason,"snapshot-input");negatives++;
    const edited=(a,value)=>{const q=Buffer.from(rom);write(q,a,value);return q;};
    const deny=(q,reason)=>{const out=inspect(q);assert.equal(out.status,"indeterminate",JSON.stringify(out));
        assert.equal(out.admission,false);if(reason)assert.equal(out.reason,reason);negatives++;};
    deny(edited(0,0xeb000000|((start-8)>>2)),"reset");
    deny(edited(0,0xea000000|((start+4-8)>>2)));
    deny(edited(start,rom.readUInt32LE(start)^0xf0000000),"base-producer");
    deny(edited(start+8,0xe1c000b0),"store-registers");
    deny(edited(start+8,0xe5801000),"store-empty");
    deny(edited(start+8,0x11c010b0),"store-empty");
    deny(edited(slot(rom,start),0x040000d4),"base-wram");
    deny(edited(slot(rom,start),0x0203ffff),"base-wram");
    deny(edited(slot(rom,start),0x03007ffc),"base-wram");
    deny(edited(slot(rom,start+12),donor.prefix+0x40000),"store-overlap-or-limit");
    deny(edited(start+4,0xe51f100c),"literal-code-overlap"); // literal aliases first instruction
    deny(edited(selector+8,0xe3110002),"selector-shape");
    deny(edited(selector+12,0x0a000000|(((start-selector-20)>>2)&0xffffff)),"selector-edge");
    deny(edited(start+12,0xe1a00000),"base-producer");
    deny(fixture(s,"complete").rom,"selector-shape"); // no original donor stores
    // IWRAM mirrored write is a distinct instruction encoding scenario,
    // with uppercase donor word bits ignored by the original ARM STRH.
    const mirror=Buffer.from(rom),iwram=0x03005a00;
    write(mirror,slot(rom,start),iwram+3*0x8000);
    write(mirror,slot(rom,start+4),0xabcd9e71);
    const mirrored=inspect(mirror);
    assert.equal(mirrored.status,"proved-reset-wram-donors",JSON.stringify(mirrored));
    assert.equal(mirrored.stores[0].raw,iwram+3*0x8000);
    assert.notEqual(mirrored.imageSha256,p.imageSha256);
    check(mirrored,iwram+7*0x8000,iwram,[0x9e71],[B+start+8]);
}
console.log("Reset-rooted ARM donors: "+positives+" proofs/snapshots, "+negatives+" refusals; no WRAM execution");
