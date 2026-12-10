"use strict";

const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {inspectBoundedSwitchAt}=require("../local-arm-dispatch");

const ROM=0x08000000;
function fixture({rel=0,replace=false,bypass=false,overwrite=false,wrongGuard=false}){
    const b=Buffer.alloc(0xa00), entry=0x100+rel, guard=entry+0x40,
        table=entry+0x100, a=entry+0x140, c=entry+0x160, end=entry+0x180;
    const w=(p,...ops)=>ops.forEach((op,j)=>b.writeUInt32LE(op>>>0,p+j*4));
    const branch=(p,to,cond=14)=>w(p,(cond<<28)|0x0a000000|((to-p-8)>>2&0xffffff));
    b[0xb2]=0x96;
    branch(0,entry);
    // Ordinary decoded branches root both leaves independently of the table
    // or a profile. In the JVM runs R3=0 cannot take either BEQ.
    w(entry,0xe3530002);branch(entry+4,a,0);
    w(entry+8,0xe3530003);branch(entry+12,c,0);
    w(entry+16,0xe3500000);branch(entry+20,entry+32,1);
    w(entry+24,0xe3a00000);branch(entry+28,guard);
    w(entry+32,0xe3a00001);branch(entry+36,bypass?guard+8:guard);
    w(guard,0xe3500001);
    branch(guard+4,end,wrongGuard?12:8);
    w(guard+8,0xe28f1000|(table-guard-16));
    w(guard+12,overwrite?0xe3a00003:0xe3a05003);
    w(guard+16,0xe791f100); // LDR pc,[r1,r0,LSL#2], native ARM state.
    w(table,...(replace?[ROM+c,ROM+a]:[ROM+a,ROM+c]));
    w(a,0xe3a0402a);branch(a+4,end);
    w(c,0xe3a0402b);branch(c+4,end);
    branch(end,end);
    return {b,entry,load:guard+16,table,end,targets:replace?[ROM+c,ROM+a]:[ROM+a,ROM+c]};
}

const work=fs.mkdtempSync(path.join(os.tmpdir(),"arm-rooted-switch-multipath-"));
try{
    function compile(name,option,enable=true){
        const f=fixture(option),dir=path.join(work,name);
        fs.mkdirSync(dir);
        const rom=path.join(dir,"fixture.gba"),audit=path.join(dir,"audit.json");
        fs.writeFileSync(rom,f.b);
        execFileSync(process.execPath,[path.join(__dirname,"../recompiler.js"),rom,"64",
            "--java-dir",dir,"--no-cartridge","--profile",path.join(__dirname,"../profile-empty.json"),
            "--audit",audit,...(enable?["--arm-rooted-switch"]:[])],{cwd:dir,stdio:"pipe"});
        fs.unlinkSync(rom);
        return {...f,dir,result:JSON.parse(fs.readFileSync(audit,"utf8")).armRootedSwitches};
    }

    for(const [name,option] of [["ordinary-gap",{}],["relocated-reversed",{rel:0x240,replace:true}]]){
        const f=compile(name,option);
        assert.equal(f.result.status,"proof-only");
        assert.deepEqual(f.result.admitted,[{site:ROM+f.load,kind:"absolute-word",targets:f.targets,
            conditionalUnknownsRemain:true}],JSON.stringify(f.result));
        assert.equal(f.result.defaultReady,false);
        if(process.argv.includes("--jvm"))jvm(f,!!option.replace);
    }
    const bypass=compile("second-predecessor-bypasses-guard",{bypass:true});
    assert(inspectBoundedSwitchAt(bypass.b,bypass.load),"test must preserve opcode pattern");
    assert.deepEqual(bypass.result.admitted,[]);
    assert.deepEqual(bypass.result.blocked,[{site:ROM+bypass.load,reason:"alternate-interior-edge"}]);
    for(const [name,option] of [["post-guard-selector-overwrite",{overwrite:true}],
        ["signed-branch-is-not-an-unsigned-bound",{wrongGuard:true}]]){
        const f=compile(name,option);
        assert.equal(inspectBoundedSwitchAt(f.b,f.load),null);
        assert.deepEqual(f.result.admitted,[]);
    }
    const untouched=compile("default-is-unchanged",{},false);
    assert.equal(untouched.result,undefined);
    console.log("ARM rooted switch: two joined paths, two relocations, three fail-closed controls; opt-in only");
}finally{fs.rmSync(work,{recursive:true,force:true});}

function jvm(f,reversed){
    const classes=path.join(f.dir,"classes"),driver=path.join(f.dir,"Check.java");
    fs.mkdirSync(classes);
    fs.writeFileSync(driver,`
package com.gba2apk.game;
final class Check {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        for(int path=0;path<2;path++){
            Game g=new Game(new byte[0]);
            g.CPSR=0x1f;g.R[0]=path;g.R[15]=${ROM+f.entry};
            for(int i=0;i<20&&g.R[15]!=${ROM+f.end};i++){
                int pc=g.R[15];
                if(Program.run(g,pc)==0)throw new AssertionError("no compiled key "+Integer.toHexString(pc));
            }
            if(g.R[15]!=${ROM+f.end}||g.R[4]!=42+(path^${Number(reversed)})||
                g.R[5]!=3||(g.CPSR&Game.CPSR_T)!=0)
                throw new AssertionError("wrong indirect case or guest side effect");
        }
        System.out.println("PASS both merged paths dispatch without ROM");
    }
}
`);
    const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
    const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    execFileSync(bin,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(f.dir),...src(path.join(__dirname,"../../java/src/com/gba2apk/game"))],
        {stdio:"pipe"});
    execFileSync(bin,["-cp",classes,"com.gba2apk.game.Check"],{stdio:"inherit"});
}
