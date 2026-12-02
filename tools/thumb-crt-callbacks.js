"use strict";
const find=require("./halfword-candidates");
const {translateARM,translateThumb}=require("./arm.js");
const gnuStartup=require("./thumb-gnu-startup-copy");
const ROM=0x08000000;
function collect(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fits=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const literal=(p,r)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+(h(p)&255)*4;
        return fits(q,4)?w(q):null;
    };
    function linked(p){
        if(!fits(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return null;
        const q=p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
        return fits(q,2)?q:null;
    }
    const destinations=new Map(),out=new Map();
    for(const p of find(rom,0xffff,0xcd08,0xc0,rom.length-1)){
        if(!fits(p-12,24)||h(p-8)!==0x1b76||h(p-6)!==0x10b6||h(p-4)!==0xd006||
            h(p-2)!==0x2400||h(p+2)!==0x3401||h(p+8)!==0x42a6||h(p+10)!==0xd1f9)continue;
        const target=linked(p+4);if(target===null||h(target)!==0x4718)continue;
        const start=literal(p-12,5),end=literal(p-10,6);
        if(start!==null&&end!==null&&end>start&&(start&3)===0&&(end&3)===0&&end-start<=128)
            destinations.set(start+":"+end,[start,end]);
        if(destinations.size>128)return new Map();
    }
    // ARM startup consumers walk the initialized array with an ARMv4T
    // MOV lr,pc / BX veneer instead of a Thumb BL veneer.
    const armLiteral=(p,r)=>{
        if(!fits(p,4)||((w(p)&0xff7ff000)>>>0)!==((0xe51f0000|(r<<12))>>>0))return null;
        const q=p+8+((w(p)&0x800000)?1:-1)*(w(p)&4095);
        return !(q&3)&&fits(q,4)?w(q):null;
    };
    const armCall=p=>{
        const op=w(p);if((op>>>24)!==0xeb)return null;
        const q=p+8+4*((op<<8)>>8);
        return fits(q,24)?q:null;
    };
    const armSites=typeof rom.matchWords==="function"?rom.matchWords(0xe5b53004,0xe0,rom.length-23):[];
    if(typeof rom.matchWords!=="function")for(let p=0xe0;p+24<=rom.length;p+=4){
        if(w(p)!==0xe5b53004)continue;
        if(armSites.length>=16384)return new Map();
        armSites.push(p);
    }
    let armScanned=0;
    for(const p of armSites){
        if(++armScanned>16384)return new Map();
        if(w(p)!==0xe5b53004||w(p-4)!==0xe2455004||w(p+4)!==0xe2844001||
            w(p+8)!==0xe1a0e00f||w(p+12)!==0xe12fff13||w(p+16)!==0xe1560004)continue;
        let upper=null,lower=null;
        if(w(p+20)===0x1afffff9&&w(p-8)===0xe3a04000&&w(p-12)===0x0a000007&&w(p-16)===0xe1b06146){
            let sub=p-20;
            if(w(sub)!==0xe0466005){
                const q=armCall(sub),save=[0xe1a0c00d,0xe92ddff8,0xe24cb004,0xe24bd028,0xe89d6ff0,0xe12fff1e];
                if(q===null||!save.every((op,i)=>w(q+4*i)===op)||w(sub-4)!==0xe0466005)continue;
                sub-=4;
            }
            upper=armLiteral(sub-8,6);lower=armLiteral(sub-4,5);
        }else if(w(p+20)===0x8afffff9){
            // Equivalent unsigned loop: compare the original array bounds
            // instead of testing the shifted count, and use BHI after CMP.
            if(w(p-24)===0xe1530005&&w(p-20)===0xe0436005&&w(p-16)===0x0a000008&&
                w(p-12)===0xe3a04000&&w(p-8)===0xe1a06146){
                upper=armLiteral(p-32,3);lower=armLiteral(p-28,5);
            }else if(w(p-24)===0xe0436005&&w(p-20)===0xe1530005&&w(p-16)===0xe1a06146&&
                w(p-12)===0x0a000007&&w(p-8)===0xe3a04000){
                upper=armLiteral(p-28,3);lower=armLiteral(p-32,5);
            }
        }
        if(upper!==null&&lower!==null&&upper>lower&&!(upper&3)&&!(lower&3)&&upper-lower<=128)
            destinations.set(lower+":"+upper,[lower,upper]);
        if(destinations.size>128)return new Map();
    }
    // The modern libgcc/newlib template is only authoritative when reached
    // by the proved CRT footer. Bind each pointer to its original CRT store;
    // the constructor iterator still reads writable RAM, not a frozen table.
    const copies=gnuStartup.describe(rom),data=copies.find(p=>p.section==="data");
    if(data?.initializer&1){
        const q=(data.initializer&~1)-ROM,stub=linked(q+20);
        const pair=p=>fits(p,26)&&h(p+4)===0x1b5e&&h(p+6)===0x10b6&&
            h(p+8)===0x42ab&&h(p+10)===0xd006&&h(p+12)===0x2400&&
            h(p+14)===0xcd08&&h(p+16)===0x3401&&linked(p+18)===stub&&
            h(p+22)===0x42a6&&h(p+24)===0xd8f9;
        const insideSource=(a,n)=>copies.some(p=>p.bytes&&a<p.src+p.bytes&&p.src<a+n);
        if(fits(q,82)&&!(q&3)&&h(q)===0xb570&&stub===q+80&&h(stub)===0x4718&&
            h(q+2)===0x4b0f&&h(q+4)===0x4d0f&&h(q+32)===0x4b09&&h(q+34)===0x4d0a&&
            !insideSource(ROM+q,stub+2-q)&&pair(q+2)&&pair(q+32)&&
            linked(q+28)!==null&&h(q+58)===0xbc70&&h(q+60)===0xbc01&&h(q+62)===0x4700){
            const ranges=[q+2,q+32].map(p=>[literal(p+2,5),literal(p,3)]);
            const typed=[];
            let valid=true;
            for(const [lo,hi] of ranges){
                if(lo===null||hi===null||(lo&3)||(hi&3)||lo<data.dst||hi>data.end||hi<lo||hi-lo>128){valid=false;break;}
                for(let dest=lo;dest<hi;dest+=4){
                    const source=data.src+dest-data.dst,raw=w(source-ROM),thumb=!!(raw&1);
                    const start=(raw&~1)-ROM,width=thumb?2:4;
                    if(!fits(start,width)||insideSource(ROM+start,width)||start>=q&&start<=stub||
                        (!thumb&&(start&3))||(thumb?translateThumb(h(start),ROM+start,
                            fits(start+2,2)?h(start+2):null):translateARM(w(start),ROM+start))===null){
                        valid=false;break;
                    }
                    typed.push({source,dest,end:data.end,link:data.link,targets:[raw],fullEnd:true});
                }
            }
            if(valid&&typed.length&&typed.length<=32&&new Set(typed.map(p=>p.dest)).size===typed.length)
                out.set(data.site,typed);
        }
    }
    if(!destinations.size)return out;
    for(let p=0xc0;p+10<=Math.min(rom.length,0x1000);p+=2){
        const site=linked(p+6);
        if(site===null||!fits(site,20))continue;
        const op=[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770];
        if(!op.every((v,i)=>h(site+2*i)===v))continue;
        const source=literal(p,1),dest=literal(p+2,2),end=literal(p+4,4);
        if(source===null||dest===null||end===null||(dest&3)||(end&3)||end-dest>128||
            ![...destinations.values()].some(([lo,hi])=>lo>=dest&&hi<=end)||
            (source&3)||!fits(source-ROM,end-dest)||
            !(dest>=0x02000000&&end<=0x02040000||dest>=0x03000000&&end<=0x03007ffc))continue;
        const targets=[];
        for(let at=source-ROM;at<source-ROM+end-dest;at+=4){
            const raw=w(at),thumb=!!(raw&1),start=(raw&~1)-ROM,width=thumb?2:4;
            if(!fits(start,width)||start+width>source-ROM||(!thumb&&(start&3)))break;
            const translated=thumb?translateThumb(h(start),ROM+start,fits(start+2,2)?h(start+2):null):
                translateARM(w(start),ROM+start);
            if(translated===null)break;
            targets.push(raw);
        }
        if(targets.length*4!==end-dest)continue;
        const key=ROM+site+10;
        if(!out.has(key))out.set(key,[]);
        const rows=out.get(key);
        if(!rows.some(r=>r.source===source&&r.dest===dest&&r.end===end&&r.link===ROM+p+11))
            rows.push({source,dest,end,link:ROM+p+11,targets});
        if(rows.reduce((sum,row)=>sum+row.targets.length,0)>128)return new Map();
    }
    return out;
}
exports.collect=collect;
exports.guard=function(rows){
    return rows.flatMap(p=>p.targets.map((target,i)=>{
        const a=p.source+i*4,b=p.dest+i*4,left=p.end-b,hex=v=>"0x"+v.toString(16)+"u";
        return {target,condition:`${p.fullEnd?`R[4]==${hex(p.end)} && `:""}R[14]==${hex(p.link)} && R[1]==${hex(a)} && R[2]==${hex(b)} && R[3]==${left}`,
            body:`R[0]=${hex(target)}; R[1]+=4;`};
    }));
};
