"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const api=require("../bgr555-partial-palette"),ROM=0x08000000;
const loads=[[16,0x8816],[82,0x8857],[140,0x8896],[202,0x88d6],[264,0x8916],[324,0x8956],[384,0x8996],[440,0x89d4]];
for(let i=0;i<2;i++){
    const p=0x180+i*0x60,leaf=0x500+i*0x40,base=0x900+i*0x40,pool=p+0x40,b=Buffer.alloc(0x1500);
    const h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v,a),write=(a,vals)=>vals.forEach((v,j)=>h(a+2*j,v));
    write(p,[0x43fa,0x17d2,0x403a,0x0133,0x0212,0x18d2,0x4b00|((pool-((p+16)&~3))>>2),
        0x0052,0x18d2,0x2100,0x2305,0x0020,0x9500]);
    const bl=p+26,d=(leaf-bl-4)>>1;write(bl,[0xf000|(d>>11&2047),0xf800|(d&2047)]);w(pool,ROM+base);
    write(leaf,[0x0100,0xb5f0,0x1840,0x241f,0x21a0,0x0027,0x0489,0x468c,0x8816,0x9905,0x4037,0x10c9]);
    loads.forEach(([d,v])=>h(leaf+d,v));write(leaf+496,[0xbcf0,0xbc01,0x4700]);
    for(let r=0;r<32;r++)for(let c=1;c<16;c++)h(base+r*32+c*2,100*r+7*c+i);
    const scan=buf=>api.partialBgr555(buf,[]),result=scan(b);
    assert.equal(result.plans.length,1);
    for(const q of [p,leaf+82,leaf+440,leaf+496,base+32+1,base+1023]){
        const bad=Buffer.from(b);bad[q]^=0x80;assert.equal(scan(bad).sites.size,0);
    }
    const near=Buffer.from(b);near[base+1024]=17;assert.deepEqual(scan(near),result);
    const dir=process.argv[2]&&path.join(process.argv[2],String(i));
    if(!dir)continue;
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,"Tint.java"),`
class Program {static final boolean NO_CARTRIDGE=true;}
class Game {int[] R=new int[16];int row,bank;
 int rw(int a){if(a==R[13]+8)return row;if(a==R[13]+12)return bank;throw new AssertionError(a);}
}
class Tint {
 ${loads.map(([d,v],j)=>{
    const s=result.sites.get(ROM+leaf+d);
    return `static boolean f${j}(Game g){int[] R=g.R;if(${s.guard}){${s.assignment}return true;}return false;}`;
 }).join("\n ")}
 static void ok(boolean p){if(!p)throw new AssertionError();}
 public static void main(String...args){Game g=new Game();int[] r=g.R;
  r[13]=0x03006000;r[14]=${(ROM+bl+4)|1};
  for(int bank=-1;bank<=1;bank++)for(int i=0;i<16;i++){
   int row=i+(bank<0?0:16*bank);g.row=i;g.bank=bank;r[2]=${ROM+base}+32*row;
   ${loads.map(([_,v],j)=>`ok(f${j}(g)&&r[${v&7}]==${j===0?"0":`100*row+${7*j+i}`});`).join("\n   ")}
  }
  r[2]+=32;ok(!f0(g));r[2]-=32;g.bank=2;ok(!f0(g));
  g.bank=1;r[14]+=2;ok(!f0(g));r[14]-=2;r[13]=0x04000000;ok(!f0(g));
 }
}
`);
}
console.log("PASS tint row pair, relocated halfword loads and exact producer guards");
