"use strict";
const find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=n=>"0x"+(n>>>0).toString(16);
function prepare(rom,switchPools){
    const sites=new Map(),size=rom.length,h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=size;
    const eq=(p,ops)=>fit(p,2*ops.length)&&ops.every((v,i)=>h(p+2*i)===v);
    function lit(p,r){
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    }
    const branch=(p,kind,bits)=>fit(p,2)&&(h(p)&(0xffff<<(bits)))===kind?
        p+4+2*((h(p)<<(32-bits))>>(32-bits)):-1;
    const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const ram=(a,n)=>Number.isInteger(a)&&!(a&(n-1))&&
        (a>=0x02000000&&a+n<=0x02040000||a>=0x03000000&&a+n<=0x03008000);

    // A second routine reads the same published arena and distinct u16
    // cursor/count. One case demonstrably feeds the +6 tag back through the
    // count gate and the independently typed +4 halfword on the next row.
    const readers=new Map();
    for(const lane of find(rom,0xffff,0x7998,HEADER+76,size-2)){
        const q=lane-72,slot=lit(q,6),cursor=lit(q-2,4),state=lit(q-4,5),count=lit(q+22,1);
        if(!slot||!cursor||!state||!count||!ram(slot.value,4)||!ram(cursor.value,2)||
           !ram(count.value,2)||!ram(state.value,1)||branch(q+2,0xe000,11)!==q+64||
           !eq(q+16,[0x8820,0x3001,0x8020])||
           !eq(q+24,[0x0400,0x0c00,0x8809,0x4288,0xd250,0x8820,0x6831,0x00c0,0x1840,0x8880])||
           !eq(q+64,[0x8820,0x6831,0x00c0,0x1843,0x7998,0x2802,0xd024,0x2802,0xdc08,
               0x2800,0xd010,0x2801,0xd014,0xe02f])||
           !lit(q+132,0)||!eq(q+134,[0x7819,0x0049,0x3001,0x1809,0x78d8,0x7008])||
           branch(q+146,0xe000,11)!==q+188||!eq(q+188,[0x782a,0x2a00])||
           branch(q+192,0xd100,8)!==q+16)continue;
        const key=slot.value+":"+count.value+":"+cursor.value;
        const known=readers.get(key)??[];
        known.push({base:q-4,bytes:198,pools:[slot.at,cursor.at,state.at,count.at,lit(q+132,0).at]});
        readers.set(key,known);
    }
    if(!readers.size)return sites;
    for(const lane of find(rom,0xffff,0x0ce0,HEADER+6,size-64)){
        const p=lane-6,slot=lit(p,1),count=lit(p+4,5),otherCursor=lit(p+12,2),source=lit(p+22,0),
            cursor=lit(p+46,4),slotAgain=lit(p+58,3);
        if(!slot||!count||!cursor||!source||!otherCursor||!slotAgain||slotAgain.value!==slot.value||
           !ram(slot.value,4)||!ram(count.value,2)||!ram(cursor.value,2)||!ram(otherCursor.value,2)||
           [count.value,cursor.value,otherCursor.value].some((a,i,ar)=>
                overlap(a,2,slot.value,4)||ar.some((v,j)=>j!==i&&v===a))||
           !eq(p+2,[0x600b])||!eq(p+6,[0x0ce0,0x8028,0x2400])||
           !eq(p+14,[0x4690,0x4284,0xda0c,0x1c0e])||
           !eq(p+24,[0x6802,0x6843,0x6831,0x00e0,0x1840,0x6002,0x6043,0x3401,0x8828,0x4284,0xdbf6])||
           !eq(p+48,[0x2200,0x8022,0x4641,0x800a,0x2100])||!eq(p+60,[0x6818,0x8081,0x7182]))continue;
        const linked=readers.get(slot.value+":"+count.value+":"+cursor.value);
        if(linked?.length!==1)continue;
        let frame=-1;
        for(let q=p-22;q>=Math.max(HEADER,p-256);q-=2){
            if(eq(q,[0xb5f0,0x464f,0x4646,0xb4c0,0x1c0b,0x0600,0x0e00,0x0414,0x2801])&&
               eq(q+20,[0x2802])&&branch(q+22,0xd000,8)===p){frame=q;break;}
        }
        const data=source.value-ROM;
        if(frame<0||!fit(data,8)||(data&3)||overlap(data,8,frame,p+66-frame)||
           overlap(data,8,linked[0].base,linked[0].bytes)||
           [...linked[0].pools,slot.at,count.at,cursor.at,otherCursor.at,source.at,slotAgain.at]
              .some(a=>overlap(data,8,a,4)))continue;
        // All eight lanes come from this exact paired backing, including
        // the high byte of word 2, not inferred from the old first-word lane.
        for(const [off,d] of [[0,2],[4,3]]){
            const base=hex(source.value),addr=`R[0]+${off}`;
            sites.set(ROM+p+24+off/2,
                `R[${d}]=R[0]==${base}?g.readProvedCartWord(${addr},${hex(w(data+off))}):g.rw(${addr});`);
        }
        // The exact same initializer may finish by indexing the published
        // row again, writing a lane, then dispatching a narrowed helper
        // return. Its preceding LDRs already independently used five
        // literal cells. Pass only their instruction sites to the switch
        // recognizer. It still verifies the table, complete gaps and targets.
        if(switchPools&&fit(p+66,32)&&
           eq(p+66,[0x8820,0x6819,0x00c0,0x1840,0x7002])&&
           (h(p+76)&0xf800)===0xf000&&(h(p+78)&0xf800)===0xf800&&
           eq(p+80,[0x0600,0x0e00])&&(h(p+84)&0xff00)===0x2800&&
           (h(p+86)&0xff00)===0xd800&&eq(p+88,[0x0080])&&
           lit(p+90,1)&&eq(p+92,[0x1840,0x6800,0x4687])){
            const helper=p+80+((h(p+76)<<21)>>9)+2*(h(p+78)&2047),
                cells=[slot,count,otherCursor,source,cursor], pointer=lit(p+90,1),
                table=pointer.value-ROM, entries=(h(p+84)&255)+1;
            if(fit(helper,2)&&!(helper>=frame&&helper<p+98)&&!overlap(helper,2,data,8)&&
               fit(table,4*entries)&&!overlap(helper,2,table,4*entries)&&
               ![...cells,pointer].some(x=>overlap(helper,2,x.at,4))){
                if(new Set(cells.map(x=>x.at)).size===cells.length){
                    const offsets=[0,4,12,22,46];
                    switchPools.set(p+94,{loads:cells.map((x,i)=>({site:p+offsets[i],slot:x.at}))});
                }
            }
        }
        if(sites.size>32){switchPools?.clear();return new Map();}
    }
    return sites;
}
module.exports={prepare};
