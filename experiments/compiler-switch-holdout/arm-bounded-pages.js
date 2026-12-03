"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),
    cp=require("node:child_process"),os=require("node:os");
const here=__dirname,root=path.resolve(here,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-switch-pages."));
try{
    cp.execFileSync(process.execPath,[path.join(here,"arm-bounded-proof.js"),tmp]);
    const seed=fs.readFileSync(path.join(tmp,"arm-switch-0.gba"));
    const {findBoundedSwitches:scan}=require(path.join(root,"tools/local-arm-dispatch.js"));
    const prefix=fs.readFileSync(path.join(root,"factory/node-shim.js"),"utf8").split("  const fs={")[0];
    function actualShim(bytes,{malformed=false,oldCap=false,fail=false}={}){
        const calls=[];
        const bridge={
            size:()=>bytes.length,word:i=>bytes.readUInt32LE(i),octet:i=>bytes.readUInt8(i),
            matchMaskedWords:(mask,value,start,end)=>{
                if(fail)throw Error("test bridge unavailable");
                assert.ok(start%4===0&&end>=start&&end<=bytes.length-3&&end-start<=131072);
                calls.push([mask,start,end]);
                const out=[];
                for(let a=start;a<end;a+=4)if(((bytes.readUInt32LE(a)&mask)>>>0)===value)out.push(a);
                if(malformed)return JSON.stringify([start+1]);
                return JSON.stringify(out);
            }
        };
        const rom=vm.runInNewContext(prefix+"\nreturn rom; })(bridge,512);",{bridge});
        if(oldCap){
            const actual=rom.matchMaskedWords;
            rom.matchMaskedWords=(m,v,s,e)=>actual(m,v,s,e,524288);
        }
        return {rom,calls};
    }
    const shape=r=>({sites:r.map(x=>[x.site,!!x.alternate]),unavailable:r.unavailable??null});
    const missing={sites:[],unavailable:"arm-switch-match-cap"};
    const one=[[0x08000110,false]],alt=[[0x08000110,true]];
    const empty=Buffer.alloc(0x500);
    for(const b of [Buffer.alloc(12),empty]){
        assert.deepEqual(shape(scan(b)),{sites:[],unavailable:null});
        assert.deepEqual(shape(scan(actualShim(b).rom)),{sites:[],unavailable:null});
    }
    assert.deepEqual(shape(scan(actualShim(seed).rom)),{sites:one,unavailable:null});
    const tiny=actualShim(seed,{malformed:true});
    assert.deepEqual(shape(scan(tiny.rom)),{sites:[],unavailable:"invalid-paged-offset"});
    assert.deepEqual(shape(scan(actualShim(seed,{fail:true}).rom)),{sites:[],unavailable:"arm-switch-paging-unavailable"});

    // Precisely 524,288 direct-branch mask hits, including the last word.
    // The trusted shim is called with no cap parameter so this does not use
    // its legacy ambiguous return [] protocol.
    let count=0;
    for(let i=0xc0;i+4<=seed.length;i+=4)
        if(((seed.readUInt32LE(i)&0x0e000000)>>>0)===0x0a000000)count++;
    const max=524288,span=max-count;
    const fill=Buffer.alloc(seed.length+4*span+4);seed.copy(fill);
    for(let i=0;i<span;i++)fill.writeUInt32LE(0xeb000000,seed.length+4*i);
    const altAt=fill.length-8;
    fill.writeUInt32LE((0xea000000|(((0x110-altAt-8)>>2)&0xffffff))>>>0,altAt);
    const atLimit=actualShim(fill);
    assert.deepEqual(shape(scan(fill)),{sites:alt,unavailable:null});
    assert.deepEqual(shape(scan(atLimit.rom)),{sites:alt,unavailable:null});
    assert.ok(atLimit.calls.some(([m,s])=>m===0x0e000000&&s===0xc0+131072));
    fill.writeUInt32LE(0xeb000000,fill.length-4);
    assert.deepEqual(shape(scan(actualShim(fill,{oldCap:true}).rom)),{sites:[],unavailable:"arm-switch-paging-unavailable"});
    const excess=actualShim(fill);
    assert.deepEqual(shape(scan(fill)),missing);
    assert.deepEqual(shape(scan(excess.rom)),missing);
    assert.ok(excess.calls.some(([m,s,e])=>m===0x0e000000&&e===fill.length-3));
    console.log("PASS native and actual staged shim: empty, page transitions, exact cap, alternate final word, cap+1, malformed and unavailable pages");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
