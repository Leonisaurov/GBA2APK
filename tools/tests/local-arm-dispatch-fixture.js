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

for(const [id,grouped,hasRet] of [[2,true,false],[3,false,true],[4,true,true]]){
    const b=Buffer.alloc(0x2000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const start=grouped?0x600:0xa44,rd=11,index=12,count=9,skip=grouped?3:-1,base=0x08000000;
    const table=start+(grouped?(hasRet?56:48):44),first=table+4*count,
        ret=hasRet?first+8*count+4:0,linkReg=grouped?8:7;
    w(0,0xea000000|((start-8)>>>2));b[0xb2]=0x96;
    let p=start;
    const e=(...op)=>op.forEach(v=>{w(p,v);p+=4;});
    const address=(r,x)=>[0xe3a00000|(r<<12)|(x&255),
      0xe3800c00|(r<<16)|(r<<12)|(x>>>8),0xe3800302|(r<<16)|(r<<12)];
    e(...address(rd,table));
    if(grouped)e(0xe08bb00c,0xe209c01f);
    e(0xe08bb10c);
    const row=p;
    e(0xe59bb000,0xe128f00a,0xe3a02002);
    if(hasRet){
        e(...address(linkReg,ret));
        if(grouped)e(0xe3a02002); // another clobber after the link value
    }else e(0xe3a02002,0xe3a02002);
    e(0xe12fff1b);
    assert.equal(p,table);
    for(let i=0;i<count;i++){
        const target=first+8*i;
        w(table+4*i,i===skip?0xffffffff:base+target+Number(hasRet));
        if(!hasRet){w(target,0xe3a06041+i);w(target+4,0xeafffffe);}
        else{
            h(target,0x2641+i);
            if(grouped){h(target+2,0x4644);h(target+4,0x4700|(linkReg<<3));}
            else h(target+2,0x4700|(linkReg<<3));
        }
    }
    if(ret)w(ret,0xeafffffe);
    const proof=find(b);
    assert.equal(proof.length,1);assert.equal(proof[0].targets.length,count);
    assert.equal(proof[0].grouped,grouped);
    assert.equal(proof[0].continuation,ret?base+ret:null);
    for(const [off,v] of [[row-4,0xe08bb08c],[row+4,0xe3a0b002],[table+4,base+table+4],
        [grouped?row-8:first,grouped?0xe209c00f:0x47382641]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(v>>>0,off);
        const p=find(bad);
        if(!grouped&&off===first)assert.equal(p[0].continuation,base+ret); // equivalent veneer
        else assert.deepEqual(p,[]);
    }
    if(ret){
        const bad=Buffer.from(b);bad.writeUInt16LE(0x4700,first+(grouped?4:2));
        assert.equal(find(bad)[0].continuation,null);
    }
    fs.writeFileSync(dir+"/local-"+id+".gba",b);
    fs.writeFileSync(dir+"/local-"+id+".args",
        [rd,index,count,table,0,Number(grouped),skip,ret].join(" ")+"\n");
}
