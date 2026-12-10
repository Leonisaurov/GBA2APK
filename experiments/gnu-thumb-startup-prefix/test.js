"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {join}=require("node:path"),{tmpdir}=require("node:os");
const {execFileSync}=require("node:child_process");
const dir=fs.mkdtempSync(join(tmpdir(),"gnu-thumb-prefix-test-"));
const trace=join(__dirname,"trace-prefix.js");
const bx="{ g.CPSR = (g.CPSR & ~CPSR_T) | ((R[6] & 1) != 0 ? CPSR_T : 0x0); R[15] = R[6] & ~0x1; if(g.endBlock())return; }";
const stm="{ int _b=R[2]; int _i, _k=0; for (_i=0; _i<8; _i++) if ((1 & (1<<_i)) != 0) { g.ww((_b + 4*_k) & ~0x3, (_i==2 && _k!=0 ? _b+4 : R[_i])); _k++; } R[2] = _b + 4; }";
const dst=0x03001004,end=dst+4,src=0x08000300,lr=0x08000109;
const load=`if(R[14]==${lr}&&R[4]==${end}&&R[2]>=${dst}&&R[2]<${end}&&((R[2]-${dst})&3)==0&&R[3]==${end}-R[2]&&R[1]==${src}+(R[2]-${dst})){R[0]=NativeGnuCrtWords.word0((R[2]-${dst})>>>2);R[1]+=4;}else { { int _b=R[1]; int _i, _k=0; for (_i=0; _i<8; _i++) if ((1 & (1<<_i)) != 0) { R[_i]=g.rw((_b + 4*_k) & ~0x3); _k++; } R[1] = _b + 4; } }`;
function run(target, last, {op=bx, srcHex="08000300"}={}){
    const entries=[
        ["08000100",["R[6] = 0x08000105;",op]],
        ["08000105",["R[2] = 0x03001000;","g.alu(4,2,2,g.imm(4,0),false,false,false);","R[3] = 0x04;","R[4] = 0x03001008;",`R[1] = 0x${srcHex};`,"R[14] = 0x08000109; R[15] = 0x0800010c; if(g.endBlock())return;"]],
        ["0800010d",[load,stm,last,"R[15] = 0x0800010c; if(g.endBlock())return;"]]
    ];
    const body=entries.map(([,lines],i)=>`static void f${i}(Game g) { int[] R = g.R;\n${lines.join("\n")}\n}`).join("\n");
    const cases=entries.map(([key],i)=>`case 0x${key}: f${i}(g); return 1;`).join("\n");
    fs.writeFileSync(join(dir,"JavaBlock0.java"),body+"\n"+cases);
    return JSON.parse(execFileSync(process.execPath,[trace,dir,target],{encoding:"utf8"}));
}
try{
    fs.writeFileSync(join(dir,"Program.java"),"static final int ENTRY=0x08000100;");
    const ok=run("0x03001008","g.alu(2,3,3,g.imm(4,0),true,false,false);");
    assert.equal(ok.retired,3);
    assert.equal(ok.typedReads,1);
    assert.equal(ok.stop.kind,"first unproved cartridge read");
    assert.equal(ok.stop.destination,"0x3001008");
    assert.deepEqual(ok.registerMatches,{"literal":1,"CRT copy cursor":1});
    assert.deepEqual(ok.addressMatches,{});
    const accessed=run("0x03001004","g.alu(2,3,3,g.imm(4,0),true,false,false);");
    assert.deepEqual(accessed.addressMatches,{"word store: CRT copy cursor":1});
    const unknown=run("0x03001008","g.alu(4,0,2,g.imm(1,0),false,false,false);");
    assert.equal(unknown.stop.kind,"unknown register");
    assert.equal(unknown.stop.register,"0x0");
    const changed=run("0x03001008","",{op:bx.replace("R[15] = R[6]","R[15] = R[7]")});
    assert.equal(changed.stop.kind,"unmodeled generated statement");
    assert.equal(changed.retired,0);
    const otherSource=run("0x03001008","",{srcHex:"08000304"});
    assert.equal(otherSource.typedReads,0);
    assert.equal(otherSource.stores,0);
    assert.equal(otherSource.stop.kind,"first unproved cartridge read");
    console.log("GNU Thumb prefix: 5 synthetic cases passed");
}finally{
    fs.rmSync(dir,{recursive:true,force:true});
}
