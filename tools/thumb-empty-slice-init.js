"use strict";

// Prove only the zero-length path of a two-pointer byte-slice initializer.
// Its caller must independently prove the arguments and the original word
// at the receiver, including the word's provenance as an interior pointer.
function proveEmptySliceInit(rom,start,{bytes,receiver,pointer,begin,end,extra}){
    if(!Number.isInteger(start)||(start&1)||start<0xc0||start+34>rom.length||
       ![bytes,receiver,pointer,begin,end,extra].every(Number.isInteger)||
       bytes<8||bytes>0x10000||receiver<0||receiver%4||receiver+8>bytes||
       pointer<receiver+8||pointer>=bytes||begin!==end||extra!==0)return null;
    const h=i=>rom.readUInt16LE(start+2*i),imm=(i,base,r)=> (h(i)&0xff00)===(base|(r<<8));
    const mov=(i,from)=> (h(i)&0xfff8)===(from<<3)?h(i)&7:-1;
    const base=mov(1,0), savedArg=mov(2,1),sub=h(3),count=sub&7;
    if(base<4||savedArg<4||count<4||new Set([base,savedArg,count]).size!==3||
       (sub&0xfff8)!==0x1a50||!imm(4,0x2800,count)||h(4)%256<1||
       (h(5)&0xff00)!==0xd800||h(6)!==0x6800||
       h(7)!==(0x2801|(count<<8))||(h(8)&0xff00)!==0xd000||
       h(9)!==(0x2800|(count<<8))||(h(10)&0xff00)!==0xd100||
       (h(11)&0xf8ff)!==0x2000)return null;
    const zero=(h(11)>>8)&7, saved=(1<<base)|(1<<savedArg)|(1<<count);
    if(zero===0||zero===base||zero===count||
       h(0)!==(0xb500|saved)||h(12)!==(0x6040|(base<<3)|count)||
       h(13)!==(0x5400|(count<<6)|zero)||h(14)!==(0xbc00|saved)||
       ![0,1,2,3].some(ret=>h(15)===(0xbc00|(1<<ret))&&h(16)===(0x4700|(ret<<3))))return null;
    // All three alternatives are unreachable for equal arguments, but must
    // remain distinct forward exits outside this slice before using it as
    // local call authority.
    if([5,8,10].some(i=>{
        const t=start+2*i+4+((h(i)<<24)>>23);
        return t<start+34||t+2>rom.length;
    }))return null;
    return {start,returnAt:start+32,lengthOffset:receiver+4,terminatorOffset:pointer};
}

module.exports={proveEmptySliceInit};
