"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),api=require("../mp2k-driver-lowering"),ROM=0x08000000;
const out=process.argv[2],image=Buffer.alloc(0x3000),source=0x300,dest=0x03004000,wave=0x1000,count=2137;
const instructions=[],thumb=(pos,ops)=>ops.forEach((x,i)=>{
    const offset=pos+2*i;image.writeUInt16LE(x,source+offset);instructions.push({offset,thumb:true});
});
const arm=(pos,ops)=>ops.forEach((x,i)=>{
    const offset=pos+4*i;image.writeUInt32LE(x,source+offset);instructions.push({offset,thumb:false});
});
thumb(12,[0x1c18,0x3010,0x69a1,0x1840,0x62a0,0x68d8,0x1a40,0x61a0,0x2500,0x7265,0x61e5,0x78da,0x20c0,0x4210]);
thumb(48,[0x4030,0x9004,0xd007,0x1c18,0x3010,0x6899,0x1840,0x9003,0x68d8,0x1a40,0x9004,0x9d02,0x69a2,0x6aa3,0xa000,0x4700]);
arm(80,[0xe58d8000,0xe0d300d1,0xe1d300d0,0xe1f310d1,0x11b300de,0xe1d410d0]);
const decode=112,mask=0x690,payload=0x2200;
arm(decode,[0xe92d40e5,0xe1a00323,0xe594103c,0xe1500001,0x0a000017,0xe584003c,0xe3a01021,
    0xe0020091,0xe5941024,0xe0822001,0xe2822010,0xe59f5050,0xe59f6050,0xe3a07040,
    0xe4d2e001,0xe4c5e001,0xe4d21001,0xea000004,0xe4d21001,0xe1a00221,0xe19600d0,
    0xe08ee000,0xe4c5e001,0xe201000f,0xe19600d0,0xe08ee000,0xe4c5e001,0xe2577002,
    0xcafffff4,0xe59f5008,0xe203003f,0xe19510d0,0xe8bd80e5]);
const format=260;
arm(format,[0xe596100c,0xe0811086,0xe2811020,0xe0413003,0xe5843028,0xe1d600b0,0xe3500000,0x0a000002,
    0xe0433006,0xe2433010,0xe5843028]);
arm(312,[0xe1d600b0,0xe3500000,0x0a000061,0xe3a004ff,0xe584003c,0xe5d40001,0xe3100010]);
image.writeUInt32LE(0x03002100,source+decode+132);image.writeUInt32LE(ROM+mask,source+decode+136);
image.set([0,1,4,9,16,25,36,49,192,207,220,231,240,247,252,255],mask);
for(let i=0;i<36;i++)image[payload+16+i]=(i*79+35)&255;
for(let i=0;i<count;i++)image[wave+16+i]=(i*i*7+i*29-119)&255;
// Two percussion/key-split instruments share the mapping but not the
// ownership of their children; a nested family is invalid as a leaf.
const splitAt=0x2700,gA=0x2800,gB=0x2900,roots=0x2600;
image.fill(0xff,splitAt,splitAt+128);
for(const [key,i] of [[0,0],[127,1],[51,2],[52,128]])image[splitAt+key]=i;
for(const [i,group] of [gA,gB].entries()){
    const at=roots+12*i, direct=group+12*i;
    image[at]=64;image.writeUInt32LE(ROM+group,at+4);image.writeUInt32LE(ROM+splitAt,at+8);
    image[direct]=1;image[direct+1]=60;image.writeUInt32LE(1,direct+4); // valid square tone
    image[group+24]=128;image.writeUInt32LE(ROM+group,group+28); // invalid nested family
}
const voiceProof=require("../mp2k-voices").prepare(image,new Map([[ROM+roots,new Set([0,1])]]));
for(const [group,expected] of [[gA,[0,-1,-1,-1]],[gB,[-1,1,-1,-1]]]){
    const slots=voiceProof.splits.get(ROM+splitAt).get(ROM+group);
    assert.deepEqual([slots[0],slots[127],slots[51],slots[52]],expected);
}
const s={format:0,flags:0x4000,frequency:0x235000,start:34,size:count,guard:image[wave+16+34]},
    banks=new Map([[0,{bytes:new Map([[ROM+0x2411,{role:1,value:0xbb}]]),
        voices:{rows:new Map(),samples:new Map([[ROM+wave,s],[ROM+payload,{format:1,flags:0,frequency:0x245000,start:0,size:66,used:36,span:66}]]),splits:voiceProof.splits,waves:new Set()}}]]),
    bank={source:ROM+source,dest,bytes:344,instructions},proof=api.mixer(image,[bank],banks);
