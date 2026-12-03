"use strict";
// Offline Maxmod MAS pattern parsing. Format: devkitPro/mmutil source/mas.c
// Write_Pattern and devkitPro/maxmod source/mm_mas_arm.s mmReadPattern.
// Preserve the native Error's message and stack; Rhino 1.8 does not
// accept class syntax in Factory's ES6 interpreter.
function PatternError(offset,reason){
    const error=new Error(`MAS pattern +0x${offset.toString(16)}: ${reason}`);
    Object.setPrototypeOf(error,PatternError.prototype);
    error.offset=offset;
    return error;
}
// Rhino delegates Error.stack through a native Error prototype.
PatternError.prototype=new Error();
Object.defineProperty(PatternError.prototype,"constructor",{value:PatternError,writable:true,configurable:true});
function validInput(input,start,end,min){
    if(!input||!Number.isInteger(input.length)||typeof input.readUInt8!=="function"||
       !Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start+min||end>input.length)
        throw new TypeError("invalid bounded MAS input");
}
function parsePattern(input,start,end,{channels=32,maxEventsPerRow=64,alignmentPadding=3,alignmentByte=0,allowAlignedTail=false}={}){
    validInput(input,start,end,1);
    if(!Number.isInteger(channels)||channels<1||channels>127||
       !Number.isInteger(maxEventsPerRow)||maxEventsPerRow<1||maxEventsPerRow>256||
       !Number.isInteger(alignmentPadding)||alignmentPadding<0||alignmentPadding>3||
       !Number.isInteger(alignmentByte)||alignmentByte<0||alignmentByte>255)
        throw new TypeError("invalid pattern limits");
    let cursor=start;
    const read=what=>{
        if(cursor>=end)throw new PatternError(cursor-start,`truncated ${what}`);
        return input.readUInt8(cursor++);
    };
    const rowCount=read("row count")+1,masks=Array(channels).fill(null),rows=[];
    for(let index=0;index<rowCount;index++){
        const events=[],offset=cursor-start;
        let terminator,alternateTerminator;
        for(;;){
            const sourceOffset=cursor-start,descriptor=read("event descriptor"),oneBased=descriptor&127;
            if(!oneBased){terminator=sourceOffset;alternateTerminator=(descriptor&128)!==0;break;}
            if(events.length>=maxEventsPerRow)throw new PatternError(sourceOffset,"too many events in row");
            if(oneBased>channels)throw new PatternError(sourceOffset,"channel outside proved range");
            const channel=oneBased-1,replacesMask=(descriptor&128)!==0;
            if(replacesMask)masks[channel]=read("event mask");
            const mask=masks[channel];
            if(mask===null)throw new PatternError(sourceOffset,"mask reuse before a local definition");
            const fields={};
            if(mask&1){
                const note=read("note");
                fields.note=note===254?{kind:"cut"}:note===255?{kind:"off"}:{kind:"pitch",value:note};
            }
            if(mask&2)fields.instrument=read("instrument");
            if(mask&4)fields.volumeCommand=read("volume command");
            if(mask&8)fields.effect={command:read("effect"),argument:read("effect argument")};
            events.push({
                sourceOffset,nextOffset:cursor-start,channel,replacesMask,
                flags:{note:!!(mask&16),instrument:!!(mask&32),volume:!!(mask&64),effect:!!(mask&128)},fields
            });
        }
        rows.push({offset,terminator,alternateTerminator,events});
    }
    const encodedLength=cursor-start,padding=end-cursor;
    if(padding>alignmentPadding)throw new PatternError(encodedLength,"excess bytes beyond declared rows");
    // Some standard writers leave an unspecified alignment fill value. It
    // exists only past all declared rows, in the exact padding to the known
    // module end. No padded address becomes an action or a pattern bound.
    if(allowAlignedTail&&padding){
        if(padding!==((4-(cursor&3))&3)||(end&3))
            throw new PatternError(encodedLength,"tail does not finish alignment");
    }else while(cursor<end){
        if(input.readUInt8(cursor)!==alignmentByte)throw new PatternError(cursor-start,"wrong declared alignment fill");
        cursor++;
    }
    return {rowCount,encodedLength,padding,rows};
}
function parseModulePatterns(input,start,end,options={}){
    validInput(input,start,end,276);
    const at=i=>input.readUInt8(start+i);
    const n=at(0),instruments=at(1),samples=at(2),count=at(3),directory=276+4*(instruments+samples),dirEnd=directory+4*count;
    if(n<1||n>200||!count||start+dirEnd>end)throw new PatternError(0,"invalid module header/directory");
    const orders=[];
    for(let i=0;i<200;i++){
        const index=at(76+i);
        if(i>=n&&index!==255||i<n&&index>=count&&index<254)throw new PatternError(76+i,"invalid order slot");
        if(i<n)orders.push(index===254?{kind:"skip"}:index===255?{kind:"end"}:{kind:"pattern",index});
    }
    const offsets=[];
    for(let i=0;i<count;i++){
        const d=directory+4*i,v=(at(d)|at(d+1)<<8|at(d+2)<<16|at(d+3)<<24)>>>0;
        if(v<dirEnd||v>=end-start||i&&v<=offsets[i-1])throw new PatternError(d,"invalid pattern offset");
        offsets.push(v);
    }
    const maxPatternBytes=options.maxPatternBytes??250000;
    if(!Number.isInteger(maxPatternBytes)||maxPatternBytes<1||end-start-offsets[0]>maxPatternBytes)
        throw new PatternError(offsets[0],"module exceeds pattern evidence budget");
    return {orders,patterns:offsets.map((v,i)=>({
        offset:v,...parsePattern(input,start+v,start+(offsets[i+1]??(end-start)),{
            ...options,alignmentPadding:i===count-1?(options.alignmentPadding??3):0,
            allowAlignedTail:i===count-1&&options.allowAlignedTail
        })
    }))};
}
module.exports={PatternError,parsePattern,parseModulePatterns};
