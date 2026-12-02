"use strict";
const fs=require("node:fs"),path=require("node:path");
const fields=["control","mask","note","instrument","volume","effect","parameter"],bits={note:1,instrument:2,volume:4,effect:8,parameter:8},romBase=0x08000000;
const h=v=>"0x"+(v>>>0).toString(16),byte=v=>Number.isInteger(v)&&v>=0&&v<=255,reg=v=>Number.isInteger(v)&&v>=1&&v<=14;
const ram=(v,n)=>Number.isInteger(v)&&(v&3)===0&&(v>=0x02000000&&v<=0x02040000-n||v>=0x03000000&&v<=0x03008000-n);
const chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function pack(v){let s="";for(let i=30;i>=0;i-=6)s+=chars[(v>>>i)&63];return s;}
// One typed tuple per proved role and address, never a dump of the source stream.
function prepareMaxmodEventLowering({modules,sites,romLength,bankSlot,bankAddress,bankCountSlot,moduleCount},dir){
    const result=new Map(),table=new Map(fields.map(role=>[role,[]])),seen=new Set(),max=romBase+romLength;
    const inRom=v=>Number.isInteger(v)&&v>=romBase&&v<max;
    if(!Number.isInteger(romLength)||romLength<0xc0||romLength>0x2000000||!inRom(bankAddress)||
       !ram(bankSlot,4)||!ram(bankCountSlot,4)||bankCountSlot!==bankSlot+8||
       !Number.isInteger(moduleCount)||moduleCount<1||moduleCount>512||!Array.isArray(modules)||
       modules.length>moduleCount||!Array.isArray(sites)||sites.length>32)return result;
    let count=0;
    for(const m of modules){
        if(!inRom(m.body)||seen.has(m.body)||!Array.isArray(m.patterns))return result;
        seen.add(m.body);
        for(const p of m.patterns){
            if(!inRom(p.start)||p.start<m.body||!Number.isInteger(p.end)||p.end<=p.start+1||p.end>max||
               !Array.isArray(p.rows)||p.rows.length>256)return result;
            let next=p.start+1;
            for(const row of p.rows){
                if(row.entry!==next||row.entry>=p.end||!Array.isArray(row.events)||!row.events.length||row.events.length>65)return result;
                for(let i=0;i<row.events.length;i++){
                    const e=row.events[i],c=e.fields?.control,terminal=e.channel===-1;
                    if(!c||c.address!==next||!byte(c.value)||!Number.isInteger(e.next)||e.next<=next||e.next>p.end||
                       terminal!==(i===row.events.length-1)||(terminal?((c.value&127)!==0||e.next!==next+1):
                       (!Number.isInteger(e.channel)||e.channel<0||e.channel>=32||(c.value&127)!==e.channel+1||
                        !byte(e.mask)||!!e.fields.mask!==!!(c.value&128))))return result;
                    let last=next-1;
                    for(const role of fields){
                        const item=e.fields[role];if(!item)continue;
                        if(!byte(item.value)||!Number.isInteger(item.address)||item.address<=last||item.address>=e.next||
                           terminal&&role!=="control"||role==="mask"&&(!(c.value&128)||item.value!==e.mask)||
                           bits[role]&&!(e.mask&bits[role]))return result;
                        last=item.address;
                        table.get(role).push([item.address,m.body,p.start+1,row.entry,
                            role==="control"?-1:e.channel,role==="control"||role==="mask"?-1:e.mask,item.value]);
                        if(++count>250000)return result;
                    }
                    next=e.next;
                }
            }
            if(next!==p.end)return result;
        }
    }
    const used=new Map(),pcs=new Set();
    for(const {address,field,pointerReg,delta,destination,writeback,condition} of sites){
        if(!ram(address,4)||pcs.has(address)||!table.has(field)||!reg(pointerReg)||!reg(destination)||
           ![-1,0,1].includes(delta)||![0,1].includes(writeback)||writeback&&pointerReg===destination||
           ![1,14].includes(condition))return new Map();
        pcs.add(address);
        if(!table.get(field).length)continue;
        const role=fields.indexOf(field),call="NativeMaxmodEvents.read(g,"+role+",(R["+pointerReg+"]+"+delta+"))";
        used.set(role,table.get(field));
        result.set(address,{guard:(condition===1?"g.cond(1)&&":"")+call+">=0",
            assignment:"R["+destination+"]="+call+";"+(writeback?"R["+pointerReg+"]+=1;":"")});
    }
    if(!dir||!result.size)return result;
    const out=["package com.gba2apk.game;","final class NativeMaxmodEvents {"],route=[];
    const r=(x,n)=>"(("+x+"&3)==0&&(("+x+">=0x02000000&&"+x+"<="+h(0x02040000-n)+")||("+x+">=0x03000000&&"+x+"<="+h(0x03008000-n)+")))";
    for(const [id,list] of used){
        list.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[3]-b[3]);
        const chunks=[];
        for(let i=0;i<list.length;){
            let j=Math.min(i+96,list.length);
            while(j<list.length&&list[j-1][0]===list[j][0])j++;
            if(j-i>1024)throw Error("Too many Maxmod action witnesses at one cursor");
            const name="A"+id+"_"+chunks.length;
            chunks.push([name,h(list[i][0]),h(list[j-1][0])]);
            out.push('private static final String '+name+'="'+list.slice(i,j).map(t=>t.map(pack).join("")).join("")+'";');
            i=j;
        }
        function branch(lo,hi){
            const [name,first,last]=chunks[lo];
            if(lo===hi)return "return a>="+first+"&&a<="+last+"?lookup(g,"+name+",a,body,pattern,row):-1;";
            const mid=(lo+hi)>>1;
            return "if(a<="+chunks[mid][2]+"){"+branch(lo,mid)+"}else{"+branch(mid+1,hi)+"}";
        }
        out.push("private static int read"+id+"(Game g,int a,int body,int pattern,int row){"+branch(0,chunks.length-1)+"}");
        route.push("case "+id+":return read"+id+"(g,a,body,pattern,row);");
    }
    out.push("static int read(Game g,int f,int a){int o=g.R[0];",
        "if(!Program.NO_CARTRIDGE||Program.ROM_LENGTH!="+romLength+"||!"+r("o",40)+"||a<0x08000000||a>="+h(max)+")return -1;",
        "if(g.rw("+h(bankSlot)+")!="+h(bankAddress)+"||g.rw("+h(bankCountSlot)+")!="+moduleCount+")return -1;",
        "int body=g.rw(o+20),pattern=g.rw(o+32),row=g.rw(o+36);switch(f){"+route.join("")+"default:return -1;}}",
        "private static int word(String t,int p){int v=0;for(int i=0;i<6;i++){int c=t.charAt(p+i);",
        "v=(v<<6)|(c>='a'?c-'a'+26:c>='A'?c-'A':c>='0'?c-'0'+52:c=='+'?62:63);}return v;}",
        "private static int lookup(Game g,String t,int a,int body,int pattern,int row){",
        "int l=0,hi=t.length()/42;while(l<hi){int m=(l+hi)>>>1;if(word(t,m*42)<a)l=m+1;else hi=m;}",
        "int v=-1;for(int p=l*42;p<t.length()&&word(t,p)==a;p+=42){",
        "if(word(t,p+6)!=body||word(t,p+12)!=pattern||word(t,p+18)!=row)continue;",
        "int ch=word(t,p+24),mask=word(t,p+30);if(ch>=0){int start=g.R[6],c=g.R[3];",
        "if(!"+r("start",4)+"||!"+r("c",40)+"||c!=start+40*ch||g.R[5]<=ch||g.R[5]>32)continue;",
        "if(mask>=0&&(g.R[10]!=mask||g.rb(c+1)!=mask))continue;}",
        "int next=word(t,p+36);if(v>=0&&v!=next)return -1;v=next;}return v;}}");
    fs.writeFileSync(path.join(dir,"NativeMaxmodEvents.java"),out.join("\n")+"\n",{flag:"wx"});
    return result;
}
module.exports={prepareMaxmodEventLowering};
