"use strict";
const {translateARM,translateThumb}=require("../arm");
const assert=require("node:assert/strict");
const PC=0x08004002;
// Independent encoding inventory: ARM DDI 0029G §1.4 and DDI 0406C,
// "Legacy Thumb instruction set". This measures decoder admission, not
// whether all operand values, timings or CPU/bus side effects are correct.
const thumb=[
    ["01-shift",0xe000,0x0000,x=>x<0x1800],["02-add-sub",0xf800,0x1800],
    ["03-alu-immediate",0xe000,0x2000],["04-alu-register",0xfc00,0x4000],
    ["05-high-bx",0xfc00,0x4400,x=>x<0x4700||(x&0xff87)===0x4700],
    ["06-pc-relative-load",0xf800,0x4800],
    ["07-register-load-store",0xf200,0x5000],["08-signed-halfword",0xf200,0x5200],
    ["09-immediate-load-store",0xe000,0x6000],["10-immediate-halfword",0xf000,0x8000],
    ["11-stack-load-store",0xf000,0x9000],["12-relative-address",0xf000,0xa000],
    ["13-adjust-stack",0xff00,0xb000],["14-stack-register-list",0xf600,0xb400],
    ["15-multiple-transfer",0xf000,0xc000],["16-conditional-branch",0xf000,0xd000,x=>x<0xde00],
    ["17-swi",0xff00,0xdf00],["18-branch",0xf800,0xe000],
    ["19a-link-high",0xf800,0xf000],["19b-link-low",0xf800,0xf800]
];
const result={
    scope:"decode inventory; not proof of execution, timing or game compatibility",
    armSpecification:"https://documentation-service.arm.com/static/5e8e1323fd977155116a3129#page=41",
    thumb:{space:65536,classified:0,admittedByForm:{},missing:[],admittedOutsideInventory:{count:0,examples:[]}},
    arm:{representativeForms:{},outsideGbaScope:[]}
};
for(const [n] of thumb)result.thumb.admittedByForm[n]=0;
for(let word=0;word<65536;word++){
    const groups=thumb.filter(([,m,v,when])=>(word&m)===v&&(!when||when(word)));
    assert(groups.length<=1,`overlapping independent Thumb encodings: ${word.toString(16)}`);
    const name=groups[0]?.[0],got=translateThumb(word,PC,null);
    if(name){
        result.thumb.classified++;
        if(got===null)result.thumb.missing.push({word,name});
        else result.thumb.admittedByForm[name]++;
    }else if(got!==null){
        result.thumb.admittedOutsideInventory.count++;
        if(result.thumb.admittedOutsideInventory.examples.length<12)
            result.thumb.admittedOutsideInventory.examples.push(word.toString(16).padStart(4,"0"));
    }
}
for(let imm=0;imm<2048;imm++){
    const signed=imm<1024?imm:imm-2048;
    const high=(PC+4+signed*4096)>>>0,low=imm*2;
    assert.equal(translateThumb(0xf000|imm,PC,0x46c0),`R[14] = 0x${high.toString(16).padStart(8,"0")};`);
    assert(translateThumb(0xf800|imm,PC,null).includes(`R[14] + ${low}u`));
    assert(translateThumb(0xf000|imm,PC,0xf800|(2047-imm)).includes("goto gba_dispatch"));
}
for(const x of [0x4780,0xde00,0xe800,0xbe00])assert.equal(translateThumb(x,PC,null),null);
const arm={
    "branch-exchange":[0xe12fff11],
    "branch-and-link":[0xea000010,0xebfffffe],
    "data-processing":[0xe0802001,0xe05534a6,0xe1b02531,0xe3500005,0xe3e024ff,0xe1a0f00e],
    "status-register":[0xe10f2000,0xe14f1000,0xe129f002,0xe321f0d3,0xe169f001],
    "multiplication":[0xe0000291,0xe0203291,0xe0823190,0xe0a23190,0xe0c23190,0xe0e23190],
    "atomic-swap":[0xe1021093,0xe1421093],
    "load-store-word-byte":[0xe5912004,0xe5c12004,0xe4b12004,0xe7b12103,0xe72120a3,0xe5d12004],
    "halfword-signed-load":[0xe1d120b4,0xe1d120d4,0xe1d120f4,0xe2810010,0xe1c120b4],
    "multiple-transfer":[0xe880000e,0xe920000e,0xe8b0000e,0xe830000e,0xe9b0000e,0xe8fd8000],
    "software-interrupt":[0xef060000]
};
for(const [name,words] of Object.entries(arm)){
    let count=0;const missing=[];
    for(const base of words)for(let cond=0;cond<15;cond++){
        const word=((base&0x0fffffff)|(cond<<28))>>>0;
        if(translateARM(word,PC&~3)===null)missing.push(word.toString(16));
        else count++;
    }
    result.arm.representativeForms[name]={admitted:count,checked:words.length*15,missing};
}
for(const [form,word] of Object.entries({
    "coprocessor-operation":0xee000110,"coprocessor-transfer":0xed900100,
    "post-v4t-clz":0xe16f0f11,"post-v4t-blx-register":0xe12fff31,"post-v4t-bkpt":0xe1200070,
    "post-v4t-ldrd":0xe1c120d0,"post-v4t-strd":0xe1c120f0,
    "reserved-register-offset":0xe7910012
}))result.arm.outsideGbaScope.push({form,word:word.toString(16),admitted:translateARM(word,PC&~3)!==null});
if(process.argv.includes("--json"))process.stdout.write(JSON.stringify(result,null,2)+"\n");
else console.log(`Thumb: ${result.thumb.classified} form encodings, ${result.thumb.missing.length} holes, ${result.thumb.admittedOutsideInventory.count} decoder admissions outside this inventory. ARM: ${Object.values(result.arm.representativeForms).reduce((a,b)=>a+b.admitted,0)} accepted representative condition/opcode pairs.`);
assert.equal(result.thumb.missing.length,0);
assert.equal(result.thumb.admittedOutsideInventory.count,0);
assert(Object.values(result.arm.representativeForms).every(x=>x.missing.length===0),"ARM representative families missing");
for(const {form,word} of result.arm.outsideGbaScope)for(let cond=0;cond<15;cond++){
    const opcode=((parseInt(word,16)&0x0fffffff)|(cond<<28))>>>0;
    assert.equal(translateARM(opcode,PC&~3),null,`${form}, cond ${cond}`);
}
for(let rm=0;rm<16;rm++){
    for(let rd=0;rd<16;rd++)for(let cond=0;cond<15;cond++)
        assert.equal(translateARM(((cond<<28)|0x016f0f10|(rd<<12)|rm)>>>0,PC&~3),null);
    assert.notEqual(translateThumb(0x4700|rm<<3,PC,null),null);
    for(let reserved=1;reserved<8;reserved++)assert.equal(translateThumb(0x4700|rm<<3|reserved,PC,null),null);
}
if(!process.argv.includes("--json"))console.log("PASS ARMv4T boundary: later and reserved encodings do not alias valid GBA operations");
