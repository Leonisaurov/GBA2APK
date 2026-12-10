'use strict';
// Straight-line Thumb scheduler evidence; no discovery, owner authority or root.
const ROM=0x08000000;
const sx=(v,b)=>(v<<(32-b))>>(32-b);
const ram=a=>Number.isInteger(a)&&a>=0&&a<=0xffffffff&&((a>>>24)===2?
  0x02000000+(a&0x3ffff):(a>>>24)===3?0x03000000+(a&0x7fff):null);
const requireProof=(b,m)=>{if(!b)throw Error(m);};
function descriptor(rom,{entry,scan,advance,slotExpected,knownSideBranches,prefixOnly}){
  const fail=reason=>({status:'unknown',reason});
  const read=(a,n)=>{
    requireProof(Number.isInteger(a)&&a>=ROM&&a+n<=ROM+rom.length&&!(a&(n-1)),'bounds');
    return n===2?rom.readUInt16LE(a-ROM):rom.readUInt32LE(a-ROM);
  };
  const half=a=>read(a,2), word=a=>read(a,4);
  const sxBranch=(pc,mask,tag,bits)=>{
    const h=half(pc);requireProof((h&mask)===tag,'wrong branch kind');
    return pc+4+2*sx(h&((1<<bits)-1),bits);
  };
  const immAdd=h=>(h&0xfe00)===0x1c00?{d:h&7,s:h>>>3&7,k:h>>>6&7}:null;
  try{
    const init=half(entry),maskConst=half(entry+2);
    requireProof((init&0xf8ff)===0x2000&&(maskConst&0xf8ff)===0x2001&&
     (scan===entry+4||sxBranch(entry+4,0xf800,0xe000,11)===scan),'initial index/mask or entry');
    const index=init>>>8&7, one=maskConst>>>8&7;
    requireProof(index!==one,'overlapping index/mask');
    const inc=immAdd(half(advance)), ls=half(advance+2),rs=half(advance+4),cmp=half(advance+6),max=cmp&255;
    requireProof(inc&&inc.s===index&&inc.k===1&&inc.d!==index&&inc.d!==one,'induction increment');
    requireProof(ls===(24<<6|inc.d<<3|inc.d)&&rs===(0x0800|24<<6|inc.d<<3|index),'u8 normalization');
    requireProof((cmp&0xff00)===(0x2800|index<<8)&&max<255&&
      sxBranch(advance+8,0xff00,0xd900,8)===scan,'unsigned loop bound/backedge');
    const state=Array(8).fill(null), c=v=>({a:0,b:v});
    state[index]={a:1,b:0};state[one]=c(1);
    const exact=(x)=>x&&Number.isSafeInteger(x.a)&&Number.isSafeInteger(x.b)&&
      x.b>=0&&x.a>=0&&x.b+x.a*max<=0xffffffff;
    const add=(x,y)=>x&&y?{a:x.a+y.a,b:x.b+y.b}:null;
    let pc=scan, activeLoad=null;
    for(let n=0;n<16&&pc<advance;n++,pc+=2){
      const h=half(pc), d=h&7,s=h>>>3&7;
      if((h&0xf800)===0x7800){
        activeLoad={pc,reg:d,expr:add(state[s],c(h>>>6&31))};break;
      }
      if((h&0xf800)===0x0000){
        const x=state[s],scale=2**(h>>>6&31);
        state[d]=x&&{a:x.a*scale,b:x.b*scale};
      }else if((h&0xfe00)===0x1800)state[d]=add(state[s],state[h>>>6&7]);
      else if((h&0xfe00)===0x1c00)state[d]=add(state[s],c(h>>>6&7));
      else if((h&0xf800)===0x3000){const t=h>>>8&7;state[t]=add(state[t],c(h&255));requireProof(exact(state[t]),'non-affine addition');continue;}
      else if((h&0xf800)===0x4800){const t=h>>>8&7;state[t]=c(word(((pc+4)&~3)+4*(h&255)));continue;}
      else throw Error('unproved row arithmetic');
      requireProof(exact(state[d]),'non-affine address');
    }
    requireProof(activeLoad&&exact(activeLoad.expr),'missing active load');
    const maskCopy=immAdd(half(pc+2));
    requireProof(maskCopy&&maskCopy.k===0&&maskCopy.s!==activeLoad.reg&&maskCopy.d!==activeLoad.reg&&
      state[maskCopy.s]?.a===0&&state[maskCopy.s].b===1,'active-bit mask');
    const maskReg=maskCopy.d;
    requireProof(state[index]?.a===1&&state[index].b===0&&state[one]?.a===0&&state[one].b===1&&
      ![activeLoad.reg,maskReg,0].some(r=>r===index||r===one),'induction state clobbered');
    requireProof(half(pc+4)===(0x4000|activeLoad.reg<<3|maskReg)&&half(pc+6)===(0x2800|maskReg<<8)&&
      sxBranch(pc+8,0xff00,0xd000,8)===advance,'active-bit branch');
    const slot=half(pc+10), slotBase=slot>>>3&7, slotData=slot&7, field=4*(slot>>>6&31), row=state[slotBase];
    requireProof((slot&0xf800)===0x6800&&field>0&&(!Number.isInteger(slotExpected)||field===slotExpected)&&
      slotBase!==activeLoad.reg&&slotBase!==maskReg&&slotBase!==slotData&&slotData!==index&&slotData!==one&&exact(row),'word slot reference');
    const stride=row.a, base=row.b, physical=ram(base),active=activeLoad.expr.b-base;
    requireProof(stride>=8&&stride<=128&&!(stride&3)&&!(base&3)&&physical!==null&&
      ram(base+stride*(max+1)-1)===physical+stride*(max+1)-1,'physical arena continuity');
    requireProof(activeLoad.expr.a===stride&&active>=0&&active<stride&&field+4<=stride&&
      (active<field||active>=field+4),'active or slot outside independent lanes');
    const arg=immAdd(half(pc+12));requireProof(arg&&arg.k===0&&arg.d===0&&arg.s===slotBase&&slotData!==0,'row argument');
    const targetOfBL=(at)=>{
      const hi=half(at),lo=half(at+2);
      requireProof((hi&0xf800)===0xf000&&(lo&0xf800)===0xf800,'unproved direct call');
      return at+4+(sx(hi&0x7ff,11)<<12)+2*(lo&0x7ff);
    };
    const jump=targetOfBL(pc+14), ret=pc+18;
    requireProof(half(jump)===(0x4700|slotData<<3),'unproved scheduler veneer');
    if(prefixOnly)return {status:"prefix-diagnostic",base:physical,count:max+1,stride,slot:field,active};
    let postCall='immediate-latch';
    if(ret!==advance){
      requireProof(ret+16===advance&&Array.isArray(knownSideBranches),'unproved post-call extent or entries');
      for(const from of knownSideBranches){
        const to=sxBranch(from,0xf800,0xe000,11);
        requireProof(!(to>=ret&&to<advance),'post-call side entry');
      }
      requireProof(half(ret)===half(pc)&&half(ret+2)===half(pc+2)&&half(ret+4)===half(pc+4)&&
        half(ret+6)===half(pc+6)&&sxBranch(ret+8,0xff00,0xd000,8)===advance,'unproved post-call activity split');
      requireProof(half(ret+10)===half(pc+12),'post-call index/mask/row mutation');
      const leaf=targetOfBL(ret+12);
      requireProof(leaf>advance||leaf<entry,'recursive post-call path');
      let returned=false;
      for(let q=0;q<4;q++){
        const op=half(leaf+2*q);
        if(op===0x4770){returned=true;break;}
        requireProof((op&0xf800)===0x2000&&(op>>>8&7)<4,'unproved post-call callee');
      }
      requireProof(returned,'unproved post-call return');
      postCall='activity-split-proved-local-leaf';
    }
    return {status:'validated',indexRange:[0,max],stride,activeOffset:active,activeMask:1,slotOffset:field,postCall};
  }catch(e){return fail(e.message);}
}
module.exports=descriptor;
