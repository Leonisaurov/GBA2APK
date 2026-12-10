"use strict";
const fs=require("node:fs"),path=require("node:path");
const {copyArguments}=require("./thumb-provenance");
const ROM=0x08000000,VRAM=0x06000000,VRAM_END=0x06018000,VRAM_BUS_END=0x07000000,EWRAM=0x02000000,EWRAM_END=0x02040000;
const IWRAM=0x03000000,IWRAM_SAFE_END=0x03007f00;
const inWorkRam=(dest,end)=>end>dest&&(dest>=EWRAM&&end<=EWRAM_END||dest>=IWRAM&&end<=IWRAM_SAFE_END);
const SERVICES=[0x0c,0x10,0x11,0x12,0x13,0x14,0x15,0x16,0x17,0x18];
function argCount(service){return service===0x10||service===0x0c?3:2;}
const hex=v=>"0x"+(v>>>0).toString(16);

function literal(rom,p,thumb,maxReg=2){
    let rd,addr;
    if(thumb){
        const w=rom.readUInt16LE(p);
        if((w&0xf800)!==0x4800)return null;
        rd=w>>>8&7;addr=((p+4)&~3)+4*(w&255);
    }else{
        const w=rom.readUInt32LE(p);
        if((w&0xff7f0000)>>>0!==0xe51f0000)return null;
        rd=w>>>12&15;addr=p+8+((w&0x800000)?1:-1)*(w&4095);
    }
    return rd<=maxReg&&addr>=0xc0&&!(addr&3)&&addr+4<=rom.length?
        {rd,value:rom.readUInt32LE(addr),literal:addr}:null;
}
function decode(rom,p,rle,halfword,allowSingleHeapByte=false){
    if(p<0xc0||(p&3)||p+4>rom.length)return null;
    const header=rom.readUInt32LE(p);
    if((header&255)!==(rle?0x30:0x10))return null;
    const size=header>>>8,data=[];
    if(size<(allowSingleHeapByte&&!rle&&!halfword?1:2)||size>0x18000)return null;
    p+=4;
    const get=()=>p<rom.length?rom.readUInt8(p++):-1;
    while(data.length<size){
        const flags=get();
        if(flags<0)return null;
        if(rle){
            const repeated=(flags&128)!==0,n=(flags&127)+(repeated?3:1);
            if(data.length+n>size)return null;
            const v=repeated?get():0;
            if(v<0)return null;
            for(let j=0;j<n;j++){
                const next=repeated?v:get();
                if(next<0)return null;
                data.push(next);
            }
        }else{
            for(let bit=128;bit&&data.length<size;bit>>>=1){
                const hi=get();
                if(hi<0)return null;
                if((flags&bit)===0){data.push(hi);continue;}
                const lo=get(),n=(hi>>>4)+3,back=((hi&15)<<8)+lo+1;
                // If back=1, halfword decompression may depend on a byte
                // still in the BIOS write buffer. Do not assume the old VRAM.
                if(lo<0||(halfword&&back===1)||back>data.length||data.length+n>size)return null;
                for(let j=0;j<n;j++)data.push(data[data.length-back]);
            }
        }
    }
    return {data,end:p,size};
}
function decodeHuffman(rom,p){
    if(p<0xc0||(p&3)||p+8>rom.length)return null;
    const header=rom.readUInt32LE(p),bits=header&15,size=header>>>8;
    if((header&240)!==0x20||(bits!==4&&bits!==8)||size<4||(size&3)||size>0x18000)return null;
    const root=p+5,treeEnd=root+2*rom.readUInt8(p+4)+1;
    if(treeEnd<=root+2||(treeEnd&3)||treeEnd+4>rom.length)return null;
    const nodes=new Map(),seen=new Set([root]);
    // The byte-sized tree length and strictly forward, unique edges bound
    // recursion independently of the 32-bit units of compressed input.
    function verify(addr){
        const flags=rom.readUInt8(addr),pair=(addr&~1)+2+2*(flags&63),edges=[];
        if(pair<=addr||pair+1>=treeEnd)return false;
        for(let bit=0;bit<2;bit++){
            const target=pair+bit,leaf=(flags&(128>>>bit))!==0;
            if(seen.has(target))return false;
            seen.add(target);
            if(leaf){
                const value=rom.readUInt8(target);
                if(value>=(1<<bits))return false;
                edges.push({value,target});
            }else{
                if(!verify(target))return false;
                edges.push({value:-1,target});
            }
        }
        nodes.set(addr,edges);
        return true;
    }
    if(!verify(root))return null;
    let at=treeEnd,remain=0,word=0,node=root,low=0,nibble=false;
    const data=[];
    while(data.length<size){
        if(remain===0){
            if(at+4>rom.length)return null;
            word=rom.readUInt32LE(at);at+=4;remain=32;
        }
        const edge=nodes.get(node)[word>>>31];
        word<<=1;remain--;
        if(edge.value<0){node=edge.target;continue;}
        node=root;
        if(bits===8)data.push(edge.value);
        else{
            if(nibble)data.push(low|(edge.value<<4));
            else low=edge.value;
            nibble=!nibble;
        }
    }
    return {data,end:at,size};
}
function decodeDelta(rom,p,service){
    if(p<0xc0||(p&3)||p+4>rom.length)return null;
    const word=service===0x18,header=rom.readUInt32LE(p),size=header>>>8;
    if((header&255)!==(word?0x82:0x81)||size<(service===0x16?1:2)||size>0x18000||
        (service!==0x16&&(size&1))||p+4+size>rom.length)return null;
    p+=4;
    let value=0;
    const data=[];
    for(let off=0;off<size;off+=word?2:1){
        if(word){
            value=(value+rom.readUInt16LE(p+off))&65535;
            data.push(value&255,value>>>8);
        }else{
            value=(value+rom.readUInt8(p+off))&255;
            data.push(value);
        }
    }
    return {data,end:p+size,size};
}
function decodeBitPack(rom,source,info){
    if(source<0xc0||info<0xc0||(info&3)||info+8>rom.length)return null;
    const length=rom.readUInt16LE(info),from=rom.readUInt8(info+2),to=rom.readUInt8(info+3);
    if(!length||source+length>rom.length||
        [1,2,4,8].indexOf(from)<0||[1,2,4,8,16,32].indexOf(to)<0||to<from||
        length*to/from>0x18000)return null;
    const rawBias=rom.readUInt32LE(info+4),bias=rawBias&0x7fffffff,
        includeZero=rawBias>=0x80000000,mask=(1<<from)-1,limit=Math.pow(2,to);
    const data=[];
    let word=0,used=0;
    for(let i=0;i<length;i++){
        const input=rom.readUInt8(source+i);
        for(let k=0;k<8;k+=from){
            const code=(input>>>k)&mask,value=code+((code||includeZero)?bias:0);
            if(value>=limit)return null;
            word|=value<<used;
            used+=to;
            if(used===32){
                data.push(word&255,(word>>>8)&255,(word>>>16)&255,word>>>24);
                word=0;used=0;
            }
        }
    }
    // The last field can leave an incomplete word: consume all source
    // bytes (including discarded fields), but publish only complete words.
    return {data,end:source+length,size:data.length,partial:used!==0};
}
exports.inspect=function(rom,p,thumb,leafOnly=false){
    const width=thumb?2:4;
    if(p<0xc0+2*width||p+width>rom.length)return null;
    const raw=thumb?rom.readUInt16LE(p):rom.readUInt32LE(p);
    for(let i=0;i<SERVICES.length;i++){
        const n=SERVICES[i];
        if(raw!==(thumb?0xdf00+n:0xef000000+(n<<16)))continue;
        const plan=callPlan(rom,p,thumb,n,width,leafOnly);
        if(!plan)return null;
        const {leafLink,...asset}=plan;
        return leafLink?{...asset,direct:{site:ROM+p,service:n,link:leafLink}}:asset;
    }
    return null;
};
// Trace only the registers consumed by the BIOS call. Literal identity is
// kept through renaming and exact additions so the overlap checks still
// cover the cells the original ARM/Thumb instructions read.
function callArguments(rom,p,thumb,count){
    const width=thumb?2:4,loads=new Array(count);
    const needed=Array.from({length:count},(_,i)=>({reg:i,regIn:i,steps:[]}));
    function apply(value,steps){
        // Traversal is backwards; replay transformations in guest order.
        for(let i=steps.length-1;i>=0;i--){
            const {kind,operand}=steps[i];
            if(kind==="orr")value|=operand;
            else if(kind==="eor")value^=operand;
            else if(kind==="bic")value&=~operand;
            else if(kind==="and")value&=operand;
            else if(kind==="lsl")value<<=operand;
            else if(kind==="lsr")value=operand===32?0:value>>>operand;
            else if(kind==="asr")value=operand===32?value>>31:value>>operand;
            else value+=operand;
            value>>>=0;
        }
        return value;
    }
    for(let q=p-width;q>=Math.max(0xc0,p-8*width);q-=width){
        const ins=thumb?rom.readUInt16LE(q):rom.readUInt32LE(q);
        // ADR uses the original instruction PC, not a ROM read. Thumb's PC
        // is aligned to a word; ARM uses the current instruction plus eight.
        // An ARM S=1 PC-relative ADD/SUB is not an ADR producer here.
        let ref=literal(rom,q,thumb,12);
        if(!ref&&thumb&&(ins&0xf800)===0xa000)
            ref={rd:ins>>>8&7,value:ROM+((q+4)&~3)+4*(ins&255)};
        if(!ref&&thumb&&(ins&0xf800)===0x2000)
            ref={rd:ins>>>8&7,value:ins&255}; // MOVS Rd,#imm8; original flags remain.
        const armClass=(ins&0xffff0000)>>>0;
        if(!ref&&!thumb&&(armClass===0xe28f0000||armClass===0xe24f0000)){
            const rd=ins>>>12&15,low=ins&255,shift=(ins>>>8&15)*2;
            const imm=(low>>>shift|low<<((32-shift)&31))>>>0;
            if(rd<=12)ref={rd,value:(ROM+q+8+imm*((ins&0x00400000)?-1:1))>>>0};
        }
        // MOV{S}/MVN{S} with an ARM rotated immediate produce an exact
        // constant without borrowing authority from a neighboring pool.
        // The original op still runs, including its condition and flags.
        const armImmediate=(ins&0xffef0000)>>>0;
        if(!ref&&!thumb&&(armImmediate===0xe3a00000||armImmediate===0xe3e00000)){
            const rd=ins>>>12&15,low=ins&255,shift=(ins>>>8&15)*2;
            const imm=low>>>shift|low<<((32-shift)&31);
            if(rd<=12)ref={rd,value:((armImmediate===0xe3e00000)?~imm:imm)>>>0};
        }
        if(ref){
            for(let i=needed.length-1;i>=0;i--){
                const {reg,regIn,steps}=needed[i];
                if(reg!==ref.rd)continue;
                loads[regIn]={...ref,value:apply(ref.value,steps)};
                needed.splice(i,1);
            }
            if(!needed.length)return {first:q,values:loads.map(r=>r.value),pools:loads.flatMap(r=>r.literal===undefined?[]:[r.literal])};
            continue;
        }
        let dst,src,delta=0,logical=null;
        if(thumb){
            if((ins&0xff00)===0x4600){
                dst=(ins&7)|((ins>>>4)&8);src=(ins>>>3)&15;
            }else if((ins&0xe000)===0&&(ins&0x1800)!==0x1800){
                dst=ins&7;src=(ins>>>3)&7;
                const kind=["lsl","lsr","asr"][(ins>>>11)&3],amount=(ins>>>6)&31;
                logical={kind,operand:amount||(kind==="lsl"?0:32)};
            }else if((ins&0xf800)===0x3000||(ins&0xf800)===0x3800){
                dst=src=(ins>>>8)&7;delta=(ins&255)*((ins&0x0800)?-1:1);
            }else if((ins&0xfe00)===0x1c00||(ins&0xfe00)===0x1e00){
                dst=ins&7;src=(ins>>>3)&7;delta=(ins>>>6&7)*((ins&0x200)?-1:1);
            }else return null;
        }else{
            // The original instructions still execute and retain their flag
            // effects (S=1); only their value transformation is folded here.
            // Condition AL, no shift in MOV, and no SP/PC remain mandatory.
            if(((ins&0xffef0ff0)>>>0)===0xe1a00000){dst=(ins>>>12)&15;src=ins&15;}
            else if(((ins&0xffe00000)>>>0)===0xe2800000||((ins&0xffe00000)>>>0)===0xe2400000){
                dst=(ins>>>12)&15;src=(ins>>>16)&15;
                const low=ins&255,shift=(ins>>>8&15)*2;
                delta=((low>>>shift|low<<((32-shift)&31))>>>0)*((ins&0x00400000)?-1:1);
            }else if(((ins&0xfe000000)>>>0)===0xe2000000){
                const kind={0:"and",1:"eor",12:"orr",14:"bic"}[(ins>>>21)&15];
                if(!kind)return null;
                dst=(ins>>>12)&15;src=(ins>>>16)&15;
                const low=ins&255,shift=((ins>>>8)&15)*2;
                logical={kind,operand:(low>>>shift|low<<((32-shift)&31))>>>0};
            }else return null;
        }
        if(src>12||dst>12)return null;
        for(const use of needed)if(use.reg===dst){
            use.reg=src;
            if(logical||delta)use.steps.push(logical??{kind:"add",operand:delta});
        }
    }
    return null;
}
// Shared slow-path argument proof for a straight Thumb sequence with one
// pure, bounded helper. Keep its executed code separate from both assets
// and the BitUnPack contract, just as for the original caller range.
function leafArguments(rom,p,count){
    const {source,choices}=copyArguments(rom,p,Array.from({length:count},(_,i)=>i));
    if(source!=="direct-leaf"||choices.length!==1)return null;
    const {args,start,pools,call}=choices[0];
    let end=call.target;
    while(end<call.target+24&&rom.readUInt16LE(end)!==0x4770)end+=2;
    if(end+2>rom.length||rom.readUInt16LE(end)!==0x4770)return null;
    return {first:start,values:args,pools,callee:[call.target,end+2],leafLink:ROM+call.at+5};
}
function callPlan(rom,p,thumb,service,siteBytes,leafOnly=false){
    const count=argCount(service),proof=(!leafOnly&&callArguments(rom,p,thumb,count))||(thumb?leafArguments(rom,p,count):null);
    return proof?assetPlan(rom,p,service,siteBytes,proof):null;
}
function assetPlan(rom,p,service,siteBytes,proof){
    const count=argCount(service),{first,values,pools,callee,leafLink}=proof;
    const source=values[0],dest=values[1],info=service===0x10?values[2]:0;
    const protectedRanges=[[first,p+siteBytes],...pools.map(a=>[a,a+4]),...(callee?[callee]:[])];
    if(service===0x0c){
        const control=values[2],words=control&0xfffff,at=source-ROM;
        const destEnd=dest+4*words;
        const inRam=inWorkRam(dest,destEnd),inVideo=dest>=VRAM&&destEnd<=VRAM_END;
        if((control&0xfff00000)!==0x01000000||!words||(words&7)||words>0x6000||
            at<0xc0||at+4>rom.length||((source|dest)&3)||(!inRam&&!inVideo))return null;
        const overlaps=(a,b)=>at<b&&at+4>a;
        if(protectedRanges.some(([a,b])=>overlaps(a,b)))return null;
        return {source,dest,control,sourceEnd:source+4,destEnd,data:[],fill:rom.readUInt32LE(at),fast:true,...(leafLink?{leafLink}:{})};
    }
    const halfword=service===0x12||service===0x15||service===0x17||service===0x18,
        rle=service===0x14||service===0x15,huff=service===0x13;
    // SWI 12 alone can address a VRAM mirror. Require a contiguous
    // physical span and retain the caller's original logical addresses.
    const mirror=service===0x12&&dest>=VRAM_END&&dest<VRAM_BUS_END;
    // Diff16 uses halfword stores to either WRAM or VRAM. Other 16-bit
    // decompression modes retain their existing VRAM-only contract.
    const diff16Wram=service===0x18&&inWorkRam(dest,dest+2)&&dest+2<=0x03007e00;
    if(!(halfword?mirror||diff16Wram||dest>=VRAM&&dest<VRAM_END:inWorkRam(dest,dest+1))||
        (halfword&&(dest&1))||((huff||count===3)&&(dest&3)))return null;
    const d=count===3?decodeBitPack(rom,source-ROM,info-ROM):
        huff?decodeHuffman(rom,source-ROM):service>=0x16?decodeDelta(rom,source-ROM,service):
        decode(rom,source-ROM,rle,halfword);
    if(!d)return null;
    const bytes=halfword?d.size&~1:d.size,bitPackPartial=count===3&&d.partial;
    const destEnd=dest+(rle?(d.size+3)&~3:d.size);
    const zeroFrom=dest+(halfword?(d.size+1)&~1:d.size);
    const crosses=(a,b)=>source-ROM<b&&d.end>a;
    const contractCrosses=(a,b)=>info&&info-ROM<b&&info-ROM+8>a;
    const vramOffset=dest&0x1ffff;
    const mirrorRoom=(vramOffset<0x18000?0x18000:0x20000)-vramOffset;
    if(!(diff16Wram?inWorkRam(dest,destEnd)&&destEnd<=0x03007e00:
        halfword?(mirror?destEnd<=VRAM_BUS_END&&destEnd-dest<=mirrorRoom:
        dest>=VRAM&&destEnd<=VRAM_END):inWorkRam(dest,bitPackPartial&&!bytes?dest+1:destEnd))||
        protectedRanges.some(([a,b])=>crosses(a,b)||contractCrosses(a,b))||
        (info&&crosses(info-ROM,info-ROM+8)))return null;
    return {source,dest,info,sourceEnd:ROM+d.end,destEnd,zeroFrom,data:d.data.slice(0,bytes),
        rle,halfword,clearR3:service===0x11||service===0x12,
        ...(mirror?{vramMirror:true}:{}),...(diff16Wram?{diff16Wram:true}:{}),
        ...(bitPackPartial?{bitPackPartial:true}:{}),...(leafLink?{leafLink}:{})};
}
// Same wrapper link, different whole argument tuples. A discovered but
// incomplete diamond must not silently degrade into its final arm.
function branchPlans(rom,p,service,siteBytes=4){
    const regs=Array.from({length:argCount(service)},(_,i)=>i);
    const {source,choices}=copyArguments(rom,p,regs);
    if(source!=="branch-alternatives")return null;
    if(choices.length!==2)return [];
    const first=Math.min(...choices.map(c=>c.start)),pools=[...new Set(choices.flatMap(c=>c.pools))];
    const plans=choices.map(({args})=>assetPlan(rom,p,service,siteBytes,{first,values:args,pools}));
    if(plans.some(plan=>!plan))return [];
    const [left,right]=plans;
    return left.source===right.source&&left.dest===right.dest&&left.info===right.info&&left.control===right.control?
        [left]:plans;
}

