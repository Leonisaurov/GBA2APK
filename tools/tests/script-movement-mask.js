"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process"),{prove,prepare}=require("../script-movement-mask");
for(let id=0;id<2;id++){
    const d=id*0x600,base=0x08121100+d,arena=0x03001000+d,
        clear={site:0x080ab014+d,link:0x080ab42d+d},
        check={site:0x080ab180+d,worker:0x080abd13+d,existing:0x080ab52d+d,wait:0x080ab251+d},
        set={site:0x080ab2f0+d,link:0x080abd51+d},proof={base,taskArena:arena,clear,check,set};
    assert.deepEqual(prove(Buffer.alloc(1024),[null,{}]),[]);
    assert.equal(prepare([proof]).sites.size,0);
    assert.equal(prepare([proof],()=>undefined).sites.size,0);
    assert.equal(prepare([proof],(p,n)=>p===base&&n===64).sites.size,0);
    const guarded=prepare([proof],(p,n)=>p!==base||n!==64);
    const guards=[clear,check,set].map(x=>guarded.sites.get(x.site));
    assert.equal(guarded.sites.size,3);
    assert(guards.every(x=>x.includes("1<<slot")&&x.includes("readProvedCartWord")&&x.includes("g.rw(R[1])")));
    assert.match(guards[0],/R\[2\]=g\.readProvedCartWord/);
    assert.match(guards[1],/R\[0\]=g\.readProvedCartWord/);
    assert.match(guards[2],/R\[0\]=g\.readProvedCartWord/);
    assert.equal(prepare([proof,{...proof,clear:{...clear,link:clear.link+4}}],()=>false).sites.size,0);
    if(!process.argv.includes("--jvm"))continue;
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"movement-mask-"));
    try{
        const file=path.join(tmp,"Probe.java");
        fs.writeFileSync(file,`
class Probe {
    static void clear(Game g){int[] R=g.R;${guards[0]}}
    static void check(Game g){int[] R=g.R;${guards[1]}}
    static void set(Game g){int[] R=g.R;${guards[2]}}
    public static void main(String[] args){
        for(int role=0;role<5;role++){
            for(int mode=0;mode<8;mode++){
                Game g=new Game();int[] r=g.R;int slot=(role&1)==0?0:15, tid=4;
                r[1]=${base}+4*slot;r[4]=slot;r[5]=tid;r[7]=tid;r[8]=slot;
                if(role==0){r[0]=tid;r[2]=${base};r[14]=${clear.link};}
                else {
                    r[0]=${base};r[2]=${arena}+40*tid;
                    r[14]=role==1?${check.worker}:role==2?${check.existing}:role==3?${check.wait}:${set.link};
                    if(role==3)r[4]=tid;
                }
                if(mode==1)r[1]=${base}-4;
                if(mode==2)r[1]=${base}+64;
                if(mode==3)r[1]++;
                if(mode==4)r[14]+=2;
                if(mode==5){if(role==0)r[2]+=4;else r[0]+=4;}
                if(mode==6){if(role==0)r[0]++;else r[2]+=40;}
                if(mode==7){if(role==0||role==2)r[4]++;else if(role==3)r[4]=16;else r[8]++;}
                if(role==0)clear(g);else if(role==4)set(g);else check(g);
                final int value=r[role==0?2:0];
                if(value!=(mode==0?((1<<slot)^32):123)||
                  g.proved!=(mode==0?1:0)||g.fallback!=(mode==0?0:1))
                   throw new AssertionError("role "+role+" mode "+mode);
            }
        }
    }
}
class Game {
    int[] R=new int[16]; int proved,fallback;
    int readProvedCartWord(int p,int v){proved++;return v^32;}
    int rw(int p){fallback++;return 123;}
}
`);
        execFileSync("java",[file],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log("PASS two relocated movement mask role sets"+(process.argv.includes("--jvm")?", 10 guarded and 70 fallback JVM cases":""));
