"use strict";
const assert=require("node:assert/strict"),{cLocaleCaseConversion}=require("../bounded-scalar-fields"),
    {createGuardedMemory}=require("../guarded-memory"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const ROM=0x08000000;
let methods="",checks="";
for(const [j,entry,table,upper] of [[0,0x200,0x400,true],[1,0x2a2,0x451,false]]){
    const r=Buffer.alloc(0x800);
    const ops=[0x2203,0x4b03,0x5c1b,0x4013,upper?0x2b02:0x2b01,0xd100,upper?0x3820:0x3020,0x4770];
    ops.forEach((x,i)=>r.writeUInt16LE(x,entry+2*i));
    const literal=((entry+6)&~3)+12;
    r.writeUInt32LE(ROM+table,literal);
    r.fill(32,table,table+32);
    r.fill(40,table+9,table+14);
    r.fill(16,table+33,table+127);
    r.fill(4,table+48,table+58);
    r.fill(1,table+65,table+91);
    r.fill(65,table+65,table+71);
    r.fill(2,table+97,table+123);
    r.fill(66,table+97,table+103);
    r[table+32]=136;r[table+127]=32;
    const sites=cLocaleCaseConversion(r);
    assert.deepEqual([...sites.keys()],[ROM+entry+4]);
    for(const [offset,byte] of [[table-1,1],[table,0],[table+65,1],[table+127,4],[table+255,1],
            [entry+6,0x13^1],[entry+10,1],[entry+12,0x21],[literal,255]]){
        const altered=Buffer.from(r);altered[offset]=byte;
        assert.equal(cLocaleCaseConversion(altered).size,0);
    }
    assert.equal(cLocaleCaseConversion(r.subarray(0,table+255)).size,0);
    const row=sites.get(ROM+entry+4);
    assert.ok(!row.assignment.includes("charAt")&&!row.assignment.includes("g."));
    const lowered=createGuardedMemory().lower("R[3]=-777;",[["c-locale-case",row]]).replace(/(0x[0-9a-f]+)u\b/g,"$1");
    methods+=`static int read${j}(int c,int mask,int base,boolean detached){
        int[] R=new int[16];R[0]=c; R[2]=mask; R[3]=base;
        Program.NO_CARTRIDGE=detached;${lowered}return R[3];
    }\n`;
    for(let c=-1;c<256;c++)checks+=`eq(${r[table+c]},read${j}(${c},3,${ROM+table},true));\n`;
    for(const [c,mask,base,detached] of [[-2,3,ROM+table,true],[256,3,ROM+table,true],
            [127,1,ROM+table,true],[127,3,ROM+table+1,true],[127,3,ROM+table,false]])
        checks+=`eq(-777,read${j}(${c},${mask},${base},${detached}));\n`;
}
const d=fs.mkdtempSync(path.join(os.tmpdir(),"c-locale-case."));
try{
    const p=path.join(d,"Probe.java");
    fs.writeFileSync(p,`class Probe {
        static class Program { static boolean NO_CARTRIDGE; }
        ${methods}
        static void eq(int expected,int got){if(expected!=got)throw new AssertionError(expected+" != "+got);}
        public static void main(String[] args){${checks}}
    }`);
    execFileSync(process.env.JAVA??"java",[p],{stdio:"inherit"});
} finally {fs.rmSync(d,{recursive:true,force:true});}
console.log("C locale: 514 original classification bytes in generated Java; mutant tables, bounds and guards rejected");
