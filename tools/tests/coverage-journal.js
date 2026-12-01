"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawn,spawnSync}=require("node:child_process"),{once}=require("node:events"),{setTimeout:delay}=require("node:timers/promises");

async function main(){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-coverage-journal-"));
    let processUnderTest;
    const here=file=>path.join(d,file);
    const script=here("tools/coverage-suite.js");
    try{
        fs.mkdirSync(here("tools"));
        fs.copyFileSync(path.join(__dirname,"../coverage-suite.js"),script);
        const configure=(tests)=>fs.writeFileSync(here("tools/coverage-matrix.json"),JSON.stringify({
            version:1,scope:"fixture",axes:[{id:"a",gates:Object.keys(tests),open:["none"]}],gates:tests
        }));
        const read=file=>JSON.parse(fs.readFileSync(here(file),"utf8"));
        const run=(mode,out)=>spawnSync(process.execPath,[script,mode,here(out)],{encoding:"utf8",timeout:10000});
        fs.writeFileSync(here("pass.js"),'console.log("PASS test evidence");');
        fs.writeFileSync(here("fail.js"),'console.error("fixture fails");process.exitCode=5;');
        configure({works:{node:"pass.js",quick:true},broken:{node:"fail.js"}});
        assert.equal(run("--quick","quick.json").status,0);
        assert.equal(read("quick.json").gates.broken.status,"not-run");
        assert.equal(fs.existsSync(here("quick.json.progress.json")),false);
        assert.equal(run("--full","full.json").status,1);
        assert.match(read("full.json").gates.broken.failure,/fixture fails/);
        assert.equal(fs.existsSync(here("full.json.progress.json")),false);
        assert.notEqual(run("--full","quick.json").status,0);
        assert.equal(read("quick.json").mode,"--quick");
        fs.writeFileSync(here("slow.js"),"setTimeout(()=>{},3000);");
        configure({first:{node:"pass.js"},second:{node:"slow.js"},third:{node:"pass.js"}});
        const proc=processUnderTest=spawn(process.execPath,[script,"--full",here("interrupted.json")],{stdio:"ignore"});
        const stopped=once(proc,"exit");
        const deadline=Date.now()+2500;
        let checkpoint;
        for(let n=0;Date.now()<deadline;n++){
            if(fs.existsSync(here("interrupted.json.progress.json"))){
                checkpoint=read("interrupted.json.progress.json");
                if(checkpoint.current==="second")break;
            }
            await delay(15);
        }
        assert.equal(checkpoint?.current,"second");
        proc.kill("SIGKILL");
        await stopped;
        assert.equal(fs.existsSync(here("interrupted.json")),false);
        const saved=read("interrupted.json.progress.json");
        assert.equal(saved.complete,false);
        assert.equal(saved.current,"second");
        assert.equal(saved.gates.first.status,"pass");
        assert.deepEqual(saved.gates.first.evidence,["PASS test evidence"]);
        assert.equal(saved.gates.second.status,"running");
        assert.equal(saved.gates.third.status,"pending");
        assert.notEqual(run("--full","interrupted.json").status,0);
        assert.deepEqual(read("interrupted.json.progress.json"),saved);
        console.log("PASS coverage journal distinguishes completed, running and pending gates after interruption");
    }finally{
        if(processUnderTest&&processUnderTest.exitCode===null&&processUnderTest.signalCode===null)
            processUnderTest.kill("SIGKILL");
        fs.rmSync(d,{recursive:true,force:true});
    }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
