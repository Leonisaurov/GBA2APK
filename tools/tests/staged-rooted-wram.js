"use strict";

// Exercise the real CLI; only rollback/drift controls inject faults in a private copy.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),{createHash}=require("node:crypto"),{spawnSync}=require("node:child_process");
const {fixture,layouts}=require("./fragmented-wram-live");
const root=process.env.GBA_ROOTED_WRAM_TEST_ROOT||path.resolve(__dirname,"../..");
const helper=process.env.GBA_ROOTED_WRAM_TEST_HELPER||path.join(root,"tools/staged-rooted-wram.js");
const {flag,rawFlag,rawBaseFlag}=require(helper);
const sha=x=>createHash("sha256").update(x).digest("hex");
const sigfile="FragmentedThumbCodeRegistration.java";
function driver(tmp){
    const tools=path.join(tmp,"tools");fs.mkdirSync(tools);
    const source=path.join(root,"tools/recompiler.js"),out=path.join(tools,"recompiler.js");
    for(const name of fs.readdirSync(path.dirname(source)))
        if(name!=="recompiler.js"&&name!=="staged-rooted-wram.js")
            fs.symlinkSync(path.join(path.dirname(source),name),path.join(tools,name));
    fs.symlinkSync(helper,path.join(tools,"staged-rooted-wram.js"));
    let src=fs.readFileSync(source,"utf8");
    const after='  if(quietModule){';
    assert.equal(src.split(after).length,2);
    src=src.replace(after,`
  if(wramAdmitted){
    if(process.env.GBA_ROOTED_TEST_MUTATE==="descriptor")
      fs.appendFileSync(path.join(javaDir,${JSON.stringify(sigfile)}),"// altered descriptor\\n");
    if(process.env.GBA_ROOTED_TEST_MUTATE==="body"){
      const p=path.join(javaDir,"JavaBlock0.java");
      const t=fs.readFileSync(p,"utf8");
      fs.writeFileSync(p,t.replace("g.requireFragmentedThumbCode(","R[7] = 0x77; g.requireFragmentedThumbCode("));
    }
    if(process.env.GBA_ROOTED_TEST_MUTATE==="stock"){
      const p=path.join(javaDir,"Program.java");
      fs.writeFileSync(p,fs.readFileSync(p,"utf8").replace("static int run(","static  int run("));
    }
  }else if(process.env.GBA_ROOTED_TEST_DRIFT&&path.basename(javaDir)==="base"){
    fs.writeFileSync(process.env.GBA_ROOTED_TEST_DRIFT,Buffer.of(0));
    fs.writeFileSync(process.env.GBA_ROOTED_TEST_DRIFT_PROFILE,'{"seeds":[1],"relocations":[]}');
  }
`+after);
    fs.writeFileSync(out,src);
    return out;
}
function snapshot(d){return Object.fromEntries(fs.readdirSync(d).sort().map(n=>
    [n,fs.readFileSync(path.join(d,n)).toString("hex")]));}
