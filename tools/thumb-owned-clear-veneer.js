"use strict";

const ROM=0x08000000;
// ARM compiler-library byte fill. Keep the complete shape: entry alignment,
// 32/8/4-byte bursts, tails, and all internal exits, not just its first store.
const BYTE_FILL=[
    0xe3510008,0xba000024,0xe2603004,0xe1b03f83,0x44c02001,0x42411001,0x24c02001,0x24c02001,0x22411002,
    0xe1a02c02,0xe1822422,0xe1822822,0xe1a03002,0xe3510040,0xba00000c,0xe92d03f0,0xe1a04002,
    0xe1a05003,0xe1a06002,0xe1a07003,0xe1a08002,0xe1a09003,0xe2511020,0xa8a003fc,0xcafffffc,
    0xe8bd03f0,0x012fff1e,0xe2811020,0xe2511008,0xa8a0000c,0xcafffffc,0x012fff1e,0xe2911004,
    0xa4802004,0x012fff1e,0xe1b01f81,0x20c020b2,0x44c02001,0xe12fff1e,
    0xe2511001,0xa4c02001,0xcafffffc,0xe12fff1e,
];
const WRAPPER=[0xe1a03001,0xe1a01002,0xe1a02003,0xe92d4001,null,0xe8bd4001,0xe12fff1e];

function proveOwnedClearVeneer(rom,veneer,crtBanks,{receiver,fill,bytes,extent}){
    // The caller owns an aligned object span. Narrow this certificate to an
    // exact whole-object zero fill; never infer generic memset or a RAM bank.
    if(!Number.isInteger(veneer)||(veneer&3)||veneer<0xc0||veneer+12>rom.length||
       receiver?.ownedOffset!==0||fill!==0||bytes!==extent||
       !Number.isInteger(extent)||extent<8||extent>0x10000||(extent&3))return null;
    const w=p=>rom.readUInt32LE(p);
    if(w(veneer)!==0xe7fd4778||w(veneer+4)!==0xe51ff004)return null;
    const entry=w(veneer+8);
    if((entry&3)||entry<0x03000000||entry+28>0x03008000)return null;
    const owners=(Array.isArray(crtBanks)?crtBanks:[]).filter(b=>b?.dest<=entry&&entry<b.dest+b.bytes);
    if(owners.length!==1)return null;
    const bank=owners[0],source=bank.source-ROM,at=entry-bank.dest;
    if(!Number.isInteger(source)||source<0xc0||(source&3)||
       !Number.isInteger(bank.bytes)||bank.bytes>0x8000||source+bank.bytes>rom.length||
       at+28>bank.bytes||!bank.entryPoints?.includes(entry)||!Array.isArray(bank.instructions))return null;
    const code=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
    const branch=w(source+at+16);
    if((branch>>>24)!==0xeb)return null;
    const target=at+24+((branch<<8)>>6), codeEnd=target+BYTE_FILL.length*4;
    if(target<0||(target&3)||codeEnd>bank.bytes||target<at+28&&codeEnd>at||
       (Array.isArray(crtBanks)&&crtBanks.some(b=>b!==bank&&
          (b?.dest<bank.dest+codeEnd&&bank.dest+target<b.dest+b.bytes||
           b?.dest<entry+28&&entry<b.dest+b.bytes))))return null;
    function matches(off,ops){
        return ops.every((op,i)=>code.has(off+4*i)&&(op===null||w(source+off+4*i)===op));
    }
    if(!matches(at,WRAPPER)||!matches(target,BYTE_FILL))return null;
    return {veneer,entry,callee:bank.dest+target,source:bank.source+target,bytes:extent};
}

module.exports={proveOwnedClearVeneer};
