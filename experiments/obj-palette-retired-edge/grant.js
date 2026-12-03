"use strict";

// Model of an AOT driver's private retirement callbacks. No guest callback
// can invoke retire or boundary. Read does not create or renew a grant.
function makeGrant(plan, values) {
  const {ownerFrom,start,source,destination}=plan;
  const size=256, h=start+6, branch=h+10;
  if(!Number.isInteger(ownerFrom)||ownerFrom<0x080000c0||ownerFrom!==start-2||
     !Number.isInteger(start)||start<0x080000c0||start+18>=0x0a000000||(start&1)||
     !Number.isInteger(source)||source<0x080000c0||source+size*2>0x0a000000||(source&1)||
     destination!==0x05000200||values.length!==size||
     [...values].some(x=>!Number.isInteger(x)||x<0||x>0x7fff))throw Error("invalid typed descriptor");
  const colors=Object.freeze(Array.from(values));
  const proof=Object.freeze({ownerFrom,start,source,destination});
  let stage=-1,index=0;
  const reset=()=>{stage=-1;index=0;};
  const tuple=(r,i)=>r[0]===size-i&&r[1]===proof.source+2*i&&r[2]===proof.destination+2*i;
  function retire(e) {
    const {pc,next,thumb,taken,r}=e;
    if(!thumb){reset();return;}
    if(stage===-1&&pc===proof.ownerFrom&&next===proof.start&&taken===false&&r[5]===1) {
      stage=0;return;
    }
    // 0→1→2→3 is the decoded owner setup, not an observation of a
    // later reader PC. No early re-entry into that setup renews a lease.
    if(stage===0&&pc===proof.start&&next===proof.start+2&&r[5]===1&&r[0]===size) {
      stage=1;return;
    }
    if(stage===1&&pc===proof.start+2&&next===proof.start+4&&r[0]===size&&r[1]===proof.source) {
      stage=2;return;
    }
    if(stage===2&&pc===proof.start+4&&next===h&&tuple(r,0)) {
      stage=3;index=0;return;
    }
    // A read has to occur before the real LDRH retirement; retain its
    // subsequent real STRH, both cursor increments and decrement.
    if(stage>=4&&stage<=8&&pc===h+2*(stage-4)&&next===pc+2) {
      const src=proof.source+2*(index+(stage>=7?1:0));
      const dst=proof.destination+2*(index+(stage>=6?1:0));
      const remaining=size-index-(stage===8?1:0);
      if(r[0]===remaining&&r[1]===src&&r[2]===dst){stage++;return;}
    }
    if(stage===9&&pc===branch&&taken===true&&next===h&&index+1<size&&tuple(r,index+1)) {
      index++;stage=3;return;
    }
    // Fall-through, interrupt/foreign transitions and malformed retirements
    // end the proof. Deliberately no recovery from a forged interior edge.
    reset();
  }
  function read({pc,address,width,thumb,r}) {
    if(stage!==3||!thumb||pc!==h||width!==2||
       !tuple(r,index)||address!==proof.source+2*index) {
      reset();
      throw Error("unproved palette read");
    }
    stage=4;
    return colors[index];
  }
  return Object.freeze({driver:Object.freeze({retire,irq:reset,reset}),read});
}
module.exports={makeGrant};
