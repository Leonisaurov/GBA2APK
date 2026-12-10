"use strict";
const A=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {stringPointerCopies}=require("../bounded-scalar-fields");
const R=0x08000000;
function fixture(rel,minus){
    const r=Buffer.alloc(0x2400,0xff),p=0x360+rel,call=0x290+rel,callee=0x500+rel,source=(0x1000+rel+3)&~3,
        h=(q,x)=>r.writeUInt16LE(x,q),w=(q,x)=>r.writeUInt32LE(x>>>0,q), seq=(q,x)=>x.forEach((op,i)=>h(q+2*i,op)),
        bl=(q,d)=>{const n=d-q-4;seq(q,[0xf000|((n>>12)&2047),0xf800|((n>>1)&2047)]);},
        add=(d,a,b,sub=false)=>(sub?0x1a00:0x1800)|b<<6|a<<3|d;
    bl(call,p);h(callee,0x4770);
    seq(p,[0xb500,0xb09c,minus?0xac10:0xac04,0x2518,0x2800,0xd001,
        add(2,4,5,minus),0xe000,minus?add(2,4,5,true):add(2,5,4),0x4690]);
    bl(p+20,callee);
    const first=p+28,pool=(p+51)&~3;
    seq(p+24,[0x4642,0x4b00|((pool-((p+30)&~3))/4),0xcb03,0xc203,0xcb03,0xc203,0xb01c,0xbd00]);
    w(pool,R+source);
    for(let i=0;i<4;i++){
        const at=source+0x20+16*i;
        w(source+4*i,R+at);
        r.write(["alfa","beta","gamma","delta"][i]+"\0",at,"ascii");
    }
    return {r,p,first,source,mutations:[
        [p+16,add(2,4,0,minus)], // one predecessor depends on unknown caller register
        [p+16,add(2,4,4,minus)], // two frame pointers are not a proved SP pointer
        [p+16,0x2218], // a scalar constant isn't a frame-derived pointer
        [p+16,0xab0c], // nonmatching destination
        [p+18,0x4618], // wrong high alias
        [p+6,0x2570],  // ADD exceeds frame, SUB becomes below frame
        [p+6,0x2519],  // final destination isn't word aligned
        [p+24,0x4662], // wrong saved register restored after the call
        [p+10,0xd003], // predecessor with no destination fact
        [p+12,add(2,5,4,true)], // constant - frame is never a frame pointer
    ]};
}
const accepted=[];
for(const [rel,minus] of [[0,false],[0x202,true]]){
    const f=fixture(rel,minus),q=stringPointerCopies(f.r);
    A.equal(q.plans.length,1);
    A.deepEqual(q.plans[0].strings.map(x=>x.text),["alfa","beta","gamma","delta"]);
    A.equal(q.plans[0].source,R+f.source);
    const at=R+f.first;
    A.deepEqual([...q.sites.keys()],[at,at+4]);
    A.match(q.sites.get(at).guard,/R\[2\]==R\[13\]\+40&&/);
    A.match(q.sites.get(at+4).guard,/R\[2\]==R\[13\]\+48&&/);
    for(const [site,half] of f.mutations){
        const bad=Buffer.from(f.r);bad.writeUInt16LE(half,site);
        A.equal(stringPointerCopies(bad).plans.length,0,"accepted altered transfer at "+site.toString(16));
    }
    const noEntry=Buffer.from(f.r);noEntry.writeUInt16LE(0x4770,0x290+rel);
    A.equal(stringPointerCopies(noEntry).plans.length,0);
    accepted.push(q);
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-stack-affine-catalog."));
    try{
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
 static boolean check(int k,int[] R){switch(k){
${accepted.flatMap(q=>Array.from(q.sites.values())).map(({guard,assignment},i)=>
  "case "+i+": if("+guard.replace(/u\b/g,"")+"){"+assignment.replace(/u\b/g,"")+"return true;} return false;").join("\n")}
 default:throw new AssertionError();}}
 public static void main(String[] args){
  int[] bases={${accepted.map(q=>q.plans[0].source).join(",")}};
  int[][] ptrs={${accepted.map(q=>"{"+q.plans[0].strings.map(p=>p.address).join(",")+"}").join(",")}};
  for(int i=0;i<4;i++)for(int k=0;k<6;k++){
   int[] r=new int[16];int off=(i%2)*8,j=i/2;
   r[13]=k==1?0x02004000:0x03004000;r[2]=r[13]+40+off;r[3]=bases[j]+off;
   if(k==2)r[3]+=4;if(k==3)r[2]-=4;if(k==4){r[13]++;r[2]++;}
   if(k==5){r[13]=0x03007ff0;r[2]=r[13]+40+off;}
   boolean pass=check(i,r);
   if(pass!=(k<2)||r[0]!=(pass?ptrs[j][i%2*2]:0)||r[1]!=(pass?ptrs[j][i%2*2+1]:0)||
     r[3]!=bases[j]+off+(k==2?4:0)+(pass?8:0))throw new AssertionError(i+":"+k);
  }
 }
}`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("Thumb stack-relative register arithmetic: two relocated catalogs, 22 rejected proofs"+
    (process.argv.includes("--jvm")?", 24 JVM exact and fallback guards":""));
