"use strict";
module.exports=function(rom,mask,value,start,end){
    if(typeof rom.matchHalfwords==="function")return rom.matchHalfwords(mask,value,start,end);
    const found=[];
    for(let off=start;off<end;off+=2)
        if((rom.readUInt16LE(off)&mask)===value)found.push(off);
    return found;
};
