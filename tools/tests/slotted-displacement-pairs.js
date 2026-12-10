"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const scan=require("../bounded-scalar-fields").kickTables,ROM=0x08000000;
for(let i=0;i<2;i++){
    const q=0x180+i*0x40,p=0x420+i*0x80,shape=0x680+8*i,table=0x1200+i*0x200,sw=0x1100+i*0x20,
        b=Buffer.alloc(0x1600),h=(q,n)=>b.writeUInt16LE(n,q),w=(q,n)=>b.writeUInt32LE(n,q),
        seq=(q,a)=>a.forEach((v,j)=>h(q+2*j,v)),
        lit=(q,r,at,value)=>{h(q,0x4800|r<<8|((at-((q+4)&~3))>>2));w(at,value);},
        call=(q,d)=>{let v=(d-q-4)>>1;seq(q,[0xf000|((v>>11)&2047),0xf800|(v&2047)]);};
    seq(q,[0,0x58c3,0xb5f0,0x4657,0x464e,0x4645,0x46de,0x4698,0,0xb5e0,0x58c7,0x4643,4,14,0xb089]);
    lit(q,3,q+0xc0,shape+20);lit(q+16,3,q+0xc4,shape+4);
    seq(q+52,[0x2b01,0xd800|((0x90-58)>>1),0,0x009b,0x58d3,0x469f]);lit(q+56,2,q+0xc8,ROM+sw);
    [0x70,0x80].forEach((d,k)=>{w(sw+4*k,ROM+q+d);h(q+d,0x2001+k);});
    h(q+0x90,0x4770);
    seq(p,[0,0x58e3,0x425a,0x415a,0x4694,0x0ff2,0x0090,0x1880,0x4662,0,0x4689,
        0x00bb,0x19db,0x0092,0x00c0,0x005b,0x4462,0x181f,0x0112,0x18bf,0x189b,0x567f,0x181b,0x4499,0x46b8]);
    lit(p,3,p+224,shape);lit(p+18,1,p+228,ROM+table);
    seq(p+50,[0x464b,0x2701,0x57df,0x4641,0x002b,0x003a,0x0020]);
    const target=0x390;h(target,0x4770);call(p+64,target);
    const arms=[80,114,148,182];
    arms.forEach((d,j)=>{
        seq(p+d,[0x464b,0x789b+128*j,0x061b,0x161b,0x4698,0x2703+2*j,0x464b,0x57df]);
        if(j<3){seq(p+d+16,[0x4641,0x002b,0x003a,0x0020]);call(p+d+24,target);}
    });
    const offsets=Array.from({length:25},(_,n)=>[n%5-2,Math.floor(n/5)-2]).filter(([x,y])=>x||y);
    const rows=Array.from({length:16},(_,i)=>[0,0,...Array.from({length:4},(_,j)=>offsets[(i+5*j)%24]).flat()]);
    b.set(rows.flat().map(v=>v&255),table);
    const plan=scan(b);assert.equal(plan.size,10);
    for(const at of [q+20,p+42,p+82,p+196,p+224,table]){
        const bad=Buffer.from(b);bad[at]^=0x80;assert.equal(scan(bad).size,0);
    }
    const next=Buffer.from(b);next[table+160]=0xff;assert.deepEqual(scan(next),plan);
    if(!process.argv[2])continue;
    const d=path.join(process.argv[2],String(i));fs.mkdirSync(d,{recursive:true});
    fs.writeFileSync(path.join(d,"Kick.java"),`
class Program {static boolean NO_CARTRIDGE=true;}
class Game {int[] R=new int[16];int kind,rot;
 int rw(int p){if(p==R[4]+${shape})return kind;if(p==R[4]+${shape+4})return rot;throw new AssertionError();}}
class Kick {
${[...plan.values()].map(({guard,assignment},i)=>`static boolean f${i}(Game g){int[] R=g.R;if(${guard}){${assignment}return true;}return false;}`).join("\n")}
 static void yes(boolean x){if(!x)throw new AssertionError();}
 public static void main(String...args){Game g=new Game();int[] r=g.R;int base=${ROM+table};r[4]=0x02003000;
 int[][] offsets={${rows.map(v=>"{"+v.join(",")+"}").join(",")}};
 for(int n=0;n<16;n++){
   g.rot=n%4;g.kind=n<8?1:0;r[6]=(n&4)==0?1:-1;r[1]=r[9]=base;r[3]=r[7]=10*n;
   yes(f0(g)&&r[7]==offsets[n][0]);
   r[3]=r[9]=base+10*n;r[7]=1;yes(f1(g)&&r[7]==offsets[n][1]);
   ${Array.from({length:4},(_,j)=>`r[3]=r[9];yes(f${2+2*j}(g)&&r[3]==(offsets[n][${2+2*j}]&255));r[3]=r[9];r[7]=${3+2*j};yes(f${3+2*j}(g)&&r[7]==offsets[n][${3+2*j}]);`).join("\n")}
 }
 r[3]=r[9];r[7]=8;yes(!f9(g));r[7]=9;r[3]++;yes(!f9(g));
 r[3]=r[9];g.rot=4;yes(!f9(g));g.rot=3;r[4]=0x04000000;yes(!f9(g));
 }}
`);
}
console.log("PASS two relocation families, sixteen displacement rows, ten signed/unsigned loads, strict negatives");
