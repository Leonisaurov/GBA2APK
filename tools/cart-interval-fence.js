"use strict";

const BASE=0x08000000;

// One bit per physical halfword. Round protected byte lanes outward, so
// an odd literal can never be mistaken for an unowned backing halfword.
function cartridgeFence(physicalSize,{trackByteLanes=false}={}){
    const used=new Uint8Array(Math.ceil(physicalSize/16)),scalar=new Uint8Array(used.length);
    const lanes=trackByteLanes?new Uint8Array(Math.ceil(physicalSize/8)):null;
    // Optional, explicitly scoped native owners stay visible to every
    // ordinary fence consumer, including intersectsExclusive.
    const ownedBytes=new Map(),ownedHalves=new Map();
    function protectOwnedByte(start,owner){
        if(!lanes||!owner||!Number.isInteger(owner.site)||!bounds(start,1,0))return protect(start,1);
        const old=ownedBytes.get(start);
        if(old)return old.site===owner.site&&old.ptr===owner.ptr&&old.offset===owner.offset&&
            old.holder===owner.holder&&old.draw===owner.draw?true:protect(start,1);
        ownedBytes.set(start,owner);
        const half=(start-BASE)>>>1,octet=half>>>3;
        ownedHalves.set(octet,(ownedHalves.get(octet)||0)|(1<<(half&7)));
        return true;
    }
    function bounds(start,bytes,shift=1){
        const first=start-BASE;
        return Number.isSafeInteger(first)&&Number.isSafeInteger(bytes)&&
            first>=0&&bytes>0&&bytes<=physicalSize-first?[first>>>shift,(first+bytes-1)>>>shift]:null;
    }
    function mark(target,start,bytes,shift=1){
        const interval=bounds(start,bytes,shift);
        if(!interval)return false;
        let [j,last]=interval;
        while(j<=last&&(j&7)){target[j>>>3]|=1<<(j&7);j++;}
        for(;j+7<=last;j+=8)target[j>>>3]=0xff;
        for(;j<=last;j++)target[j>>>3]|=1<<(j&7);
        return true;
    }
    function protect(start,bytes){
        if(!mark(used,start,bytes))return false;
        if(lanes)mark(lanes,start,bytes,0);
        return true;
    }
    // Compatible callers must separately verify the exact aligned immutable
    // scalar. All existing generic conflict checks still see these lanes.
    function shareScalar(start,bytes){return (start&3)===0&&bytes===4&&mark(scalar,start,bytes);}
    function intersects(start,bytes,includeShared=true){
        const interval=bounds(start,bytes);
        if(!interval)return true;
        const [first,last]=interval;
        for(let j=first;j<=last;j++)if((used[j>>>3]|(ownedHalves.size&&ownedHalves.get(j>>>3)||0)|(includeShared?scalar[j>>>3]:0))&(1<<(j&7)))return true;
        return false;
    }
    // Only callers proved to read a single byte at each site may use
    // exact lane ownership. DMA and scalar consumers keep the wider guard.
    function intersectsBytes(start,bytes,includeShared=true,allowOwner=null){
        if(!lanes)return intersects(start,bytes,includeShared);
        const interval=bounds(start,bytes,0);
        if(!interval)return true;
        const [first,last]=interval;
        for(let j=first;j<=last;j++){
            if(lanes[j>>>3]&(1<<(j&7)))return true;
            const owner=ownedBytes.size?ownedBytes.get(BASE+j):null;
            if(owner&&(!allowOwner||allowOwner(BASE+j,owner)!==true))return true;
            if(includeShared&&(scalar[j>>>4]&(1<<((j>>>1)&7))))return true;
        }
        return false;
    }
    function armLiteral(pc,w){
        if((w>>>28)===15)return;
        let size,offset;
        if((w&0x0f3f0000)===0x051f0000){size=w&0x00400000?1:4;offset=w&4095;}
        else if((w&0x0f7f0090)===0x015f0090){
            const kind=w>>>5&3;if(!kind)return;
            size=kind===2?1:2;offset=((w>>>4)&0xf0)|(w&15);
        }else return;
        const at=pc+8+(w&0x800000?offset:-offset);
        protect(at&-size,size);
    }
    function thumbLiteral(pc,h){
        if((h&0xf800)===0x4800)protect(((pc+4)&~3)+4*(h&255),4);
    }
    return {protect,protectOwnedByte,shareScalar,intersects,intersectsBytes,intersectsExclusive:(start,bytes)=>intersects(start,bytes,false),armLiteral,thumbLiteral};
}
// Replace only the original Thumb SWI body. The decoder's block boundary,
// following PC, linked targets, timing and any preexisting lowering stay.
function installFastSetGuards(blocks,sites,isFastSet,bodyAt){
    return replaceOriginalThumbSites(blocks,sites,site=>isFastSet(site)?bodyAt(site):null,
        (guard,body)=>`if(!(${guard})){ ${body} }`);
}

function replaceOriginalThumbSites(blocks,sites,originalAt,replace){
    let count=0;
    if(!sites.size)return count;
    for(const block of blocks){
        if(!(block.key&1)||block.aliasOf!==undefined)continue;
        for(let i=0;i+1<block.lines.length;i++){
            const m=/^  \/\* 0x([0-9a-f]+):/.exec(block.lines[i]);
            if(!m)continue;
            const site=parseInt(m[1],16),guard=sites.get(site);
            if(!guard)continue;
            const body=originalAt(site);
            if(body!==null&&block.lines[i+1]===`  ${body}`){
                block.lines[i+1]=`  ${replace(guard,body)}`;
                count++;
            }
        }
    }
    return count;
}
module.exports={cartridgeFence,installFastSetGuards,replaceOriginalThumbSites};
