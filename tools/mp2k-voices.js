"use strict";
const ROM=0x08000000,HEADER=0xc0;
function prepare(rom,banks,clips=[]){
    const rows=new Map(),samples=new Map(),waves=new Set(),splits=new Map();
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const ptr=(a,n,align=4)=>(a&(align-1))===0&&fit(a-ROM,n);
    function wave(a,compressed){
        if(samples.has(a))return samples.get(a).format===Number(compressed);
        if(!ptr(a,16))return false;
        const p=a-ROM,format=h(p),flags=h(p+2),frequency=w(p+4),start=w(p+8),size=w(p+12);
        if(format!==Number(compressed)||(flags!==0&&flags!==0x4000)||frequency===0||frequency>0x7fffffff||
            size===0||size>0x200000||start>=size)return false;
        if(compressed){
            const count=size+1,extra=count&63,used=(count>>>6)*33+
                (extra===0?0:extra===1?1:2+((extra-1)>>>1)),span=Math.ceil(count/64)*33;
            if(!ptr(a,16+used)||span>0x120000) return false;
            samples.set(a,{format,flags,frequency,start,size,used,span});return true;
        }
        if(!ptr(a,16+size))return false;
        const end=p+16+size,expected=(flags&0x4000)?b(p+16+start):0;
        const guard=fit(end,1)&&b(end)===expected?expected:-1;
        samples.set(a,{format,flags,frequency,start,size,guard});return true;
    }
    function load(a,families=true){
        if(rows.has(a))return families||rows.get(a).group===undefined;
        if(!ptr(a,12))return;
        const p=a-ROM,type=b(p),key=b(p+1),length=b(p+2),pan=b(p+3),
            data=w(p+4),env=[b(p+8),b(p+9),b(p+10),b(p+11)];
        let detail;
        if(type===64||type===128){
            if(!families||key!==0||length!==0||pan!==0||!ptr(data,12))return;
            const selector=w(p+8);
            if(type===128){
                if(selector!==0)return;
                if(!Array.from({length:128},(_,i)=>load(data+12*i,false)).some(Boolean))return;
                detail={group:data,selector:0};
            }else{
                if(!ptr(selector,128,1))return;
                const ids=Array.from({length:128},(_,i)=>{
                    const row=b(selector-ROM+i);
                    return row<128&&load(data+12*row,false)?row:-1;
                });
                if(!ids.some(x=>x>=0))return;
                const bound=splits.get(selector)??new Map();
                bound.set(data,ids);splits.set(selector,bound);detail={group:data,selector};
            }
        }else{
            if(key>127)return;
            const source=type&7;
            if(type&~63||source!==0&&(type&32)!==0)return;
            if(source===0){
                if(!wave(data,(type&32)!==0))return;
                detail={wave:data,env};
            }else if(source===3){
                if(!ptr(data,16)||env[0]>7||env[1]>7||env[2]>15||env[3]>7)return;
                waves.add(data);detail={wave:data,env};
            }else if(source===1||source===2||source===4){
                if(data>(source===4?1:3)||env[0]>7||env[1]>7||env[2]>15||env[3]>7)return;
                detail={wave:data,env};
            }else return;
        }
        rows.set(a,{type,key,length,pan,...detail});return true;
    }
    for(const [group,ids] of banks){
        if(!ptr(group,12))continue;
        for(const id of ids)if(id>=0&&id<128)load(group+12*id);
    }
    // A generated RAM score may override its ToneData argument. Only its
    // independently proved contiguous banks can contribute standalone rows.
    for(const base of clips){
        if(!ptr(base,12))continue;
        const p=base-ROM,tag=w(p),envelope=w(p+8);
        if((tag&~0x3c30)!==0||(tag&0xff00)!==0x3c00||(tag&0x20)===0)continue;
        for(let i=0;i<1024&&ptr(base+12*i,12);i++){
            const a=base+12*i,q=a-ROM;
            if(w(q)!==tag||w(q+8)!==envelope||!load(a,false))break;
        }
    }
    return {rows,samples,waves,splits};
}
module.exports={prepare};
