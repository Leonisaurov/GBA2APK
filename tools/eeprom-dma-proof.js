"use strict";

// Offline consumer of upstream native transfer witnesses only. The caller
// must already prove the rooted, reachable instruction sites, their register
// values/steps, packet-builder lanes, and the next cartridge-bus operation
// on all admitted paths. This module does not accept a ROM or scan bytes.
// In a WRITE payload only, null denotes an upstream-proved arbitrary bit,
// not an uninitialized or otherwise unknown halfword.
const ROM=0x08000000,MAX_ROM=0x2000000,PORT=0x0d000000,PORT_END=0x0e000000,
    LAST_WINDOW=0x0dffff00,LARGE_APERTURE_LIMIT=0x1000000;
const integer=Number.isSafeInteger;
const ordered=(base,limit,bytes,addr)=>integer(addr)&&(addr&1)===0&&addr>=base&&addr<=limit-bytes;
const ram=(addr,bytes)=>ordered(0x02000000,0x02040000,bytes,addr)||
    ordered(0x03000000,0x03007e00,bytes,addr);
const aperture=(addr,size)=>ordered(PORT,PORT_END,2,addr)&&
    (size<=LARGE_APERTURE_LIMIT||addr>=LAST_WINDOW)&&(addr&0x1ffffff)>=size;

function codeSite(site,size){
    if(site?.isa==="thumb"&&ordered(ROM+0xc0,ROM+size,2,site.address))return site.address|1;
    if(site?.isa==="arm"&&ordered(ROM+0xc0,ROM+size,4,site.address)&&!(site.address&3))return site.address;
    return null;
}

function packet(words,count,write){
    if(!Array.isArray(words)||words.length!==count)return null;
    const addrBits=count===(write?73:9)?6:count===(write?81:17)?14:0;
    if(!addrBits||words[0]!==1||words[1]!== (write?0:1)||words.at(-1)!==0)return null;
    let page=0;
    for(let i=0;i<addrBits;i++){
        const bit=words[i+2];
        if(bit!==0&&bit!==1)return null;
        page=2*page+bit;
    }
    if(write)for(let i=2+addrBits;i<count-1;i++){
        const bit=words[i];
        if(bit!==0&&bit!==1&&bit!==null)return null;
    }
    const capacity=addrBits===6?512:8192;
    return page<capacity/8?{capacity,addrBits}:null;
}

function dma(w,size,root,control,direction){
    const key=codeSite(w?.site,size),n=w?.count;
    if(key===null||w.root!==root||w.kind!=="dma"||w.channel!==3||w.width!==2||
        w.timing!=="immediate"||!integer(w.control)||w.control<0||w.control>65535||
        (w.control&~0x4000)!==control||!integer(n)||n<1||n>81)return null;
    const input=direction==="to-port",port=input?w.destination:w.source,buffer=input?w.source:w.destination;
    if(!aperture(port,size)||!ram(buffer,n*2)||
        w.sourceStep!==(input?2:0)||w.destinationStep!==(input?0:2))return null;
    return {key,port,buffer,n};
}

function orderedLink(w,next){
    return w.flow==="closed-next-port-operation"&&w.next===next;
}

function proveEepromDma(witness){
    const {romLength:size,root,read,write,competingMedia}=witness??{};
    if(!integer(size)||size<0xc0||size>MAX_ROM||competingMedia!==false)return null;
    const entry=codeSite(root,size);
    if(entry===null||!read||!write)return null;
    const req=dma(read.request,size,entry,0x8040,"to-port"),
        rsp=dma(read.response,size,entry,0x8100,"from-port"),
        cmd=dma(write.command,size,entry,0x8040,"to-port");
    if(!req||!rsp||!cmd||req.port!==rsp.port||req.port!==cmd.port||rsp.n!==68||
        !orderedLink(read.request,rsp.key))return null;
    const readGeometry=packet(read.request.words,req.n,false),writeGeometry=packet(write.command.words,cmd.n,true);
    if(!readGeometry||!writeGeometry||readGeometry.capacity!==writeGeometry.capacity)return null;

    let poll=null;
    if(write.ready!==null){
        const x=write.ready;
        poll=codeSite(x?.site,size);
        if(poll===null||x.root!==entry||x.kind!=="bit-ready-poll"||x.width!==2||
            x.port!==cmd.port||x.mask!==1||x.ready!==1||x.busy!==0||
            !orderedLink(write.command,poll))return null;
    }else if(write.command.flow!=="closed-exit-without-next-port-operation"||write.command.next!==null)return null;

    const locations=[req.key,rsp.key,cmd.key,...(poll===null?[]:[poll])];
    // Distinct native instruction slots. A Thumb/ARM overlay or an
    // overlapping mixed-width alias at the same physical bytes is refused.
    for(let i=0;i<locations.length;i++)for(let j=0;j<i;j++){
        const a=locations[i]&~1,b=locations[j]&~1;
        if(a<b+(locations[j]&1?2:4)&&b<a+(locations[i]&1?2:4))return null;
    }
    return Object.freeze({protocol:"eeprom-dma-v1",port:req.port,capacity:readGeometry.capacity,
        addressBits:readGeometry.addrBits,roles:Object.freeze({
            readCommand:req.key,readResponse:rsp.key,writeCommand:cmd.key,readyPoll:poll
        })});
}

module.exports={proveEepromDma};
