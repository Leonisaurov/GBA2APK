"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process"),{createHash}=require("node:crypto");
const wrapper=path.resolve(__dirname,"../staged-thumb-add-pc.js");
const child=String.raw`
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {createHash}=require("node:crypto");
const args=process.argv.slice(2),rom=args[0],profile=args[args.indexOf("--profile")+1],
    out=args[args.indexOf("--java-dir")+1],trial=args.includes("--thumb-add-pc-unpublished-trial"),
    stage=process.env.GBA2APK_ADD_PC_STAGE, mode=process.env.MODE;
assert.equal(path.dirname(rom),stage);
assert.equal(path.dirname(profile),stage);
assert.notEqual(rom,process.env.ROM);
assert.notEqual(profile,process.env.PROFILE);
if(!trial) {
    // Edit both source paths before even the baseline child reads inputs.
    fs.writeFileSync(process.env.ROM,"replacement");
    fs.writeFileSync(process.env.PROFILE,'{"seeds":[1],"relocations":[]}');
} else {
    assert.equal(fs.readFileSync(process.env.ROM,"utf8"),"replacement");
    assert.equal(JSON.parse(fs.readFileSync(process.env.PROFILE,"utf8")).seeds[0],1);
}
const bytes=fs.readFileSync(rom),profileBytes=fs.readFileSync(profile);
assert.equal(bytes.toString("hex"),process.env.EXPECT_ROM);
assert.equal(profileBytes.toString("hex"),process.env.EXPECT_PROFILE);
fs.appendFileSync(process.env.LOG,JSON.stringify([trial,rom,profile])+"\n");
fs.mkdirSync(out);
if(mode==="base-failed"&&!trial||mode==="trial-failed"&&trial){
    fs.writeFileSync(path.join(out,"partial"),"partial");
    process.stderr.write("intentional "+mode);
    process.exit(17);
}
if(mode==="race"&&trial){
    fs.mkdirSync(process.env.OUT);
    fs.writeFileSync(path.join(process.env.OUT,"sentinel"),"unchanged");
}
const h=createHash("sha256").update(bytes).digest("hex");
const keys=trial?[0x8000201,0x8000205]:[0x8000201];
const pkg="package com.gba2apk.game;";
const write=(name,lines)=>fs.writeFileSync(path.join(out,name),lines.join("\n"));
write("Program.java",[pkg,"public final class Program {","  public static final int ENTRY=0x8000201;",
  '  public static final String ROM_SHA256="'+h+'";',
  "  public static final int BLOCKS="+keys.length+";",
  "  static final int ROM_LENGTH="+bytes.length+";",
  "  public static final boolean NO_CARTRIDGE=true;",
  "  static final int SAVE_KIND=0;",
  "  static int run(Game g,int k) {return JavaBlock0.run(g, k);}","}",""]);
write("JavaBlock0.java",[pkg,"import static com.gba2apk.game.Game.*;",
 "final class JavaBlock0 {","static int run(Game g, int key) { switch (key) {",
 ...keys.map((k,i)=>"case 0x"+k.toString(16)+": f"+i+"(g); return 1;"),"default: return 0; }}",
 ...keys.flatMap((k,i)=>["static void f"+i+"(Game g) { int[] R = g.R;","",
    "R[0] = "+(mode==="retention-denied"&&trial&&i===0?9:i)+";","}"]),
 "}"]);
process.stdout.write(trial?"trial output":"base output");
`;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-addpc-snapshot-test-"));
const original=Buffer.from([0,255,1,13,10,42]);
const originalProfile=Buffer.from(' { "relocations": [], "seeds": [] }\r\n');
try {
    const script=path.join(dir,"child.js"),driver=path.join(dir,"driver.js");
    fs.writeFileSync(script,child);
    fs.writeFileSync(driver,'require(process.env.WRAPPER).run(process.env.CHILD,process.argv.slice(2));');
    for(const mode of ["additive","retention-denied","trial-failed","base-failed","race","existing","missing-rom"]){
        const work=path.join(dir,mode);fs.mkdirSync(work);
        const rom=path.join(work,"original.gba"),profile=path.join(work,"original.json"),
            out=path.join(work,"out"),log=path.join(work,"log");
        fs.writeFileSync(profile,originalProfile);
        if(mode!=="missing-rom")fs.writeFileSync(rom,original);
        if(mode==="existing"){
            fs.mkdirSync(out);fs.writeFileSync(path.join(out,"sentinel"),"unchanged");
        }
        const result=spawnSync(process.execPath,[driver,rom,"64","--profile",profile,"--java-dir",out,
            "--no-cartridge","--prove-thumb-add-pc-slice"],{encoding:"utf8",
            env:{...process.env,WRAPPER:wrapper,CHILD:script,ROM:rom,PROFILE:profile,LOG:log,OUT:out,MODE:mode,
                EXPECT_ROM:original.toString("hex"),EXPECT_PROFILE:originalProfile.toString("hex")}});
        assert.ifError(result.error);
        assert(!fs.readdirSync(work).some(n=>n.startsWith(".gba-addpc-stage-")),mode+" stale staging");
        if(mode==="missing-rom"||mode==="existing"){
            assert.notEqual(result.status,0,mode);
            assert(!fs.existsSync(log),mode+" unexpectedly invoked a child");
            if(mode==="existing") assert.equal(fs.readFileSync(path.join(out,"sentinel"),"utf8"),"unchanged");
            else assert(!fs.existsSync(out),mode+" unexpectedly published Java");
            continue;
        }
        const seen=fs.readFileSync(log,"utf8").trim().split("\n").map(x=>JSON.parse(x));
        assert.deepEqual(seen.map(x=>x[0]),mode==="base-failed"?[false]:[false,true]);
        if(seen.length===2)assert.deepEqual(seen[0].slice(1),seen[1].slice(1));
        if(mode==="base-failed"||mode==="race"){
            assert.notEqual(result.status,0,mode);
            if(mode==="race") assert.deepEqual(fs.readdirSync(out),["sentinel"]);
            else assert(!fs.existsSync(out),"failure unexpectedly published Java");
            continue;
        }
        assert.equal(result.status,0,result.stderr);
        assert(result.stderr.includes("[thumb-add-pc] "+mode),result.stderr);
        assert.equal(result.stdout,mode==="additive"?"trial output":"base output");
        const generated=fs.readFileSync(path.join(out,"Program.java"),"utf8");
        assert(generated.includes('ROM_SHA256="'+createHash("sha256").update(original).digest("hex")+'"'));
        assert(generated.includes("BLOCKS="+(mode==="additive"?2:1)+";"));
    }
    console.log("Staged Thumb ADD-PC: original ROM/profile isolated in both children, seven publish/rollback cases");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
