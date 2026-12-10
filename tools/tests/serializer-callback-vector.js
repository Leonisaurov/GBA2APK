"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{serializerCallbacks}=require("../thumb-callback-catalog");
const ROM=0x08000000,out=process.argv[2];
for(const [id,start,lo,last,fixed,sentinel] of [[0,0x250,3,9,6,8],[1,0x2b2,2,10,5,9]]){
    const b=Buffer.alloc(0x1200),h=(a,v)=>b.writeUInt16LE(v,a),w=(a,v)=>b.writeUInt32LE(v>>>0,a),
        seq=(a,...xs)=>xs.forEach((v,j)=>h(a+2*j,v)),
        br=(a,t,op,mask)=>h(a,op|(((t-a-4)>>1)&mask)),
        bl=(a,t)=>{const d=t-a-4;seq(a,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(a,r,p,v)=>{h(a,0x4800|r<<8|((p-((a+4)&~3))>>2));w(p,v);},
        f=start+300,fret=f+40,clear=0x03002400+16*id,cursor=clear+4,
        data=(f+164)&~3,alt=0x620+0x2a*id,ap=(alt+60)&~3,
        table=0x7f0+0x78*id,veneer=0x960+0x34*id,helper=veneer+12,
        mark=veneer+76,first=veneer+116,second=veneer+142,third=veneer+180,
        marker=0x30+id;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+start+1);w(0x20c,ROM+mark+1);
    seq(start,0xb530,0x1c0d,0x0400,0x0c04);
    br(start+8,start+46,0xe000,2047);
    seq(start+46,0x1e20|(lo<<6),0x0400,0x0c00,0x2800|last-lo,0xd900);
    br(start+56,fret,0xe000,2047);br(start+58,f-68,0xe000,2047);
    h(f-68,0x2c00|sentinel);br(f-66,fret,0xd000,255);h(f-64,0x1c20);bl(f-62,helper);
    h(f-58,0x2c00|fixed);br(f-56,f,0xd100,255);br(f-54,fret,0xe000,2047);
    lit(f-40,1,data,ROM+table);h(f-38,0x680a|(fixed<<6));
    lit(f,1,data+4,clear);seq(f+2,0x2000,0x6008);lit(f+6,0,data,ROM+table);
    seq(f+8,0x00a1,0x1809);lit(f+12,0,data+8,cursor);seq(f+14,0x6800,0x680a,0x1c29);
    bl(f+20,veneer);br(f+24,fret,0xe000,2047);seq(fret,0xbc30,0xbc02,0x4708);
    lit(alt,0,ap,ROM+table);seq(alt+2,0x882a,0x0092,0x1812);
    lit(alt+8,4,ap+4,cursor);seq(alt+10,0x6820,0x1d29,0x6812);
    bl(alt+16,veneer);h(alt+20,0x6020);
    h(veneer,0x4710);h(helper,0x4770);seq(mark,0x2777,0xe7fe);
    for(const [fn,val] of [[first,marker],[second,0x36],[third,0x3f]])seq(fn,0xb500,0x2000|val,0xbc02,0x4708);
    for(const [index,fn] of [[lo+1,first],[last,second],[fixed,third],[sentinel,third],[last+1,third]])
        w(table+4*index,ROM+fn+1);
    const plans=serializerCallbacks(b),plan=plans.get(ROM+f+16);
    assert.equal(plans.size,1);
    assert.deepEqual([...plan.targets],[ROM+first+1,ROM+second+1]);
    assert.match(plan.code,/case [0-9]+:R\[2\]=g.readProvedCartWord\(R\[1\],0x0\);break;/);
    assert.ok(!plan.code.includes("case "+(last+1)+":")&&!plan.code.includes("case "+sentinel+":")&&!plan.code.includes("case "+fixed+":"));
    for(const edit of [
        x=>x.writeUInt16LE(0x0e04,start+6),x=>x.writeUInt16LE(0x0e00,start+50),
        x=>x.writeUInt16LE(0xda00,start+54),x=>x.writeUInt16LE(0x2c00,f-68),
        x=>x.writeUInt16LE(0x6802,f-38),x=>x.writeUInt16LE(0x4718,veneer),
        x=>x.writeUInt32LE(ROM+table+4,ap),x=>x.writeUInt16LE(0x0052,alt+4),
        x=>x.writeUInt32LE(ROM+table+1,table+4*(lo+1)),
        x=>x.writeUInt32LE(ROM+first,table+4*(lo+1)),
        x=>x.writeUInt16LE(0x2100,first),
    ]){const bad=Buffer.from(b);edit(bad);assert.equal(serializerCallbacks(bad).size,0);}
    const neighbor=Buffer.from(b);
    neighbor.writeUInt32LE(0xffffffff,table+4*(last+1));
    assert.deepEqual(serializerCallbacks(neighbor).get(ROM+f+16),plan);
    if(out){
        fs.writeFileSync(out+"/serializer-"+id+".gba",b);
        fs.writeFileSync(out+"/serializer-"+id+".expect",[lo+1,clear,cursor,ROM+mark,marker].join(" ")+"\n");
    }
}
console.log("PASS relocated serializer vectors, exact aliases and 22 structural rejects");
