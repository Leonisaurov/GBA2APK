"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process"),
    {createHash}=require("node:crypto");
const {prepare,stage,stagePrepared}=require("../thumb-called-crt-stage");
const ROOT=process.env.GBA_CALLED_STAGE_TEST_ROOT??path.resolve(__dirname,"../.."),B=0x08000000;
const hash=x=>createHash("sha256").update(x).digest("hex");

function fixture(move){
    const rom=Buffer.alloc(0x740,0xff),reset=move?0x104:0xc0,armPool=move?0xec:0xd8,
        entry=move?0x178:0x242,loop=move?0x388:0x168, pool=move?0x440:0x320,
        data=move?0x530:0x600,dst=move?0x03000100:0x02002000,
        registers=move?{source:5,destination:3,end:2,remaining:0,lane:7}:
            {source:1,destination:2,end:3,remaining:4,lane:0};
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        {source:s,destination:d,end:e,remaining:c,lane:l}=registers;
    const dataBytes=Buffer.from("85be1ef921172689de4aff45","hex");
    dataBytes.copy(rom,data);rom[0xb2]=0x96;
    w(0,0xea000000|((reset-8)>>2));w(reset,(armPool>reset?0xe59f6000:0xe51f6000)|Math.abs(armPool-reset-8));
    w(reset+4,0xe12fff16);w(armPool,B+entry+1);
    for(let i=0;i<2;i++){
        const p=entry+14*i,dest=dst+0x100*i,copy=i===Number(move);
        h(p,0x46c0);
        [s,d,e].forEach((r,j)=>{
            const pos=p+2+2*j,lp=pool+16*i+4*j;
            h(pos,0x4800|(r<<8)|((lp-((pos+4)&~3))/4));
            w(lp,[B+data,dest,dest+(copy?12:0)][j]);
        });
        const at=p+8,delta=loop-at-4;
        h(at,0xf000|((delta>>12)&2047));h(at+2,0xf800|((delta>>1)&2047));h(at+4,0x2600+i);
    }
    h(entry+28,0xe7fe);
    [0x1a00|(d<<6)|(e<<3)|c,0x2003|(l<<8),0x1800|(l<<6)|(c<<3)|c,0x4380|(l<<3)|c,
        0xd003,0xc800|(s<<8)|(1<<l),0xc000|(d<<8)|(1<<l),0x3804|(c<<8),0xd1fb,0x4770]
        .forEach((x,i)=>h(loop+2*i,x));
    return {rom,registers,loop,data,entry,dst,ranges:[{start:B+data,bytes:dataBytes.length,
        id:"initial",kind:"initialized-data",hexBytes:dataBytes.toString("hex")}]};
}
function evidence(rom,registers,ranges){
    const dataLayout=JSON.stringify({romSha256:hash(rom),ranges});
    return {registers,dataLayout,expectedLayoutSha256:hash(dataLayout)};
}
function inventory(root,temp,f,i,fenced=true){
    const dir=path.join(temp,"capture-"+i),tool=path.join(dir,"tools");fs.mkdirSync(tool,{recursive:true});
    const stock=path.join(root,"tools/recompiler.js"),driver=path.join(tool,"recompiler.js");
    for(const n of fs.readdirSync(path.dirname(stock)))if(n!=="recompiler.js")
        fs.symlinkSync(path.join(path.dirname(stock),n),path.join(tool,n));
    const needle='  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,',
        source=fs.readFileSync(stock,"utf8"),capture=path.join(dir,"blocks.json"),rom=path.join(dir,"fixture.gba");
    assert.equal(source.split(needle).length,2);
    const pivot="function fencedPointerInstruction(a,thumb){";
    assert.equal(source.split(pivot).length,2);
    const setup='if(process.env.GBA_STAGE_FENCE==="yes"){const p=require(process.env.GBA_STAGE_MODULE).prepare(rom,JSON.parse(process.env.GBA_STAGE_EVIDENCE)); if(!p.fence)throw Error(p.reason); closedDataFence=p.fence; closedDataFenceReport={status:"certified",blocked:0};}\n';
    fs.writeFileSync(driver,source.replace(needle,'  fs.writeFileSync(process.env.GBA_STAGE_CAPTURE,JSON.stringify(blocks));\n'+needle)
        .replace(pivot,setup+pivot));
    fs.writeFileSync(rom,f.rom);
    execFileSync(process.execPath,[driver,rom,"256","--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--java-dir",path.join(dir,"java")],
        {cwd:root,env:{...process.env,GBA_STAGE_CAPTURE:capture,GBA_STAGE_FENCE:fenced?"yes":"no",
            GBA_STAGE_MODULE:require.resolve("../thumb-called-crt-stage"),
            GBA_STAGE_EVIDENCE:JSON.stringify(evidence(f.rom,f.registers,f.ranges))},stdio:"pipe"});
    return JSON.parse(fs.readFileSync(capture,"utf8"));
}
if(require.main===module){
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"called-crt-stage-"));
    let tested=0;
    try{
        for(const move of [false,true]){
            const f=fixture(move),blocks=inventory(ROOT,temp,f,Number(move)),original=structuredClone(blocks),
                cert=evidence(f.rom,f.registers,f.ranges),keys=[B+f.loop+1,B+f.loop+11];
            const receipt=prepare(f.rom,cert);
            assert.equal(receipt.status,"prepared-called-crt-copy");
            assert.equal(receipt.fence.intersects(B+f.data-2,4),true);
            assert.equal(receipt.fence.intersects(B+f.data-4,4),false);
            assert.strictEqual(stagePrepared(f.rom,blocks,{...receipt}).blocks,blocks);
            const result=stagePrepared(f.rom,blocks,receipt);
            assert.equal(result.status,"staged-called-crt-copy",JSON.stringify(result));
            assert.equal(result.sites,2);assert.equal(result.words,3);assert.equal(result.admission,false);
            assert.notEqual(result.blocks,blocks);assert.deepEqual(blocks,original);
            assert.deepEqual(result.blocks.map((b,i)=>b===blocks[i]?null:b.key).filter(Boolean).sort((a,b)=>a-b),keys);
            for(let i=0;i<blocks.length;i++){
                const old=blocks[i],next=result.blocks[i];
                if(old===next)continue;
                assert.deepEqual({...next,lines:old.lines},old);
                const edits=next.lines.filter((x,j)=>x!==old.lines[j]);
                assert.equal(edits.length,1);assert(edits[0].includes("g.readProvedCartWord"));
                assert(edits[0].includes("switch(R[14])"));
            }
            const deny=(reason,trial=blocks,options=cert,rom=f.rom)=>{
                const before=structuredClone(trial),bad=stage(rom,trial,options);
                assert.equal(bad.status,"unchanged",reason);assert.equal(bad.reason,reason);
                assert.equal(bad.blocks,trial);assert.equal(bad.admission,false);assert.deepEqual(trial,before);
                tested++;
            };
            deny("input",blocks,{registers:f.registers,claims:f.ranges});
            deny("layout-digest",blocks,{...cert,expectedLayoutSha256:"0".repeat(64)});
            const badJson="{";
            deny("layout-json",blocks,{...cert,dataLayout:badJson,expectedLayoutSha256:hash(badJson)});
            const altered=Buffer.from(f.rom);altered[f.data]^=1;
            deny("image-mismatch",blocks,cert,altered);
            deny("data-evidence-mismatch",blocks,evidence(altered,f.registers,f.ranges),altered);
            const opaque=Buffer.from(f.rom);opaque.writeUInt16LE(0x4770,f.entry+28);
            deny("closed-root",blocks,evidence(opaque,f.registers,f.ranges),opaque);
            const extra=Buffer.from(f.rom);extra[0x730]=0;
            deny("unclassified-payload",blocks,evidence(extra,f.registers,f.ranges),extra);
            const overlap={start:B+f.loop,bytes:4,id:"bad",kind:"initialized-data",
                hexBytes:f.rom.subarray(f.loop,f.loop+4).toString("hex")};
            deny("data-span-conflict",blocks,evidence(f.rom,f.registers,f.ranges.concat(overlap)));
            deny("closed-emitted-program",inventory(ROOT,temp,f,2+Number(move),false));
            deny("closed-emitted-program",blocks.filter(b=>b.key!==keys[0]));
            deny("closed-emitted-program",blocks.concat(blocks.find(b=>b.key===keys[1])));
            const alias=structuredClone(blocks);alias[0].aliasOf=alias[1].key;
            deny("closed-emitted-program",alias);
            const badMark=structuredClone(blocks);badMark[0].lines[0]="  /* malformed */";
            deny("closed-emitted-program",badMark);
            const changed=structuredClone(blocks),lines=changed.find(b=>b.key===keys[1]).lines;
            const at=lines.findIndex(x=>x.includes("/* 0x"+(B+f.loop+10).toString(16)+":"));
            assert(at>=0);lines[at+1]+=" /* modified */";
            deny("emitted-sites",changed);
        }
        console.log("Called Thumb CRT atomic stage: 2 relocated actual emitter inventories, "+tested+" unchanged denials");
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={fixture,evidence};
