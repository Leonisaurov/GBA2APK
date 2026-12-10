"use strict";
// Independent, opt-in black-box checks. No ROMs are fetched or redistributed.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,".."),revision="a7113b67e63f83a9b321696ddd7042ccfad6c881";
const cases={
    arm:"77ee88662552bdc885c1080c0172ff119d54db791bd73b21808cf1ff1fe5b40e",
    thumb:"b5cb2291df4ab314b31c598acd9bff2ccfa0b38efff29daadfe97422ce369b67",
    memory:"21024fb6aae6343f5f0466dd54e3149de1fbeb23f78e7d85a015c983684d2f87",
    shades:"127ce348f17e4d5fd8a0821a7af757eda6109c66c9f7b8f7d1e0fa31831b407d",
    stripes:"80d6cc05b5f289b9a2392621fc245270f08e9f0d77fd33982120cef240f5a504",
    sram:"a37ad99c31e3f805eb05a00e498b65bd78e6f43a0a139cd695bea1f88229af2c",
    flash64:"7e2aa32e943aedde88bd750eadcdbf55152d3a1ec61385011b7f15cd85b07c02",
    flash128:"9ac50e51d3ce4209dbdf85e472e70c067d5827e9af1bb3e707f6bd9059d5f0c6"
};
const [input,...selection]=process.argv.slice(2),selected=selection.length?selection:Object.keys(cases);
if(!input||new Set(selected).size!==selected.length||selected.some(n=>!Object.hasOwn(cases,n))){
    console.error("Uso: node tools/check-external-gba-tests.js directorio [arm thumb memory shades stripes sram flash64 flash128]");
    process.exit(2);
}
const successScreen=new Set(["arm","thumb","memory","sram","flash64","flash128"]);
const expectedMessage="All tests passed";
function checkPixels(name,file,inputBytes){
    const bytes=fs.readFileSync(file),header=Buffer.from("P6\n240 160\n255\n"),n=240*160;
    if(bytes.length!==header.length+n*3||!bytes.subarray(0,header.length).equals(header))
        throw new Error("Formato inesperado de captura");
    let mismatches=0;
    for(let i=0,j=header.length;i<n;i++,j+=3){
        const x=i%240,y=Math.floor(i/240);
        let value;
        if(successScreen.has(name)){
            const col=x-56,row=y-76;
            let dark=false;
            if(col>=0&&col<expectedMessage.length*8&&row>=0&&row<8){
                const glyph=expectedMessage.charCodeAt(col>>3)-32;
                const bits=inputBytes[inputBytes.length-768+glyph*8+row];
                dark=(bits&(1<<(col&7)))!==0;
            }
            value=dark?0:0x7fff;
        }else value=name==="shades"?(2*Math.floor(x/16))<<10:((x>>3)&1)?0x6290:0x560b;
        if(bytes[j]>>>3!==(value&31)||bytes[j+1]>>>3!==((value>>>5)&31)||bytes[j+2]>>>3!==(value>>>10))
            mismatches++;
    }
    return {verdict:mismatches?"mismatch":"verified",pixels:n,mismatches};
}
const out=fs.mkdtempSync(path.join(os.tmpdir(),"gba2apk-external-tests-")),results={};
try{
    for(const name of selected){
        const inputFile=path.resolve(input,name+".gba"),inputBytes=fs.readFileSync(inputFile),frames=successScreen.has(name)?90:8;
        const hash=crypto.createHash("sha256").update(inputBytes).digest("hex");
        if(hash!==cases[name])throw new Error(`SHA-256 incorrecto: ${name}`);
        const run=path.join(out,name);
        // Do not inherit interactive keys, saves, captures or snapshots.
        const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith("GBA2APK_")));
        env.GBA2APK_EXPECT_ROM_SHA256=hash;env.RECOMP_BLOCKS="12000";
        const p=spawnSync("bash",[path.join(root,"java/probe-detached.sh"),inputFile,run,String(frames),
            path.join(root,"tools/profile-empty.json")],{env,encoding:"utf8",timeout:120000});
        const started=path.join(run,"run.log");
        const transcript=fs.existsSync(started)?fs.readFileSync(started,"utf8"):"";
        const frameNumbers=[...transcript.matchAll(/^FRAME (\d+)\b/gm)].map(m=>Number(m[1]));
        const completeFrames=frameNumbers.length;
        const complete=completeFrames===frames&&frameNumbers.every((n,i)=>n===i+1);
        const detached=fs.existsSync(path.join(run,"runtime-empty"))&&fs.statSync(path.join(run,"runtime-empty")).size===0;
        if(p.status!==0||p.error||!complete||!detached)
            results[name]={verdict:"blocked",stage:fs.existsSync(started)?"runtime":"translate-or-build",completeFrames};
        else if(successScreen.has(name)||name==="shades"||name==="stripes")
            results[name]={...checkPixels(name,path.join(run,"last.ppm"),inputBytes),completeFrames};
        else results[name]={verdict:"ran-unverified",completeFrames};
    }
}finally{fs.rmSync(out,{recursive:true,force:true});}
console.log(JSON.stringify({source:`https://github.com/jsmolka/gba-tests/tree/${revision}`,profile:"empty",cartridgeAtRuntime:false,results},null,2));
if(Object.values(results).some(r=>r.verdict!=="verified"))process.exitCode=1;
