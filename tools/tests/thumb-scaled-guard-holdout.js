"use strict";

const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{inspectScaledBeforeBound}=require("../local-thumb-dispatch");
const ROM=0x08000000,root=path.resolve(__dirname,"../..");

function fixture({rel=0,shifted=false,skip=false,mutant=""}){
    const rom=Buffer.alloc(0x800),p=0x180+rel,pool=p+0x90,table=p+0xa0,
        a=p+0x10,b=p+0x20,fallback=p+0x40,done=p+0x50,guard=p-(skip?10:8);
    const [input,ix,base,rd]=rel?[2,3,6,5]:[0,1,2,3],checked=shifted?ix:input;
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const branch=(p,to)=>h(p,0xe000|((to-p-4)>>1&2047));
    w(0,0xea00002e);rom[0xb2]=0x96;
    w(0xc0,0xe59f7000);w(0xc4,0xe12fff17);w(0xc8,ROM+guard+1);
    h(guard,(mutant==="shift"?0x0040:0x0080)|(input<<3)|ix);
    h(guard+2,0x2800|((mutant==="selector"?7:checked)<<8)|(shifted?7:1));
    if(skip){h(guard+4,0xd900);branch(guard+6,fallback);}
    else h(guard+4,(mutant==="signed"?0xdc00:0xd800)|((fallback-guard-8)>>1&255));
    h(p-2,0x4800|(base<<8)|((pool-p)>>2));h(p,0x5800|(ix<<6)|(base<<3)|rd);h(p+2,0x4687|(rd<<3));
    w(pool,ROM+table);w(table,ROM+a);w(table+4,ROM+(mutant==="data"?table+2:b));
    [[a,0x21],[b,0x32],[fallback,0x43]].forEach(([at,v])=>{h(at,0x2400|v);branch(at+2,done);});
    branch(done,done);
    return {rom,p,guard,a,b,fallback,done,input,shifted,skip,base,ix,rd};
}

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-scaled-guard-"));
try{
    for(const [i,shape] of [{},{rel:0x180,shifted:true},{skip:true},{rel:0x180,shifted:true,skip:true}].entries()){
        const f=fixture(shape),plan=inspectScaledBeforeBound(f.rom,f.p);
        assert.deepEqual(plan?.targets,[ROM+f.a,ROM+f.b]);
        assert.equal(plan.fallback,ROM+f.fallback);
        assert.equal(plan.scaledBeforeBound,f.shifted?"shifted":"original");
        compile(dir,i,f,true);
    }
    for(const mutant of ["signed","selector","shift","data"]){
        const f=fixture({rel:0x180,shifted:true,mutant});
        assert.equal(inspectScaledBeforeBound(f.rom,f.p),null,mutant);
        compile(dir,mutant,f,false);
    }
    console.log("Stock AOT Thumb scaled tables: two unsigned branch layouts × two allocations; four independent controls refused");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

function compile(tmp,label,f,admit){
    const d=path.join(tmp,String(label));fs.mkdirSync(d);
    const rom=path.join(d,"fixture.gba"),audit=path.join(d,"audit.json");
    fs.writeFileSync(rom,f.rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"160","--java-dir",d,
        "--audit",audit,"--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge"],
        {cwd:d,stdio:"pipe"});
    fs.unlinkSync(rom);
    const routes=JSON.parse(fs.readFileSync(audit,"utf8")).typedThumbSwitchRoutes?.examples??[];
    const route=routes.find(d=>d.site===ROM+f.p);
    if(admit){
        assert.deepEqual(route?.targets,[f.a,f.b].map(a=>({key:(ROM+a)|1,emitted:true})),String(label));
        assert.equal(route.transferEntryUnproved,!f.skip);
    }else assert.equal(route,undefined,label);
    if(admit&&process.argv.includes("--jvm"))jvm(d,f);
}

function jvm(d,f){
    const classes=path.join(d,"classes"),driver=path.join(d,"Check.java");
    const values=[0,1,2,254,0x3fffffff,0x40000000,0x40000001,0x80000000,0xffffffff];
    const returns=values.map(n=>{
        const index=f.shifted?(n<<2)>>>0:n>>>0;
        return index>(f.shifted?7:1)?0x43:[0x21,0x32][(n<<2)>>>2];
    });
    const live=f.skip?"":`
        Game g=new Game(new byte[0]);g.R[${f.base}]=0x02000100;g.R[${f.ix}]=4;
        g.ww(0x02000104,0x2468abcd);g.R[${f.rd}]=0x76543210;
        NativeLocalThumbDispatch.B0.target0(g);
        if(g.R[${f.rd}]!=0x2468abcd)throw new AssertionError("non-table effective read was changed");
        g.R[${f.base}]=0x080003fc;
        try { NativeLocalThumbDispatch.B0.target0(g); }
        catch(IllegalStateException e){
            if(!e.getMessage().contains("lectura de cartucho no traducida")||g.R[${f.rd}]!=0x2468abcd)throw e;
            return;
        }
        throw new AssertionError("unproved cartridge read was accepted");`;
    fs.writeFileSync(driver,`
package com.gba2apk.game;
final class Check {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int[] in={${values.map(n=>n|0).join(",")}}, want={${returns.join(",")}};
        for(int i=0;i<in.length;i++){
            Game g=new Game(new byte[0]);
            g.CPSR=0x3f;g.R[${f.input}]=in[i];g.R[15]=${ROM+f.guard};
            for(int s=0;s<12&&g.R[15]!=${ROM+f.done};s++){
                if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("missing key "+Integer.toHexString(g.R[15]));
            }
            if(g.R[15]!=${ROM+f.done}||g.R[4]!=want[i]||(g.CPSR&Game.CPSR_T)==0)
                throw new AssertionError("selector "+Integer.toUnsignedString(in[i])+": "+g.R[4]+" vs "+want[i]);
        }
        System.out.println("PASS 9 original/shifted selectors and native fallback without ROM");
        ${live}
    }
}
`);
    const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java",
        src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
    execFileSync(bin,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(d),...src(path.join(root,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(bin,["-cp",classes,"com.gba2apk.game.Check"],{stdio:"inherit"});
}
