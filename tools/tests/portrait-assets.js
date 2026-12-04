"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),api=require("../portrait-assets");
const ROM=0x08000000;
function make(shift){
    const rom=Buffer.alloc(0x7000),at=x=>ROM+shift+x,H=(a,v)=>rom.writeUInt16LE(v,a-ROM),
        W=(a,v)=>rom.writeUInt32LE(v>>>0,a-ROM),B=(a,v)=>rom.writeUInt8(v,a-ROM);
    const hw=(p,a)=>a.forEach((v,i)=>H(p+2*i,v)),bl=(p,q)=>{
        const d=q-p-4;H(p,0xf000|((d>>12)&2047));H(p+2,0xf800|((d>>1)&2047));
    },lit=(p,r,q,v)=>{const d=(q-((p+4)&~3))/4;assert.ok(Number.isInteger(d)&&d>=0&&d<256);
        H(p,0x4800|(r<<8)|d);W(q,v);};
    const cmd=at(0x200),show=at(0x400),box=at(0x520),adapt=at(0x600),bridge=at(0x680),sprite=at(0x720),
        palette=at(0x8c0),set=at(0x980),loader=at(0xa20),swi=at(0xab0),leaf=at(0xb00),
        front=at(0xb40),decoder=at(0xc20),normal=at(0xe00),shiny=at(0xf00),frontBank=at(0x1000),
        pSrc=at(0x1200),gSrc=at(0x2000),scratch=0x02002500,ids=[3,8,17];
    hw(cmd,[0xb530,0x1c05]);bl(cmd+4,leaf);hw(cmd+8,[0x0400,0x0c00]);bl(cmd+12,leaf);
    hw(cmd+16,[0x1c04,0x0424,0x0c24,0x68a8,0x7801,0x3001,0x60a8,0x7802,0x3001,0x60a8,0x1c20]);
    bl(cmd+38,show);hw(cmd+42,[0x1c20,0x2100]);bl(cmd+46,leaf);hw(cmd+50,[0x2000,0xbc30,0xbc02,0x4708]);
    hw(show,[0xb5f0,0x4647,0xb480,0x0400,0x0c00,0x4680,0x0609,0x0e0f,0x0612,0x0e16]);
    lit(show+44,4,show+196,leaf|1);bl(show+48,leaf);
    hw(show+52,[0x0600,0x0e00,0x28ff,0xd149,0x04f9,0x20a0,0x0380,0x1809,0x1409,0x04f2,0x1812,0x1412,0x4640,0x2300]);
    bl(show+80,box);hw(show+84,[0x1c05,0x062d,0x0e2d,0x1c20,0x2150]);bl(show+94,leaf);
    hw(show+104,[0x1c38,0x1c31,0x2208,0x2308]);bl(show+112,leaf);lit(show+116,1,show+200,0x03001000);
    hw(box,[0xb530,0xb084,0x0400,0x0c00,0x2380,0x021b,0x0409,0x1409,0x9100,0x0412,0x1412,0x9201,0x2100,0x9102]);
    lit(box+28,1,box+100,normal);hw(box+30,[0x00c4,0x1864,0x88a1,0x9103,0x2100,0x1c1a,0x2301]);bl(box+44,adapt);
    hw(box+48,[0x0400,0x0c05,0x88a0]);bl(box+54,leaf);hw(box+58,[0x3010,0x0600,0x0e00]);bl(box+64,leaf);
    hw(box+90,[0xb004,0xbc30,0xbc02,0x4708]);
    hw(adapt,[0xb5f0,0x4647,0xb480,0xb085,0x9c0b,0x9d0c,0x9e0d,0x9f0e,0x0400,0x0c00,0x061b,0x0e1b,0x0636,0x0e36,
        0x043f,0x0c3f,0x0424,0x1424,0x9400,0x042d,0x142d,0x9501,0x9602,0x9703,0x2400,0x9404]);
    bl(adapt+52,bridge);hw(adapt+56,[0x0400,0x0c00,0xb005]);
    hw(bridge,[0xb5f0,0x464f,0x4646,0xb4c0,0xb086,0x9c0d,0x9d0e,0x9e0f,0x9f10,0x46b8,0x9f11,0x46b9]);
    hw(bridge+64,[0x4644,0x9403,0x2400,0x9404,0x9705]);bl(bridge+74,sprite);
    hw(sprite,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb08c,0x9103,0x9204]);
    hw(sprite+116,[0x2080,0x0180]);bl(sprite+120,leaf);hw(sprite+124,[0x1c07,0x2f00]);
    hw(sprite+160,[0x4649,0x9100,0x9501,0x9802,0x9904,0x9a05,0x1c3b]);bl(sprite+174,front);
    hw(sprite+258,[0x4652,0x9200,0x4648,0x9001,0x9802,0x9903,0x9a04,0x9b08]);bl(sprite+274,palette);
    hw(palette,[0xb5f0,0x4647,0xb480,0x1c0f,0x4690,0x9906,0x9a07,0x0400,0x0c04,0x1c26,0x061b,0x0e1d,
        0x46ac,0x0409,0x0c0b,0x1c19,0x0612,0x2a00,0xd11e]);
    lit(palette+38,0,palette+168,0xffff);hw(palette+40,[0x4283,0xd10f]);hw(palette+78,[0x8043,0x1c20,0x1c39,0x4642]);
    bl(palette+86,set);bl(palette+90,loader);
    hw(set,[0xb510,0x0400,0x0c04,0x0c08]);lit(set+8,3,set+56,0xffff);
    hw(set+10,[0x4019,0x4048,0x0c11,0x4048,0x401a,0x4050,0x2807,0xd906,0x00e0]);
    lit(set+28,1,set+60,normal);H(set+30,0xe005);H(set+40,0x00e0);
    lit(set+42,1,set+64,shiny);hw(set+44,[0x1840,0xbc10,0xbc02,0x4708]);
    hw(loader,[0xb530,0xb082,0x1c05,0x6828]);lit(loader+8,4,loader+44,scratch);H(loader+10,0x1c21);
    bl(loader+12,swi);hw(loader+16,[0x9400,0x88aa]);lit(loader+20,1,loader+48,0xffff0000);
    hw(loader+22,[0x9801,0x4008,0x4310,0x9001,0x4668]);bl(loader+32,leaf);hw(loader+36,[0xb002,0xbc30,0xbc01,0x4700]);
    hw(front,[0xb5f0,0xb081,0x1c0e,0x1c1d,0x9b06,0x9907,0x0400,0x0c04,0x1c27,0x0612,0x0e12,0x061b,
        0x0609,0x0e09,0x1c08,0x2b00,0xd128,0x2a00,0xd00c,0x2900,0xd104,0x00e0]);
    lit(front+44,1,front+48,frontBank);H(front+46,0xe00b);
    hw(front+72,[0x1840,0x9200,0x1c29,0x1c22,0x1c33]);bl(front+82,decoder);
    hw(decoder,[0xb5f0,0x4647,0xb480,0x1c06,0x1c0c,0x1c17,0x1c1d,0x9806,0x0600,0x0e00,0x4680,0x2fc9,0xd130]);
    hw(decoder+124,[0x20ce,0x0040,0x4287,0xdd07]);hw(decoder+148,[0x6830,0x1c21]);
    bl(decoder+152,swi);hw(decoder+156,[0x1c20,0x1c39]);hw(swi,[0xdf11,0x4770]);
    function lz(p,n,id){
        W(p,0x10|(n<<8));for(let i=0,off=p+4;i<n;i+=8){
            B(off++,0);for(let j=0;j<8;j++)B(off++,(id+i+j)&63);
        }
    }
    for(const [i,id] of ids.entries()){
        const p=pSrc+0x80*i, g=gSrc+0xa00*i,pr=normal+8*id,gr=frontBank+8*id;
        W(pr,p);H(pr+4,id);H(pr+6,0);W(gr,g);H(gr+4,2048);H(gr+6,id);lz(p,32,id);lz(g,2048,id);
    }
    return {rom,input:{command:cmd|1,selectors:ids},ids,H,W,B,normal,shiny,frontBank,pSrc,gSrc,box,sprite,loader,scratch,swi,decoder,set,front};
}
for(const shift of [0,0x200]){
    const x=make(shift),a=api.prepare(x.rom,[x.input]);
    assert.equal(a.plans.length,1);const p=a.plans[0];
    assert.equal(a.sites.size,5);assert.ok(a.sites.has(x.box+34)&&a.sites.has(x.loader+6)&&a.sites.has(x.decoder+148));
    assert.equal(a.swis.get(x.swi),"NativePortraitAssets.unpack0(g)");
    assert.deepEqual(p.rows.map(r=>[r.id,r.palette.decoded.length,r.graphics.decoded.length]),x.ids.map(id=>[id,32,2048]));
    if(process.argv.includes("--jvm")){
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),"portrait-resource-proof-"));
        try{
            api.emit(dir,a.plans);
            const java=fs.readFileSync(path.join(dir,"NativePortraitAssets.java"),"utf8").replace(/^package .*;\n/,""),l=p.links;
            const file=path.join(dir,"Probe.java");
            fs.writeFileSync(file,`import java.util.*;
class Probe {
    public static void main(String[] args){
        int[] ids={${x.ids.join(",")}}, pals={${p.rows.map(r=>r.palette.descriptor).join(",")}},
            tiles={${p.rows.map(r=>r.graphics.descriptor).join(",")}},pSrc={${p.rows.map(r=>r.palette.source).join(",")}},
            pEnd={${p.rows.map(r=>r.palette.end).join(",")}},gSrc={${p.rows.map(r=>r.graphics.source).join(",")}},
            gEnd={${p.rows.map(r=>r.graphics.end).join(",")}};
        for(int i=0;i<3;i++)for(int mode=0;mode<21;mode++){
            Game g=new Game();int[] r=g.R; int id=ids[i],d=${p.scratch},p=pals[i],tile=tiles[i];
            r[0]=id;r[4]=p;g.stack.put(24,${l.box});
            if(mode==1)g.stack.remove(24);
            if(mode==2)r[0]++;
            if(mode<=2)check(NativePortraitAssets.box0(g,false)==(mode==0?id:-2),mode);
            if(mode==3||mode==4){
                g.stack.put(12,mode==3?id:id+1);check(NativePortraitAssets.box0(g,true)==(mode==3?id:-2),mode);
            }
            r[14]=${l.paletteSwi};r[0]=pSrc[i];r[1]=d;r[4]=d;r[5]=p;
            g.stack.clear();g.stack.put(16,${l.loader});g.stack.put(40,${l.palette});
            if(mode==5)g.stack.put(40,0);
            if(mode==6)r[14]++;
            if(mode==7)r[0]++;
            if(mode==8)r[1]+=4;
            if(mode==9)r[5]+=8;
            if(mode==10)g.stack.remove(16);
            if(mode>=5&&mode<=11){
                if(mode==5||mode==10||mode==9)check(NativePortraitAssets.palette0(g,false)==-4&&
                    NativePortraitAssets.palette0(g,true)==-2,mode);
                if(mode==11)check(NativePortraitAssets.palette0(g,false)==pSrc[i]&&NativePortraitAssets.palette0(g,true)==id,mode);
                check(NativePortraitAssets.unpack0(g)==(mode==11),mode);
                if(mode==11)g.verify(id,32,pEnd[i],d);else check(g.writes==0,mode);
            }
            g.stack.clear();g.stack.put(20,${l.front});g.stack.put(44,${l.decode});
            r[14]=${l.graphicsSwi};r[0]=gSrc[i];r[1]=0x02008000;r[4]=r[1];r[5]=0x8000;r[6]=tile;r[7]=id;r[8]=1;
            if(mode==12)r[14]=${l.paletteSwi};
            if(mode==13)r[0]++;
            if(mode==14)r[1]+=4;
            if(mode==15)r[1]=r[4]=0x0203f000;
            if(mode==16)r[5]=0;
            if(mode==17)r[7]++;
            if(mode==18)r[8]=0;
            if(mode==19)g.stack.remove(44);
            if(mode>=12){
                if(mode>=16&&mode<=19)check(NativePortraitAssets.graphics0(g)==-4,mode);
                if(mode==20)check(NativePortraitAssets.graphics0(g)==gSrc[i],mode);
                check(NativePortraitAssets.unpack0(g)==(mode==20),mode);
                if(mode==20)g.verify(id,2048,gEnd[i],0x02008000);else check(g.writes==0,mode);
            }
        }
    }
    static void check(boolean b,int mode){if(!b)throw new AssertionError("mode "+mode);}
}
class Game {
    int writes; int[] R=new int[16]; int[] data;
    final Map<Integer,Integer> stack=new HashMap<>();
    boolean copyStackWordAvailable(int off){return stack.containsKey(off);}
    int copyStackWord(int off){return stack.getOrDefault(off,-1);}
    int ldrh(int p){return -2;}
    int rw(int p){return -4;}
    int readProvedCartHalf(int p,int v){return v;}
    int readProvedCartWord(int p,int v){return v;}
    void installBiosDecoded(int s,int d,int info,int end,int dEnd,int z,boolean rle,boolean half,boolean clear,String[] chunks){
        if(R[0]!=s||R[1]!=d||R[3]!=0||info!=0||dEnd!=z||rle||half||!clear)throw new AssertionError("BIOS contract");
        data=new int[dEnd-d];int off=0;
        for(String c:chunks)for(int j=0;j<c.length();j+=2)data[off++]=Integer.parseInt(c.substring(j,j+2),16);
        if(off!=data.length)throw new AssertionError("length");
        R[0]=end;R[1]=dEnd;writes++;
    }
    void verify(int id,int len,int sourceEnd,int dest){
        if(writes!=1||data.length!=len||R[0]!=sourceEnd||R[1]!=dest+len)throw new AssertionError("ended state");
        for(int i=0;i<len;i++)if(data[i]!=((id+i)&63))throw new AssertionError("pixel/palette byte "+i);
    }
}
`+java);
            execFileSync("java",[file],{stdio:"inherit"});
        }finally{fs.rmSync(dir,{recursive:true,force:true});}
    }
    for(const sabotage of [
        f=>f.H(f.normal+8*f.ids[0]+4,0),f=>f.H(f.normal+8*f.ids[0]+6,1),
        f=>f.W(f.normal+8*f.ids[0],f.normal),f=>f.B(f.pSrc+6,0xff),
        f=>f.W(f.pSrc,0x1010),f=>f.H(f.box+34,0x88a2),f=>f.H(f.set+22,0x2808),
        f=>f.H(f.frontBank+8*f.ids[0]+4,0x400),f=>f.H(f.swi,0xdf12)
    ]){
        const f=make(shift);sabotage(f);assert.equal(api.prove(f.rom,f.input),null);
    }
    assert.equal(api.prove(x.rom,x.input,(a)=>a===x.pSrc),null);
    const paletteOnly=make(shift);paletteOnly.H(paletteOnly.decoder+148,0x6831);
    assert.equal(api.prepare(paletteOnly.rom,[paletteOnly.input]).sites.size,4);
}
console.log("PASS indexed palette/front portrait proofs, 2 relocations, 20 structural rejection controls"+
    (process.argv.includes("--jvm")?"; 126 emitted JVM controls for exact tag/bounds/return paths":""));
