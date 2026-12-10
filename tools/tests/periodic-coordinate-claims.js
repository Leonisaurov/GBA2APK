"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {periodicCoordinatePairs}=require("../bounded-scalar-fields"),{createGuardedMemory}=require("../guarded-memory"),
    {translateThumb}=require("../arm"),ROM=0x08000000;
function fixture(shift){
    const r=Buffer.alloc(0x1400),a=p=>ROM+p+shift,h=(p,v)=>r.writeUInt16LE(v,p+shift),
        w=(p,v)=>r.writeUInt32LE(v>>>0,p+shift);
    const seq=(p,ops)=>ops.forEach((v,j)=>{if(v!==null)h(p+2*j,v);});
    const bl=(p,d)=>{const n=d-p-4;h(p,0xf000|n>>12&2047);h(p+2,0xf800|n>>1&2047);};
    const lit=(p,d,at,v)=>{const n=(a(at)-((a(p)+4)&~3))/4;assert(Number.isInteger(n)&&n>=0&&n<=255);
        h(p,0x4800|d<<8|n);w(at,v);};
    const p=0x200,end=p+116,q=p+156,timer=5,table=0x700,s=0x800,peer=0x900,fn=0x600;
    seq(p-4,[0x7816,null,null,0x00b6,0x1876,0x2300,0x5ef1,0x2302,0x5ef2,0x2302]);
    seq(p+50,[0x8870,0x0100,0x8638]);
    seq(p+76,[0x4642,0x8810,0x3001,0x8010,0x0400,0x0c00,0x2800|timer,0xd90b,0x8850,0x3001,0x8050]);
    seq(end-6,[0x2000,0x4643,0x8018,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]);
    seq(q-22,[0x8861,0x78a2,0x1d08,0x8060,0x0400,0x0c00,0x2800|timer,0xd901,0x1e08|((timer-3)<<6),0x8060,
        null,null,0x0092,0x1852,0x2300,0x5ed1,0x2302,0x5ed2,0x2303]);
    lit(p,1,0x380,a(table));lit(p-2,0,0x384,a(s));bl(p+16,fn);
    lit(q,1,0x388,a(table));lit(q-2,0,0x38c,a(peer));bl(q+16,fn);h(fn,0x4770);
    const vals=[-511,5,0,-1,36,300];
    for(const [i,v] of vals.entries()){h(table+4*i,i+1);h(table+4*i+2,v&65535);}
    return {r,site:a(p+50),base:a(table),vals:vals.map(x=>x&65535),
        bad:[p+50,p+88,p+90,q+16,0x380,0x388,end-6].map(x=>x+shift)};
}
const emitted=[];
for(const shift of [0,0x200]){
    const f=fixture(shift),p=periodicCoordinatePairs(f.r),scope=createGuardedMemory();
    assert.equal(p.size,5);assert.equal([...p.values()].filter(row=>row.structural).length,1);
    const {site,rows}=p.get(f.site).structural;
    assert.deepEqual(site,{width:2,dst:0,base:6,offset:2,romLength:f.r.length});
    assert.deepEqual(rows.map(({cell})=>cell),f.vals.map((backing,i)=>({address:f.base+4*i+2,width:2,backing})));
    const original=translateThumb(0x8870,f.site),ir=scope.lower(original,[["periodic-coordinate-pairs",rows]],f.site,site);
    assert(ir.startsWith("switch(R[6]+2)"));assert(ir.includes(original));assert.equal(scope.audit().structuralSites,1);
    const body=scope.lower("R[0]=g.ldrh(R[6]+2);",[["periodic-coordinate-pairs",rows]],f.site,site);
    emitted.push({body,...f});
    for(const i of f.bad){
        const r=Buffer.from(f.r);r[i]^=1;
        assert.equal(periodicCoordinatePairs(r).get(f.site)?.structural,undefined,i.toString(16));
    }
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"periodic-coordinate-claims."));
    try{
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  static int go(int k,Game g,int[] R){switch(k){
    ${emitted.map(({body},k)=>`case ${k}: ${body} return R[0];`).join("\n")}
    default:throw new AssertionError();}}
  public static void main(String[] args){
    int[][] cases={${emitted.map(({base,vals})=>"{"+[base,...vals].join(",")+"}").join(",")}};
    for(int k=0;k<cases.length;k++)for(int i=-3;i<cases[k].length;i++)for(int o=0;o<3;o++){
      int[] c=cases[k],r=new int[16];Game g=new Game();g.overlay=o;
      int offset=i==-3?-4:i==-2?1:i==-1?2:4*i;
      r[6]=c[0]+offset;g.address=r[6]+2;
      boolean yes=i>=0&&i<c.length-1;
      g.backing=yes?c[i+1]:0;
      int got=go(k,g,r);
      if(got!=(yes?g.transform(g.backing):123)||g.raw!=(yes?0:1)||g.proved!=(yes?1:0)||r[6]!=c[0]+offset)
        throw new AssertionError(k+":"+i+":"+o);
    }
  }
}
class Game {
  int raw,proved,address,overlay,backing;
  int ldrh(int a){if(a!=address)throw new AssertionError();raw++;return 123;}
  int readProvedCartHalf(int a,int v){if(a!=address||v!=backing)throw new AssertionError();proved++;return transform(v);}
  int transform(int v){return overlay==0?v:overlay==1?(v&0xff00)|0xb9:(v&255)|0xc300;}
}
`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
if(process.argv.includes("--compiler")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"periodic-coordinate-compiler."));
    try{
        const profile=path.join(d,"profile.json");
        fs.writeFileSync(profile,JSON.stringify({seeds:[],relocations:[]}));
        for(const [i,{r,site,base}] of emitted.entries()){
            const out=path.join(d,"java-"+i),inFile=path.join(d,"synthetic-"+i+".gba"),audit=path.join(d,"audit-"+i+".json");
            const image=Buffer.from(r);
            image.writeUInt32LE(0xea00002e,0); // entry branch to the ARM veneer
            image.writeUInt32LE(0xe59f0000,0xc0);image.writeUInt32LE(0xe12fff10,0xc4);
            image.writeUInt32LE(site|1,0xc8);
            fs.mkdirSync(out);fs.writeFileSync(inFile,image);
            require("node:child_process").execFileSync(process.execPath,
                [path.resolve(__dirname,"../recompiler.js"),inFile,"32","--no-cartridge","--profile",profile,"--java-dir",out,"--audit",audit],
                {cwd:d,stdio:"pipe"});
            const report=JSON.parse(fs.readFileSync(audit,"utf8")).guardedMemory;
            assert.equal(report.structuralSites,1);assert.equal(report.byOwner["periodic-coordinate-pairs"],1);
            const java=fs.readdirSync(out).filter(n=>/^JavaBlock.*\.java$/.test(n))
                .map(n=>fs.readFileSync(path.join(out,n),"utf8")).join("\n");
            assert(java.includes(`switch(R[6]+2){ case 0x${(base+2).toString(16)}:`));
            assert(java.includes("default: { R[0] = g.ldrh((R[6] + 2)); }"));
        }
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("periodic coordinate structural claims: two paired producers, 14 structural negatives"+
    (process.argv.includes("--jvm")?", 60 JVM controls":"")+(process.argv.includes("--compiler")?", two full synthetic emissions":""));
