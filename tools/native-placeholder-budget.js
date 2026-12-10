"use strict";
const ROM=0x08000000,MAX_SOURCE=512,NAME_MAX=7;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
const over=(a,n,b,m)=>a<b+m&&b<a+n;
const plain=x=>Number.isInteger(x)&&x>=0&&x<=0xf6;

// Native shape and capacity witness only. This module grants no backing
// reads and does not mark any script, renderer root, or message admitted.
function inspect(rom,{body}={}){
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const b=a=>rom.readUInt8(a-ROM),h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,v)=>!(a&1)&&fit(a,v.length*2)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,i)=>{
        if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|i<<8))return null;
        const at=((a+4)&~3)+4*(h(a)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    if(!eq(body,[0xb500,0x1c01])||!eq(body+10,[0x2001])||!fit(bl(body+12),2)||!fit(bl(body+16),2)||
        !eq(body+20,[0xbc01,0x4700]))return null;
    const dest=lit(body+4,0),expand=bl(body+6),control=lit(expand+20,1),
        resolver=bl(expand+0x3c),vector=lit(resolver+6,1);
    if(!dest||!ram(dest.value,1000)||!control||control.value!==expand+0x20||
        !eq(expand,[0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805,0xd863,0x0080])||
        !eq(expand+22,[0x1840,0x6800,0x4687])||
        [0xda,0xda,0x4c,0x38,0xda,0xe0].some((d,i)=>!fit(expand+0x20+4*i,4)||w(expand+0x20+4*i)!==expand+d)||
        !eq(expand+0x38,[0x7828,0x3501])||!eq(expand+0x40,[0x1c01,0x1c20])||bl(expand+0x44)!==expand||
        !eq(expand+0x48,[0x1c04,0xe7dc,0x7022,0x3401,0x782a,0x3501,0x7022])||
        !eq(expand+0xe0,[0x20ff,0x7020,0x1c20,0xbc30,0xbc02,0x4708])||
        !vector||(vector.value&3)||!fit(vector.value,56)||
        !eq(resolver,[0xb500,0x280d,0xd808])||!eq(resolver+8,[0x0080,0x1840,0x6800])||
        !eq(bl(resolver+14),[0x4700])||!eq(resolver+18,[0xe002])||!eq(resolver+26,[0xbc02,0x4708]))return null;
    const slots=[0,1,6].map(i=>w(vector.value+4*i)),[other,player,rival]=slots.map(x=>x-1),
        neighbor=lit(other,0),save2=lit(player,0),save1=lit(rival+2,0),offset=lit(rival+6,2),
        alias=lit(rival+16,0),first=lit(rival+26,0),next=lit(rival+48,0);
    // Resolver #0's intentionally distinct mutable storage is immediately
    // above the standard field text buffer in this exact layout. Verify
    // the known 1000-byte layout; do not infer a capacity from any pointer.
    if(slots.some(x=>!(x&1)||!fit(x-1,2))||new Set(slots).size!==3||
        !neighbor||neighbor.value!==dest.value+1000||!ram(neighbor.value,1)||!eq(other+2,[0x4770])||
        !save2||(save2.value&3)||!ram(save2.value,4)||!eq(player+2,[0x6800,0x4770])||
        !save1||(save1.value&3)||!ram(save1.value,4)||save1.value===save2.value||
        !offset||offset.value<8||offset.value>0xffff||alias?.value!==save2.value||
        !first||!next||first.value===next.value||
        !eq(rival,[0xb500])||!eq(rival+4,[0x6800])||
        !eq(rival+8,[0x1881,0x7808,0x28ff,0xd113])||
        !eq(rival+18,[0x6800,0x7a00,0x2800,0xd10a])||
        !eq(rival+28,[0xe00d,0])||!eq(rival+50,[0xe002])||
        !eq(rival+56,[0x1c08,0xbc02,0x4708]))return null;
    const defaults=[];
    const protectedSpans=[[body,28],[expand,0xec],[resolver,34],[vector.value,56],[other,4],[player,6],[rival,62],
        ...[dest,control,vector,neighbor,save2,save1,offset,alias,first,next].map(q=>[q.at,4])];
    for(const source of [first.value,next.value]){
        const bytes=[];
        for(let i=0;i<=NAME_MAX&&fit(source+i,1);i++){
            const x=b(source+i);bytes.push(x);
            if(x===0xff)break;
            if(!plain(x))return null;
        }
        if(bytes.length<2||bytes.at(-1)!==0xff||[...protectedSpans,...defaults.map(r=>[r.source,r.bytes.length])]
            .some(([a,n])=>over(a,n,source,bytes.length)))return null;
        defaults.push({source,bytes});
    }
    return {capacity:1000,dest:dest.value,expand,nestedLR:(expand+0x48)|1,
        copySites:[expand+6,expand+0x38],save1:save1.value,save2:save2.value,rivalOffset:offset.value,
        genderOffset:8,defaultMale:defaults[0],defaultOther:defaults[1],protectedSpans,maxName:NAME_MAX};
}

