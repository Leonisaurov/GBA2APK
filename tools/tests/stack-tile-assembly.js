"use strict";
const assert=require("node:assert/strict"),COPY=require("../bounded-scalar-fields").armReferenceCopyBody(),
    {vramTileUploads}=require("../vram-tile-uploads"),ROM=0x08000000;
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x2000),d=0x100*i,p=0x700+d,pool=p+0x160,src=0x1500+d,body=0x300+d,
        arm=0x03001000+d,v=0xd00;
    const h=(a,value)=>b.writeUInt16LE(value,a),w=(a,value)=>b.writeUInt32LE(value,a),seq=(a,...x)=>x.forEach((z,j)=>h(a+2*j,z));
    const byte=(r,n)=>0x7818|n<<6|r,lit=(a,r,cell,value)=>{h(a,0x4800|r<<8|(cell-((a+4)&~3))/4);w(cell,value);};
    const bl=(a,t)=>{const n=(t-a-4)>>1;seq(a,0xf000|((n>>11)&2047),0xf800|(n&2047));};
    COPY.forEach((op,j)=>w(body+4*j,op));w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,arm+56);
    const bank={source:ROM+body,dest:arm,bytes:4*COPY.length,instructions:COPY.map((_,j)=>({offset:4*j,width:4,thumb:false}))};
    lit(p,3,pool,ROM+src);
    let q=p+2;
    for(let j=0;j<7;j++){
        const n=28-4*j;
        seq(q,...(j===6?[byte(1,n),byte(2,n+1)]:[byte(2,n+1),byte(1,n)]),0x0212,0x430a,byte(1,n+2),0x0409,0x4311,byte(2,n+3));
        q+=16;if(j===1){seq(q,0x9800);q+=2;}
        seq(q,0x0612,0x430a,j===0?0x9212:0x6002|(j<<6));q+=6;
    }
    seq(q,byte(1,1),byte(2,0),0x0209,0x4311,byte(2,2),byte(3,3),0x0412,0x430a,0x061b,0x4313);
    seq(p+0xb2,0x0001,0x61c3,0x2220);lit(p+0xb8,0,pool+4,0x06011000+32*i);bl(p+0xba,v);
    for(let j=0;j<32;j++)b[src+j]=(4*j+i)&255;b[src]=0;
    const plans=x=>vramTileUploads(x,[bank]).tableSites;
    const found=plans(b);assert.equal(found.size,32);
    for(const [site,{guard,assignment}] of found){
        const op=b.readUInt16LE(site-ROM),r=op&7,offset=(op>>>6)&31;
        const check=new Function("Program","R","return "+guard),apply=new Function("R",assignment),R=[0,0,0,ROM+src];
        assert(check({NO_CARTRIDGE:true},R));apply(R);assert.equal(R[r],b[src+offset]);
        R[3]=ROM+src+4;assert(!check({NO_CARTRIDGE:true},R));
    }
    for(const at of [p+8,p+16,p+0x5a,p+0xba]){
        const bad=Buffer.from(b);bad[at]^=1;assert.equal(plans(bad).size,0);
    }
    const neighbor=Buffer.from(b);neighbor[src+32]=0xff;assert.deepEqual(plans(neighbor),found);
    const f=0xf00+i*0x20,list=0x1800+i*0x20,owner=0x02001400;
    seq(f-22,0x4643,0x0019,0x2202,0x6a0b,0x3b01,0x4692,0x2b06,0xd804);
    lit(f-6,2,f+0x240,ROM+list);seq(f-4,0x009b,0x18d2,0x6b53,0x469a,0x465b,0x2507,0x2238,0x5e9b);
    seq(f+0x1ac,0x4655,0x041b,0x0c1b,0x18ed,0x8015,0x464d,0x18ed,0x8055);
    const members=[0,3,4,41,110,1,6];members.forEach((v,j)=>w(list+52+4*j,v));
    const {guard,assignment}=plans(b).get(ROM+f),test=new Function("R","g","Program","return "+guard),use=new Function("R",assignment),
        R=[0,owner,ROM+list,0],program={NO_CARTRIDGE:true};
    for(const [j,v] of members.entries()){
        R[2]=ROM+list+4*j;R[3]=4*j;
        assert(test(R,{rw:a=>a===owner+32?j+1:79},program));use(R);assert.equal(R[3],v);
        R[3]=4*j;assert(!test(R,{rw:()=>j},program));
    }
    R[2]=ROM+list+28;R[3]=28;assert(!test(R,{rw:()=>8},program));
    const bad=Buffer.from(b);bad[f-10]^=1;assert(!plans(bad).has(ROM+f));
    const skin=0x1300+i*0x20,np=skin+0x110,saddr=0x1b03+0x40*i,skinTile=0x1c00+i*0x40;
    seq(skin-40,0xb5f0);lit(skin-38,1,np,0x03000000);
    seq(skin-36,0x46de,0x4657,0x464e,0x4645,0x6808,0x21a6,0xb5e0);
    seq(skin-20,0x0109,0x68db,0x5841,0x6d1a,0xb085,0x290d,0xd05b,0x290a,0xd059);
    lit(skin-2,1,np+4,ROM+saddr);seq(skin,0x5c52,0x9202,0x22fc,0x589b,0x2b00,0xd05c,0x2b02,0xd05e);
    lit(skin+16,3,np+8,ROM+skinTile);seq(skin+18,0x001a,0x9301,0x2120,0x468c,0x4462,0x4693);
    lit(skin+30,0,np+12,0x06017200);seq(skin+32,0x2220,0x4659);bl(skin+36,v);
    seq(skin+0xb2,0x2a03,0xdda3,0x2203);lit(skin+0xb8,1,np+16,ROM+saddr);
    seq(skin+0xba,0x5c52,0x9202,0x22fc,0x589b,0x2b00,0xd1a2);
    const vals=[0,32,40,56,80,96];vals.forEach((x,j)=>b[saddr+j]=x);
    for(let j=0;j<32;j++)b[skinTile+32+j]=(j&3)*0x10;
    const first=plans(b).get(ROM+skin),second=plans(b).get(ROM+skin+0xba);
    assert(first&&second);
    const get=new Function("Program","R",first.assignment),accept=new Function("Program","R","return "+second.guard);
    for(const [idx,value] of vals.entries()){
        const r=[0,ROM+saddr,idx];
        assert.equal(accept(program,r),idx<=3);get(program,r);assert.equal(r[2],value);
    }
    const full=vramTileUploads(b,[bank]).plans.find(x=>x.first===ROM+skin);
    assert.equal(full.copies[0].source,ROM+skinTile+32);
    seq(skin+0x28,0x21e4,0x9b01,0x0089,0x001a,0x4689,0x000e,0x2160,0x3280,0x468c,0x9203,0x001a,
        0x4462,0x4690,0x2240,0x4694,0x2401,0x2500,0x4463,0x469a);
    lit(skin+0x54,7,np+28,0x06017220);
    seq(skin+0x5e,0x4651,0x2403,0x0020);lit(skin+0x64,3,np+20,0x06010000);
    seq(skin+0x66,0x469c,0x4448,0x0140,0x2220,0x4460);bl(skin+0x70,v);
    seq(skin+0x74,0x3501,0x3604,0x2d04,0xd049,0x46b1,0x2d03,0xd000,0xe0fd,0x4641,0x2400);
    lit(skin+0x88,7,np+24,0x06017380);seq(skin+0x8a,0x0038,0x2220,0x3401);bl(skin+0x90,v);
    seq(skin+0x94,0x3720,0x2c04,0xd0ec);seq(skin+0xa4,0x2d03,0xd102,0x9903,0x2b00,0xd1d9,0x9901,0xe7eb);
    const lanes=()=>vramTileUploads(b,[bank]).dispatches.flat().filter(x=>x.skinLane);
    assert.deepEqual(lanes().map(x=>[x.source,x.repeat,x.skinLane]),[[ROM+skinTile+64,16,2],[ROM+skinTile+128,16,5],
        [ROM+skinTile,4,1],[ROM+skinTile+96,4,1],[ROM+skinTile+128,4,1],[ROM+skinTile,3,3]]);
    const mid=skin+0x280;
    lit(mid,3,mid+0x30,0x06017200);seq(mid+2,0x469c,0x01ef,0x2400,0x9901,0x4467,0xe6fd);
    assert.equal(lanes().at(-1).skinLane,4);assert.equal(lanes().at(-1).repeat,12);
    const strip=skin+0x136,spool=skin+0x320;
    seq(strip,0x9b02,0x10da,0x401d,0x2303,0x4692,0x2600,0x4698,0x2a00,0xd03e,0x9503,0x4643,
        0x4033,0x009b,0x4699,0x10b4,0x343a,0x0127);lit(skin+0x158,3,spool,0x06010000);
    seq(skin+0x15a,0x444f,0x017f,0x18fd,0x2e00,0xd000,0xe08a,0x0028,0x2220,0x4659);bl(skin+0x16c,v);
    lit(skin+0x170,3,spool+4,0x06010020);seq(skin+0x172,0x18fd,0x2701,0x2300,0x0032,0x2108,0x438a);
    seq(skin+0x18a,0x0028,0x2220,0x9901);bl(skin+0x190,v);seq(skin+0x194,0x3701,0x3520,0x1efb,0x425a,0x4153);
    seq(skin+0x1ac,0x9901,0x0028,0x2220,0x3701);bl(skin+0x1b4,v);
    seq(skin+0x1b8,0x3520,0x2f04,0xd1ec,0x3601,0x45b2,0xd1c2);seq(skin+0x256,0x9901,0x3160,0xe7a8);
    assert.deepEqual(lanes().filter(r=>r.skinLane>=6).map(r=>[r.skinLane,r.repeat]),[[6,1],[7,48],[8,48],[8,48]]);
    seq(skin+0x1a6,0x9901,0x3140,0xe059);seq(skin+0x25c,0x9901,0x3180);
    lit(skin+0x260,3,spool+8,0x06010060);
    seq(skin+0x262,0x469c,0x0120,0x4448,0x0140,0x2220,0x4460,0x3601);bl(skin+0x270,v);
    seq(skin+0x274,0x45b2,0xd000,0xe767);
    assert.deepEqual(lanes().filter(r=>r.skinLane===9).map(r=>r.source),[ROM+skinTile+64,ROM+skinTile+128]);
    h(skin+0x26e,0x3602);assert(!lanes().some(r=>r.skinLane===9));
    h(skin+0x158,0x2300);assert(!lanes().some(r=>r.skinLane>=6));
    h(skin+0x98,0xd0eb);assert.equal(lanes().length,0);

    b[saddr+6]=1;assert(!plans(b).has(ROM+skin));


}
console.log("PASS exact 4bpp byte sources, row stores, and forbidden neighbor across two relocations");
