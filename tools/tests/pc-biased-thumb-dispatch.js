"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {inspect}=require("../local-thumb-dispatch"),ROM=0x08000000,out=process.argv[2];
for(const [i,rd,owner,scratch,field,order,pad,skip] of [
    [0,0,4,1,9,[2,1,0,4,3],false,0],
    [1,2,5,3,13,[2,0,3,1],true,2]
]){
    const rom=Buffer.alloc(0x1200),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const entry=0x220+2*i,shift=0x0040|(rd<<3)|rd,p=entry+(pad?10:8),bias=p+2,
        table=p+6+skip,origin=p+8,last=table+2*order.length;
    w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    h(entry,0x7800|(field<<6)|(owner<<3)|rd);h(entry+2,0x2000|(scratch<<8));h(entry+4,shift);
    if(pad)h(entry+6,0x46c0);
    h(p-2,0x4478|rd);h(p,0x8800|((table-bias)<<5)|(rd<<3)|rd);
    h(p+2,shift);h(p+4,0x4487|(rd<<3));
    if(skip)h(p+6,0x46c0);
    const targets=[],values=[],markers=[];
    for(let j=0;j<order.length;j++){
        const target=last+6*order[j],offset=(target-origin)/2,marker=47+i*20+j;
        h(table+2*j,offset);h(target,0x2700|marker);
        h(target+2,j===1?0x7000|(field<<6)|(owner<<3)|scratch:0x46c0);h(target+4,0xe7fe);
        targets.push(ROM+target);values.push(offset);markers.push(marker);
    }
    assert.deepEqual(inspect(rom,p),{rd,table:ROM+table,targets,values,scale:1,movOffset:4,indexBias:ROM+bias,fallback:null});
    for(const [site,value] of [[entry,0x6800],[entry+2,0x2001|(scratch<<8)],
        [p+2,0x0080|(rd<<3)|rd],[table,0x7fff],[table+2,0],[targets[1]-ROM+2,0x46c0]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(value,site);assert.equal(inspect(bad,p),null);
    }
    if(out){
        const stem=path.join(out,"pc-biased-"+i);
        fs.writeFileSync(stem+".gba",rom);
        fs.writeFileSync(stem+".expect",[rd,owner,scratch,field,ROM+table,ROM+origin,...targets.flatMap((t,k)=>[t,markers[k]])].join(" ")+"\n");
        fs.writeFileSync(stem+".profile.json",JSON.stringify({seeds:targets.map(t=>t+1),relocations:[]})+"\n");
    }
}
console.log("PASS complete PC-biased Thumb relative tables in two layouts; 12 corruptions rejected");
