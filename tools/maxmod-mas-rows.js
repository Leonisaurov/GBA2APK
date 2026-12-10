"use strict";
const {PatternError,parseModulePatterns}=require("./maxmod-mas-pattern");
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
function compileEventModule(input,moduleStart,moduleEnd,body,options={}){
    if(!Number.isSafeInteger(body)||body<0||body+moduleEnd-moduleStart>0x100000000)
        throw new TypeError("invalid module address");
    const parsed=parseModulePatterns(input,moduleStart,moduleEnd,options);
    const patterns=parsed.patterns.map(pattern=>{
        const start=body+pattern.offset,end=start+pattern.encodedLength;
        const rows=pattern.rows.map((row,index)=>{
            const entry=start+row.offset,events=row.events.map(event=>{
                const {channel,replacesMask,flags}=event,data=event.fields;
                let cursor=start+event.sourceOffset;
                const fields={},put=(name,value,more={})=>{fields[name]={address:cursor++,value,...more};};
                put("control",channel+1+(replacesMask?128:0));
                const mask=(own(data,"note")?1:0)|(own(data,"instrument")?2:0)|
                    (own(data,"volumeCommand")?4:0)|(own(data,"effect")?8:0)|
                    (flags.note?16:0)|(flags.instrument?32:0)|(flags.volume?64:0)|(flags.effect?128:0);
                if(replacesMask)put("mask",mask);
                if(data.note)put("note",data.note.kind==="cut"?254:data.note.kind==="off"?255:data.note.value,{kind:data.note.kind});
                if(own(data,"instrument")){
                    if(data.note&&data.note.kind!=="pitch")cursor++;
                    else put("instrument",data.instrument);
                }
                if(own(data,"volumeCommand"))put("volume",data.volumeCommand);
                if(data.effect){put("effect",data.effect.command);put("parameter",data.effect.argument);}
                if(cursor!==start+event.nextOffset)throw Error("typed event lost cursor parity");
                return {channel,mask,fields,next:cursor};
            });
            const terminator=start+row.terminator;
            events.push({channel:-1,mask:null,fields:{
                control:{address:terminator,value:row.alternateTerminator?128:0}},next:terminator+1});
            return {index,entry,events};
        });
        return {start,end,rows};
    });
    return {body,orders:parsed.orders,patterns};
}
function compileOwnedModules(input,owners,romBase=0x08000000){
    const seen=new Map(),bad=new Set();
    for(const owner of owners){
        const body=owner.address,end=owner.address+owner.bytes;
        if(!Number.isInteger(body)||!Number.isInteger(end)||body<romBase+0xc0||end<=body||end-romBase>input.length)
            continue;
        if(seen.has(body)&&seen.get(body)!==end)bad.add(body);
        seen.set(body,end);
    }
    const modules=[];
    let budget=250000;
    for(const [body,end] of seen){
        if(bad.has(body)||budget<1)continue;
        try {
            const module=compileEventModule(input,body-romBase,end-romBase,body,{allowAlignedTail:true,maxPatternBytes:budget});
            budget-=end-module.patterns[0].start;
            modules.push(module);
        }catch(e){if(!(e instanceof PatternError)&&!(e instanceof TypeError))throw e;}
    }
    return modules;
}
// Adapt audited copied ARM sites to the factored emitter. A runtime PC
// alone can never identify the operation: the immutable source opcode and
// the translated destination must match the same installation plan.
function prepareOwnedEventSites(input,bankOwners,copiedSites,outDir){
    const noSites=new Map();
    if(bankOwners.length!==1||!copiedSites.length)return noSites;
    const owner=bankOwners[0],{prepareMaxmodEventLowering}=require("./maxmod-event-lowering");
    const modules=compileOwnedModules(input,owner.modules??[]);
    if(!modules.length)return noSites;
    const sites=copiedSites.filter(s=>Number.isInteger(s.bankSource)&&Number.isInteger(s.bankDest)&&
        Number.isInteger(s.offset)&&Number.isInteger(s.romAddress)&&!(s.romAddress&3)&&
        s.romAddress===s.bankSource+s.offset&&s.address===s.bankDest+s.offset&&
        s.romAddress>=0x080000c0&&s.romAddress<=0x08000000+input.length-4);
    if(!sites.length)return noSites;
    const args={...owner,modules,sites,romLength:input.length};
    const lowered=prepareMaxmodEventLowering(args,outDir);
    const plan=new Map(sites.filter(s=>lowered.has(s.address))
        .map(s=>[`${s.bankSource}:${s.bankDest}:${s.offset}`,lowered.get(s.address)]));
    if(plan.size&&!outDir)plan.emit=dir=>prepareMaxmodEventLowering(args,dir);
    return plan;
}
function copiedEventLowering(plan,bank,ins){
    if(ins.thumb||ins.width!==4||!Number.isInteger(ins.offset)||ins.offset<0||(ins.offset&3)||ins.offset+4>bank.bytes)
        return undefined;
    return plan?.get(`${bank.source}:${bank.dest}:${ins.offset}`);
}
module.exports={compileEventModule,compileOwnedModules,prepareOwnedEventSites,copiedEventLowering};