// A direct SWI has no call link to check. Its instruction address and
// the full live argument tuple are the guard, not a synthetic LR.
exports.directBranches=function(rom,p,service){
    if(!SERVICES.includes(service)||(p&1)||p<0xc0||p+2>rom.length||rom.readUInt16LE(p)!==0xdf00+service)return null;
    const plans=branchPlans(rom,p,service,2);
    return plans===null?null:{thumb:true,p,service,direct:true,rows:plans.map(plan=>({plan}))};
};

// Thumb LZ77-to-VRAM helper whose offsets come from halfword-sized
// parameters. The tile data's source is fixed; the destination is selected
// at runtime and never allowed outside mapped VRAM.
function vramOffsetCall(rom,p,svc){
    if(svc!==0x12||p<0xc0+24||p+4>rom.length)return null;
    const h=a=>rom.readUInt16LE(a);
    const destMove=h(p-2),rd=(destMove>>>3)&7;
    if((destMove&0xffc7)!==0x1c01||rd<3||rd>5||
        h(p-4)!==(0x1800|(6<<6)|(rd<<3)|rd))return null;
    let at=p-10;
    if(!(h(p-8)===0x26c0&&h(p-6)===0x04f6)){
        // An adjacent call can reuse the proven callee-preserved R6 base.
        // Its own source load begins immediately after the first call.
        const prev=p-10;
        if((h(prev)&0xf800)!==0xf000||(h(prev+2)&0xf800)!==0xf800||
            h(prev-4)!==0x199b||h(prev-2)!==0x1c19||
            prev+4+((h(prev)<<21)>>9)+2*(h(prev+2)&2047)!==
                p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047)||
            h(prev-8)!==0x26c0||h(prev-6)!==0x04f6||rd!==4)return null;
        at=p-6;
    }
    const load=literal(rom,at,true);
    if(!load||load.rd!==0||(load.value&3))return null;
    const source=load.value,src=source-ROM,d=decode(rom,src,false,true);
    if(!d||!d.size||d.size>0x8000||(d.size&1)||
        src<load.literal+4&&d.end>load.literal||src<p+4&&d.end>at)return null;
    return {source,dest:null,info:0,sourceEnd:ROM+d.end,destEnd:0,zeroFrom:0,data:d.data.slice(0,d.size),
        halfword:true,rle:false,clearR3:true,vramOffset:true,offsetReg:rd};
}
function vramBaseCalls(rom,p,svc){
    if(svc!==0x12||p<0xd4||p+4>rom.length)return [];
    const h=q=>rom.readUInt16LE(q),add=h(p-2),base=literal(rom,p-4,true);
    if(!base||base.rd!==2||(base.value&1)||base.value<VRAM||base.value>=VRAM_END||
        (add&0xfe07)!==0x1801)return [];
    const x=add>>>3&7,y=add>>>6&7,r=x===2?y:y===2?x:-1;
    if(r<3||r>7)return [];
    const out=[],seen=new Set();
    function note(q,last){
        const src=literal(rom,q,true);
        if(!src||src.rd!==0||seen.has(src.value))return;
        const at=src.value-ROM,d=decode(rom,at,false,true);
        if(!d||(d.size&1)||d.size>0x8000||base.value+d.size>VRAM_END||
            [[q,last],[p-4,p+4],[src.literal,src.literal+4],[base.literal,base.literal+4]].some(([a,b])=>at<b&&d.end>a))
            return;
        seen.add(src.value);
        out.push({source:src.value,dest:null,sourceEnd:ROM+d.end,info:0,data:d.data,
            halfword:true,rle:false,clearR3:true,vramBase:base.value,offsetReg:r});
    }
    note(p-6,p-4);
    // Inspect the full reach of a Thumb B, in both directions. Distance
    // is not a data bound: require each predecessor to load its own asset
    // immediately before branching into this exact destination setup.
    const branchToMerge=q=>{
        const branch=h(q);
        if((branch&0xf800)===0xe000&&q+4+((branch<<21)>>20)===p-4)note(q-2,q+2);
    };
    for(let q=p-8;q>=Math.max(0xc2,p-2054);q-=2)branchToMerge(q);
    for(let q=p+4;q<=Math.min(rom.length-2,p+2040);q+=2)branchToMerge(q);
    return out;
}
// LZ77 into a field of a RAM object. Both layouts preserve an explicit
// object base register; a guarded offset narrows what the caller can write.
function wramMemberCall(rom,p,svc){
    if(svc!==0x11||p<0xc8||p+4>rom.length)return null;
    const h=q=>rom.readUInt16LE(q);
    let sourceAt,delta,memberSlot=0,refs=[];
    if(h(p-4)===0x186c&&h(p-2)===0x1c21){
        const offset=literal(rom,p-6,true);
        if(!offset||offset.rd!==1)return null;
        sourceAt=p-8;delta=offset.value;
    }else if(h(p-4)===0x1c29&&(h(p-2)&0xff00)===0x3100){
        sourceAt=p-6;delta=h(p-2)&255;
    }else{
        if(p<0xca)return null;
        const cell=literal(rom,p-8,true,7),offset=literal(rom,p-4,true,7);
        if(!cell||!offset||cell.rd<3||offset.rd<3||(cell.value&3)||
            !(cell.value>=EWRAM&&cell.value<=EWRAM_END-4||cell.value>=0x03000000&&cell.value<=0x03007ffc)||
            h(p-6)!==(0x6801|(cell.rd<<3))||
            ![0x1809|(offset.rd<<6),0x1841|(offset.rd<<3)].includes(h(p-2)))return null;
        sourceAt=p-10;delta=offset.value;memberSlot=cell.value;refs=[cell.literal,offset.literal];
    }
    if(delta===0||delta>0xffff||(delta&3))return null;
    const source=literal(rom,sourceAt,true);
    if(!source||source.rd!==0||(source.value&3))return null;
    const src=source.value-ROM,d=decode(rom,src,false,false);
    if(!d||!d.size||d.size>0x18000||src<source.literal+4&&d.end>source.literal||
        src<p+4&&d.end>sourceAt||refs.some(x=>src<x+4&&d.end>x))return null;
    if(sourceAt===p-8){
        const off=literal(rom,p-6,true);
        if(src<off.literal+4&&d.end>off.literal)return null;
    }
    return {source:source.value,dest:null,sourceEnd:ROM+d.end,info:0,data:d.data,
        rle:false,halfword:false,clearR3:true,wramMember:true,delta,memberSlot};
}