// Computes the maximum output footprint including the one final EOS.
// Input is only a proposed immutable raw row, never a renderer privilege.
function analyze(bytes,proof){
    if(!Array.isArray(bytes)||bytes.length<2||bytes.length>MAX_SOURCE||bytes.at(-1)!==0xff||
        proof?.capacity!==1000||proof?.maxName!==NAME_MAX)return null;
    let output=1;
    const names=[];
    const bufferMax=proof.buffered?.maxName===10?10:0;
    for(let i=0;i<bytes.length-1;i++){
        const x=bytes[i];
        if(x===0xfd){
            const id=bytes[++i];
            if(i>=bytes.length-1||(!(id===1||id===6||id===2&&bufferMax)))return null;
            names.push({id,continuation:i+1});output+=id===2?bufferMax:NAME_MAX;
        }else if(plain(x)||x===0xfb||x===0xfe)output++;
        else return null;
    }
    if(output>proof.capacity)return null;
    return {raw:bytes.length,maxOutput:output,names};
}

// A bounded runtime preflight (model for the Java integration), with no
// normalization: names continue through their original RAM/default path.
// readRamByte is deliberately separate from any cartridge transport.
function resolveNames(proof,request,readRamByte){
    if(!proof||!request||typeof readRamByte!=="function"||!Array.isArray(request.ids)||
        request.ids.some(x=>x!==1&&x!==6)||
        !Number.isInteger(request.save2)||!ram(request.save2,Math.max(NAME_MAX+1,proof.genderOffset+1))||
        request.ids.includes(6)&&(!Number.isInteger(request.save1)||!ram(request.save1,proof.rivalOffset+NAME_MAX+1)))return null;
    const readName=a=>{
        if(!ram(a,NAME_MAX+1))return null;
        for(let i=0;i<=NAME_MAX;i++){
            const v=readRamByte(a+i);
            if(v===0xff)return i;
            if(!plain(v))return null;
        }
        return null;
    };
    const out={};
    for(const id of new Set(request.ids)){
        const a=id===1?request.save2:request.save1+proof.rivalOffset;
        if(!ram(a,NAME_MAX+1))return null;
        if(id===6&&readRamByte(a)===0xff){
            if(!ram(request.save2+proof.genderOffset,1))return null;
            const gender=readRamByte(request.save2+proof.genderOffset);
            if(!Number.isInteger(gender)||gender<0||gender>255)return null;
            const d=gender===0?proof.defaultMale:proof.defaultOther;
            out[6]={type:"cartridge-default",source:d.source,length:d.bytes.length-1};
        }else{
            const length=readName(a);if(length===null)return null;
            out[id]={type:"ram",source:a,length};
        }
    }
    return out;
}
module.exports={inspect,analyze,resolveNames};
