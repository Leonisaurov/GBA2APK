"use strict";
const z=require("node:assert/strict"),{discover}=require("../script-lifecycle-placement"),ROM=0x08000000;
for(const [d,opcode,id] of [[0,24,4],[0xb00,72,31]]){
    const r=Buffer.alloc(0x8000),p=q=>ROM+d+q,
        b=(a,v)=>r.writeUInt8(v,a-ROM),h=(a,v)=>r.writeUInt16LE(v,a-ROM),w=(a,v)=>r.writeUInt32LE(v,a-ROM),
        o=(a,...q)=>q.forEach((v,i)=>h(a+2*i,v)),
        bl=(a,q)=>{const x=q-a-4;o(a,0xf000|(x>>12&2047),0xf800|(x>>1&2047));},
        lit=(a,i,p,v)=>{const d=p-((a+4)&~3);z(d>=0&&d<1024&&!(d&3));h(a,0x4800|(i<<8)|(d>>2));w(p,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x400),apply=p(0x500),wait=p(0x580),rm=p(0x600),xy=p(0x700),type=p(0x800),
        half=p(0x900),v=p(0xa00),remove=p(0xb00),resolver=p(0xc00),lookup=p(0xd00),flagId=p(0xe00),flag=p(0xf00),
        del=p(0x1000),pos=p(0x1100),mtype=p(0x1200),s1=p(0x1300),s2=p(0x1400),s3=p(0x1500),
        wpc=p(0x2000),src=p(0x2200),header=p(0x2400),layout=p(0x2500),events=p(0x2600),objectRow=p(0x2700),
        slot=0x03001000+d,arena=0x02002000+d;
    [apply,wait,rm,xy,type].forEach((a,i)=>w(base+4*(opcode+i),a|1));bl(apply+12,v);
    o(rm,0xb500,0,0,0x0400,0x0c00,0,0,0x0600,0x0e00,0,0x680a,0x7951,0x7912,0,0,0x2000,0xbc02,0x4708);
    bl(rm+2,half);bl(rm+10,v);lit(rm+18,1,rm+40,slot);bl(rm+26,remove);
    o(remove,0xb500,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b,
        0,0,0x0600,0x2800,0xd110,0x4668,0x7800,0,0,0x0400,0x0c00,
        0,0,0x4668,0x7801,0x00c8,0x1840,0x0080,0,0x1840,0,0,0xb001,0xbc01,0x4700);
    bl(remove+18,resolver);bl(remove+32,flagId);bl(remove+40,flag);lit(remove+54,1,remove+80,arena);bl(remove+58,del);
    o(resolver,0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12);bl(resolver+16,lookup);
    o(resolver+20,0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001,0xbc10,0xbc02,0x4708);
    o(flagId,0xb500,0x0600,0x0e00,0,0x00c2,0x1812,0x0092,0x1852,0x7a10,0x7a51,0x7a92);
    lit(flagId+6,1,flagId+44,arena);bl(flagId+22,s1);o(flagId+26,0x0400,0x0c00,0xbc02,0x4708);
    o(flag,0xb510,0x0400,0x0c04,0x1c20);bl(flag+8,s2);
    o(flag+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,0x2000,0xbc10,0xbc02,0x4708);
    o(del,0xb500,0x7802,0x2102,0x4249,0x4011,0x7001);bl(del+12,s3);o(del+16,0xbc01,0x4700);
    o(xy,0xb570,0x1c06,0,0,0x0400,0x0c00,0,0,0x1c05,0x042d,0x0c2d,0x1c30,
        0,0,0x0400,0x0c00,0,0,0x1c04,0x0424,0x0c24,0x1c30,0,0,0x0400,0x0c00,0,0,
        0x1c02,0x062d,0x0e2d,0x0424,0x1424,0x0412,0x1412,0x1c28,0x1c21,0,0,0x2000,0xbc70,0xbc02,0x4708);
    for(const n of [4,24,44]){bl(xy+n,half);bl(xy+n+8,v);}
    bl(xy+74,pos);o(pos,0xb570,0x0600,0x0e05,0x0409,0x0c0c,0x0412,0x0c12,0,0x6800,0x2100,0x268e,0x0136,
        0x1983,0x7818,0x42a8,0xd105,0x809c,0x80da,0xe006);
    lit(pos+14,0,pos+40,slot);o(pos+44,0x3318,0x3101,0x293f,0xddf2,0xbc70,0xbc01,0x4700);
    o(type,0xb510,0x1c04,0,0,0x0400,0x0c00,0,0,0x68a2,0x7811,0x3201,0x60a2,0x0600,0x0e00,0,0,0x2000,0xbc10,0xbc02,0x4708);
    bl(type+4,half);bl(type+12,v);bl(type+28,mtype);
    o(mtype,0xb530,0x0600,0x0e04,0x0609,0x0e09,0,0x6800,0x2300,0x258e,0x012d,
        0x1942,0x7810,0x42a0,0xd103,0x7251,0xe005);
    lit(mtype+10,0,mtype+32,slot);o(mtype+36,0x3218,0x3301,0x2b3f,0xddf4,0xbc30,0xbc01,0x4700);
    const off=wpc+10; b(wpc,opcode);h(wpc+1,id);w(wpc+3,src);b(wpc+7,opcode+1);h(wpc+8,0);
    b(off,opcode+2);h(off+1,id);b(off+3,opcode+3);h(off+4,id);h(off+6,6);h(off+8,3);
    b(off+10,opcode+4);h(off+11,id);b(off+13,8);b(off+14,0xff);
    b(objectRow,id);w(header,layout);w(header+4,events);w(layout,16);w(layout+4,9);
    const common={base,end,runner},owner={kind:2,id,header,events,objectRow},task={},
        warp={...common,destination:{index:0,header,layout,group:0,number:0}},
        previous={kind:"offline-structure-only",object:{resolver:lookup,arena},task,readers:{half},
            apply:{handler:apply|1},wait:{handler:wait|1}},
        walk={...common,offset:wpc,frontier:off,proof:{...common,apply:wpc,wait:wpc+7,object:{id,mapGroup:0,mapNumber:0,resolver:lookup,arena,mapSlot:slot},
            owner,task,movement:{start:src,end:src+2}},
            records:[{offset:wpc,opcode,target:apply|1},{offset:wpc+7,opcode:opcode+1,target:wait|1}]},
        world={headerBegin:header,records:[[layout,events]],groups:[0],objectRows:new Map([[objectRow,{localId:id}]]),
            layouts:new Map([[layout,{width:16,height:9}]])};
    const opts={walk,warp,previous,worldPlans:[world]};
    r.readUInt8=function(q){z(q!==off+14-ROM,"following opcode cannot be read");return Buffer.prototype.readUInt8.call(this,q);};
    const a=discover(r,opts);z(a);z.equal(a.frontier,off+14);
    z.deepEqual(a.records.map(q=>[q.kind,q.operands]),[["remove-lifecycle-live-object",[id]],
        ["set-lifecycle-template-position",[id,6,3]],["set-lifecycle-template-type",[id,8]]]);
    z.deepEqual(a.reader,{at:type+18,reg:1,src:2});
    for(const [p,v,n=2] of [[rm+40,slot+4,4],[remove+80,arena+4,4],[flagId+44,arena+8,4],[pos+40,slot+4,4],
        [mtype+32,slot+4,4],[del+10,0x7002],[mtype+28,0x7252],[pos+32,0x805c],[flag+28,0x4388],
        [off+1,id+1],[off+4,id+1],[off+11,id+1],[off+6,16],[off+8,9],[type+18,0x7810],[xy+44,0x2000],
        [objectRow,id+1,1],[header+4,events+4,4],[wpc+3,src+1,4]]){
        const q=Buffer.from(r);q.writeUIntLE(v,p-ROM,n);z.equal(discover(q,opts),null);
    }
    z.equal(discover(r,{...opts,worldPlans:[world,world]}),null);
}
console.log("PASS two relocated lifecycle placements, 40 negatives, no resources or following action");
