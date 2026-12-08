"use strict";
const assert=require("node:assert/strict");
const {inspectResetCorridor}=require("../thumb-called-crt-root");
const B=0x08000000;
function fixture(reversed) {
    const rom=Buffer.alloc(0x700,0xff);
    const entry=B+(reversed?0x182:0x244),loop=B+(reversed?0x370:0x164),
        arm=B+(reversed?0x100:0xc0), armPool=B+(reversed?0xe0:0xf4),
        pools=B+(reversed?0x420:0x320), data=B+(reversed?0x5a0:0x530),
        write=(p,x)=>rom.writeUInt32LE(x>>>0,p-B), half=(p,x)=>rom.writeUInt16LE(x,p-B);
    const [source,destination,end,remaining,lane]=reversed?[5,1,2,4,7]:[1,2,3,4,0];
    const registers={source,destination,end,remaining,lane},loadReg=reversed?7:0;
    const dis=armPool-arm-8;
    write(B,0xea000000+((arm-B-8)>>2));
    write(arm,0xe51f0000|(dis>=0?0x800000:0)|loadReg<<12|Math.abs(dis));
    write(arm+4,0xe12fff10|loadReg);
    write(armPool,entry+1);
    const calls=[];
    for(let i=0;i<2;i++){
        const p=entry+14*i,dst=(reversed?0x03000200:0x02001000)+0x100*i,
            count=(i===Number(reversed))?12:0;
        half(p,0x46c0);
        for(const [j,[r,v]] of [[source,data],[destination,dst],[end,dst+count]].entries()){
            const site=p+2+2*j,pool=pools+16*i+4*j;
            half(site,0x4800|r<<8|((pool-((site+4)&~3))/4));
            write(pool,v);
        }
        const call=p+8, delta=loop-call-4;
        half(call,0xf000|((delta>>12)&2047));half(call+2,0xf800|((delta>>1)&2047));
        calls.push(call);
        half(call+4,0x2600+i);
    }
    const terminal=entry+28;half(terminal,0xe7fe);
    [0x1a00|destination<<6|end<<3|remaining,0x2003|lane<<8,
        0x1800|lane<<6|remaining<<3|remaining,0x4380|lane<<3|remaining,0xd003,
        0xc800|source<<8|1<<lane,0xc000|destination<<8|1<<lane,0x3804|remaining<<8,
        0xd1fb,0x4770].forEach((x,i)=>half(loop+2*i,x));
    const owners=[];
    const args={registers,owns:q=>(owners.push(q),q.start===data&&q.bytes===12)};
    return {rom,entry,loop,arm,armPool,terminal,calls,write,half,args,owners};
}
let refused=0;
for(const reversed of [false,true]){
    const f=fixture(reversed),p=inspectResetCorridor(f.rom,f.args);
    assert.equal(p?.admission,false);assert.equal(p.entry,f.entry);assert.equal(p.terminal,f.terminal);
    assert.deepEqual([...p.incoming.get(f.entry).from],[f.arm+4]);
    assert.deepEqual([...p.incoming.get(f.loop).from],f.calls);
    assert.deepEqual([...p.incoming.get(f.loop+10).from],[f.loop+8,f.loop+16]);
    assert.deepEqual([...p.incoming.get(f.loop+18).from],[f.loop+16,f.loop+8]);
    for(const call of f.calls){
        assert.deepEqual([...p.incoming.get(call+4).from],[f.loop+18]);
        assert.equal(p.incoming.has(call+2),false);
    }
    assert.deepEqual(p.shape.rows.map(r=>r.link),f.calls.map(c=>c+5));
    assert.equal(f.owners.length,1);
    assert.deepEqual([...p.renderWitness.owners.keys()],[f.loop+1,f.loop+11]);
    assert.deepEqual(p.renderWitness.owners.get(f.loop+1).prefix,
        [f.loop,f.loop+2,f.loop+4,f.loop+6,f.loop+8,f.loop+10]);
    assert.deepEqual(p.renderWitness.owners.get(f.loop+11).from,new Set([f.loop+8,f.loop+16]));
    for(const mutate of [
        x=>x.write(B,0xeb000000|((x.arm-B-8)>>2)),          // reset BL, not B
        x=>x.write(x.arm+4,0xe12fff1e),                    // wrong transition register
        x=>x.write(x.armPool,x.entry),                     // ARM target
        x=>x.write(x.armPool,x.calls[0]+3),                // reset ingress into BL suffix
        x=>x.write(x.armPool,x.loop+11),                   // reset ingress into copy body
        x=>x.half(x.calls[0]+4,0xe000),                    // unproved return continuation
        x=>x.half(x.calls[0]+4,0xd000),                    // second possible continuation path
        x=>x.half(x.calls[1]+2,0x46c0),                    // malformed BL suffix
        x=>x.half(x.terminal,0x4770),                      // opaque dynamic exit, not closure
        x=>x.half(x.terminal,0xe000|(((x.loop-x.terminal-4)>>1)&2047)), // extra ingress from terminal
        x=>x.half(x.loop+16,0xd1fa),                       // different backedge
        x=>x.half(x.loop+18,0x4778),                       // incorrect return register
        x=>x.args.owns=()=>false,
    ]){
        const x=fixture(reversed);mutate(x);assert.equal(inspectResetCorridor(x.rom,x.args),null);refused++;
    }
}
console.log("Closed reset-rooted Thumb call corridor: two original-byte relocations, "+refused+" refusals");

