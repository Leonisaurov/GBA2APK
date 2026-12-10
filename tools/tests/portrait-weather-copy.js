"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),api=require("../portrait-weather-copy");
const ROM=0x08000000;
function fixture(delta){
    const rom=Buffer.alloc(0x1800),at=n=>ROM+delta+n,box=at(0x500),show=at(0x380),cpu=at(0x690),
        weather=at(0x600),source=at(0x840),dest=0x02006650,state=0x02006700;
    const B=(p,v)=>rom.writeUInt8(v,p-ROM),H=(p,v)=>rom.writeUInt16LE(v,p-ROM),W=(p,v)=>rom.writeUInt32LE(v>>>0,p-ROM);
    const hw=(p,x)=>x.forEach((v,i)=>H(p+2*i,v)),bl=(p,q)=>{
        const d=q-p-4;H(p,0xf000|((d>>12)&2047));H(p+2,0xf800|((d>>1)&2047));};
    const lit=(p,r,q,v)=>{const d=(q-((p+4)&~3))/4;
        assert.ok(Number.isInteger(d)&&d>=0&&d<256);H(p,0x4800|(r<<8)|d);W(q,v);};
    hw(show+60,[0x04f9,0x20a0,0x0380,0x1809,0x1409,0x04f2,0x1812,0x1412,0x4640,0x2300]);bl(show+80,box);
    hw(box,[0xb530,0xb084]);hw(box+48,[0x0400,0x0c05,0x88a0]);bl(box+54,at(0x710));
    hw(box+58,[0x3010,0x0600,0x0e00]);bl(box+64,weather);hw(box+90,[0xb004,0xbc30,0xbc02,0x4708]);
    hw(weather,[0xb530,0x1c04,0x0624,0x0e24]);lit(weather+8,0,weather+36,source);
    lit(weather+10,5,weather+40,dest);hw(weather+12,[0x1c29,0x2210]);bl(weather+16,cpu);
    hw(weather+20,[0x1964,0x2000,0x7020]);lit(weather+26,0,weather+44,state);
    hw(weather+28,[0x6005,0xbc30,0xbc01,0x4700]);
    lit(weather+48,1,weather+56,state);lit(weather+50,0,weather+60,source);hw(weather+52,[0x6008,0x4770]);
    hw(cpu,[0xdf0b,0x4770]);const bytes=Array.from({length:32},(_,i)=>(i+(delta>>>5))%3);
    bytes.forEach((v,i)=>B(source+i,v));
    const p={show,box,links:{box:(show+84)|1},rows:[9,21,34].map((id,j)=>({id,palette:{tag:id,
        descriptor:at(0x920+8*j),source:at(0x980+64*j),bytes:34}}))};
    return {rom,p,source,dest,state,weather,cpu,bytes,B,H,W};
}
for(const delta of [0,0x240]){
    const t=fixture(delta),out=api.prepare(t.rom,[t.p]);
    assert.equal(out.plans.length,1);
    const p=out.plans[0];
    assert.deepEqual([...out.swis],[[t.cpu,"NativePortraitWeatherCopy.copy0(g)"]]);
    assert.deepEqual(p.halfwords,Array.from({length:16},(_,j)=>t.bytes[2*j]|t.bytes[2*j+1]<<8));
    for(const change of [
        t=>t.H(t.weather+14,0x2211),t=>t.H(t.cpu,0xdf0c),
        t=>t.W(t.weather+40,t.state),t=>t.W(t.weather+60,t.source+4),
        t=>t.H(t.weather+24,0x7028),t=>t.B(t.source+5,3),
        t=>t.W(t.weather+36,t.weather+4),t=>t.p.links.box+=2,
        t=>t.p.rows[0].palette.source=t.source,
        t=>t.p.rows[0].palette.tag++
    ]){
        const f=fixture(delta);change(f);assert.equal(api.prove(f.rom,f.p),null);
    }
    assert.equal(api.prove(t.rom,t.p,a=>a===t.source),null);
    assert.equal(api.prepare(t.rom,[t.p,t.p]).plans.length,0);
    if(process.argv.includes("--jvm")){
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),"weather-copy-"));
        try{
            api.emit(dir,out.plans);
            const java=fs.readFileSync(path.join(dir,"NativePortraitWeatherCopy.java"),"utf8").replace(/^package .*;\n/,""),
                file=path.join(dir,"Probe.java");
            fs.writeFileSync(file,`import java.util.*;
class Probe {
   public static void main(String[] args){
       int s=${p.source},d=${p.dest};
       int[] words={${p.halfwords.join(",")}};
       for(int index:new int[]{16,31})for(int mode=0;mode<17;mode++){
           Game g=new Game();int[] r=g.R;
           r[0]=s;r[1]=d;r[2]=16;r[4]=index;r[5]=d;r[13]=0x03002400;r[14]=${p.link};
           g.stack.put(8,${p.fromBox});g.stack.put(24,${p.tags[0]});g.stack.put(36,${p.fromShow});
           g.dest.put(d-2,0x1357);g.dest.put(d+32,0xabcd);
           switch(mode){
               case 1:g.overlay=true;break;
               case 2:r[14]++;break;
               case 3:r[0]+=2;break;
               case 4:r[1]+=2;break;
               case 5:r[2]=0x04000008;break;
               case 6:r[2]=0x01000010;break;
               case 7:r[2]=15;break;
               case 8:r[4]=15;break;
               case 9:r[4]=32;break;
               case 10:r[5]+=2;break;
               case 11:g.stack.put(8,g.stack.get(8)+2);break;
               case 12:g.stack.remove(36);break;
               case 13:g.stack.put(24,999);break;
               case 14:g.stack.remove(24);break;
               case 15:r[13]++;break;
               case 16:g.stack.put(36,g.stack.get(36)+2);break;
           }
           int[] state=r.clone();
           boolean used=NativePortraitWeatherCopy.copy0(g);
           if(used!=(mode<=1)||!Arrays.equals(state,r))throw new AssertionError("scope "+mode);
           if(g.dest.get(d-2)!=0x1357||g.dest.get(d+32)!=0xabcd||g.dest.size()!=(used?18:2))
               throw new AssertionError("destination limits "+mode);
           if(used)for(int j=0;j<16;j++)
               if(g.dest.get(d+2*j)!=(mode==1&&j==1?(words[j]^0x1):words[j]))throw new AssertionError("copy lane "+j);
       }
   }
}
class Game {
    final int[] R=new int[16];
    final Map<Integer,Integer> stack=new HashMap<>(),dest=new HashMap<>();
    boolean overlay;
    boolean copyStackWordAvailable(int off){return stack.containsKey(off);}
    int copyStackWord(int off){return stack.getOrDefault(off,-1);}
    int readProvedCartHalf(int a,int v){return overlay&&a==R[0]+2?v^1:v;}
    void wh(int a,int v){dest.put(a,v);}
}
`+java);
            execFileSync("java",[file],{stdio:"inherit"});
        }finally{fs.rmSync(dir,{recursive:true,force:true});}
    }
}
console.log("PASS two relocated weather maps, 22 structural rejection controls"+
    (process.argv.includes("--jvm")?"; 68 JVM exact-halfword/saved-link/overlay cases":""));
