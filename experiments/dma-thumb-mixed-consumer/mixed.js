"use strict";

const { translateThumb } = require("../../tools/arm");
const ROM = 0x08000000;
// Thumb transfer idiom, not a complete queue proof or permission to lower.
function inspect(rom, body) {
  const deny = reason => ({ok:false,reason});
  try {
    if (!Number.isInteger(body) || body<ROM || body%2) return deny("code root");
    const code=new Set(), pool=new Set();
    let pc=body;
    function take() {
      const at=pc, off=at-ROM;
      if (off<0 || code.has(at)) throw Error("overlapping or invalid code");
      const h=rom.readUInt16LE(off);
      if (!translateThumb(h,at,off+4<=rom.length?rom.readUInt16LE(off+2):null))
        throw Error("decoder refused");
      code.add(at); pc+=2;
      return [h,at];
    }
    function exact(half,reason) { if(take()[0]!==half) throw Error(reason); }
    function literal(reg) {
      const [h,at]=take();
      if((h&0xff00)!==(0x4800|reg<<8)) throw Error("literal or flag clobber");
      const a=((at+4)&~3)+(h&255)*4;
      pool.add(a); pool.add(a+2);
      return rom.readUInt32LE(a-ROM);
    }
    function branch(op) {
      const [h,at]=take();
      if(op===0xe000) {
        if((h&0xf800)!==op) throw Error("expected direct B");
        return at+4+((h<<21)>>20);
      }
      if((h&0xff00)!==op) throw Error("wrong condition");
      return at+4+((h<<24)>>23);
    }
    // Inputs r0=queue base, r3=head: not granted or proved by this slice.
    exact(0x250c,"stride constant");
    exact(0x435d,"stride multiply");
    exact(0x1945,"record base");
    exact(0x892e,"units require LDRH at +8");
    exact(0x2e00,"units comparison");
    const dropped=branch(0xd000); // units=0 -> external skip target
    exact(0x7aaa,"mode requires LDRB at +10");
    exact(0xcd28,"two word address fields");
    exact(0x2400,"disable control value");
    if(literal(0)!==0x040000de) throw Error("DMA3 CNT_H destination");
    exact(0x8004,"disable DMA with STRH first");
    exact(0x0004,"SAD base copy");
    exact(0x3c0a,"SAD destination");
    exact(0x6023,"word SAD write");
    exact(0x1f83,"DAD destination");
    exact(0x601d,"word DAD write");
    exact(0x1e83,"CNT_L destination");
    exact(0x801e,"units require STRH at CNT_L");
    exact(0x07d2,"select mode bit 0 via flags");
    // Literal load doesn't write flags; upper 16 bits don't reach the MMIO lane.
    if((literal(2)&0xffff)!==0x8400) throw Error("mode-1 control");
    const commit=branch(0xd100);
    if((literal(2)&0xffff)!==0x8000) throw Error("mode-0 control");
    if(branch(0xe000)!==commit || commit===dropped ||
       [commit,dropped].some(a=>a<ROM || a+2>ROM+rom.length || code.has(a) || pool.has(a)))
      throw Error("unshared commit or nonlocal-exit rule");
    pc=commit;
    exact(0x8002,"selected control requires STRH at CNT_H");
    if([...code].some(a=>pool.has(a))) throw Error("literal overlaps code");
    return {ok:true,body,commit,zeroUnitsExit:dropped,stride:12,
      widths:[4,4,2,1],modes:[0x8000,0x8400],scope:"transfer-slice-only"};
  } catch(e) { return deny(e.message); }
}
module.exports={inspect};
if(require.main===module){
  const r=inspect(require("node:fs").readFileSync(process.argv[2]),Number(process.argv[3]));
  console.log(JSON.stringify(r)); if(!r.ok)process.exitCode=1;
}