if(process.argv.includes("--emitted")){
    const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
        {execFileSync}=require("node:child_process");
    const root=process.env.GBA_CALLED_ROOT_TEST_ROOT||path.resolve(__dirname,"../..");
    const {inspect}=require(path.join(root,"tools/thumb-called-crt-render-sites"));
    const {translateThumb}=require(path.join(root,"tools/arm"));
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"called-crt-root-"));
    try{
        const tools=path.join(tmp,"tools"),driver=path.join(tools,"recompiler.js"),
            stock=path.join(root,"tools/recompiler.js");
        fs.mkdirSync(tools);
        for(const n of fs.readdirSync(path.dirname(stock)))if(n!=="recompiler.js")
            fs.symlinkSync(path.join(path.dirname(stock),n),path.join(tools,n));
        const source=fs.readFileSync(stock,"utf8");
        const needle='  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,';
        assert.equal(source.split(needle).length,2);
        fs.writeFileSync(driver,source.replace(needle,'  fs.writeFileSync(process.env.GBA_ROOT_CAPTURE,JSON.stringify(blocks));\n'+needle));
        const output=d=>fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n),"utf8")]);
        for(const reversed of [false,true]){
            const f=fixture(reversed),known=inspectResetCorridor(f.rom,f.args);
            const i=Number(reversed),cart=path.join(tmp,"cart-"+i+".gba"),
                capture=path.join(tmp,"capture-"+i+".json"),original=path.join(tmp,"orig-"+i),generated=path.join(tmp,"new-"+i);
            fs.writeFileSync(cart,f.rom);
            const run=(file,out)=>execFileSync(process.execPath,[file,cart,"256","--profile",
                path.join(root,"tools/profile-empty.json"),"--java-dir",out,"--no-cartridge"],
                {cwd:root,env:{...process.env,GBA_ROOT_CAPTURE:capture},stdio:"pipe"});
            run(stock,original);run(driver,generated);
            assert.deepEqual(output(original),output(generated));
            const blocks=JSON.parse(fs.readFileSync(capture,"utf8"));
            const proof=inspect(f.rom,blocks,known.shape,known.renderWitness,(op,pc)=>translateThumb(op,pc,null));
            assert.equal(proof?.admission,false);
            assert.deepEqual(proof.sites.map(s=>s.key).sort((a,b)=>a-b),[f.loop+1,f.loop+11]);
        }
        console.log("Rooted witness checks both actual stock Java emitter inventories with byte-identical Java");
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
