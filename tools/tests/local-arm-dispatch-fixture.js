"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2],
    find=require("../local-arm-dispatch").find,BASE=0x08000000;
for(const [i,[start,rd,index,count,thumb]] of [[0x438,3,8,4,false],[0x728,11,5,7,true]].entries()){
    const b=Buffer.alloc(0x2000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),
        arm=new Array(count);
    w(0,0xea000000|((start-8)>>>2));b[0xb2]=0x96;
    let p=start;
    const body=(...words)=>words.forEach(op=>{w(p,op);p+=4;});
    const table=start+32, row=start+16;
    body(0xe3a00000|(rd<<12)|(table&255),0xe3800c00|(rd<<16)|(rd<<12)|(table>>>8),
        0xe3800302|(rd<<16)|(rd<<12),0xe0800100|(rd<<16)|(rd<<12)|index,
        0xe5900000|(rd<<16)|(rd<<12),0xe128f00a,0xe3a02002,0xe12fff10|rd);
    assert.equal(p,table);
    for(let n=0;n<count;n++){
        const key=table+count*4+n*8,k=BASE+key+Number(thumb);
        w(table+4*n,k);
        if(thumb){h(key,0x2641+n);h(key+2,0xe7fe);}
        else{w(key,0xe3a06041+n);w(key+4,0xeafffffe);}
        arm[n]=k;
    }
    const proof=find(b);
    assert.equal(proof.length,1);assert.deepEqual(proof[0].targets,arm);
    for(const [off,v] of [[row-4,b.readUInt32LE(row-4)^0x80],[row+8,0xe3a00002|(rd<<12)],
        [row+12,0xe12fff10|(rd^1)],[table,BASE+table],[table+4,BASE+table+4],
        [table+4,BASE+b.length+Number(thumb)]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(v>>>0,off);
        assert.deepEqual(find(bad),[],`destino ${i}, mutación ${off.toString(16)}`);
    }
    fs.writeFileSync(dir+"/local-"+i+".gba",b);
    fs.writeFileSync(dir+"/local-"+i+".args",[rd,index,count,table,Number(thumb)].join(" ")+"\n");
}
