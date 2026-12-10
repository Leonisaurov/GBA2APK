"use strict";
const fs=require("node:fs"),path=require("node:path");
const BASE=0x08000000,HEADER=0xc0,MAX_ROWS=12000,MAX_FIELDS=8,MAX_PLANS=32,MAX_WORDS=52000;
const sext24=n=>(n<<8)>>8;
const branch=(addr,w)=>addr+8+4*sext24(w);
const hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

function immediate(op){
    const n=2*((op>>>8)&15),byte=op&255;
    return ((byte>>>n)|(byte<<(32-n)))>>>0;
}
function provenance(rom,pos,cursor,limit){
    const word=p=>rom.readUInt32LE(p);
    const load=word(pos);
    if((load&0xff7ff000)>>>0===(0xe51f0000|(cursor<<12))>>>0){
        const literal=pos+8+((load&0x800000)?1:-1)*(load&4095);
        if(literal<HEADER||(literal&3)||literal+4>rom.length||overlaps(literal,4,pos,limit-pos))return null;
        return {start:pos,table:word(literal)-BASE,literal};
    }
    let or=0;
    for(let p=pos;p>=Math.max(HEADER,pos-12);p-=4){
        const op=word(p),upper=(op&0xfffff000)>>>0;
        if(upper===(0xe3a00000|(cursor<<12))>>>0)
            return {start:p,table:((immediate(op)|or)>>>0)-BASE,literal:null};
        if(upper!==(0xe3800000|(cursor<<16)|(cursor<<12))>>>0)return null;
        or|=immediate(op);
    }
    return null;
}

function simpleData(op,cursor,left,inside,tests){
    const cond=op>>>28, kind=(op>>>21)&15, rd=(op>>>12)&15, rn=(op>>>16)&15;
    if(cond===15||(op&0x0c000000)!==0||(!(op&0x02000000)&&(op&16)))return false;
    if(rn===15||(!(op&0x02000000)&&(op&15)===15))return false;
    if(kind>=8&&kind<=11)return tests&&(op&0x0010f000)===0x00100000; // tests, flags only
    return rd<13&&(inside||(rd!==cursor&&rd!==left));
}
function directShape(word,pos,cursor,left,length){
    const cmp=word(pos+8), skip=word(pos+12), row=pos+16;
    if(cmp!==(0xe3500000|(left<<16))>>>0||(skip>>>24)!==0x0a||
       (word(row)>>>16)!==(0xe8b0|cursor))return null;
    const subs=(0xe2500001|(left<<16)|(left<<12))>>>0;
    let end=pos+20;
    for(;end<=pos+60&&end+8<=length;end+=4){
        const op=word(end);
        if(op===subs)break;
        if(op>>>28!==14||!simpleData(op,cursor,left,false))return null;
    }
    if(end>pos+60||end+8>length)return null;
    const loop=word(end+4);
    if(loop>>>24!==0x1a||branch(end+4,loop)!==row||branch(pos+12,skip)!==end+8)return null;
    return {row,end:end+8,needsNonzero:false};
}
function savedShape(word,pos,cursor,left,length){
    // Do-loop with a saved cursor and remaining count. Calls keep their
    // original side effects; if a call clobbers live cursor state, the exact
    // row guard stops instead of reading any undeclared cartridge bytes.
    const loop=pos+8, save=(1<<cursor)|(1<<left);
    const push=(0xe92d0000|save)>>>0,pop=(0xe8bd0000|save)>>>0;
    const subs=(0xe2500001|(left<<16)|(left<<12))>>>0;
    let row=-1,seenSave=false,seenPop=false,seenCall=false;
    const calls=[];
    for(let p=loop;p<=pos+256&&p+8<=length;p+=4){
        const op=word(p),inside=seenSave&&!seenPop;
        if(op===subs&&seenPop){
            const br=word(p+4);
            return row>=0&&seenCall&&br>>>24===0x1a&&branch(p+4,br)===loop&&
                calls.every(t=>t<loop||t>=p+8)?
                {row,end:p+8,needsNonzero:true}:null;
        }
        if(seenPop)return null; // exact restore immediately before countdown
        if((op>>>16)===(0xe8b0|cursor)){
            if(row>=0||seenSave||p>loop+40)return null;
            row=p;continue;
        }
        if(op===push){
            if(row<0||seenSave)return null;
            seenSave=true;continue;
        }
        if(op===pop){
            if(!inside)return null;
            seenPop=true;continue;
        }
        if((op&0x0f000000)===0x0b000000&&op>>>28!==15){
            const target=branch(p,op);
            if(target<HEADER||target+4>length)return null;
            calls.push(target);
            if(inside)seenCall=true;
            continue;
        }
        // Other temporary stack transfers are not translated here. Only
        // allow saving additional registers inside the preserved interval.
        if(inside&&(op>>>16)===0xe92d&&(op&0xffff)!==0&&!(op&(save|0xa000)))continue;
        if(!simpleData(op,cursor,left,inside,true))return null;
    }
    return null;
}
function inspect(rom,pos){
    const word=p=>rom.readUInt32LE(p),start=word(pos+4);
    const cursor=(start>>>16)&15,left=(start>>>12)&15;
    if(cursor===15||cursor===13||
       start!==(0xe4900004|(cursor<<16)|(left<<12))>>>0||left===cursor||left===13||left===15)return null;
    const layout=directShape(word,pos,cursor,left,rom.length)||savedShape(word,pos,cursor,left,rom.length);
    if(!layout)return null;
    const end=layout.end,mask=word(layout.row)&65535,regs=[];
    if(mask&((1<<cursor)|(1<<left)|(1<<13)|(1<<15)))return null;
    for(let i=0;i<15;i++)if(mask&(1<<i))regs.push(i);
    if(regs.length<2||regs.length>MAX_FIELDS)return null;
    const base=provenance(rom,pos,cursor,end);
    if(!base)return null;
    const table=base.table;
    if(table<HEADER||(table&3)||table+4>rom.length)return null;
    const count=word(table),stride=4*regs.length,size=4+count*stride;
    if(count>MAX_ROWS||layout.needsNonzero&&!count||table+size>rom.length||overlaps(table,size,base.start,end-base.start)||
        (base.literal!==null&&overlaps(table,size,base.literal,4)))return null;
    return {header:BASE+pos+4,row:BASE+layout.row,table:BASE+table,count,cursor,left,regs,stride,
        read:(i,j)=>word(table+4+i*stride+j*4)};
}