function ramProgram(s,mirrored){
    const f=fixture(s,"complete",true),r=f.rom;
    r.fill(0xff,s.prefix,s.prefix+2);r.fill(0xff,s.suffix,s.suffix+10);
    if(mirrored){
        const at=f.labels.join+4,op=r.readUInt32LE(at),slot=at+8+(op&0xfff);
        assert.equal(r.readUInt32LE(slot),s.ram|1);
        r.writeUInt32LE((s.ram+3*s.mirror)|1,slot);
    }
    return r;
}
let accepted=0,refused=0;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"rooted-wram-optin-test-"));
try{
    const faultScript=driver(tmp), script=path.join(root,"tools/recompiler.js");
    for(const [i,s] of layouts.entries()){
        const dir=path.join(tmp,"layout"+i);fs.mkdirSync(dir);
        const rom=path.join(dir,"image.gba"),profile=path.join(dir,"profile.json"),original=ramProgram(s,!!i);
        fs.writeFileSync(rom,original);fs.writeFileSync(profile,' { "seeds": [], "relocations": [] }\n');
        function run(out,more=[],env={},cap=256){
            return spawnSync(process.execPath,[Object.keys(env).length?faultScript:script,rom,String(cap),"--profile",profile,
                "--java-dir",out,"--no-cartridge",...more],{cwd:root,encoding:"utf8",timeout:120000,
                maxBuffer:4*1024*1024,env:{...process.env,...env}});
        }
        const yes=(r,re)=>{if(r.error)throw r.error;assert.equal(r.status,0,r.stdout+r.stderr);
            if(re)assert.match(r.stderr,re);};
        const baseline=path.join(dir,"baseline");yes(run(baseline));
        const stock=snapshot(baseline),program=fs.readFileSync(path.join(baseline,"Program.java"),"utf8"),
            old=Number(/public static final int BLOCKS=(\d+)/.exec(program)[1]);
        assert(!Object.hasOwn(stock,sigfile));
        const pass=path.join(dir,"pass");
        yes(run(pass,[flag],{GBA_ROOTED_TEST_DRIFT:rom,GBA_ROOTED_TEST_DRIFT_PROFILE:profile}),/\[rooted-wram\] additive/);
        accepted++;
        for(const p of [rom,profile])assert(!fs.readFileSync(p).equals(p===rom?original:Buffer.from(' { "seeds": [], "relocations": [] }\n')));
        fs.writeFileSync(rom,original);fs.writeFileSync(profile,'{"seeds":[],"relocations":[]}');
        const desc=fs.readFileSync(path.join(pass,sigfile),"utf8"),v=s.ram+(i?3*s.mirror:0);
        assert.match(desc,new RegExp(v.toString(16)));
        assert.match(fs.readFileSync(path.join(pass,"Program.java"),"utf8"),new RegExp(sha(original)));
        assert.equal((desc.match(/new FragmentedThumbCode\.Signature/g)||[]).length,4);
        assert.match(fs.readFileSync(path.join(pass,"Program.java"),"utf8"),new RegExp("BLOCKS="+(old+5)+";"));
        const budget=path.join(dir,"budget"),budgetBase=path.join(dir,"budgetBase");
        yes(run(budgetBase,[],{},old+4));yes(run(budget,[flag],{},old+4),/\[rooted-wram\] block-budget/);
        assert.deepEqual(snapshot(budget),snapshot(budgetBase));refused++;
        for(const [n,w] of [["descriptor","unrecognized-emission"],["body","candidate-body"],["stock","unrecognized-emission"]]){
            const target=path.join(dir,n);
            yes(run(target,[flag],{GBA_ROOTED_TEST_MUTATE:n}),new RegExp("\\[rooted-wram\\] "+w));
            assert.deepEqual(snapshot(target),stock);refused++;
        }
        const bad=Buffer.from(original);bad[0x8c0]=0x79;fs.writeFileSync(rom,bad);
        const rejected=path.join(dir,"reject"),rejectBase=path.join(dir,"rejectBase");
        yes(run(rejectBase));yes(run(rejected,[flag]),/\[rooted-wram\] unclassified-byte/);
        assert.deepEqual(snapshot(rejected),snapshot(rejectBase));refused++;
        fs.writeFileSync(rom,original);
        const protectedPath=path.join(dir,"protected");fs.mkdirSync(protectedPath);
        const sentinel=path.join(protectedPath,"sentinel");fs.writeFileSync(sentinel,"keep");
        assert.notEqual(run(protectedPath,[flag]).status,0);assert.equal(fs.readFileSync(sentinel,"utf8"),"keep");refused++;
        const rogue=path.join(dir,"rogue");
        assert.notEqual(run(rogue,[rawFlag]).status,0);assert(!fs.existsSync(rogue));refused++;
        const mixed=path.join(dir,"mixed"),file=path.join(dir,"audit");
        assert.notEqual(run(mixed,[flag,"--resource-audit",file]).status,0);
        assert(!fs.existsSync(file)&&!fs.existsSync(mixed));refused++;
        assert(!fs.readdirSync(dir).some(n=>n.startsWith(".gba-rooted-wram-stage-")));
    }
    console.log("Rooted WRAM opt-in staging: "+accepted+" exact additive outputs and "+refused+
        " atomic refusals; ROM and profile snapshots preserved");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
