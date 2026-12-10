"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{nameCopy,nameSource,languageCopy,languageSource}=require("../script-starter-give");
const R=0x08000000;
function make(bias){
    const rom=Buffer.alloc(0x2800),at=p=>R+bias+p,idx=p=>bias+p,
        H=(p,...a)=>a.forEach((v,i)=>rom.writeUInt16LE(v,idx(p)+i*2)),
        W=(p,v)=>rom.writeUInt32LE(v,idx(p)),B=(p,...v)=>v.forEach((n,i)=>rom.writeUInt8(n,idx(p)+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));};
    const handler=0x200,award=0x400,create=0x600,box=0x800,site=box+0x80,
        setter=0xa00,boxSetter=0xc00,fn=0xe00,base=0x1000,species=[1,4,7];
    H(handler,0xb570,0x464e,0x4645,0xb460,0xb082,0x1c04);L(handler+96,award);
    H(award,0xb5f0,0x4647,0xb480,0xb085);L(award+54,create);
    H(create,0xb5f0,0x4647,0xb480,0xb087);L(create+66,box);L(create+76,setter);
    H(box,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07);
    H(site,0x4668,0x89c1);L(site+4,fn);H(site+8,0x1c38,0x2102,0x466a);L(site+14,boxSetter);
    H(setter+324,0x1c18,0x1c21);L(setter+328,boxSetter);H(setter+332,0xbc10,0xbc01,0x4700);
    H(boxSetter,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14);
    const language=0x1401,dispatch=0x1500,leaf=0x1680;
    const load=(a,r,d)=>{H(a,0x4800|(r<<8)|7);W(((a+4)&~3)+28,at(d));};
    load(site+18,2,language);H(site+20,0x1c38,0x2103);L(site+24,boxSetter);B(language,5,8);
    H(boxSetter+128,0x4650,0x2850,0xd900,0xe2c0,0x0080);load(boxSetter+138,1,dispatch);
    H(boxSetter+140,0x1840,0x6800,0x4687);W(dispatch+12,at(leaf));H(leaf,0x7820,0x74b8,0xe003);
    H(fn,0xb5f0,0x1c06,0x0409,0x0c0d,0x2100,0x20ce,0x0040,0x4684,0x4f02,0x200b,0x4368,0x19c3,0x1c32,0xe004);
    W(fn+28,at(base));
    H(fn+32,0x3301,0x3201,0x3101,0x1874,0x2909,0xdc09,0x4565,0xd902,0x19c8,0x7800,0xe000,
        0x7818,0x7010,0x7820,0x28ff,0xd1ef,0x20ff,0x7020,0xbcf0,0xbc01,0x4700);
    B(base+11,14,17,255,253);
    B(base+44,1,2,3,4,5,6,7,8,9,10,255);
    B(base+77,56,42,11,255);
    const q={kind:"starter-give-native",species,targets:[at(handler)+1],records:[{target:at(handler)+1}],
        native:{box:at(box),create:at(create),give:at(award)}};
    return {rom,at,H,L,B,q,site,setter,fn,base,boxSetter,language,dispatch,leaf,W};
}
const plans=[],languages=[];
for(const bias of [0,0x500]){
    const f=make(bias),p=nameCopy(f.rom,f.q);
    t.ok(p);t.equal(p.site,f.at(f.fn+54));t.deepEqual(p.rows.map(x=>x.bytes.length),[3,10,4]);plans.push(p);
    const l=languageCopy(f.rom,f.q,p);t.equal(l.site,f.at(f.leaf));t.equal(l.value,5);languages.push(l);
    for(const mutate of [x=>x.H(x.site+22,0x2102),x=>x.H(x.leaf+2,0x74f8),
        x=>x.W(x.dispatch+12,x.at(x.leaf+2)),x=>x.B(x.language,0),x=>x.L(x.site+24,x.boxSetter+2)]){
        const x=make(bias);mutate(x);t.equal(languageCopy(x.rom,x.q,nameCopy(x.rom,x.q)),null);
    }
    for(const mutate of [f=>f.H(f.fn+18,0x200c),f=>f.H(f.fn+40,0x290a),f=>f.H(f.site+2,0x8981),
        f=>f.L(f.setter+328,f.boxSetter+2),f=>f.B(f.base+11,253),f=>f.B(f.base+54,42),
        f=>f.q.species[0]=413,f=>f.q.species[2]=f.q.species[0]]){
        const b=make(bias);mutate(b);t.equal(nameCopy(b.rom,b.q),null,mutate.toString());
    }
}
if(process.argv.includes("--jvm")){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"species-name-fixture-"));
    try{
        const cases=plans.map((p,i)=>`test(${i},${p.base},${p.returns.join(",")});testLang(${i},${languages[i].source},${languages[i].returns.join(",")});`).join("");
        fs.writeFileSync(path.join(dir,"Probe.java"),`class Game {
            int[] R=new int[16], stack=new int[196];int id,reads;
            boolean copyStackWordAvailable(int p){return p>=0&&p<stack.length;}
            int copyStackWord(int p){return stack[p];}
            int ldrh(int p){if(p!=R[13]+34)throw new AssertionError();return id;}
            int rb(int p){return 0xa7;}
            int readProvedCartByte(int p,int b){reads++;return b;}
        }
        public class Probe {
          ${nameSource(plans)}
          ${languageSource(languages)}
          static void testLang(int i,int p,int a,int b,int c,int d){
            Game g=new Game();int[] r=g.R;r[13]=0x03007000;r[14]=g.stack[28]=a;
            g.stack[92]=b;g.stack[144]=c;g.stack[188]=d;r[10]=3;r[3]=r[7]=0x02002000;r[2]=r[4]=p;
            check(language(g,p,i),5);check(language(g,p,1-i),167);
            r[10]++;check(language(g,p,i),167);r[10]--;
            check(language(g,p+1,i),167);g.stack[144]++;check(language(g,p,i),167);g.stack[144]--;
            r[3]+=1;check(language(g,p,i),167);check(g.reads,1);
          }
          static void check(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
          static void cursor(Game g,int row,int i){int[] r=g.R;r[3]=row+i;r[1]=i;r[2]=r[4]=r[6]+i;}
          static void test(int k,int base,int a,int b,int c,int d){
            Game g=new Game();int[] r=g.R;
            r[13]=0x03007000;r[6]=r[13]+20;r[7]=base;r[14]=g.stack[16]=a;r[12]=412;
            g.stack[80]=b;g.stack[132]=c;g.stack[176]=d;r[5]=g.id=1;
            cursor(g,base+11,0);check(name(g,r[3],k),14);check(name(g,r[3],1-k),167);
            cursor(g,base+11,2);check(name(g,r[3],k),255);
            cursor(g,base+11,3);check(name(g,r[3],k),167);
            cursor(g,base+22,0);check(name(g,r[3],k),167);
            cursor(g,base+11,1);r[4]++;check(name(g,r[3],k),167);r[4]--;
            r[14]--;check(name(g,r[3],k),167);r[14]++;
            g.stack[132]++;check(name(g,r[3],k),167);g.stack[132]--;
            g.id++;check(name(g,r[3],k),167);g.id--;
            check(name(g,r[3],k),17);
            r[5]=g.id=4;cursor(g,base+44,9);check(name(g,r[3],k),10);
            cursor(g,base+44,10);check(name(g,r[3],k),167);
            check(g.reads,4);
          }
          public static void main(String[] a){${cases}}
        }`);
        execFileSync("javac",[path.join(dir,"Probe.java")],{stdio:"inherit"});
        execFileSync("java",["-cp",dir,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{force:true,recursive:true});}
}
console.log("PASS two relocated species-name copy receipts, 16 name and 10 language structural denials, no adjacent or EOS-padding byte publication"+
    (process.argv.includes("--jvm")?"; 40 JVM guarded byte assertions":""));
