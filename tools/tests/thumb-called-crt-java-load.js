"use strict";

const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{translateThumb}=require("../arm");
const {lower}=require("../thumb-called-crt-java-load"),emit=require("../java_backend");
const B=0x08000000;
const layouts=[
    {loop:B+0x180,source:1,destination:2,end:3,remaining:4,lane:0,bank:0x02001000},
    {loop:B+0x2b2,source:7,destination:4,end:0,remaining:6,lane:2,bank:0x03001000}
];
function fixture(spec,n){
    const {loop,source,destination,end,remaining,lane,bank}=spec,load=loop+10,retired=loop+18;
    const rom=Buffer.alloc(0x1200,0xff);
    rom[0xb2]=0x96;
    const ops=[0x1a00|(destination<<6)|(end<<3)|remaining,0x2003|(lane<<8),
        0x1800|(lane<<6)|(remaining<<3)|remaining,0x4380|(lane<<3)|remaining,0xd003,
        0xc800|(source<<8)|(1<<lane),0xc000|(destination<<8)|(1<<lane),0x3804|(remaining<<8),0xd1fb,0x4770];
    for(const [i,op] of ops.entries())rom.writeUInt16LE(op,loop-B+2*i);
    const rows=[20,12,0,20].map((bytes,i)=>{
        const call=B+0xc8+16*i+2*n,continuation=call+4;
        return {call,continuation,link:continuation+1,source:B+0x800+(i===3?0:i)*64,
            destination:bank+128*i,bytes,iterations:bytes/4,kind:bytes?"copy":"empty"};
    });
    const claims=rows.slice(0,2).map(({source:start,bytes},i)=>{
        const cells=Array.from({length:bytes/4},(_,j)=>{
            const address=start+4*j,value=(Math.imul(j+1,0xd1a76b43)^Math.imul(i+2+n,0xf2d495a1))>>>0;
            rom.writeUInt32LE(value,address-B);
            return {address,width:4,value};
        });
        return {id:"source"+i,owner:"section"+i,type:"immutable-copy-source",start,bytes,cells};
    });
    const proof={admission:false,loop,load,store:load+2,retired,rows};
    const sourceOwners=new Map([[rows[0].link,claims[0].id],[rows[1].link,claims[1].id],[rows[3].link,claims[0].id]]);
    const original=translateThumb(ops[5],load,null);
    const params={proof,registers:spec,original,sourceOwners,claims};
    const q=lower(rom,params);
    assert.equal(q.status,"candidate-called-crt-load");
    assert.equal(q.admission,false);
    assert.equal(q.words,8,"identical immutable owner packed once");
    assert.ok(q.code.includes("else { "+original+" }"));
    const invalid=[
        {...params,original:original+" "},
        {...params,registers:{...spec,end:lane}},
        {...params,registers:{...spec,end:(end+1)%8}},
        {...params,sourceOwners:new Map()},
        {...params,sourceOwners:new Map([...sourceOwners,[rows[2].link,claims[0].id]])},
        {...params,sourceOwners:new Map([...sourceOwners,[rows[1].link,claims[0].id]])},
        {...params,claims:[claims[0],{...claims[1],cells:claims[1].cells.slice(0,-1)}]},
        {...params,claims:[claims[0],{...claims[1],aliases:[1]}]},
        {...params,protectedSpans:[{start:claims[0].start+0x02000000+3,bytes:1}]}
    ];
    for(const p of invalid){
        const result=lower(rom,p);assert.equal(result.status,"unchanged");
        assert.equal(result.code,p.original);
    }
    return {spec,rom,load,retired,rows,ops,claims,q};
}
function runJvm(f){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"called-crt-java-"));
    try{
        const {spec,rom,load,retired,rows,ops,claims,q}=f;
        const stock=(i)=>translateThumb(ops[i],spec.loop+i*2,null).replace(/goto gba_dispatch;/g,"return;");
        emit(d,rom,spec.loop+1,[
            {key:spec.loop+1,ninstr:5,lines:[...[0,1,2,3,4].map(stock),`R[15]=${load};return;`]},
            {key:load+1,ninstr:1,lines:[q.code,`R[15]=${load+2};return;`]},
            {key:retired+1,ninstr:1,lines:[stock(9)]}
        ],true,false);
        const arr=(key)=>rows.map(r=>r[key]).join(",");
        const words=claims.map(c=>"{"+c.cells.map(x=>"0x"+x.value.toString(16)).join(",")+"}").join(",");
        fs.writeFileSync(path.join(d,"Probe.java"),`
package com.gba2apk.game;
final class Probe {
    static final int SRC=${spec.source}, DST=${spec.destination}, END=${spec.end}, COUNT=${spec.remaining}, LANE=${spec.lane},
        LOOP=${spec.loop}, LOAD=${load}, RET=${retired}, T=0xa000003f;
    static final int[] src={${arr("source")}},dst={${arr("destination")}},size={${arr("bytes")}},lr={${arr("link")}};
    static final int[][] words={${words}};
    static void eq(int a,int b){if(a!=b)throw new AssertionError(Integer.toHexString(a)+" != "+Integer.toHexString(b));}
    static void setup(Game g,int i,int offset){
        for(int a=0;a<16;a++)g.R[a]=0x76543210+a;
        g.R[SRC]=src[i]+offset;g.R[DST]=dst[i]+offset;g.R[END]=dst[i]+size[i];g.R[COUNT]=size[i]-offset;
        g.R[14]=lr[i];g.R[15]=LOOP;g.CPSR=T;
    }
    static void denied(Game g){
        int[] before=g.R.clone();int cpsr=g.CPSR;
        try{Program.run(g,LOAD+1);throw new AssertionError("unexpected materialized word");}
        catch(IllegalStateException e){if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;}
        for(int i=0;i<16;i++)eq(g.R[i],before[i]);
        eq(g.CPSR,cpsr);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        for(int i:new int[]{0,1,3})for(int o=0;o<size[i];o+=4){
            setup(g,i,o);
            int a=src[i]+o,v=words[i==3?0:i][o/4],previous=g.R[LANE];int[] reads={0};
            g.wordObserver=(read,x,y)->{if(read){eq(x,a);eq(y,v);eq(g.R[SRC],a);eq(g.R[LANE],previous);reads[0]++;}};
            if(Program.run(g,LOAD+1)<=0)throw new AssertionError("untranslated");
            eq(reads[0],1);eq(g.R[LANE],v);eq(g.R[SRC],a+4);eq(g.R[DST],dst[i]+o);eq(g.R[END],dst[i]+size[i]);
            eq(g.R[COUNT],size[i]-o);eq(g.R[14],lr[i]);eq(g.CPSR,T);
        }
        g.wordObserver=null;
        setup(g,0,0);g.R[14]=lr[1];denied(g);
        setup(g,0,0);g.R[DST]=dst[3];g.R[END]=dst[3]+size[3];denied(g);
        setup(g,0,4);g.R[SRC]+=4;denied(g);
        setup(g,0,0);g.R[COUNT]=size[1];denied(g);
        setup(g,0,0);g.R[COUNT]=0;denied(g);
        setup(g,0,0);g.R[END]+=4;denied(g);
        setup(g,0,0);g.CPSR&=~32;denied(g);
        setup(g,0,0);g.R[SRC]++;denied(g);
        setup(g,0,0);g.R[14]--;denied(g);
        setup(g,2,0);denied(g); // a forced zero-row load has no materialization
        setup(g,2,0);int zeroSource=g.R[SRC],zeroDestination=g.R[DST];
        Program.run(g,LOOP+1);eq(g.R[15],RET);eq(g.R[COUNT],0);
        Program.run(g,RET+1);eq(g.R[15],lr[2]&~1);eq(g.R[SRC],zeroSource);eq(g.R[DST],zeroDestination);
        setup(g,0,0);int ram=0x02002220;g.ww(ram,0xcafebabe);g.R[SRC]=ram+1;
        Program.run(g,LOAD+1);eq(g.R[LANE],0xcafebabe);eq(g.R[SRC],ram+5);
    }
}
`);
        const runtime=process.env.GBA_CALLED_JAVA_RUNTIME||path.resolve(__dirname,"../../java/src/com/gba2apk/game");
        const files=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
        const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
        const out=path.join(d,"classes");
        execFileSync(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",out,...files(d),...files(runtime)],{stdio:"pipe"});
        execFileSync(java,["-Xmx96m","-cp",out,"com.gba2apk.game.Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
for(const [i,s] of layouts.entries()){
    const f=fixture(s,i);
    if(process.argv.includes("--jvm"))runJvm(f);
}
console.log("Called Thumb CRT Java load: shared immutable backing, 18 static denials"+
    (process.argv.includes("--jvm")?"; 26 exact reads, 20 exact refusals, two zero returns and two WRAM fallback cases":""));
