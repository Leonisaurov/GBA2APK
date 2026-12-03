"use strict";
const fs=require("node:fs"),path=require("node:path"),catalog=require("./bg-layer-layout");
const rom=fs.readFileSync(process.argv[2]),out=typeof process.execPath==="string"?process.argv[3]:"generated";
const found=catalog.prepareTilemaps(rom),overlap=rom.readUInt8(0x24)!==0;
const maps=Array.from(found.maps.values()),sites=Array.from(found.sites.keys());
if(overlap){
    if(maps.length||sites.length)throw Error("overlapping ownership should reject the entire map set");
}else{
    if(maps.length!==2||sites.length!==1||sites[0]!==0x080002dc)throw Error("incorrect draw ownership");
    for(let i=0;i<maps.length;i++){
        let a=maps[i],address=i===0?0x08000810:0x08000924;
        if(a.ptr!==address||a.width!==(i===0?3:2)||a.height!==2)throw Error("incorrect map shape or pointer");
        for(let j=0;j<a.rows.length;j++){
            let t=a.rows[j];
            if((t[0]|t[1]<<10|t[2]<<12)!==rom.readUInt16LE(address-0x08000000+2*j))throw Error("tile bits lost");
        }
    }
    catalog.emit(out,[],found.maps);
}
fs.writeFileSync(path.join(out,"report.json"),JSON.stringify({maps,sites})+"\n");
