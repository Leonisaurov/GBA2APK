"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
      {execFileSync}=require("node:child_process"),{inspectStop,emit}=require("../audio-player-descriptors");
for(const z of [0,0x400]){
    const R=0x08000000,A=p=>R+z+p,rom=Buffer.alloc(0x2600),p=0x280,stop=0x420,table=0x900,token=0x68736d53;
    const h=(p,...xs)=>xs.forEach((v,i)=>rom.writeUInt16LE(v,z+p+2*i)),
          w=(p,v)=>rom.writeUInt32LE(v,z+p),
          lit=(p,r,at,v)=>{h(p,0x4800|r<<8|(at-((p+4)&~3))>>2);w(at,v);},
          bl=(p,q)=>{const d=(q-p-4)>>1;h(p,0xf000|(d>>11&2047),0xf800|(d&2047));};
    h(p,0xb530);lit(p+2,0,p+56,3);h(p+4,0x0400,0x0c00,0x2800,0xd008);
    lit(p+12,5,p+60,A(table));h(p+14,0x1c04,0x6828);bl(p+18,stop);
    h(p+22,0x350c,0x3c01,0x2c00,0xd1f8);lit(p+30,5,p+64,0x03006100+z);
    h(p+32,0x2401,0x1c28);bl(p+36,stop);h(p+40,0x3540,0x3c01,0x2c00,0xdaf8,0xbc30,0xbc01,0x4700);
    h(stop,0xb570,0x1c06,0x6b71);lit(stop+6,0,stop+44,token);
    h(stop+8,0x4281,0xd114,0x1c48,0x6370,0x6870,0x2180,0x0609,0x4308,0x6070,0x7a34,0x6af5,0x2c00,0xdd07);
    const rows=[0,1,2].map(i=>({player:0x03002700+z+i*0x80,track:0x02006000+z+i*0x200,number:i+1,priority:i+1}));
    const plan={base:A(table),rows,stopToken:token,stopRead:true},read=p+16+z;
    t.equal(inspectStop(rom,read,[plan]),plan);t.equal(inspectStop(rom,read,[plan,{...plan}]),null);
    t.equal(inspectStop(rom,read,[{...plan,base:A(table)+4}]),null);
    t.equal(inspectStop(rom,read,[{...plan,stopToken:token+1}]),null);
    t.equal(inspectStop(rom,read,[{...plan,rows:rows.slice(1)}]),null);
    for(const [at,value] of [[p+16,0x6868],[p+22,0x3508],[p+28,0xd1f6],[p+36,0x4770],[stop+8,0x4280]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(value,z+at);t.equal(inspectStop(bad,read,[plan]),null);
    }
    if(process.argv.includes("--jvm")){
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-audio-stop-")),f=path.join(dir,"T.java");
        try{
            emit(dir,[plan]);
            fs.writeFileSync(f,[
                "package com.gba2apk.game; class Game{int read,p;int rw(int a){read++;p=a;return -7;}int ldrh(int a){return rw(a);}int rb(int a){return rw(a);}",
                "int readProvedCartWord(int a,int expected){p=a;return expected+1;}}",
                "class T{static void y(boolean b){if(!b)throw new AssertionError();}public static void main(String[] q){Game g=new Game();int a="+A(table)+";",
                ...rows.map((row,i)=>"y(NativeAudioPlayerDescriptors.stopPlayer0(g,a+"+(12*i)+","+(3-i)+")=="+(row.player+1)+");y(g.p==a+"+(12*i)+");"),
                "y(g.read==0);y(NativeAudioPlayerDescriptors.stopPlayer0(g,a+4,3)==-7);",
                "y(NativeAudioPlayerDescriptors.stopPlayer0(g,a+36,0)==-7);y(g.read==2);}}"
            ].join("\n"));
            execFileSync("java",["-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,f,path.join(dir,"NativeAudioPlayerDescriptors.java")]);
            execFileSync("java",["-cp",dir,"com.gba2apk.game.T"]);
        }finally{fs.rmSync(dir,{recursive:true,force:true});}
    }
}
console.log("native audio stop: two relocated player loops; count, donor, token and helper denials");