assert.equal(proof.size,16);
assert.deepEqual(api.audit(banks,proof),{banks:1,pcm8:{waveRefs:1,sampleElements:count,verifiedTailRefs:1},
    dpcm:{waveRefs:1,decodedSampleElements:66,verifiedEncodedBytes:36,partialFinalBlockRefs:1,unverifiedCacheFillBytes:30},
    ramMixer:{fieldSites:9,pcm8ReadSites:4,verifiedLookaheadSites:1,dpcmReadSites:3}});
assert.deepEqual(api.audit(banks,api.mixer(image,[],banks)).ramMixer,
    {fieldSites:0,pcm8ReadSites:0,verifiedLookaheadSites:0,dpcmReadSites:0});
assert.deepEqual(proof.get(dest+decode+56),{dpcm:0});
assert.match(proof.get(dest+decode+96).code,/dpcmDelta/);
assert.match(proof.get(dest+format+20).code,/waveFormat/);
assert.match(proof.get(dest+312).code,/waveFormat/);
// The DPCM helper must not overwrite its own code or PC-relative literals.
// Non-overlapping placements that touch either boundary still prove.
for(const [scratch, expected] of [
    [dest+decode-64,16],[dest+decode-60,11],[dest+decode,11],
    [dest+decode+132,11],[dest+decode+136,11],[dest+decode+140,16],
]){
    const x=Buffer.from(image);
    x.writeUInt32LE(scratch,source+decode+132);
    const sites=api.mixer(x,[bank],banks);
    assert.equal(sites.size,expected,`scratch placement ${scratch.toString(16)}`);
    assert.equal(sites.has(dest+decode+56),expected===16);
    assert.equal(sites.has(dest+84),true,"independent PCM path retained");
}
const wrongTable=Buffer.from(image);wrongTable[mask+8]=193;
assert.equal(api.mixer(wrongTable,[bank],banks).size,11);
assert.deepEqual(proof.get(dest+84),{sample:0,lookahead:false});
assert.deepEqual(proof.get(dest+92),{sample:0,lookahead:true});
assert.equal(proof.has(dest+100),false);
assert.match(proof.get(dest+22).code,/waveHeader0.*12/);
assert.match(proof.get(dest+58).code,/waveHeader0.*8/);
for(const edit of [
    x=>x.writeUInt16LE(0x6898,source+22),x=>x.writeUInt16LE(0x4680,source+78),
    x=>x.writeUInt32LE(0xe5858000,source+80),x=>x.writeUInt32LE(0xe1d410d0,source+84)
]){const x=Buffer.from(image);edit(x);assert.equal(api.mixer(x,[bank],banks).size,0);}
assert.equal(api.mixer(image,[{...bank,instructions:instructions.filter(i=>i.offset!==80)}],banks).size,0);
assert.equal(api.mixer(image,[],banks).size,0);
fs.mkdirSync(out,{recursive:true});api.emit(out,banks,image,proof);
fs.writeFileSync(out+"/Program.java",`package com.gba2apk.game;
final class Program {
  static final boolean NO_CARTRIDGE=true;
  static final int ENTRY=0x08000200, ROM_LENGTH=0x3000, SAVE_KIND=0;
  static final String ROM_SHA256="";
  static int stringResourceByte(int address){return -1;}
  static int scopedStringWord(Game g,int address){return -1;}
  static int run(Game g,int key){throw new AssertionError("this probe does not execute a cartridge");}
}
`);
console.log("PASS relocated MP2K PCM mixer scope, wave descriptors and six rejecting mutations");
