"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const w=require("../world-layout"),{normalizeTileTransitionFrameAliases:normalize}=w;
for(const b of [0,0x400]){
    const dir=0x08000300+b,p=0x08000400+b,link=0x08000221+b,
        rev={base:p+48,variant:0,offsets:[128,0,65535],delays:[7,8,9,0]},
        opened={base:p,variant:0,offsets:[65535,0,128],delays:[9,8,7,0]},
        other={base:p+16,variant:1,offsets:[65535,32,64],delays:[6,5,4,0]},
        frames=[rev,other,opened],
        rows=[{variant:0,graphics:0x08001000+b,attrs:0x08001200+b},{variant:1,graphics:0x08001100+b,attrs:0x08001208+b}];
    const q={link:link+2,outerLink:link,drawLink:link+4,destination:0x06007000};
    const mix={mixLink:link+6,outerLink:link};
    assert.equal(normalize(frames).length,3);
    for(const list of [[rev,rev],[rev,{...rev,variant:1}],[rev,{...opened,base:rev.base+4}],
        [rev,{...opened,variant:undefined}],[{...rev,variant:2}]]){
        assert.equal(normalize(list),null);
        assert(!w.tileTransitionGraphicsPointerLane(dir,rows,list,link).includes("case 0x"+rev.base.toString(16)+":"));
    }
    const call=(fragment,R,stack)=>{
        const js=fragment.replace(/\bint /g,"let ").replace(/\bboolean /g,"let ");
        let events=[];
        new Function("g","R",js)({
            copyStackWord(o){return stack[o]??-1;},
            rw(a){events.push(["raw",a]);return -2;},rb(a){events.push(["raw",a]);return -3;},
            ldrh(a){events.push(["raw",a]);return -4;},
            readProvedCartWord(a,v){events.push(["word",a]);return v;},
            readProvedCartHalf(a,v){events.push(["half",a]);return v;},
            readProvedCartByte(a,v){events.push(["byte",a]);return v;}
        },R);
        assert.equal(events.length,1);return events[0][0];
    };
    const graphics=w.tileTransitionGraphicsPointerLane(dir,rows,frames,link),
        attrs=w.tileTransitionAttrsPointerLane(dir,rows,frames,q),
        variant=w.tileTransitionMixVariantLane(dir,rows,frames,mix);
    for(const bank of [opened,rev,other]){
        const r=[],entry=bank.offsets.findIndex(v=>v!==65535),row=dir+12*bank.variant;
        r[1]=bank.offsets[entry];r[4]=row;r[5]=bank.base+4*entry;r[14]=link;
        assert.equal(call(graphics,r,{4:bank.base}),"word");assert.equal(r[0],rows[bank.variant].graphics);
        assert.equal(call(graphics,{...r,1:bank.offsets[entry]+32},{4:bank.base}),"raw");
        assert.equal(call(graphics,{...r,4:dir+12*(1-bank.variant)},{4:bank.base}),"raw");
        assert.equal(call(graphics,r,{4:bank===opened?rev.base:opened.base}),"raw");
        r[0]=q.drawLink;r[14]=q.link;r[1]=q.destination;r[2]=64;
        assert.equal(call(attrs,r,{4:bank.base,8:row,16:link}),"word");assert.equal(r[3],rows[bank.variant].attrs);
        assert.equal(call(attrs,{...r,5:bank.base+4*bank.offsets.length},{4:bank.base,8:row,16:link}),"raw");
        assert.equal(call(attrs,{...r,0:q.drawLink+2},{4:bank.base,8:row,16:link}),"raw");
        r[0]=row;r[14]=mix.mixLink;
        assert.equal(call(variant,r,{16:row,20:r[5],28:mix.mixLink,36:bank.base,48:link}),"byte");
        assert.equal(r[0],bank.variant);
    }
    const sentinel=rev.base+8;
    assert.equal(call(w.tileTransitionOffsetLane(dir,rows.length,frames,link),
        {4:dir,5:sentinel,14:link},{4:rev.base}),"half");
    assert.equal(call(w.tileTransitionOffsetLane(dir,rows.length,frames,link,true),
        {0:65535,1:128,4:dir,5:sentinel,14:link},{4:rev.base}),"raw");
    const root=fs.mkdtempSync(path.join(os.tmpdir(),"gba-reverse-fixture-"));
    try{
        const plans=[];
        const route=(bank,frame,source)=>({row:dir,frameBase:bank.base,frame,source,window:0});
        const open=route(opened,opened.base+4,rows[0].graphics),
            reverse=route(rev,rev.base+4,rows[0].graphics);
        plans.tileTransitionAssets={atoms:[[0,0,0,0,0,0,0,0]],windows:[[0,0,0,0,0,0,0,0]],transfers:[
            {...q,routes:[open,reverse,{...reverse}]},
            {...q,routes:[open,reverse,{...reverse,source:reverse.source+32}]}
        ]};
        w.emit(root,plans);
        const java=fs.readFileSync(path.join(root,"NativeWorldLayout.java"),"utf8");
        const multi=java.split("static boolean tileTransitionCopy0")[1].split("static boolean tileTransitionCopy1")[0];
        assert(multi.includes("switch(base)"));
        assert.equal(multi.split("case 0x"+reverse.frame.toString(16)+":").length,2);
        assert.equal(java.split("static boolean tileTransitionCopy1")[1].includes("case 0x"+dir.toString(16)+":"),false);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
}
console.log("PASS distinct opening/reversed aliases, saved base/role/fallback, sentinel and exact late route collision");
