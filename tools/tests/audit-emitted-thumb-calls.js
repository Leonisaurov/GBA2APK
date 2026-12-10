"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {summarize}=require("../audit-emitted-thumb-calls");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-emitted-bl-")),root=path.resolve(__dirname,".."),B=0x08000000;
try{
    for(const backward of [false,true]){
        const rom=Buffer.alloc(0xd00),caller=backward?0x696:0x140,callee=backward?0x47c:0x360;
        const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v>>>0,p);
        w(0,0xea00002e);rom[0xb2]=0x96;
        w(0xc0,0xe59f3000);w(0xc4,0xe12fff13);w(0xc8,B+caller+1);
        const gap=callee-caller-4;
        h(caller,0xf000|((gap>>12)&0x7ff));h(caller+2,0xf800|((gap>>1)&0x7ff));
        h(caller+4,0xe7fe);h(callee,0x2001);h(callee+2,0x4770);
        const cart=path.join(temp,backward?"back.gba":"forward.gba");fs.writeFileSync(cart,rom);
        for(const cap of [2,24]){
            const javaDir=path.join(temp,"java-"+Number(backward)+"-"+cap),report=javaDir+".json";
            execFileSync(process.execPath,[path.join(root,"recompiler.js"),cart,String(cap),"--java-dir",javaDir,
                "--no-cartridge","--profile",path.join(root,"profile-empty.json"),"--audit",report],{stdio:"pipe"});
            const audit=JSON.parse(fs.readFileSync(report,"utf8"));
            const get=a=>summarize(rom,javaDir,a),r=get(audit);
            assert.equal(r.originalPairs,1);
            if(cap===24){
                assert.equal(r.counts.retained,1);assert.deepEqual(r.missingExamples,[]);
            }else{
                assert.equal(r.counts["budget-truncated"],1);
                assert.deepEqual(r.missingExamples,[{from:"0x"+(B+caller+1).toString(16).padStart(8,"0"),site:"0x"+(B+caller).toString(16).padStart(8,"0"),
                    target:"0x"+(B+callee+1).toString(16).padStart(8,"0"),status:"budget-truncated"}]);
                // Preserve uncertainty with only a global cap flag or a
                // different (e.g. ARM) mode-tagged edge sample.
                assert.equal(get({...audit,coverage:{directBudgetFrontier:{examples:[
                    {from:B+caller+1,site:B+caller,target:B+callee}]}}}).counts["unsampled-or-unclassified"],1);
                assert.equal(get({...audit,coverage:{}}).counts["unsampled-or-unclassified"],1);
                const contradiction=JSON.parse(JSON.stringify(audit));
                contradiction.coverage.missingRoutes.examples.push(
                    {from:B+caller+1,site:B+caller,target:B+callee+1,reason:"decoder-rejected"});
                assert.equal(get(contradiction).counts["audit-sample-conflict"],1);
            }
            if(cap===2){
                const shard=path.join(javaDir,"JavaBlock0.java"), original=fs.readFileSync(shard,"utf8");
                const line=/^([ \t]*R\[14\] = 0x[\da-f]+; R\[15\] = )(0x[\da-f]+)(; if\(g\.endBlock\(\)\)return;)$/m;
                const altered=original.replace(line,(_,before,address,after)=>
                    before+"0x"+(Number(address)+2).toString(16)+after);
                assert.notEqual(altered,original);
                fs.writeFileSync(shard,altered);
                const bad=get(audit);
                assert.equal(bad.originalPairs,0);
                assert.equal(bad.unmatchedEffects,1);
                fs.writeFileSync(shard,original);
            }
            const other=Buffer.from(rom);other[1]^=1;
            assert.throws(()=>summarize(other,javaDir,audit),/ROM differs/);
            assert.throws(()=>get({...audit,translatedBlocks:audit.translatedBlocks+1}),/incompatible static audit/);
        }
    }
    console.log("PASS emitted forward/backward Thumb BL pairs: real cap loss, exact tagged receipts, and roomy retention");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
