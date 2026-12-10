"use strict";

// Original synthetic ARM7TDMI Thumb layouts; no game data or addresses.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const lower=require("../script-special-vars");
function fixture(shift){
    const ROM=0x08000000+shift,rom=Buffer.alloc(0x2400+shift),at=x=>ROM+x,
        put=(a,x)=>rom.writeUInt16LE(x,shift+a),word=(a,x)=>rom.writeUInt32LE(x,shift+a),
        seq=(a,...xs)=>xs.forEach((x,i)=>put(a+2*i,x)),
        bl=(a,p)=>{const off=p-a-4;seq(a,0xf000|off>>12&2047,0xf800|(off>>1&2047));},
        lit=(a,r,p)=>put(a,0x4800|r<<8|((p-((a+4)&~3))/4));
    seq(0x140,0xb510,0x1c04,0x7860,0x2801,0xd019);
    seq(0x194,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(0x1aa,0x290);put(0x290,0x4708);
    seq(0x300,0xb530,0x1c05);bl(0x304,0x370);seq(0x308,0x0400,0x0c00);
    bl(0x30c,0x420);seq(0x310,0x1c04,0x1c28);bl(0x314,0x370);
    seq(0x318,0x8020,0x2000,0xbc30,0xbc02,0x4708);
    seq(0x370,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    seq(0x420,0xb570,0x0400,0x0c04,0x1c26);lit(0x428,0,0x434);
    seq(0x42a,0x4284,0xd804,0x2000);word(0x434,0x3fff);
    seq(0x438,0x0420,0x2800,0xdb10);
    lit(0x460,0,0x474);lit(0x462,3,0x478);
    seq(0x464,0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708);
    word(0x474,at(0x900));word(0x478,0xffff8000);
    put(0x500,0xb500);bl(0x502,0x370);seq(0x506,0x0400,0x0b80);
    lit(0x50a,1,0x51c);put(0x50c,0x1841);lit(0x50e,0,0x520);
    seq(0x510,0x4281,0xd207,0x6808);bl(0x516,0x580);put(0x51a,0xe009);
    word(0x51c,at(0x920));word(0x520,at(0x950));seq(0x530,0x2000,0xbc02,0x4708);
    put(0x580,0x4700);
    word(0x640+4*7,at(0x301));word(0x640+4*9,at(0x501));
    word(0x90c,0x02006000);word(0x910,0x03002220);
    const rows=[];
    for(let i=0;i<2;i++){
        const offset=0x810+5*i;
        rom[shift+offset]=7;put(offset+1,0x8003+i);put(offset+3,123+i);
        rows.push({offset:at(offset),opcode:7,target:at(0x301),operands:[0x8003+i,123+i],runner:at(0x140),base:at(0x640),end:at(0x6c0)});
    }
    return {rom,rows,put,word,at};
}
const allow=()=>false;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"script-vars-jvm."));
const javac=process.env.JAVAC||"javac", haveJdk=spawnSync(javac,["-version"]).status===0;
function emittedTest(a,j){
    // Execute the emitted guard too when only a JRE/Node is installed.
    const src=lower.source(a.cells).split("\n");
    const entry=src.findIndex(s=>s.includes("static int read"));
    const body=src.slice(entry+1,-3).join("\n").replace(/int\[\] r|int c|int cursor/g,m=>"let "+m.split(" ").at(-1));
    const read=new Function("g","p","site",body);
    const R=[], c=0x02010000,sp=0x03007000,d=c-sp;
    R[1]=j.cell;R[4]=R[6]=j.id;R[5]=c;R[13]=sp;R[14]=j.link;
    const m=new Map([[24,j.caller],[d+8,j.cursor],[d+92,j.base],[d+96,j.end]]);
    let observed=0,overlay;
    const g={R,copyStackWord:i=>m.get(i)??-1,rw:()=>{observed++;return 17;},
        readProvedCartWord:(_,v)=>{observed++;return overlay??v;}};
    function check(v,p=j.cell,site=j.site){
        const prior=observed;
        assert.equal(read(g,p,site),v);assert.equal(observed,prior+1);
    }
    check(j.addr);overlay=999;check(999);check(17,j.cell+4);check(17,j.cell,j.site+2);
    for(const [index,wrong] of [[24,j.caller+2],[d+8,j.cursor+1],[d+96,j.end+4]]){
        const old=m.get(index);m.set(index,wrong);check(17);m.set(index,old);
    }
    for(const [r,wrong] of [[5,c+0x40000],[6,j.id+1],[14,j.link+2]]){
        const old=R[r];R[r]=wrong;check(17);R[r]=old;
    }
}
try{
    for(const shift of [0,0x180]){
        const {rom,rows,put,word,at}=fixture(shift),a=lower.prepare(rom,rows,allow);
        assert.equal(a.sites.size,1);
        assert.deepEqual([...a.approvedOffsets],rows.map(x=>x.offset));
        assert.deepEqual(a.cells.map(x=>x.addr),[0x02006000,0x03002220]);
        assert.equal(lower.prepare(rom,rows,undefined).cells.length,0);
        assert.equal(lower.prepare(rom,rows,()=>undefined).cells.length,0);
        assert.deepEqual([...lower.prepare(rom,rows,(p,n)=>{assert.equal(n,4);return p===at(0x90c)}).approvedOffsets],[rows[1].offset]);
        assert.equal(lower.prepare(rom,[rows[0],rows[0]],allow).cells.length,1);
        assert.equal(lower.prepare(rom,[{...rows[0],offset:rows[0].offset+1}],allow).cells.length,0);
        for(const [offset,bad,old] of [[0x512,0xd307,0xd207],[0x46a,0x6809,0x6808],[0x318,0x8000,0x8020]]){
            put(offset,bad);assert.equal(lower.prepare(rom,rows,allow).cells.length,0);put(offset,old);
        }
        for(const addr of [0x02006001,0x02040000,0x03008000,at(0x910)]){
            word(0x90c,addr);assert.deepEqual([...lower.prepare(rom,rows,allow).approvedOffsets],[rows[1].offset]);
        }
        word(0x90c,0x02006000);
        word(0x51c,at(0x90c));assert.equal(lower.prepare(rom,rows,allow).cells.length,0);
        lower.emit(dir,a.cells);
        const j=a.cells[0];
        emittedTest(a,j);
        if(!haveJdk)continue;
        fs.writeFileSync(path.join(dir,"Game.java"),`package com.gba2apk.game;
class Game {
    int[] R=new int[16];
    java.util.Map<Integer,Integer> m=new java.util.HashMap<>();
    int observed,overlay;
    int copyStackWord(int i){return m.getOrDefault(i,-1);}
    int rw(int a){observed++;return 17;}
    int readProvedCartWord(int a,int v){observed++;return overlay==0?v:overlay;}
    void seed(int d,int i,int v){m.put(d+i,v);}
    void check(int p,int site,int y){
        int prior=observed;
        if(NativeScriptSpecialVars.read(this,p,site)!=y||observed!=prior+1)throw new AssertionError();
    }
    public static void main(String... args){
        Game g=new Game(); int[] r=g.R; int p=${j.cell},site=${j.site};
        r[1]=p;r[4]=r[6]=${j.id};r[5]=0x02010000;r[13]=0x03007000;r[14]=${j.link};
        int d=r[5]-r[13];g.seed(0,24,${j.caller});g.seed(d,8,${j.cursor});
        g.seed(d,92,${j.base});g.seed(d,96,${j.end});
        g.check(p,site,${j.addr});
        g.overlay=999;g.check(p,site,999);
        g.check(p,site+2,17);g.check(p+4,site,17);
        int link=r[14];r[14]+=2;g.check(p,site,17);r[14]=link;
        g.seed(d,8,${j.cursor}+1);g.check(p,site,17);g.seed(d,8,${j.cursor});
        r[6]++;g.check(p,site,17);r[6]--;
        r[5]+=0x40000;g.check(p,site,17);r[5]-=0x40000;
        g.seed(0,24,${j.caller}+2);g.check(p,site,17);g.seed(0,24,${j.caller});
        g.seed(d,96,${j.end}+4);g.check(p,site,17);
    }
}`);
        execFileSync(javac,["-d",dir,path.join(dir,"Game.java"),path.join(dir,"NativeScriptSpecialVars.java")],{stdio:"inherit"});
        execFileSync(process.env.JAVA||"java",["-cp",dir,"com.gba2apk.game.Game"],{stdio:"inherit"});
    }
}finally{fs.rmSync(dir,{recursive:true,force:true});}
console.log("special-variable native scope: two relocated fixtures and emitted guards pass" + (haveJdk?" including Java/JVM":" (no javac; guard evaluated in Node)"));
