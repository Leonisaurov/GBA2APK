// Original ARM fixture: builds signed samples in IWRAM, then DMA1 supplies FIFO A or DMA2 supplies FIFO B.
const fs=require("node:fs"), dir=process.argv[2];
const cases={
    fullSide2:[0x300,1,32,32768,false],halfSide2:[0x300,0,32,32768,false],
    fullLeft:[0x200,1,32,32768,false],fullRight:[0x100,1,32,32768,false],
    lowSample:[0x300,1,16,32768,false],slowDma:[0x300,1,32,16384,false],
    mixedFull:[0x300,1,32,32768,true],mixedHalf:[0x300,0,32,32768,true],
    mutedAWithPsg:[0x000,1,32,32768,true],
    halfLeft:[0x200,0,32,32768,false],halfRight:[0x100,0,32,32768,false],
    bFull:[0x300,1,32,32768,false,true],bHalf:[0x300,0,32,32768,false,true],
    bMixedFull:[0x300,1,32,32768,true,true],bMixedHalf:[0x300,0,32,32768,true,true],
};
for(const [name,[routing,full,level,dmaRate,mixed,fifoB=false]] of Object.entries(cases)){
  const b=Buffer.alloc(0x1400),w=(p,v)=>b.writeUInt32LE(v>>>0,p);let pc=0x200,pool=0x800;
  const op=(v)=>{w(pc,v);pc+=4};
  const literal=(r,v)=>{op(0xe59f0000|(r<<12)|(pool-pc-8));w(pool,v);pool+=4};
  const store=(a,v,half=true)=>{literal(0,a);literal(1,v);op(half?0xe1c010b0:0xe5801000)};
  w(0,0xea00007e);b[0xb2]=0x96;
  const words=dmaRate/2048; // Two plateaus per 512 Hz period, four byte samples per word.
  literal(0,0x03000000);literal(1,0x1000/words);literal(2,level*0x01010101);literal(3,(256-level)*0x01010101);
  const loop=pc;
  for(let i=0;i<words;i++)op(i<words/2?0xe4802004:0xe4803004);
  op(0xe2511001);op(0x1a000000|(((loop-pc-8)>>2)&0xffffff));
  store(0x04000084,0x80);
  store(0x04000082,(routing<<(fifoB?4:0))|(full<<(fifoB?3:2))|2);
  if(mixed){
    store(0x04000080,0x2277);store(0x04000068,0xf080);store(0x0400006c,0x8000|1750);
  }
  const dma=fifoB?0x040000c8:0x040000bc;
  store(dma,0x03000000,false);store(dma+4,fifoB?0x040000a4:0x040000a0,false);
  store(dma+8,0xb6400004,false);
  store(0x04000100,65536-(16777216/dmaRate));store(0x04000102,0x80);
  op(0xeafffffe);fs.writeFileSync(dir+"/"+name+".gba",b);
}
fs.writeFileSync(dir+"/cases.json",JSON.stringify(cases,null,2));
