"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const layouts=[[0x1aa,0x220,0x238,0x250,0x208],[0x324,0x3a0,0x3b8,0x388,0x3e4]];
function fixture([start,table,origin,left,right],choice){
    const rom=Buffer.alloc(0x620,0xff),w=(p,n)=>rom.writeUInt32LE(n>>>0,p),h=(p,n)=>rom.writeUInt16LE(n&65535,p);
    const adr=(p,r,a)=>0xa000|(r<<8)|((a-((p+4)&~3))/4);
    const bne=(p,a)=>0xd100|(((a-p-4)>>1)&255);
    w(0,0xea00002e);rom[0xb2]=0x96;w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,B+start+1);
    h(start,0x4280);h(start+2,bne(start+2,left));h(start+4,bne(start+4,right));
    const e=start+6;h(e,adr(e,1,table));h(e+2,adr(e+2,4,origin));
    h(e+4,choice==="unknown"?0x4642:0x2200|(choice==="odd"?1:choice*2));
    h(e+6,0x5e00|(2<<6)|(1<<3)|3); // LDRSH r3,[r1,r2].
    const subtract=(start&2)===0;
    h(e+8,0x1800|(subtract?0x200:0)|(3<<6)|(4<<3)|3); // ADDS/SUBS r3,r4,r3.
    h(e+10,0x469f); // MOV PC,r3 (even values retain Thumb).
    const offsets=[left-origin,right-origin].map(d=>subtract?-d:d);
    h(table,offsets[0]);h(table+2,offsets[1]);
    h(left,0xe7fe);h(right,0xe7fe);
    const row=(p,t,sites)=>({key:B+p+Number(t),lines:sites.map(q=>" /* 0x"+(B+q).toString(16)+": fixture */")});
    return {rom,table:B+table,offsets,site:B+e+11,read:B+e+7,targets:[B+left+1,B+right+1],
        blocks:[row(0xc0,false,[0xc0,0xc4]),row(start,true,[start,start+2,start+4,e,e+2,e+4,e+6,e+8,e+10]),
            row(left,true,[left]),row(right,true,[right])]};
}
function check(r,f,c){
    const edges=r.indirectExamples.filter(x=>x.from===f.site);
    assert.equal(r.admission,false);assert.equal(r.linkedReturnEdges,0);
    if(typeof c==="number"){
        assert.deepEqual(r.derivedScalarReadExamples.filter(x=>x.key===f.read),
            [{key:f.read,address:f.table+2*c,width:2,signed:true,value:f.offsets[c]>>>0}]);
        assert.deepEqual(edges,[{from:f.site,key:f.targets[c],register:3,operand:f.targets[c]-1,mechanism:"mov-pc"}]);
    }else{
        assert.deepEqual(edges,[]);
        assert.deepEqual(r.derivedScalarReadExamples.filter(x=>x.key===f.read),[]);
        const reason=c==="odd"?"unaligned-derived-scalar":"unknown-derived-scalar-base";
        assert(r.unresolvedExamples.some(x=>x.key===f.read&&x.reason===reason),JSON.stringify(r));
    }
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-signed-table-"));
try{
    const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(p=>[p,fs.readFileSync(path.join(d,p))]));
    let runs=0;
    for(const [i,s] of layouts.entries())for(const c of [0,1,"unknown","odd"]){
        const f=fixture(s,c),opt={derivedWordLoads:true};
        check(analyze(f.rom,B+0xc0,f.blocks,opt),f,c);
        check(analyze(f.rom,B+0xc0,f.blocks,{...opt,sparseInventory:true}),f,c);
        const stem=path.join(dir,i+"-"+c),cart=stem+".gba",report=stem+".json";
        fs.writeFileSync(cart,f.rom);
        const run=(out,extra)=>execFileSync(process.execPath,["tools/recompiler.js",cart,"96",
            "--profile","tools/profile-empty.json","--java-dir",out,"--no-cartridge",...extra],{cwd:root,stdio:"pipe"});
        run(stem+"-audit",["--audit",report,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]);
        check(JSON.parse(fs.readFileSync(report)).codeDiscovery.rootedRomCfg,f,c);
        run(stem+"-plain",[]); assert.deepEqual(tree(stem+"-audit"),tree(stem+"-plain"));
        runs++;
    }
    console.log("Thumb signed relative table: "+runs+" CLI audits, Java unchanged; two relocations, exact positive/negative offsets and unknown/odd controls");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