// Thumb tile loader: the outer call supplies a ROM asset and a zero copy
// count. The shared loader preserves the asset in r10, computes the RAM
// destination from its background descriptor, and invokes LZ77-WRAM.
function tileLoaderCall(rom,p,svc){
    if(svc!==0x11||p<0xd8)return null;
    const h=q=>rom.readUInt16LE(q);
    if(![0x4800,0x464a,0x0111,0x3004,0x1809,0x4642,0x0150,0x6809,0x1809,0x4650]
        .every((op,i)=>i===0?(h(p-20)&0xff00)===op:h(p-20+2*i)===op))return null;
    const arena=literal(rom,p-20,true);
    if(!arena||(arena.value&3)||arena.value<0x03000000||arena.value+64>0x03007ffc)return null;
    const entry=p-100;
    if(entry<0xc0||![0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x468a,0x0600,0x0e04,0x46a1,
        0x0417,0x0c3e,0x041b,0x0c1d,0x46a8].every((op,i)=>h(entry+2*i)===op))return null;
    return {entry,p,arena};
}

function tileLoaderAsset(rom,c,loader,relay=-1){
    const h=q=>rom.readUInt16LE(q),values=new Map(relay<0?[]:[[2,{value:0}],[3,{value:0}]]);
    for(let q=c-2;q>=Math.max(0xc0,c-10);q-=2){
        const op=h(q),rd=op>>>8&7;
        if(values.has(rd))break;
        if((op&0xf800)===0x2000&&rd<=3)values.set(rd,{value:op&255});
        else if((op&0xff00)===0x4900){
            const source=literal(rom,q,true);
            if(!source)break;
            values.set(1,source);
        }else break;
        if(values.has(0)&&values.has(1)&&values.has(2)&&values.has(3)){
            const source=values.get(1);
            if(source.literal===undefined||values.get(2).value!==0||values.get(0).value>=4)return null;
            const d=decode(rom,source.value-ROM,false,false),at=source.value-ROM;
            if(!d||d.size>0x8000||(d.size&31)||
                [[q,c+4],[loader.entry,loader.p+4],[source.literal,source.literal+4],
                 [loader.arena.literal,loader.arena.literal+4],...(relay<0?[]:[[relay,relay+18]])].some(([lo,hi])=>at<hi&&d.end>lo))return null;
            return {source:source.value,sourceEnd:ROM+d.end,dest:null,info:0,data:d.data,
                rle:false,halfword:false,clearR3:true,tileLoader:true,arena:loader.arena.value};
        }
    }
    return null;
}
function candidates(rom,thumb,mask,value,start,end){
    if(start>=end)return [];
    if(thumb&&typeof rom.matchHalfwords==="function")return rom.matchHalfwords(mask,value,start,end);
    if(!thumb&&typeof rom.matchMaskedWords==="function")return rom.matchMaskedWords(mask,value,start,end,524288);
    const found=[];
    for(let p=start;p<end;p+=thumb?2:4){
        const w=thumb?rom.readUInt16LE(p):rom.readUInt32LE(p);
        if((w&mask)>>>0!==value)continue;
        if(found.length>=524288)return [];
        found.push(p);
    }
    return found;
}
function crossRelay(rom,p,thumb,wrappers){
    if(p<0xc0||(p&3)||p+(thumb?8:12)>rom.length)return null;
    if(thumb){
        // LDR r3,[pc,#0]; BX r3; .word arm_entry
        if(rom.readUInt16LE(p)!==0x4b00||rom.readUInt16LE(p+2)!==0x4718)return null;
    }else{
        // LDR ip,[pc,#0]; BX ip; .word thumb_entry|1
        if(rom.readUInt32LE(p)!==0xe59fc000||rom.readUInt32LE(p+4)!==0xe12fff1c)return null;
    }
    const target=rom.readUInt32LE(p+(thumb?4:8));
    if(target<ROM+0xc0||target>=ROM+rom.length||(thumb?(target&3)!==0:!(target&1)))return null;
    const w=wrappers.get(2*((target&~1)-ROM)+Number(!thumb));
    // BX LR is the only recognized epilogue that exchanges state.
    if(!w||w.entry!==w.p)return null;
    return w;
}
exports.veneers=function(rom){
    const wrappers=new Map();
    for(const thumb of [false,true])for(const service of SERVICES){
        const width=thumb?2:4,end=rom.length-2*width+1;
        const op=thumb?0xdf00+service:0xef000000+(service<<16);
        for(const p of candidates(rom,thumb,thumb?0xffff:0xffffffff,op,0xc0,end)){
            const ret=thumb?rom.readUInt16LE(p+2):rom.readUInt32LE(p+4);
            let entry=p;
            if(ret!==(thumb?0x4770:0xe12fff1e)){
                // PUSH {LR}; SWI; POP {PC}. The translator still executes
                // the original stack instructions; only SWI is replaced.
                if(ret!==(thumb?0xbd00:0xe8bd8000)||p-width<0xc0)continue;
                const save=thumb?rom.readUInt16LE(p-width):rom.readUInt32LE(p-width);
                if(save!==(thumb?0xb500:0xe92d4000))continue;
                entry=p-width;
            }
            wrappers.set(2*entry+Number(thumb),{thumb,p,entry,service,rows:[]});
            if(wrappers.size>128)return new Map();
        }
    }
    let total=0,bytes=0;
    const tileLoaders=new Map(),thumbCalls=[];
    if(!wrappers.size)return new Map();
    for(const thumb of [false,true]){
        const width=thumb?2:4;
        for(const p of candidates(rom,thumb,thumb?0xf800:0xff000000,
                thumb?0xf000:0xeb000000,0xc0+2*width,rom.length-3)){
            let dst;
            if(thumb){
                const hi=rom.readUInt16LE(p),lo=rom.readUInt16LE(p+2);
                if((lo&0xf800)!==0xf800)continue;
                dst=p+4+((hi<<21)>>9)+2*(lo&2047);
                thumbCalls.push([p,dst]);
            }else dst=p+8+4*((rom.readUInt32LE(p)<<8)>>8);
            const direct=wrappers.get(2*dst+Number(thumb));
            const w=direct||crossRelay(rom,dst,thumb,wrappers);
            if(!w)continue;
            if(thumb&&direct){
                const loader=tileLoaderCall(rom,p,w.service);
                if(loader){loader.wrapper=w;tileLoaders.set(loader.entry,loader);}
            }
            const branches=thumb?branchPlans(rom,p,w.service):null;
            const plan=branches===null?(callPlan(rom,p,thumb,w.service,4)||
                (thumb?(vramOffsetCall(rom,p,w.service)||wramMemberCall(rom,p,w.service)):null)):null;
            const rows=branches??(plan?[plan]:thumb?vramBaseCalls(rom,p,w.service):[]);
            const valid=rows.filter(record=>{
                const overlaps=(start,end)=>(record.source<ROM+end&&record.sourceEnd>ROM+start)||
                    (record.info&&record.info<ROM+end&&record.info+8>ROM+start);
                return !overlaps(w.entry,w.p+(w.thumb?4:8))&&(direct||!overlaps(dst,dst+(thumb?8:12)));
            });
            if(branches!==null&&valid.length!==branches.length)continue;
            for(const record of valid){
                if(++total>128||(bytes+=record.data.length)>0x40000)return new Map();
                w.rows.push({link:ROM+p+4+Number(thumb),plan:record});
            }
        }
    }
    // A direct owner can load a compressed source and fetch its live
    // destination through a pointer member, then call a PUSH/BL/POP/BX
    // relay to the ordinary WRAM veneer. Keep both saved return links;
    // the outer layout is unrelated to direct base+offset calls.
    const stockH=p=>rom.readUInt16LE(p),
        stockFits=(p,n)=>p>=0xc0&&p+n<=rom.length,
        stockEq=(p,a)=>stockFits(p,2*a.length)&&a.every((v,i)=>v===null||stockH(p+2*i)===v),
        stockCall=p=>stockFits(p,4)&&(stockH(p)&0xf800)===0xf000&&(stockH(p+2)&0xf800)===0xf800?
            p+4+((stockH(p)<<21)>>9)+2*(stockH(p+2)&2047):-1;
    const ownersByEntry=new Map();
    for(const [q,target] of thumbCalls){
        const coordinates=stockEq(q-10,[0x2f05,0xd001,0x2f00,null,0x2000])&&stockEq(q+4,[0x4640,0x213a]),
            progression=stockEq(q-10,[0x2f06,0xd001,0x2f00,null,0x2003])&&stockEq(q+4,[0x4640,0x210b]);
        if(!(coordinates||progression)||(stockH(q-4)&0xff00)!==0xd100||!stockFits(stockCall(q+8),2))continue;
        if(!ownersByEntry.has(target))ownersByEntry.set(target,[]);
        ownersByEntry.get(target).push({q,link:ROM+q+5});
    }
    const pointerHeaps=new Map();
    for(const [pa,alloc] of thumbCalls){
        const f=pa-20,ca=f+178,teardown=f+216,del=f+294;
        if(!stockEq(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x2600,null,0x6026,null,0x0040])||
            !stockEq(pa+4,[0x6020])||!stockEq(ca-4,[null,0x0140])||stockCall(ca)!==alloc||
            !stockEq(ca+4,[null,0x6809,null,0x0052,0x1889,0x6008])||
            !stockEq(teardown,[0xb570,null,0x6830,0x2800])||
            !stockEq(del-10,[0x6830,null,0x006d,0x1940,0x6800])||
            !stockEq(del+4,[0x6830,0x1945,0x2400,0x602c]))continue;
        if((stockH(f+16)&0xff00)!==0x2000||(stockH(ca-4)&0xff00)!==0x2000||
            (stockH(ca+8)&0xff00)!==0x2200||(stockH(del-8)&0xff00)!==0x2500)continue;
        const parentBytes=2*(stockH(f+16)&255),childBytes=32*(stockH(ca-4)&255),
            delta=2*(stockH(ca+8)&255),slot=literal(rom,f+12,true,7),again=literal(rom,ca+4,true,7),
            release=literal(rom,teardown+2,true,7),free=stockCall(del);
        if(!slot||slot.rd!==4||again?.rd!==1||release?.rd!==6||slot.value!==again.value||slot.value!==release.value||
            delta!==2*(stockH(del-8)&255)||(delta&3)||delta+4>parentBytes||childBytes<32)continue;
        if(!stockEq(alloc,[0xb500,0x1c01,null,0x6800])||!stockEq(alloc+12,[0xbc02,0x4708])||
            !stockEq(free,[0xb500,0x1c01,null,0x6800])||!stockEq(free+12,[0xbc01,0x4700]))continue;
        const heap=literal(rom,alloc+4,true),freed=literal(rom,free+4,true),zero=stockCall(alloc+8),end=stockCall(free+8);
        if(heap?.rd!==0||freed?.rd!==0||heap.value!==freed.value||
            !stockEq(zero,[0xb530,0xb081,0x1c0c])||!stockEq(zero+10,[0x1c05,0x2d00,0xd011])||
            !stockEq(end+0x1c,[0x1c06,0x1c0c,0x3c10,0x8860,null,0x42b8,0xd005])||
            !stockEq(end+0x36,[0x8820,0x2801,0xd005]))continue;
        const raw=stockCall(zero+6),maker=stockCall(raw+0x5e),magic=literal(rom,maker+6,true,7),freeMagic=literal(rom,end+0x24,true,7);
        if(!stockEq(raw+32,[0x8820,0x2800,0xd12c,0x6863,0x42ab,0xd329,0x1b58,0x281f,0xd80a,0x2001,0x8020,0x1c20,0x3010,0xe02f])||
            !stockEq(raw+0x56,[0x8021,0x6065,0x68e2,0x1c21])||
            !stockEq(maker,[0xb510,0x2400,0x8004,null,0x8044,0x6043,0x6081,0x60c2])||
            magic?.rd!==4||freeMagic?.rd!==7||magic.value!==freeMagic.value||magic.value>65535||!magic.value)continue;
        const key=slot.value+":"+delta;
        if(!pointerHeaps.has(key))pointerHeaps.set(key,{parentBytes,childBytes,magic:magic.value,
            fences:[[f,208],[teardown,116],[alloc,16],[free,16],[zero,62],[end,200],[raw,162],[maker,22],
                [slot.literal,4],[again.literal,4],[release.literal,4],[heap.literal,4],[freed.literal,4],
                [magic.literal,4],[freeMagic.literal,4]]});
        else pointerHeaps.set(key,null);
    }
    for(const [p,relay] of thumbCalls){
        const entry=p-16,outer=ownersByEntry.get(entry);
        if(!outer?.length||outer.length>16||!stockEq(entry,[0xb500,null,null,0x6809,null,0x0052,0x1889,0x6809])||
            (stockH(p-8)&0xff00)!==0x2200||!stockEq(p+4,[0xbc01,0x4700])||
            !stockEq(relay,[0xb500,null,null,0xbc01,0x4700]))continue;
        const w=wrappers.get(2*stockCall(relay+2)+1);
        if(!w||w.service!==0x11||w.entry!==w.p)continue;
        const source=literal(rom,p-14,true),holder=literal(rom,p-12,true),
            delta=2*(stockH(p-8)&255),at=source?.value-ROM;
        if(!delta||(delta&3)||source?.rd!==0||holder?.rd!==1||(holder.value&3)||
            !inWorkRam(holder.value,holder.value+4))continue;
        const lease=pointerHeaps.get(holder.value+":"+delta),d=decode(rom,at,false,false);
        if(!lease||!d||d.size<32||d.size>lease.childBytes||(d.size&31)||
            [[entry,24],[relay,10],[w.p,4],[source.literal,4],[holder.literal,4],
              ...outer.map(({q})=>[q-10,22]),...lease.fences]
                .some(([q,n])=>at<q+n&&d.end>q))continue;
        if(++total>128||(bytes+=d.size)>0x40000)return new Map();
        w.rows.push({link:ROM+relay+7,plan:{source:source.value,dest:null,sourceEnd:ROM+d.end,info:0,data:d.data,
            rle:false,halfword:false,clearR3:true,wramMember:true,pointerMember:true,delta,
            memberSlot:holder.value,relayLink:ROM+p+5,ownerLinks:outer.map(x=>x.link),
            parentBytes:lease.parentBytes,childBytes:lease.childBytes,magic:lease.magic}});
    }
    // A thin wrapper forwards the original asset, normalizes the
    // background index, and supplies the two zero arguments itself.
    const tileRelays=new Map(),h=p=>rom.readUInt16LE(p);
    for(const [call,target] of thumbCalls){
        const loader=tileLoaders.get(target),f=call-10;
        if(!loader||f<0xc0||call+8>rom.length||
            ![0xb500,0x0600,0x0e00,0x2200,0x2300].every((v,i)=>h(f+2*i)===v)||
            h(call+4)!==0xbc01||h(call+6)!==0x4700)continue;
        tileRelays.set(f,loader);
    }
    for(const [call,target] of thumbCalls){
        const direct=tileLoaders.get(target),loader=direct||tileRelays.get(target);
        if(!loader)continue;
        const plan=tileLoaderAsset(rom,call,loader,direct?-1:target),w=loader.wrapper,link=ROM+loader.p+5;
        if(!plan||plan.source<ROM+w.p+4&&plan.sourceEnd>ROM+w.entry||
            w.rows.some(row=>row.link===link&&row.plan.source===plan.source))continue;
        if(++total>128||(bytes+=plan.data.length)>0x40000)return new Map();
        w.rows.push({link,plan});
    }
    const sites=new Map();
    for(const w of wrappers.values())sites.set(2*w.p+Number(w.thumb),w);
    return sites;
};
// Small by-value constants copied with a known byte-tail memcpy.
// Keep the copy loop, stack writes and byte-wise register state intact.
exports.smallCopies=function(rom){
    const sites=new Map(),plans=[],loops=new Set(),h=p=>rom.readUInt16LE(p);
    const fits=(p,n)=>p>=0xc0&&p+n<=rom.length,
        eq=(p,a)=>fits(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    for(const p of candidates(rom,true,0xffff,0x7818,0xc0+76,rom.length-18)){
        const f=p-76;
        if(eq(f,[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919])&&
            eq(p-14,[0x1c0c,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01])&&
            eq(p,[0x7818,0x7020,0x3301,0x3401,0x3a01,0x428a,0xd1f8,0x1c28,0xbd30]))loops.add(f);
    }
    if(!loops.size)return {sites,plans};
    const banks=new Map(),{preservesArgument}=require("./sprite-layout");
    // Track stack-address provenance through low-register moves and
    // temporary SP-relative spills. A computed pointer must still come
    // from the caller's live stack, not just any WRAM register.
    function stackArguments(start,end){
        const regs=Array(8).fill(null),slots=new Map();
        for(let q=start;q<end;q+=2){
            const op=h(q),lo=op&7,rd=op>>>8&7,imm=op&255;
            if(op===0x46c0)continue;
            if((op&0xf800)===0xa800)regs[rd]=4*imm;
            else if((op&0xfff8)===0x4668)regs[lo]=0;
            else if((op&0xffc0)===0x1c00)regs[lo]=regs[op>>>3&7];
            else if((op&0xf800)===0x3000)regs[rd]=regs[rd]===null?null:regs[rd]+imm;
            else if((op&0xf800)===0x9000)slots.set(4*imm,regs[rd]);
            else if((op&0xf800)===0x9800)regs[rd]=slots.get(4*imm)??null;
            else {
                if((op&0xf000)===0x5000||(op&0xe000)===0x6000||(op&0xf000)===0x8000)slots.clear();
                if((op&0xe000)===0xe000||(op&0xf000)===0xd000||
                    (op&0xf000)===0xc000||(op&0xf000)===0xb000||
                    (op&0xfc00)===0x4400&&((op>>>8&3)===3||((op&7)|(op>>>4&8))>=13)){
                    regs.fill(null);slots.clear();continue;
                }
                for(let r=0;r<8;r++)if(!preservesArgument(op,r))regs[r]=null;
            }
        }
        return regs[0]!==null&&regs[0]>=0&&regs[0]<=1020;
    }
    for(const p of candidates(rom,true,0xf800,0xf000,0xc0+6,rom.length-3)){
        const low=h(p+2),target=p+4+((h(p)<<21)>>9)+2*(low&2047);
        if((low&0xf800)!==0xf800||!loops.has(target))continue;
        let size=null,ref=null,dest=false,begin=p;
        const stack=stackArguments(Math.max(0xc0,p-16),p);
        for(let q=p-2;q>=Math.max(0xc0,p-16);q-=2){
            const op=h(q);
            if((op&0xe000)===0xe000||(op&0xf000)===0xd000||
                (op&0xfc00)===0x4400&&((op>>>8&3)===3||((op&7)|(op>>>4&8))===15))break;
            if((op&0xff00)===0x2200){if(size===null)size=op&255;}
            else if((op&0xff00)===0x4900){if(!ref)ref=literal(rom,q,true);}
            else if((op&0xff00)===0xa800||op===0x4668)dest=true;
            else if(!ref&&!preservesArgument(op,1)||size===null&&!preservesArgument(op,2)||!dest&&!stack&&!preservesArgument(op,0))break;
            if(size!==null&&ref&&(dest||stack)){begin=stack?Math.max(0xc0,p-16):q;break;}
        }
        if(begin===p||size<1||size>15)continue;
        const src=ref.value-ROM,overlap=(a,n)=>src<a+n&&a<src+size;
        if(!fits(src,size)||overlap(target,94)||overlap(begin,p+4-begin)||overlap(ref.literal,4))continue;
        if(!banks.has(target))banks.set(target,[]);
        const rows=banks.get(target);
        if(rows.length<256)rows.push({source:ref.value,link:ROM+p+5,values:Array.from({length:size},(_,i)=>rom.readUInt8(src+i))});
    }
    for(const [f,rows] of banks)if(rows.length&&plans.length<8){
        const i=plans.push(rows)-1;
        sites.set(ROM+f+76,`R[0]=NativeBiosVisual.smallCopy${i}(g);`);
    }
    return {sites,plans};
};
exports.emit=function(dir,plans,veneers=[],smallCopies=[]){
    const out=["package com.gba2apk.game;","final class NativeBiosVisual {"];
    if(plans.some(p=>p.pointerMember))out.push(
        "static int liveMemberExtent(Game g,int ptr,int requested,int magic){",
        "if((ptr&3)!=0||ptr<0x02000010||ptr>0x02040000-requested||g.rh(ptr-16)!=1||g.rh(ptr-14)!=magic)return -1;",
        "int n=g.rw(ptr-12);return n>=requested&&n<=requested+31&&n<=0x02040000-ptr&&(n&3)==0?n:-1;",
        "}",
        "static boolean nativePointerMember(Game g,int slot,int offset,int parentBytes,int childBytes,int magic,int relay){int[] r=g.R;int target=r[1];",
        "if(r[2]!=offset||!g.copyStackWordAvailable(4)||g.copyStackWord(0)!=relay)return false;",
        "int base=g.rw(slot),parent=liveMemberExtent(g,base,parentBytes,magic),child=liveMemberExtent(g,target,childBytes,magic);",
        "return parent>0&&child>0&&target==g.rw(base+offset)&&(target+child<=base-16||target-16>=base+parent)&&",
        "(target+child<=slot||target-16>=slot+4);",
        "}");

    // A partial BitUnPack leaves destEnd after its complete words,
    // not after the discarded logical tail (and may store nothing).
    if(plans.some(p=>p.bitPackPartial))out.push(
        "static void installBitPackPartial(Game g,int source,int dest,int info,int sourceEnd,int destEnd,String[] data){",
        "if(!Program.NO_CARTRIDGE||g.R[0]!=source||g.R[1]!=dest||g.R[2]!=info)g.unsupported(\"BitUnPack parcial fuera del recurso traducido\");",
        "g.requireUnlockedBiosOutput(dest,destEnd-dest);",
        "int at=dest;",
        "for(String group:data)for(int i=0;i<group.length();i+=8){",
        "int word=0;for(int b=0;b<4;b++){int p=i+2*b;word|=((Character.digit(group.charAt(p),16)<<4)|Character.digit(group.charAt(p+1),16))<<(8*b);}",
        "g.ww(at,word);at+=4;}",
        "g.R[0]=sourceEnd;g.R[1]=destEnd;",
        "}");
    plans.forEach((p,i)=>{
        if(p.direct){
            const {site,service,link}=p.direct, infoGuard=p.fast||p.info?`&&g.R[2]==${hex(p.fast?p.control:p.info)}`:"";
            out.push(`static void direct${i}(Game g){if(g.R[14]==${hex(link)}&&g.R[0]==${hex(p.source)}&&g.R[1]==${hex(p.dest)}${infoGuard})apply${i}(g);else g.swi(${service},${hex(site)});}`);
        }
        if(p.fast){
            out.push(`static void apply${i}(Game g){g.installFastFill(${hex(p.source)},${hex(p.dest)},${hex(p.control)},${hex(p.fill)});}`);
            return;
        }
        const dynamic=p.vramOffset||p.vramBase||p.wramMember||p.tileLoader;
        const dest=dynamic?"g.R[1]":hex(p.dest);
        const end=dynamic?`g.R[1]+${p.data.length}`:hex(p.destEnd);
        const zero=dynamic?end:hex(p.zeroFrom);
        const install=p.bitPackPartial?
            `installBitPackPartial(g,${hex(p.source)},${dest},${hex(p.info)},${hex(p.sourceEnd)},${end},DATA${i})`:
            p.diff16Wram?
            `g.installBiosDiff16Wram(${hex(p.source)},${dest},${hex(p.sourceEnd)},${end},DATA${i})`:
            p.vramMirror?
            `g.installBiosLz77VramMirror(${hex(p.source)},${dest},${hex(p.sourceEnd)},${end},DATA${i})`:
            `g.installBiosDecoded(${hex(p.source)},${dest},${hex(p.info)},${hex(p.sourceEnd)},${end},${zero},${p.rle},${p.halfword},${p.clearR3},DATA${i})`;
        out.push(`static void apply${i}(Game g){${install};}`,
            `private static final String[] DATA${i}={`);
        for(let off=0;off<p.data.length;off+=512){
            let packed="";
            for(let j=off;j<Math.min(off+512,p.data.length);j++)
                packed+=("0"+p.data[j].toString(16)).slice(-2);
            out.push(JSON.stringify(packed)+",");
        }
        out.push("};");
    });
    veneers.forEach((v,i)=>{
        out.push(`static void veneer${i}(Game g){${v.direct?"":"switch(g.R[14]){"}`);
        const rows=new Map();
        for(const r of v.rows){if(!rows.has(r.link))rows.set(r.link,[]);rows.get(r.link).push(r);}
        for(const [link,choices] of rows){
          if(!v.direct)out.push(`case ${hex(link)}:`);
          choices.forEach(r=>{
            const p=plans[r.index];
            const infoGuard=p.fast||p.info?`&&g.R[2]==${hex(p.fast?p.control:p.info)}`:"";
            const destGuard=p.vramOffset?
                `g.R[6]==0x06000000&&g.R[1]==g.R[${p.offsetReg}]&&g.R[1]>=0x06000000&&g.R[1]<=${hex(VRAM_END-p.data.length)}&&(g.R[1]&1)==0`:
                p.vramBase?
                `g.R[2]==${hex(p.vramBase)}&&g.R[1]==g.R[2]+g.R[${p.offsetReg}]&&g.R[1]>=0x06000000&&g.R[1]<=${hex(VRAM_END-p.data.length)}&&(g.R[1]&1)==0`:
                p.pointerMember?
                `nativePointerMember(g,${hex(p.memberSlot)},${p.delta},${p.parentBytes},${p.childBytes},${hex(p.magic)},${hex(p.relayLink)})&&(${p.ownerLinks.map(link=>`g.copyStackWord(4)==${hex(link)}`).join("||")})`:
                p.wramMember?
                (p.memberSlot?
                    `g.R[1]>=${hex(EWRAM+p.delta)}&&g.R[1]<=${hex(EWRAM_END-p.data.length)}&&(g.R[1]&3)==0&&g.R[1]==g.rw(${hex(p.memberSlot)})+${p.delta}`:
                    `g.R[5]>=0x02000000&&g.R[5]<=${hex(EWRAM_END-p.delta-p.data.length)}&&(g.R[5]&3)==0&&g.R[1]==g.R[5]+${p.delta}`):
                p.tileLoader?
                `g.R[10]==g.R[0]&&g.R[6]==0&&(g.R[9]&~3)==0&&g.R[1]>=0x02000000&&g.R[1]<=${hex(EWRAM_END-p.data.length)}&&(g.R[1]&3)==0&&g.R[1]==g.rw(${hex(p.arena+4)}+16*g.R[9])+32*(g.R[8]&65535)`:
                `g.R[1]==${hex(p.dest)}`;
            out.push(`if(g.R[0]==${hex(p.source)}&&${destGuard}${infoGuard}){apply${r.index}(g);return;}`);
          });
          if(!v.direct)out.push("break;");
        }
        if(!v.direct)out.push("default:break;}");
        out.push(`g.swi(${v.thumb?v.service:v.service<<16},${hex(ROM+v.p)});}`);
    });
    for(const [i,rows] of smallCopies.entries()){
        const ordered=rows.slice().sort((a,b)=>a.link-b.link),slices=[];
        for(let j=0;j<ordered.length;j+=32)slices.push(ordered.slice(j,j+32));
        out.push(`static int smallCopy${i}(Game g){int link=g.R[14];`);
        for(const [k,part] of slices.entries())out.push(
            `if(link>=${hex(part[0].link)}&&link<=${hex(part.at(-1).link)})return smallCopy${i}_${k}(g);`);
        out.push("return g.rb(g.R[3]);}");
        for(const [k,part] of slices.entries()){
            out.push(`private static int smallCopy${i}_${k}(Game g){int[] r=g.R;switch(r[14]){`);
            for(const [j,t] of part.entries()){
                const n=t.values.length;
                out.push(`case ${hex(t.link)}:{int d=r[3]-${hex(t.source)};`,
                    `if(d>=0&&d<${n}&&r[4]==r[5]+d&&r[2]==${n-1}-d&&(r[5]>=0x02000000&&r[5]<=0x02040000-${n}||r[5]>=0x03000000&&r[5]<=0x03008000-${n}))return g.readProvedCartByte(r[3],S${i}_${k}_${j}[d]);break;}`);
            }
            out.push("}return g.rb(r[3]);}");
            for(const [j,t] of part.entries())out.push(`private static final int[] S${i}_${k}_${j}={${t.values.join(",")}};`);
        }
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeBiosVisual.java"),out.join("\n")+"\n",{flag:"wx"});
};

exports.decodeLz77=function(rom,source){
    return decode(rom,source-ROM,false,false);
};

// Exclusively for the proved heap wrapper that calls byte-output SWI 0x11.
exports.decodeHeapWramLz77=function(rom,source){
    return decode(rom,source-ROM,false,false,true);
};
