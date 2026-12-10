"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
      {execFileSync}=require("node:child_process"),{source}=require("../trainer-window-effect");
for(const d of [0,0x400]){
    const arena=0x03002100+d,parent=0x08003101+d,child=0x08003201+d,task=0x08003301+d,main=0x030050f0+d,
        screen=0x08004101+d,caller=0x08004201+d,table=0x08105000+d,link=0x08004301+d,
        q={kind:"native-window-transition",effect:{phase:{arena,parent,child,main,screen,caller}},
            task,type:9,table,link,geometry:table+20,delay:table+90,
            states:Array.from({length:5},(_,i)=>0x08004401+d+64*i),
            geometrySites:Array.from({length:5},(_,i)=>({site:0x08004c00+d+2*i,field:i})),
            rows:Array.from({length:7},(_,i)=>[10+i,16+i,40+2*i,60+3*i,i%2]),delays:[1,2,3,4,5,6]};
    const src=source(q,"g.owner");t.ok(src);t.equal(source(q,null),null);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"trainer-window-effect-")),f=path.join(dir,"T.java"),
        row=arena+120,ps=arena+40,cs=arena+80,sp=0x03007000;
    try{
        fs.writeFileSync(f,[
            "class T {static class Game{int[] R=new int[16];boolean owner=true;int reads;",
            "java.util.Map<Integer,Integer> m=new java.util.HashMap<>();int rw(int p){return m.getOrDefault(p,0);}",
            "int rh(int p){return rw(p);}int rb(int p){return rw(p);}int copyStackWord(int p){return rw(R[13]+p);}",
            "boolean copyStackWordAvailable(int p){return m.containsKey(R[13]+p);}void p(int a,int b){m.put(a,b);}",
            "int readProvedCartHalf(int p,int v){reads++;return v;}int readProvedCartWord(int p,int v){reads++;return v;}}",
            src,"static void yes(boolean b){if(!b)throw new AssertionError();}",
            "public static void main(String[] x){Game g=new Game();int[] r=g.R;r[13]="+sp+";r[4]=r[8]=r[2]="+row+";",
            ...[[ps,parent],[ps+4,1],[ps+7,1],[ps+8,1],[ps+10,9],[cs,child],[cs+4,1],[cs+7,2],[cs+8,3],[cs+10,9],
                [row,task],[row+4,1],[row+7,0],[main+4,screen],[sp+8,caller],[sp+28,link],[sp+40,caller],
                [sp,link],[sp+12,caller]].map(([p,v])=>"g.p("+p+","+v+");"),
            "r[5]="+table+";",
            ...q.states.map((tag,i)=>"g.p("+(row+8)+","+i+");r[0]="+(table+4*i)+";yes(windowPhase(g)=="+tag+");"),
            "g.p("+(row+8)+",5);yes(windowPhase(g)==WINDOW_MISS);",
            "g.p("+(row+8)+",1);",
            ...q.rows.flatMap((s,i)=>s.map((v,j)=>"g.p("+(row+10)+","+i+");yes(windowGeometry(g,"+
                q.geometrySites[j].site+","+(q.geometry+10*i+2*j)+")=="+v+");")),
            "yes(windowGeometry(g,"+q.geometrySites[0].site+","+q.geometry+")==WINDOW_MISS);",
            "g.p("+(row+8)+",4);",
            ...q.delays.map((v,i)=>"g.p("+(row+10)+","+(i+1)+");r[0]="+(q.delay+2*i)+";yes(windowDelay(g)=="+v+");"),
            "g.p("+(row+10)+",7);r[0]="+(q.delay+12)+";yes(windowDelay(g)==WINDOW_MISS);",
            "g.p("+(row+10)+",6);r[0]="+(q.delay+10)+";g.p("+(cs+8)+",2);yes(windowDelay(g)==WINDOW_MISS);",
            "g.p("+(cs+8)+",3);g.owner=false;yes(windowDelay(g)==WINDOW_MISS);yes(g.reads==46);}}"
        ].join("\n"));
        execFileSync("java",[f],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native window transition: five phase reads, seven geometry rows and six delays in two scopes");
