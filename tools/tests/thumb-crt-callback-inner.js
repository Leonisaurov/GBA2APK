"use strict";
const assert=require("node:assert/strict");
const {collect,guard}=require("../thumb-crt-callbacks");
const ROM=0x08000000,SRC=0x900,DST=0x03000500;

function fixture(shift,{complete=false,dead=false,numeric=false}={}){
    const b=Buffer.alloc(0x1100);
    const h=(p,v)=>b.writeUInt16LE(v,p+shift),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    const ldr=(p,r,q)=>h(p,0x4800|r<<8|(q-((p+4)&~3))/4);
    const bl=(p,target)=>{
        const delta=target-p-4;
        h(p,0xf000|((delta>>12)&2047));h(p+2,0xf800|((delta>>1)&2047));
    };
    const seq=(p,values)=>values.forEach((v,i)=>h(p+2*i,v));
    b.writeUInt32LE(0xea000000+((0xc0+shift-8)/4),0);
    b[0xb2]=0x96;
    w(0xc0,0xe28f0001);w(0xc4,0xe12fff10);
    h(0xc8,0xe02a); // ARM entry -> Thumb initializer
    ldr(0x120,1,0x180);ldr(0x122,2,0x184);ldr(0x124,4,0x188);
    bl(0x126,0x200); // actual copy always reachable
    if(dead)h(0x12a,0xe7fe);else bl(0x12a,0x2fe);
    h(0x12e,0xe7fe);
    w(0x180,ROM+SRC+shift);w(0x184,DST+shift);w(0x188,DST+shift+12);
    seq(0x200,[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]);
    h(0x2fe,0xb500);ldr(0x300,5,0x340);ldr(0x302,6,0x344);
    seq(0x304,[0x1b76,0x10b6,0xd006,0x2400,0xcd08,0x3401]);
    bl(0x310,0x360);h(0x314,0x42a6);h(0x316,0xd1f9);h(0x318,0xbd00);h(0x360,0x4718);
    w(0x340,DST+shift+(complete?0:4));w(0x344,DST+shift+(complete?12:8));
    [0x420,0x440,0x460].forEach((p,i)=>{h(p,0x4770);w(SRC+i*4,ROM+p+shift+1);});
    if(numeric){w(SRC,0x24ea3055);w(SRC+8,0x1450a319);}
    return b;
}

function main(){
    for(const shift of [0,0x40]){
        // Copying three words does not give a matching loop over just the
        // middle word authority over the other words. In the legacy path
        // a live-looking body is not independent proof for a partial lease.
        for(const dead of [false,true])for(const numeric of [false,true])
            assert.equal(collect(fixture(shift,{dead,numeric})).size,0);

        const b=fixture(shift,{complete:true}),site=ROM+0x20a+shift;
        const source=ROM+SRC+shift,dest=DST+shift,end=dest+12,link=ROM+0x12b+shift;
        const targets=[0x421,0x441,0x461].map(p=>ROM+p+shift);
        const rows=collect(b).get(site);
        assert.deepEqual(rows,[{source,dest,end,link,targets}]);
        const guards=guard(rows);
        assert.deepEqual(guards.map(g=>g.target),targets);
        for(let i=0;i<guards.length;i++){
            const permits=new Function("R","return "+guards[i].condition.replace(/(0x[\da-f]+)u/g,"$1"));
            const values=[];
            values[14]=link;values[1]=source+4*i;values[2]=dest+4*i;values[3]=12-4*i;
            assert.equal(permits(values),true);
            for(const reg of [1,2,3,14]){
                const bad=values.slice();
                bad[reg]+=4;
                assert.equal(permits(bad),false);
            }
        }
    }
    console.log("PASS legacy CRT exact interval: two layouts, live/dead partial with numeric/pointer neighbors, canonical guards");
}
if(require.main===module)main();
module.exports={fixture};
