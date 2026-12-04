"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),api=require("../portrait-oam");
const ROM=0x08000000;
function mock(shift){
    const rom=Buffer.alloc(0x2200),at=x=>ROM+shift+x,H=(a,v)=>rom.writeUInt16LE(v,a-ROM),
        W=(a,v)=>rom.writeUInt32LE(v>>>0,a-ROM),seq=(p,x)=>x.forEach((v,i)=>H(p+2*i,v)),
        bl=(p,q)=>{const d=q-p-4;H(p,0xf000|((d>>12)&2047));H(p+2,0xf800|((d>>1)&2047));},
        lit=(p,r,q,v)=>{const d=(q-((p+4)&~3))/4;assert.ok(Number.isInteger(d)&&d>=0&&d<256);
            H(p,0x4800|(r<<8)|d);W(q,v);};
    const box=at(0x220),adapt=at(0x300),bridge=at(0x380),sprite=at(0x420),
        setter=at(0x580),create=at(0x600),ctor=at(0x690),leaf=at(0x760),
        oam=at(0x800),anim=at(0x810),aff=at(0x820),cb=at(0x830)|1,
        tmpl=0x02001100,arena=0x0200a000;
    bl(box+44,adapt);bl(adapt+52,bridge);bl(bridge+74,sprite);
    seq(sprite+116,[0x2080,0x0180]);bl(sprite+120,leaf);seq(sprite+124,[0x1c07,0x2f00,0xd008,0x2020]);
    bl(sprite+132,leaf);seq(sprite+136,[0x4680,0x2800,0xd108]);lit(sprite+188,5,at(0x870),tmpl);
    lit(sprite+190,0,at(0x874),oam);
    seq(sprite+192,[0x4684,0x9906,0x0409,0x9109,0x9a07,0x0412,0x920a,0x2380,0x011b,0x4640,0x1c39,
        0x1c1e,0x2203,0x6001,0x8083,0x3008,0x1989,0x3a01,0x2a00,0xdaf8]);
    lit(sprite+232,0,at(0x878),0xffff);seq(sprite+234,[0x8028,0x4660,0x6068,0x4648]);bl(sprite+242,setter);
    seq(sprite+246,[0x4641,0x60e9]);lit(sprite+250,0,at(0x87c),aff);H(sprite+252,0x6128);
    lit(sprite+254,0,at(0x880),cb);H(sprite+256,0x6168);bl(sprite+274,leaf);
    seq(sprite+278,[0x9a09,0x1411,0x980a,0x1402,0x1c28,0x2300]);bl(sprite+290,create);
    seq(setter,[0xb500,0x0600,0x2800,0xd107]);lit(setter+8,1,setter+16,tmpl);lit(setter+10,0,setter+20,anim);
    seq(setter+12,[0x6088,0xe007]);seq(setter+32,[0xbc01,0x4700]);H(cb-1,0x4770);
    seq(create,[0xb5f0,0xb081,0x1c07,0x061b,0x0e1c,0x2300]);lit(create+12,0,create+60,arena);
    seq(create+14,[0x4684,0x040d,0x0416,0x0118,0x18c0,0x0080,0x4460,0x303e,0x7800,0x07c0,0x2800,0xd10c,
        0x9400,0x1c18,0x1c39,0x142a,0x1433]);bl(create+48,ctor);seq(create+52,[0x0600,0x0e00,0xe008]);
    seq(create+64,[0x1c58,0x0600,0x0e03,0x2b3f,0xd9e4,0x2040,0xb001,0xbcf0,0xbc02,0x4708]);
    seq(ctor,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688,0x1c15,0x1c1e,0x9c08,0x0600,0x0e00,0x4682]);
    seq(ctor+36,[0x0100,0x4450,0x0080]);lit(ctor+42,1,ctor+132,arena);seq(ctor+44,[0x1847,0x1c38]);bl(ctor+48,leaf);
    seq(ctor+94,[0x4641,0x6848,0x6841,0x6800,0x6038,0x6079,0x4641,0x6888,0x60b8,0x6908,0x6138,0x6179,0x6948,0x61f8]);
    W(oam,0xc0000000);W(oam+4,0);
    const portrait={box,rows:[7,11,22].map((id,i)=>({id,palette:{tag:id,descriptor:at(0x1000+8*i),source:at(0x1100+16*i),bytes:16},
        graphics:{descriptor:at(0x1050+8*i),source:at(0x1200+128*i),bytes:128}}))};
    return {rom,portrait,ctor,oam,tmpl,create,arena,sprite,H,W,at};
}
for(const shift of [0,0x200]){
    const q=mock(shift),p=api.prepare(q.rom,[q.portrait]);
    assert.equal(p.plans.length,1);const row=p.plans[0];
    assert.deepEqual([...p.oamSites.keys()],[q.ctor+98,q.ctor+100]);
    assert.deepEqual([...p.oamSites.values()].map(x=>[x.reg,x.hi]),[[1,true],[0,false]]);
    assert.equal(row.template,q.tmpl);assert.equal(row.oam,q.oam);assert.equal(row.spriteArena,q.arena);
    for(const mutate of [q=>q.W(q.oam,0x80000000),q=>q.W(q.oam+4,1),q=>q.H(q.ctor+98,0x6840),
        q=>q.H(q.sprite+216,0x6005),q=>q.W(q.at(0x870),0x03001100),
        q=>q.portrait.rows[0].graphics.source=q.oam,q=>q.portrait.rows[1].palette.tag=0]){
        const f=mock(shift);mutate(f);assert.equal(api.prove(f.rom,f.portrait),null);
    }
    assert.equal(api.prove(q.rom,q.portrait,p=>p===q.oam),null);
    if(process.argv.includes("--jvm")){
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),"portrait-oam-test-"));
        try{
            api.emit(dir,p.plans);
            const src=fs.readFileSync(path.join(dir,"NativePortraitOam.java"),"utf8").replace(/^package .*;\n/,""),
                file=path.join(dir,"Probe.java");
            fs.writeFileSync(file,`import java.util.*;
class Probe {
    public static void main(String[] args){
        for(int tag:new int[]{${row.tagChoices.join(",")}})for(int k=0;k<17;k++){
            Game g=new Game();int s=0x03007c00,t=${row.template},o=${row.oam},frame=0x02002000,tab=0x02005000;
            g.R[13]=s;g.R[8]=t;g.R[10]=12;g.R[7]=${row.spriteArena}+68*12;
            g.put(s+28,${row.fromCreator});g.put(s+32,0);g.put(s+40,t);g.put(s+44,2048);g.put(s+48,frame);g.put(s+52,${row.fromPortrait});
            g.put(t,tag<<16|65535);g.put(t+4,o);g.put(t+8,${row.anim});g.put(t+12,tab);g.put(t+16,${row.affine});g.put(t+20,${row.callback});
            for(int i=0;i<4;i++){g.put(tab+8*i,frame+2048*i);g.put(tab+8*i+4,2048|(i<<16));}
            switch(k){
                case 1:o+=4;break;
                case 2:g.put(t+8,0);break;
                case 3:g.put(t+16,0);break;
                case 4:g.put(t+20,0);break;
                case 5:g.put(t,0xffff);break;
                case 6:g.put(s+28,0);break;
                case 7:g.put(s+52,0);break;
                case 8:g.put(tab+16,frame+2048);break;
                case 9:g.put(tab+12,1024);break;
                case 10:g.put(t+12,t);break;
                case 11:g.ram.remove(tab+20);break;
                case 12:g.R[7]++;break;
                case 13:g.put(s+48,frame+4);break;
                case 14:g.put(s+32,1);break;
                case 15:g.put(s+44,256);break;
                case 16:g.put(s+40,t+4);break;
            }
            boolean owned=NativePortraitOam.matches0(g,t,o);
            if(owned!=(k==0))throw new AssertionError("scope "+k);
            if(owned&&(NativePortraitOam.word0(g,o,true)!=0||NativePortraitOam.word0(g,o,false)!=0xc0000000))
                throw new AssertionError("incorrect original OAM commit");
        }
    }
}
class Game {
    final Map<Integer,Integer> ram=new HashMap<>();final int[] R=new int[16];
    void put(int a,int v){ram.put(a,v);}
    boolean copyStackWordAvailable(int off){return ram.containsKey(R[13]+off);}
    int copyStackWord(int off){return ram.getOrDefault(R[13]+off,-1);}
    int readProvedCartWord(int p,int v){return v;}
}
`+src);
            execFileSync("java",[file],{stdio:"inherit"});
        }finally{fs.rmSync(dir,{recursive:true,force:true});}
    }
}
console.log("PASS two relocated portrait OAM paths, 16 structural rejections"+
    (process.argv.includes("--jvm")?"; 102 stock-template JVM ownership controls":""));
