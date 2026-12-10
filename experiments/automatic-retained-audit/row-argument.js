'use strict';
const ROM=0x08000000;
module.exports=(rom,entry,arena,loadAt)=>{
 const fit=(p,n)=>Number.isInteger(p)&&p>=0xc0&&p+n<=rom.length&&!(p&1);
 if(!fit(entry,16)||!fit(loadAt,2))return null;
 const h=p=>rom.readUInt16LE(p),a=h(loadAt),r=a&7,owner=a>>>3&7;
 if((a&0xf800)!==0x6800||r!==0||owner<4)return null;
 const ownerOffset=(a>>>6&31)*4;
 if(!ownerOffset||(h(entry)&0xff10)!==0xb510)return null;
 const bind=Array.from({length:5},(_,i)=>entry+2+2*i).find(p=>h(p)===0x1c04);
 if(!bind)return null;
 const calls=[];
 for(let p=bind+2;p<entry+120&&fit(p,4);p+=2){
  const x=h(p),n=h(p+2),fmt=x&0xf800,rd=x&7;
  if(fmt===0x4800&&n===(0x6000|(arena.slot<<4)|(4<<3)|(x>>>8&7))){
   const pool=((p+4)&~3)+4*(x&255);
   if(!fit(pool,4)||pool<=p+6||((x>>>8)&7)>3)return null;
   const target=rom.readUInt32LE(pool),f=(target&~1)-ROM;
   if(!(target&1)||!fit(f,2)||(f>=entry&&f<pool+4)||!calls.length)return null;
   return {entry,site:p+2,target,ownerOffset,slot:arena.slot,stride:arena.stride,scope:'row-argument diagnostic only; helper effects unproved',calls:calls.length};
  }
  if(fmt===0xf000){
   if((n&0xf800)!==0xf800)return null;
   const t=p+4+((x<<21)>>9)+2*(n&2047);
   if(!fit(t,2)||t>=entry&&t<entry+120||calls.includes(p))return null;
   calls.push(p);p+=2;continue;
  }
  // Catch visible R4 writes and reject other flow; unknown effects of
  // admitted call bodies are explicitly not a runtime owner proof.
  if(fmt<=0x1800||(x&0xfc00)===0x4000){if(rd===4)return null;continue;}
  if((x&0xfc00)===0x4400){if(((x>>>8)&3)===3||(rd|((x>>>4)&8))===4||(rd|((x>>>4)&8))===15)return null;continue;}
  if(fmt===0x2000||fmt===0x3000||fmt===0x3800||fmt===0x4800){if(((x>>>8)&7)===4)return null;continue;}
  if(fmt===0x2800||fmt===0x6000||fmt===0x7000||fmt===0x8000)continue;
  if(fmt===0x6800||fmt===0x7800||fmt===0x8800){if(rd===4)return null;continue;}
  return null;
 }
 return null;
};
