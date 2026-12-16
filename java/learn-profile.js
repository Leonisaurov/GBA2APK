#!/usr/bin/env node
"use strict";
// Make one new AOT build per observed missing ROM entry. Never interpret opcodes.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process");
const [rom,initial,dest,frames="2",limitText="12"]=process.argv.slice(2);
const limit=Number(limitText);
if(!dest||!/^\d+$/.test(frames)||Number(frames)<1||!Number.isInteger(limit)||limit<0||limit>50)
  throw Error("Uso: node java/learn-profile.js ROM.gba perfil.json salida.json [cuadros] [incrementos 0–50]");
if(fs.existsSync(dest))throw Error("Usa un nombre nuevo para el perfil de salida");
const profile=JSON.parse(fs.readFileSync(initial,"utf8"));
const seen=new Set(profile.seeds.map(s=>{
  if(typeof s!=="object")return Number(s);
  const n=Number(s.addr);
  return s.thumb===undefined?n:(n&~1)|(s.thumb?1:0);
}));
if(process.env.GBA2APK_LEARN_OBSERVED_FIRST==="1"){
  if(!Array.isArray(profile.observed))profile.observed=[];
  for(const key of profile.observed)seen.add(Number(key));
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-java-profile-")), runProfile=path.join(dir,"active.json");
const bytes=fs.readFileSync(rom),size=bytes.length;
const batchPointers=process.env.GBA2APK_LEARN_NEARBY==="1";
const nearbyPages=new Map();
if(batchPointers)for(let i=0;i+4<=size;i+=4){
  const k=bytes.readUInt32LE(i);
  if((k&1)===0||k<0x80000c1||k>=0x8000000+size)continue;
  const page=k&~0xfff;
  let entries=nearbyPages.get(page);
  if(!entries){entries=new Set();nearbyPages.set(page,entries);}
  entries.add(k);
}

try {
  for(let pass=0;pass<=limit;pass++){
    fs.writeFileSync(runProfile,JSON.stringify(profile));
    // The learner consumes a bounded local dump; never forward the bytes to the caller.
    const env={...process.env,GBA2APK_PRIVATE_IWRAM_DIAGNOSTICS:"1"};
    const checkpoints=env.GBA2APK_SNAPSHOT_DIR;
    if(pass>0&&checkpoints&&fs.existsSync(checkpoints)){
      const last=fs.readdirSync(checkpoints).map(s=>/^frame-(\d+)\.state$/.exec(s))
        .filter(m=>m&&Number(m[1])<Number(frames)).sort((a,b)=>Number(b[1])-Number(a[1]))[0];
      if(last)env.GBA2APK_RESUME=path.join(checkpoints,last[0]);
    }
    const r=spawnSync("bash",[path.join(__dirname,"test.sh"),"--rom",path.resolve(rom),runProfile,frames],
      {encoding:"utf8",env,timeout:300000,maxBuffer:8*1024*1024});
    if(r.error)throw r.error;
    if(r.stdout)process.stdout.write(r.stdout);
    if(r.stderr)process.stderr.write(r.stderr.replace(/bytesIWRAM=[0-9a-f]+\b/gi,"[volcado IWRAM omitido]"));
    if(r.status===0){process.exitCode=0;break;}
    process.exitCode=r.status||2;
    const m=/bloque sin traducir PC=([0-9a-f]+) modo=(ARM|Thumb)\b/i.exec(r.stderr||"");
    if(!m||pass===limit)break;
    const addr=parseInt(m[1],16), isThumb=m[2]==="Thumb", key=addr|+isThumb;
    const hex=n=>"0x"+n.toString(16).padStart(8,"0");
    if(addr>=0x08000000&&addr+(isThumb?2:4)<=0x08000000+size&&
        (!seen.has(key)||Array.isArray(profile.observed)&&!profile.observed.some(k=>Number(k)===key))){
      if(Array.isArray(profile.observed))profile.observed.push(hex(key));
      else profile.seeds.push(hex(key));
      seen.add(key);
      console.error("[learn] destino observado "+hex(key)+"; recompilo y repito");
      if(batchPointers&&isThumb){
        const candidates=Array.from(nearbyPages.get(key&~0xfff)||[])
          .filter(k=>!seen.has(k)).sort((a,b)=>Math.abs(a-key)-Math.abs(b-key)).slice(0,24);
        for(const k of candidates){seen.add(k);profile.seeds.push(hex(k));}
        if(candidates.length)console.error("[learn] candidatos cercanos (no verificados): "+candidates.map(hex).join(" "));
      }
      continue;
    }
    const dump=/bytesIWRAM=([0-9a-f]+)\b/i.exec(r.stderr||"");
    if(!dump||addr<0x03000000||addr>=0x03008000||seen.has(key))break;
    const ram=Buffer.from(dump[1],"hex");
    if(ram.length<32)break;
    const align=isThumb?2:4;
    let start=-1,n=0;
    for(const len of [96,80,64,48,32]){
      if(ram.length<len)continue;
      const sig=ram.subarray(0,len);
      if(new Set(sig).size<10)continue;
      const at=bytes.indexOf(sig);
      if(at<0||at%align!==0||bytes.indexOf(sig,at+1)>=0)continue;
      start=at;n=len;break;
    }
    if(start<0)break;
    while(n<ram.length&&start+n<size&&bytes[start+n]===ram[n])n++;
    n-=n%align;
    const at=start+0x08000000;
    const relocated={rom:hex(at),iwram:hex(addr),len:hex(n),thumb:isThumb};
    if(profile.relocations.some(x=>Number(x.iwram)===addr&&x.thumb===isThumb))break;
    profile.relocations.push(relocated);
    profile.seeds.push(hex(at|+isThumb));seen.add(key);
    console.error("[learn] copia exacta y única en ROM: "+hex(at)+" → "+hex(addr)+" ("+n+" bytes)");
  }
  fs.writeFileSync(dest,JSON.stringify(profile,null,2)+"\n",{flag:"wx"});
} finally {fs.rmSync(dir,{recursive:true,force:true});}
