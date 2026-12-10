"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
    assert=require("node:assert/strict"),{execFileSync,spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fastset-predicate-"));
const runtime=path.join(root,"java/src/com/gba2apk/game");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const javac=spawnSync("javac",["-version"]).status===0?["javac","--release","8"]:
    [java,"-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8"];
const flag="--typed-rooted-bios-fastset-copy",base=0x08000000;
const sources=dir=>fs.readdirSync(dir).filter(x=>x.endsWith(".java")).map(x=>path.join(dir,x));
const run=(exe,args)=>execFileSync(exe,args,{encoding:"utf8",timeout:120000,maxBuffer:4<<20});
function fixture(layout){
    const r=Buffer.alloc(0x2000),words=layout?16:8;
    const start=layout?0x580:0x240,step=layout?0x48:0x40;
    const dest=(layout?0x03000100:0x02000090),src=layout?0x1580:0x1200;
    const w=(i,v)=>r.writeUInt32LE(v>>>0,i);
    const branch=(i,target)=>w(i,0xea000000|(((target-i-8)>>2)&0xffffff));
    branch(0,start);r[0xb2]=0x96;
    const sites=[];
    for(let c=0;c<14;c++){
        const p=start+step*c,site=p+16,lit=p+0x24;
        const order=layout?[2,0,1]:[0,1,2];
        order.forEach((reg,i)=>w(p+4*i,0xe59f0000|(reg<<12)|(lit+4*reg-p-4*i-8)));
        branch(p+12,site);
        w(site,(c<<28)|0x0f0c0000);
        branch(site+4,c===13?site+4:p+step);
        [base+src,dest,words].forEach((v,i)=>w(lit+4*i,v));
        sites.push({site:base+site,source:base+src,destination:dest,words});
    }
    for(let i=0;i<words;i++)w(src+4*i,Math.imul(i+3,0x17128131)^0x62fe03ca);
    return {r,sites,words,dest,src};
}
function emit(cart,name,options){
    const dir=path.join(tmp,name),audit=dir+".json";
    run(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"128","--java-dir",dir,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--audit",audit,...options]);
    return {dir,report:JSON.parse(fs.readFileSync(audit,"utf8")).typedRootedBiosFastSetCopy};
}
try{
    for(let layout=0;layout<2;layout++){
        const {r,sites,words,dest,src}=fixture(layout),cart=path.join(tmp,"layout"+layout+".gba");
        fs.writeFileSync(cart,r);
        const {dir,report}=emit(cart,"opt"+layout,[flag]);
        assert.equal(report.status,"lowered",JSON.stringify(report));
        assert.deepEqual([...report.sites].sort((a,b)=>a.site-b.site),sites);
        fs.unlinkSync(cart);
        const probe=path.join(tmp,"Check.java");
        fs.writeFileSync(probe,`package com.gba2apk.game;
final class Check {
    static final int SOURCE=${base+src}, DEST=${dest}, WORDS=${words}, GUARD=0x7a39a155;
    static final int[] SITES={${sites.map(x=>x.site)}};
    static final int LAST_FALL=SITES[13]+4;
    static void check(boolean okay,String why){if(!okay)throw new AssertionError(why);}
    static int value(int i){return ((i+3)*0x17128131)^0x62fe03ca;}
    static boolean takes(int cond,int f){
        boolean n=(f&8)!=0,z=(f&4)!=0,c=(f&2)!=0,v=(f&1)!=0;
        switch(cond){
        case 0:return z; case 1:return !z; case 2:return c; case 3:return !c;
        case 4:return n; case 5:return !n; case 6:return v; case 7:return !v;
        case 8:return c&&!z; case 9:return !c||z; case 10:return n==v; case 11:return n!=v;
        case 12:return !z&&n==v; case 13:return z||n!=v;
        default:throw new AssertionError();
        }
    }
    public static void main(String[] args){
        int ran=0,bypassed=0;
        for(int cond=0;cond<14;cond++)for(int bits=0;bits<16;bits++){
            final boolean take=takes(cond,bits);
            Game g=new Game(new byte[0]);
            int flags=0x1f|(bits<<28);
            g.CPSR=flags;g.R[0]=take?SOURCE:0;g.R[1]=DEST;g.R[2]=WORDS;g.R[3]=0xb5874a89;
            for(int i=-1;i<=WORDS;i++)g.ww(DEST+4*i,GUARD);
            final int[] seen={0};
            g.wordObserver=(read,a,v)->{
                check(take,"bypass touched memory");
                int i=seen[0]/2;
                check(i<WORDS&&read==(seen[0]%2==0),"event order");
                check(a==(read?SOURCE:DEST)+4*i&&v==value(i),"event address/value");
                seen[0]++;
            };
            check(Program.run(g,SITES[cond])!=0,"missing dispatch");
            int fall=SITES[cond]+4,next=cond==13?LAST_FALL:SITES[cond+1]-16;
            check(g.R[15]==fall&&g.CPSR==flags,"PC/CPSR mismatch "+cond+"/"+bits+" "+Integer.toHexString(g.R[15]));
            check(Program.run(g,fall)!=0&&g.R[15]==next&&g.CPSR==flags,"unchanged branch after SWI");
            check(g.R[0]==(take?SOURCE:0)&&g.R[1]==DEST&&g.R[2]==WORDS&&g.R[3]==0xb5874a89,"registers");
            g.wordObserver=null;
            for(int i=-1;i<=WORDS;i++)check(g.rw(DEST+4*i)==(take&&i>=0&&i<WORDS?value(i):GUARD),"destination");
            check(seen[0]==(take?WORDS*2:0),"memory event count");
            if(take)ran++;else bypassed++;
        }
        System.out.println("ARM predicate: "+ran+" taken, "+bypassed+" no-effect bypasses");
    }
}
`);
        const classes=dir+"-classes";fs.mkdirSync(classes);
        run(javac[0],[...javac.slice(1),"-d",classes,...sources(runtime),...sources(dir),probe]);
        console.log(run(java,["-cp",classes,"com.gba2apk.game.Check"]).trim());
        if(layout===0){
            // A legal conditional source write creates a second input with
            // unknown R0 at the site, so the proving mode cannot specialize it.
            const mutation=Buffer.from(r),regInit=sites[0].site-base-16;
            mutation.writeUInt32LE(mutation.readUInt32LE(regInit)&0x0fffffff,regInit);
            fs.writeFileSync(cart,mutation);
            const stock=emit(cart,"stock",[]),trial=emit(cart,"declined",[flag]);
            assert.equal(trial.report.status,"indeterminate");
            assert.equal(trial.report.reason,"unknown-copy-arguments");
            const list=p=>fs.readdirSync(p).sort();
            assert.deepEqual(list(trial.dir),list(stock.dir));
            for(const f of list(stock.dir))assert.deepEqual(fs.readFileSync(path.join(trial.dir,f)),fs.readFileSync(path.join(stock.dir,f)),f);
            fs.unlinkSync(cart);
            console.log("unproved alternate ingress retains byte-identical stock Java");
        }
    }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
