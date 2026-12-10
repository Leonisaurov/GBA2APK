"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{prove,prepare,source}=require("../script-movement-read");
for(let id=0;id<2;id++){
    const d=id*0x840,actorArena=0x02001000+d,taskArena=0x03002000+d,cursorBase=0x02004000+d;
    const cell={site:0x080100a0+d,source:0x08028b30+d,action:0x21+id,actorArena,taskArena,cursorBase,
        callback:0x0800fea1+d,caller:0x08010141+d,outer:0x08001471+d,links:[0x08010081+d,0x0800eee9+d,0x0800f101+d]};
    assert.deepEqual(prove(Buffer.alloc(2048),[{...cell},null]),[]);
    assert.equal(prepare([cell]).sites.size,0);
    assert.equal(prepare([cell],()=>undefined).sites.size,0);
    assert.equal(prepare([cell],(a,n)=>a===cell.source&&n===2).sites.size,0);
    const result=prepare([cell,cell],(a,n)=>a!==cell.source||n!==2);
    assert.deepEqual(result.cells,[cell]);assert.deepEqual([...result.sites.keys()],[cell.site]);
    assert.match(result.sites.get(cell.site),/^R\[1\]=NativeScriptMovementRead.read\(g,R\[6\],/);
    const walk={...cell,source:cell.source+0x20,bytes:[4,8,8,4,254],guestId:7,mapSlot:0x02007900+d,mapNumber:5,mapGroup:8};
    const java=source(result.cells.concat(walk));
    assert.match(java,/copyStackWord\(20\)/);assert.match(java,/copyStackWord\(44\)/);
    assert.match(java,/if\(found!=-1\)return false/);assert.match(java,/return g.rb\(p\)/);
    if(!process.argv.includes("--jvm"))continue;
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"script-movement-read-"));
    try{
        const file=path.join(dir,"Probe.java"),tid=2+id,slot=3+id*6,actor=4+id*4;
        fs.writeFileSync(file,`package com.gba2apk.game;
class Probe {
    public static void main(String[] args){
        for(int mode=0;mode<=24;mode++){
            Game g=new Game(); int[] r=g.R;
            int task=${taskArena}+${tid}*40, slot=${slot}, actor=${actor}, source=${cell.source},sp=0x03000100;
            int lane=task+10+slot,shift=(lane&3)*8,p=(mode==1)?source+1:source,site=${cell.site};
            r[4]=${actorArena}+actor*36;r[6]=p;r[7]=${tid};r[8]=slot;r[13]=sp;
            r[14]=(mode==2)?${cell.links[1]}:mode>=23?${cell.links[2]}:${cell.links[0]};
            g.put(sp+20,${cell.caller});g.put(sp+44,${cell.outer});
            g.put(${cursorBase}+slot*4,p);g.put(task,${cell.callback});g.put(task+4,1);g.put(task+8,0);
            g.put(lane&~3,actor<<shift);
            for(int i=0;i<16;i++)g.put(${actorArena}+i*36,0);
            g.put(r[4],1);g.put(r[4]+8,255);
            if(mode==3)site+=2;
            if(mode==4){p=source+2;r[6]=p;g.put(${cursorBase}+slot*4,p);}
            if(mode==5)r[14]++;
            if(mode==6)g.put(sp+20,${cell.caller}+2);
            if(mode==7)g.put(sp+44,${cell.outer}+2);
            if(mode==8)g.put(${cursorBase}+slot*4,p+1);
            if(mode==9)g.put(task,${cell.callback}+2);
            if(mode==10)g.put(task+4,0);
            if(mode==11)g.put(task+8,1<<slot);
            if(mode==12)g.put(lane&~3,255<<shift);
            if(mode==13)r[4]+=36;
            if(mode==14)g.put(r[4],0);
            if(mode==15)g.put(r[4]+8,254);
            if(mode==16){g.put(${actorArena},1);g.put(${actorArena}+8,255);}
            if(mode==17)g.words.remove(${actorArena});
            if(mode==18)r[13]+=1;
            if(mode==19)r[7]=16;
            if(mode==20)r[8]=16;
            if(mode==21)r[6]+=1;
            if(mode==22)g.words.remove(r[4]+8);
            if(mode==24)r[14]+=2;
            boolean accepted=mode<=2||mode==23;
            int value=NativeScriptMovementRead.read(g,p,site);
            if(value!=(mode==0||mode==2||mode==23?(${cell.action}^1):mode==1?(254^1):223)||
                g.proved!=(accepted?1:0)||g.fallback!=(accepted?0:1))throw new AssertionError("mode "+mode);
        }
        for(int mode=0;mode<10;mode++){
            Game g=new Game();int[] r=g.R;
            int sp=0x03000100,task=${taskArena}+${tid}*40,actor=${actor},slot=${slot},row=${actorArena}+actor*36,
              p=${walk.source}+(mode==1?4:mode==2?5:3),map=0x0201e000,site=${cell.site};
            r[4]=row;r[6]=p;r[7]=${tid};r[8]=slot;r[13]=sp;r[14]=${cell.links[2]};
            g.put(sp+20,${cell.caller});g.put(sp+44,${cell.outer});g.put(${cursorBase}+4*slot,p);
            g.put(task,${cell.callback});g.put(task+4,1);g.put(task+8,0);
            int lane=task+10+slot;g.put(lane&~3,actor<<((lane&3)*8));
            for(int i=0;i<16;i++)g.put(${actorArena}+36*i,0);
            g.put(row,1);g.put(row+8,0x080507);g.put(${walk.mapSlot},map);g.put(map+4,0x0508);
            if(mode==3)g.put(map+4,0x0805);
            if(mode==4)g.put(row+8,0x080407);
            if(mode==5){g.put(${actorArena},1);g.put(${actorArena}+8,0x080507);}
            if(mode==6)g.words.remove(${walk.mapSlot});
            if(mode==7)g.put(${walk.mapSlot},map+1);
            if(mode==8)g.put(${actorArena},1); // unrelated actor with same ID in different map stays valid
            if(mode==8)g.put(${actorArena}+8,0x080407);
            if(mode==9)g.put(${cursorBase}+4*slot,p+1);
            int v=NativeScriptMovementRead.read(g,p,site);
            int expected=mode==0||mode==8?5:mode==1?255:223;
            if(v!=expected||g.proved!=(expected==223?0:1)||g.fallback!=(expected==223?1:0))
                throw new AssertionError("map "+mode+" "+v+" "+expected);
        }
        // A native done bit belongs to a slot, not the task or its callback.
        for(int done=0;done<4;done++)for(int stream=0;stream<2;stream++){
            Game g=new Game();int[] r=g.R;
            int sp=0x03000100,tid=${tid},task=${taskArena}+40*tid,base=${actorArena},cursors=${cursorBase};
            int slot1=3,slot2=4,actor1=2,actor2=9,map=0x0201e000;
            int p1=${cell.source},p2=${walk.source}+3;
            r[13]=sp;r[7]=tid;r[14]=${cell.links[0]};
            g.put(sp+20,${cell.caller});g.put(sp+44,${cell.outer});
            g.put(task,${cell.callback});g.put(task+4,1);
            g.put(task+8,((done&1)!=0?1<<slot1:0)|((done&2)!=0?1<<slot2:0));
            g.put(task+12,0xff0000ff|(actor1<<8)|(actor2<<16));
            g.put(cursors+slot1*4,p1);g.put(cursors+slot2*4,p2);
            for(int i=0;i<16;i++)g.put(base+36*i,0);
            g.put(base+36*actor1,1);g.put(base+36*actor1+8,255);
            g.put(base+36*actor2,1);g.put(base+36*actor2+8,0x080507);
            g.put(${walk.mapSlot},map);g.put(map+4,0x0508);
            int p=stream==0?p1:p2,slot=stream==0?slot1:slot2,actor=stream==0?actor1:actor2;
            r[4]=base+36*actor;r[6]=p;r[8]=slot;
            int v=NativeScriptMovementRead.read(g,p,${cell.site});
            int expect=(done&(1<<stream))!=0?223:stream==0?(${cell.action}^1):5;
            if(v!=expect||g.proved!=(expect==223?0:1)||g.fallback!=(expect==223?1:0))
                throw new AssertionError("concurrent "+done+"/"+stream+" "+v+" vs "+expect);
            g.proved=g.fallback=0;r[6]=stream==0?p2:p1;
            if(NativeScriptMovementRead.read(g,r[6],${cell.site})!=223||g.proved!=0||g.fallback!=1)
                throw new AssertionError("foreign cursor "+done+"/"+stream);
            g.proved=g.fallback=0;r[6]=p;r[4]=base+36*(stream==0?actor2:actor1);
            if(NativeScriptMovementRead.read(g,p,${cell.site})!=223||g.proved!=0||g.fallback!=1)
                throw new AssertionError("foreign actor "+done+"/"+stream);
        }
    }
}
class Game {
    final int[] R=new int[16];int proved,fallback;
    final java.util.Map<Integer,Integer> words=new java.util.HashMap<>();
    void put(int p,int v){words.put(p,v);}
    int copyStackWord(int d){return words.getOrDefault(R[13]+d,-1);}
    int readProvedCartByte(int a,int v){proved++;return v^1;}
    int rb(int a){fallback++;return 223;}
}
`+java.replace("package com.gba2apk.game;",""));
        execFileSync("java",[file],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS two relocated movement-read guards"+(process.argv.includes("--jvm")?", three exact live LR paths, terminator/overlay, and 42 stateless fallback controls and two simultaneous scheduler slots":""));
