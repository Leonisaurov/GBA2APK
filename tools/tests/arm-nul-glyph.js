"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),find=require("../mono-glyph-lowering").findNulArm,dir=process.argv[2];
for(const [i,[entry,printer,font,x,y]] of [[0x240,0x380,0xa80,4,3],[0x44c,0x5a4,0x1384,18,22]].entries()){
    const b=Buffer.alloc(0x3000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),base=0x08000000,pool=printer+160,
        text=font+4*64,other=text+32,onlyCatalog=text+52,catalog=font-64,
        cursor=i?8:5,counter=i?9:4,loop=font-128,first=i?72:40,cx=i?34:20;
    const lit=(p,r,a)=>(a>=p+8?0xe59f0000:0xe51f0000)|(r<<12)|Math.abs(a-p-8),call=(p,t)=>0xeb000000|(((t-p-8)>>2)&0xffffff),
        put=(p,...ops)=>ops.forEach((op,n)=>w(p+4*n,op));
    w(0,0xea000000|((entry-8)>>>2));b[0xb2]=0x96;
    put(entry,lit(entry,0,pool+4),0xe3a01000|x,0xe3a02000|y,0xe3a0301f,call(entry+16,printer),0xea000000|(((loop-entry-28)>>2)&0xffffff));
    put(entry+48,lit(entry+48,0,pool+8),call(entry+52,printer));
    put(pool,base+font,base+text,base+other);
    put(loop,lit(loop,cursor,loop+52),0xe3a00000|(counter<<12)|first,0xe3a01000|cx,0xe1a02000|counter,
        0xe3a0301f,0xe4900004|(cursor<<16),call(loop+24,printer),
        0xe2800008|(counter<<16)|(counter<<12),
        0xe3500000|(counter<<16)|(first+16),0x1afffff7,0xeafffffe);
    w(loop+52,base+catalog);put(catalog,base+onlyCatalog,base+other);
    put(printer,0xe92d07f0,0xe3a090f0,0xe0090992,0xe0899001,0xe2899406,lit(printer+20,10,pool),
        0xe4d04001,0xe3540000,0x0a000015,0xe3540020,0x03a04000,0x12444025,
        0xe08aa304,0xe1a07009,0xe2899008,0xe3a05008,0xe3a06004,0xe0da10b2,
        0xe1a02421,0xe21110ff,0x11a01003,0xe21220ff,0x11a02003,0xe1811402,0xe0c710b2,
        0xe2566001,0x1afffff5,0xe28770e8,0xe2555001,0x1afffff1,0xeaffffe5,0xe8bd07f0,0xe1a0f00e);
    b.write("' &'",text,"ascii");b.write("&'",other,"ascii");b.write("'&",onlyCatalog,"ascii");
    for(let glyph=1;glyph<4;glyph++)for(let row=0;row<8;row++)for(let col=0;col<8;col++)
        b[font+glyph*64+row*8+col]=Number((row+(col+glyph)*glyph)%(glyph+2)===0);
    const p=find(b);assert.equal(p.length,1);assert.deepEqual(p[0].messages.map(m=>m.line),["' &'","&'","'&"]);
    assert.deepEqual(p[0].catalogues[0].labels,[base+onlyCatalog,base+other]);
    for(const [at,val] of [[printer+24,0xe5d04001],[printer+36,0xe3540001],[printer+68,0xe0da10b4],
        [pool,base+font+4],[pool+4,base+text+1],[font,1],[font+64,2],
        [entry+16,call(entry+16,printer+4)]]){
        const copy=Buffer.from(b);copy.writeUInt32LE(val>>>0,at);assert.deepEqual(find(copy),[],"mutation "+at.toString(16));
    }
    for(const [at,val] of [[loop+8,0xe3a02000|cx],[loop+20,0xe4900008|(cursor<<16)],
        [loop+28,0xe2800004|(counter<<16)|(counter<<12)],[loop+32,0xe3500000|(counter<<16)|(first+17)],
        [loop+36,0x1afffff6],[catalog,base+font+1]]){
        const copy=Buffer.from(b);copy.writeUInt32LE(val>>>0,at);const plan=find(copy);
        assert.equal(plan.length,1);assert.deepEqual(plan[0].catalogues,[],"catalogue mutation "+at.toString(16));
    }
    // Only slot 1 is witnessed, although adjacent slot 0 also fits.
    const indexed=Buffer.from(b),wi=(p,v)=>indexed.writeUInt32LE(v>>>0,p),
        wrap=0x2000+i*0x100,caller=wrap+0x80,rowA=text+72,rowB=text+82,endText=text+92,
        publish=caller+0x20,putI=(p,...ops)=>ops.forEach((op,n)=>wi(p+n*4,op));
    putI(wrap,0xe92d403f,0xe1a04001,0xe1a05002,0xe3a01010,0xe1a02008,0xe3a03003,call(wrap+0x18,printer),0xe1a02005);
    for(const [rel,gate,x,address,poolSlot] of [[0x20,0xe3140102,64,rowA,wrap+0xc0],[0x48,0xe3140101,40,rowB,wrap+0xc4]]){
        const at=wrap+rel;
        putI(at,0xe3a05048,gate,0x0a000007,lit(at+12,0,poolSlot),0xe0800102,0xe0800002,
            0xe3a01000|x,0xe1a02008,0xe3a03003,call(at+36,printer));
        wi(poolSlot,base+address);
    }
    putI(caller,0xe3a02001,0xe3811002,lit(caller+8,0,wrap+0xc8),call(caller+12,wrap));
    wi(wrap+0xc8,base+text);
    putI(publish,lit(publish,0,wrap+0xcc),call(publish+4,printer));
    wi(wrap+0xcc,base+endText);
    indexed.set([38,39,39,39,0,39,38,38,39,0],rowA);
    indexed.set([38,39,39,38,0,38,38,39,38,0],rowB);
    indexed.write("&&",endText,"ascii");
    function slots(bytes){
        const [result]=find(bytes);
        assert.ok(result,"font and original strings remain recognized");
        return result.messages.filter(m=>m.start>=base+rowA&&m.start<base+endText).map(m=>m.start);
    }
    assert.deepEqual(slots(indexed),[base+rowA+5,base+rowB+5]);
    for(const [at,value] of [[caller,0xe3a02002],[caller+4,0xe3812002],[wrap+0x1c,0xe1a02006],[wrap+0x34,0xe0800003]]){
        const altered=Buffer.from(indexed);altered.writeUInt32LE(value>>>0,at);
        assert.deepEqual(slots(altered),[],"bad witness "+at.toString(16));
    }
    const noNul=Buffer.from(indexed);noNul[rowA+9]=38;
    assert.deepEqual(slots(noNul),[base+rowB+5]);
    const stem=dir+"/nul-"+i;fs.writeFileSync(stem+".gba",b);
    fs.writeFileSync(stem+".args",[base+text,base+font,x,y,cx,first,base+catalog,counter,cursor].join(" ")+"\n");
}
