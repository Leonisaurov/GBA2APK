"use strict";
const assert=require("node:assert/strict"),
    {tileTransitionFirstAttrsBody,finalizeTileTransitionAttrRows}=require("../world-layout");
for(const [b,sp] of [[0,0x03006000],[0x600,0x02006000]]){
    const dir=0x08000800+b,attrs=0x08001200+b,bank=0x08001000+b,ret=0x08000321+b;
    const group={links:[ret,ret+16],mixLink:ret+64,outerLink:ret-32,
        rows:[{row:dir,attrs},{row:dir+12,attrs:attrs+8}],
        frames:[{base:bank,offsets:[65535,0,64]},{base:bank+16,offsets:[65535,32,96]}]};
    const rom=Buffer.alloc(0x2000);
    for(let i=0;i<16;i++)rom[attrs-0x08000000+i]=i;
    assert.deepEqual(finalizeTileTransitionAttrRows(rom,group),[]);
    const admitted=finalizeTileTransitionAttrRows(rom,group,(addr,n)=>{
        assert.equal(n,8);return addr!==attrs;
    });
    for(const a of [attrs,attrs+4])assert.deepEqual(finalizeTileTransitionAttrRows(rom,group,
        x=>x!==attrs,[...group.rows,{row:dir+24,attrs:a}]),[]);
    assert.equal(admitted.length,1);assert.equal(admitted[0].packed,0x76543210);
    rom[attrs-0x08000000+8]=16;
    assert.equal(finalizeTileTransitionAttrRows(rom,group,()=>false).length,1);
    const src=tileTransitionFirstAttrsBody(group,admitted)
        .replace(/\bint (?=[a-z])/g,"let ").replace("boolean active","let active");
    const call=new Function("g","R","lane",src);
    const test=(i,lane,link,want,mutate,overlay)=>{
        const R=[],slots={0:attrs,12:link,32:dir,36:bank+4,44:group.mixLink,52:bank,56:dir,64:group.outerLink};
        R[13]=sp;R[14]=link;R[4]=i;R[5]=0x3f8;R[6]=sp+16;R[1]=R[6]+2*i;R[2]=attrs+i;
        if(mutate)mutate(R,slots);
        let n=0;
        const found=call({copyStackWord(o){return slots[o];},readProvedCartByte(a,v){
            assert.equal(a,attrs+i);assert.equal(v,want);n++;return overlay??v;},
            rb(a){assert.equal(a,R[2]);n++;return -1;}},R,lane);
        assert.equal(n,1);assert.equal(found,overlay??want);
    };
    test(0,0,ret,0);test(3,0,ret+16,3);test(4,4,ret,4);test(7,4,ret+16,7,undefined,0xff);
    test(4,0,ret,-1);test(3,4,ret,-1);test(8,4,ret,-1);test(4,4,ret+32,-1);
    test(4,4,ret,-1,R=>R[2]+=4);test(4,4,ret,-1,R=>R[1]+=2);
    test(4,4,ret,-1,R=>R[13]+=b?0x40000:0x8000);
    test(4,4,ret,-1,(R,S)=>S[56]+=12);test(4,4,ret,-1,(R,S)=>S[36]=bank);
    test(4,4,ret,-1,(R,S)=>S[0]=attrs+8);
    test(4,4,ret,4,(R,S)=>{S[52]=bank+16;S[36]=bank+20;}); // no static variant gate
}
console.log("PASS two original first-eight attr lanes, exact branch/owner/source/stack guards, late role conflicts and fallback");
