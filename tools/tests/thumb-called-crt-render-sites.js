"use strict";
const assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"), path=require("node:path"),
    {execFileSync}=require("node:child_process");
const {inspect}=require(process.env.RENDER_HELPER||"../thumb-called-crt-render-sites");
const root=process.env.GBA_RENDER_TEST_ROOT||path.resolve(__dirname,"../..");
const {fixture,specs}=require(path.join(root,"tools/tests/thumb-called-crt-jvm.js"));
const {translateThumb}=require(path.join(root,"tools/arm.js"));
const render=(op,pc)=>translateThumb(op,pc,null);
const B=0x08000000;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"called-render-test-"));
try{
    const tools=path.join(tmp,"tools"), driver=path.join(tools,"recompiler.js");
    fs.mkdirSync(tools);
    const orig=path.join(root,"tools/recompiler.js");
    for(const name of fs.readdirSync(path.dirname(orig)))if(name!=="recompiler.js")
        fs.symlinkSync(path.join(path.dirname(orig),name),path.join(tools,name));
    const source=fs.readFileSync(orig,"utf8");
    const needle='  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,';
    assert.equal(source.split(needle).length,2);
    fs.writeFileSync(driver,source.replace(needle,'  fs.writeFileSync(process.env.GBA_RENDER_CAPTURE,JSON.stringify(blocks));\n'+needle));
    const emitted = d => fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n),"utf8")]);
    let negatives=0;
    for(const [i,s] of specs.entries()){
        const {rom}=fixture(s,false), input=path.join(tmp,"input-"+i+".gba"), c=path.join(tmp,"capture.json"),
            normal=path.join(tmp,"normal-"+i), probe=path.join(tmp,"probe-"+i);
        fs.writeFileSync(input,rom);
        const run=(file,out)=>execFileSync(process.execPath,[file,input,"256","--profile",path.join(root,"tools/profile-empty.json"),
            "--java-dir",out,"--no-cartridge"],{cwd:root,stdio:"pipe",env:{...process.env,GBA_RENDER_CAPTURE:c}});
        run(orig,normal);run(driver,probe);
        assert.deepEqual(emitted(normal),emitted(probe),"capture does not change actual Java");
        const blocks=JSON.parse(fs.readFileSync(c,"utf8")),loop=B+s.loop,load=loop+10,
            shape={admission:false,loop,load,store:load+2,retired:loop+18,rows:[{call:B+s.main+6},{call:B+s.main+18}]};
        // Independent expected owners from reset->BX, two original BLs and
        // the encoded loop backedge, not a list from the captured blocks.
        const att=(start,from)=>({complete:true,resetRooted:true,from:new Set(from),
            prefix:Array.from({length:(load-start)/2+1},(_,j)=>start+2*j)});
        const witness={root:B,complete:true,owners:new Map([
            [loop+1,att(loop,shape.rows.map(x=>x.call))],[load+1,att(load,[load-2,load+6])]
        ])};
        const positive=inspect(rom,blocks,shape,witness,render);
        assert.deepEqual(positive?.sites.map(x=>x.key).sort((a,b)=>a-b),[loop+1,load+1]);
        assert.equal(positive.admission,false);
        const entry=positive.sites.find(x=>x.key===loop+1);
        const reject=(change)=>{
            const bb=structuredClone(blocks),ww=structuredClone(witness),rr=Buffer.from(rom),sh=structuredClone(shape);
            change(bb,ww,rr,sh);
            assert.equal(inspect(rr,bb,sh,ww,render),null);negatives++;
        };
        reject((b,w)=>{w.complete=false;});
        reject((b,w)=>{w.owners.get(loop+1).resetRooted=false;});
        reject((b,w)=>{w.owners.get(load+1).from.delete(load+6);});
        reject((b,w)=>{w.owners.get(loop+1).from.add(loop-2);});
        reject((b,w)=>{w.owners.get(loop+1).prefix[2]+=2;});
        reject(b=>{b.splice(entry.blockIndex,1);});
        reject(b=>{b.push(structuredClone(b[entry.blockIndex]));});
        reject(b=>{b[entry.blockIndex].aliasOf=loop+1;});
        reject(b=>{b[entry.blockIndex].auditRoot="pointer-scan";});
        reject(b=>{b[entry.blockIndex].lines[entry.lineIndex]+=" /* changed */";});
        reject(b=>{b[entry.blockIndex].lines[entry.lineIndex-1]="  /* missing */";});
        reject(b=>{const x=b[entry.blockIndex];x.lines.push(...x.lines.slice(entry.lineIndex-1,entry.lineIndex+1));});
        reject(b=>{const x=structuredClone(b[entry.blockIndex]);x.key+=2;b.push(x);});
        reject((b,w,r)=>{r.writeUInt16LE(0xbf00,load-B);});
        reject((b,w,r,sh)=>{sh.load+=2;});
        reject((b,w,r)=>{r.writeUInt16LE(0x46c0,shape.rows[0].call-B+2);});
        reject(b=>{b[entry.blockIndex].lines.unshift("  return;");});
        reject(b=>{b[entry.blockIndex].lines.splice(entry.lineIndex-1,0,"  return;");});
    }
    console.log("Called Thumb CRT render sites: two actual relocations, unchanged Java, "+negatives+" refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
