"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {prepare}=require("../thumb-enum-tables"),{translateThumb}=require("../arm"),ROM=0x08000000;
function fixture(shift,odd){
    const r=Buffer.alloc(0x1400),a=n=>ROM+n+shift,h=(n,v)=>r.writeUInt16LE(v,n+shift),w=(n,v)=>r.writeUInt32LE(v>>>0,n+shift);
    const seq=(n,ops)=>ops.forEach((v,j)=>{if(v!==null)h(n+2*j,v);});
    const lit=(p,d,slot,v)=>{const k=(a(slot)-((a(p)+4)&~3))/4;assert(Number.isInteger(k)&&k>=0&&k<=255);h(p,0x4800|d<<8|k);w(slot,v);};
    const bl=(p,d)=>{const n=d-p-4;h(p,0xf000|n>>12&2047);h(p+2,0xf800|n>>1&2047);};
    const f=0x240,p=f+48,q=0x400,base=0x820+odd;
    seq(f,[0xb530,0x0600,0x0e00,0x0612,0x0e12,0x1c0b,0x3329,0x2500,0x575d,0x8c4c,
        null,0x1b64,0x881b,0x18e4,0x3408,0x23ff,0x401c,0x0924,0x2310,0x1b1b,0x045b]);
    seq(p-4,[0x1900,0x0c1b,0x7800,0x181b,0x18d2,0x3143,0x700a,0xbc30,0xbc01,0x4700]);
    lit(f+20,3,0x2c0,0x02018000);lit(p-6,4,0x2c4,a(base));
    seq(q-8,[0x7ad0,0x0900,0x1c21,0x2201]);bl(q,f);
    const cells=Array.from({length:16},(_,i)=>(i*37+odd*71+113)&255);
    for(const [i,v] of cells.entries())r[base+shift+i]=v;
    return {r,shift,base:a(base),site:a(p),p,q,slots:[0x2c0+shift,0x2c4+shift],cells};
}
const fixtures=[fixture(0,0),fixture(0x200,1)];
for(const f of fixtures){
    const {sites}=prepare(f.r);assert.equal(sites.size,1);f.body=sites.get(f.site);
    assert(f.body);assert.equal(f.body.match(/R\[0\]==/g).length,16);assert.equal(f.body.match(/g\.rb/g).length,1);
    assert.equal(translateThumb(0x7800,f.site),"R[0] = (uint32_t)gba_rb((R[0] + 0));");
    assert.match(translateThumb(0x8800,f.site),/gba_ldrh/);
    const changes=[
        [f.p,0x8800],[f.p,0x5e00],[f.p,0x6800],[f.p,0x7801], // unsigned half, signed half, word, wrong destination
        [f.p+2,0x1812],[f.q-6,0x0880],[f.q+2,0x46c0], // changed consumer, shift, or missing native caller
    ];
    for(const [at,op] of changes){
        const bad=Buffer.from(f.r);bad.writeUInt16LE(op,at+f.shift);
        assert.equal(prepare(bad).sites.has(f.site),false,at.toString(16));
    }
    const bad=Buffer.from(f.r);bad.writeUInt32LE(ROM+bad.length-15,f.slots[1]);assert.equal(prepare(bad).sites.has(f.site),false);
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-nibble-lookup."));
    try{
        const raw=translateThumb(0x7800,fixtures[0].site).replace("(uint32_t)gba_rb","g.rb");
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
  static int baseline(Game g,int a){int[] R={a};${raw}return R[0];}
  static int detached(int k,Game g,int a){int[] R={a};switch(k){
    ${fixtures.map(({body},k)=>`case ${k}: ${body} return R[0];`).join("\n")}
    default:throw new AssertionError();}}
  static int output(int correction,int state,int add){return (state+add+correction)&255;}
  public static void main(String[] args){
    int[][] tables={${fixtures.map(f=>"{"+[f.base,...f.cells].join(",")+"}").join(",")}};
    int ordinary=0,even=0,odd=0;
    for(int k=0;k<tables.length;k++){
      int[] t=tables[k];
      for(int packed=0;packed<=255;packed++)for(int state:new int[]{-128,-3,0,127}){
        int idx=(packed&255)>>>4,at=t[0]+idx;
        Game cart=new Game(t),noCart=new Game(null);
        int rb=baseline(cart,at),rn=detached(k,noCart,at);
        int y0=output(rb,state,1),y1=output(rn,state,1),manual=((packed/16)*37+(t[0]&1)*71+113+state+1)&255;
        if(rb!=rn||rn!=t[idx+1]||y0!=y1||y1!=manual||cart.reads!=1||cart.last!=at||noCart.reads!=0)
          throw new AssertionError(k+":"+packed+":"+state);
        ordinary++;if((idx&1)==0)even++;else odd++;
      }
      // Separate parity consumer of the same unsigned byte. The even
      // logical index uses low nibble and the odd uses high nibble.
      for(int idx=0;idx<32;idx++){
        int at=t[0]+(idx>>>1),shift=(idx&1)<<2;
        Game cart=new Game(t),noCart=new Game(null);
        int raw=baseline(cart,at),typed=detached(k,noCart,at);
        int original=(raw>>>shift)&15,cold=(typed>>>shift)&15;
        int expected=(idx%2==0?t[idx/2+1]%16:t[idx/2+1]/16);
        if(cold!=expected||original!=expected||cart.reads!=1||noCart.reads!=0)
          throw new AssertionError("packed index "+idx);
      }
      for(int off:new int[]{-2,-1,16,17,0x200,0x2000000}){
        Game g=new Game(null);int at=t[0]+off;
        if(detached(k,g,at)!=0xe2||g.reads!=1||g.last!=at)throw new AssertionError("unauthorized neighbor "+off);
      }
    }
    if(ordinary!=2048||odd!=1024||even!=1024)throw new AssertionError();
  }
}
class Game {
  int[] table;int reads,last;Game(int[] t){table=t;}
  int rb(int a){reads++;last=a;
    if(table==null)return 0xe2;
    int idx=a-table[0];
    if(idx<0||idx>=16)throw new AssertionError("baseline outside");
    return table[idx+1];
  }
}
`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("Thumb nibble lookup: 16 structural rejections across two relocations"+
    (process.argv.includes("--jvm")?", 2048 caller-byte comparisons, 64 parity comparisons and 12 original fallbacks":""));