exports.find=function(rom){
    const plans=[];let words=0;
    if(rom.length<HEADER+28)return plans;
    const mask=0xfff00fff,value=0xe4900004;
    const candidates=typeof rom.matchMaskedWords==="function"?
        rom.matchMaskedWords(mask,value,HEADER+4,rom.length-23,524288):[];
    if(typeof rom.matchMaskedWords!=="function"){
        for(let p=HEADER+4;p+24<=rom.length;p+=4)
            if((rom.readUInt32LE(p)&mask)>>>0===value){
                if(candidates.length>=524288)return [];
                candidates.push(p);
            }
    }
    for(const candidate of candidates){
        const plan=inspect(rom,candidate-4);
        if(!plan)continue;
        words+=plan.count*plan.regs.length;
        if(plans.length>=MAX_PLANS||words>MAX_WORDS)return [];
        plans.push(plan);
    }
    return plans;
};

exports.emit=function(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeRecordCursor {"];
    plans.forEach((p,i)=>{
        lines.push(`static void header${i}(Game g){`,
            `if(g.R[${p.cursor}]!=${hex(p.table)}){g.unsupported("cabecera de registros no traducida");return;}`,
            `g.R[${p.left}]=${p.count};g.R[${p.cursor}]+=4;}`,
            `static void row${i}(Game g){`);
        if(!p.count){
            lines.push('g.unsupported("cursor fuera de los registros traducidos");}');
            return;
        }
        lines.push(`int i=${p.count}-g.R[${p.left}];`,
            `if(i<0||i>=${p.count}||g.R[${p.cursor}]!=${hex(p.table+4)}+i*${p.stride}){`,
            'g.unsupported("cursor fuera de los registros traducidos");return;}',
            'switch(i>>>5){');
        for(let j=0;j<p.count;j+=32)lines.push(`case ${j>>>5}:part${i}_${j>>>5}(g,i);break;`);
        lines.push('default:g.unsupported("grupo de registros no traducido");return;}',
            `g.R[${p.cursor}]+=${p.stride};}`);
        for(let j=0;j<p.count;j+=32){
            lines.push(`private static void part${i}_${j>>>5}(Game g,int i){switch(i){`);
            for(let k=j;k<Math.min(p.count,j+32);k++)
                lines.push(`case ${k}:`+p.regs.map((r,n)=>`g.R[${r}]=${hex(p.read(k,n))};`).join("")+"return;");
            lines.push('default:g.unsupported("registro no traducido");}}');
        }
    });
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeRecordCursor.java"),lines.join("\n")+"\n",{flag:"wx"});
};
