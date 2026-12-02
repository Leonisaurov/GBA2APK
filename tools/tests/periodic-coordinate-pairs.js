"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),
    {periodicCoordinatePairs:probe}=require("../bounded-scalar-fields"),ROM=0x08000000;
for(const [id,p,count] of [[0,0x202,9],[1,0x510,8]]){
    const q=p+220,table=p+0x160&~3,pool=p+0x110&~3,fn=p+0x1a0,
        end=p+136,b=Buffer.alloc(0x1000),h=(at,v)=>b.writeUInt16LE(v,at),
        w=(at,v)=>b.writeUInt32LE(v>>>0,at),seq=(at,values)=>values.forEach((v,j)=>h(at+2*j,v)),
        lit=(at,r,pool,value)=>{h(at,0x4800|r<<8|((pool-((at+4)&~3))/4));w(pool,value);},
        bl=at=>{const d=fn-at-4;seq(at,[0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)]);};
    seq(p-4,[0x7816,0,0,0x00b6,0x1876,0x2300,0x5ef1,0x2302,0x5ef2,0x2302]);
    seq(p+50,[0x8870,0x0100,0x8638]);
    seq(p+76,[0x4642,0x8810,0x3001,0x8010,0x0400,0x0c00,0x2800|(count-1),0xd900|((end-p-94)/2),0x8850,0x3001,0x8050]);
    seq(end-6,[0x2000,0x4643,0x8018,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]);
    seq(q-22,[0x8861,0x78a2,0x1d08,0x8060,0x0400,0x0c00,0x2800|(count-1),0xd901,0x1e08|((count-4)<<6),
        0x8060,0,0,0x0092,0x1852,0x2300,0x5ed1,0x2302,0x5ed2,0x2303]);
    lit(p-2,0,pool,ROM+fn+0x40);lit(p,1,pool+4,ROM+table);
    lit(q-2,0,pool+8,ROM+fn+0x60);lit(q,1,pool+12,ROM+table);
    bl(p+16);bl(q+16);h(fn,0x4770);
    const rows=Array.from({length:count},(_,j)=>[35+5*j,-90+7*j]);
    rows.forEach((row,j)=>{b.writeInt16LE(row[0],table+4*j);b.writeInt16LE(row[1],table+4*j+2);});
    const a=probe(b),positions=[p+8,p+12,p+50,q+8,q+12];
    assert.deepEqual([...a.keys()],positions.map(at=>ROM+at));
    const edits=[
        (m)=>m.writeUInt16LE(0x5af1,p+8),(m)=>m.writeUInt16LE(0x8871,p+50),
        (m)=>m.writeUInt16LE(0x8011,end-2),(m)=>m.writeUInt16LE(0xd801,p+90),
        (m)=>m.writeUInt16LE(0x2800|(count-2),q-10),(m)=>m.writeUInt16LE(0x1e08,q-4),
        (m)=>m.writeUInt16LE(0xf801,q+18),(m)=>m.writeUInt32LE(ROM+table+4,pool+12),
        (m)=>m.writeUInt32LE(ROM+pool,pool+4),(m)=>m.writeInt16LE(8192,table+2),
    ];
    for(const [i,edit] of edits.entries()){const m=Buffer.from(b);edit(m);assert.equal(probe(m).size,0,"mutation "+i);}
    if(process.argv[2]){
        const bodies=[...a.values()].map(({guard,assignment},i)=>
            `static boolean read${i}(int[] R){if(!(${guard}))return false;${assignment}return true;}`).join("\n");
        fs.writeFileSync(process.argv[2]+"/Probe"+id+".java",`
final class Probe${id}{
 static final class Program{static boolean NO_CARTRIDGE=true;}
 ${bodies}
 static void yes(boolean x){if(!x)throw new AssertionError();}
 public static void main(String[] args){
  final int base=${ROM+table};int[] r=new int[16];int[][] rows={${rows.map(row=>"{"+row.join(",")+"}").join(",")}};
  for(int i=0;i<rows.length;i++){
   int addr=base+i*4;
   r[6]=r[2]=addr;r[3]=0;
   yes(read0(r)&&r[1]==rows[i][0]);yes(read3(r)&&r[1]==rows[i][0]);
   r[3]=2;yes(read4(r)&&r[2]==rows[i][1]);yes(read1(r)&&r[2]==rows[i][1]);
   yes(read2(r)&&r[0]==(rows[i][1]&65535));
  }
  for(int bad:new int[]{base-4,base+1,base+4*rows.length,0x02000000}){
   r[3]=0;r[6]=r[2]=bad;yes(!read0(r)&&!read1(r)&&!read2(r)&&!read3(r)&&!read4(r));
   yes(r[6]==bad&&r[2]==bad);
  }
  r[6]=r[2]=base;r[3]=1;yes(!read0(r)&&!read1(r)&&!read3(r)&&!read4(r));
  Program.NO_CARTRIDGE=false;yes(!read2(r));
 }}
`);
    }
}
console.log("PASS two corroborated coordinate readers, five signed/unsigned sites and 20 structural negatives");
