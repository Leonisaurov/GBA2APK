"use strict";
// Integration seam probe: use the existing Thumb operation generator, typed
// table emitter and Java backend with test-only observers. No Game API.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {translateThumb}=require("../tools/arm");
const emit=require("../tools/java_backend"),table=require("../tools/local-thumb-dispatch");
const {planCorridor}=require("./thumb-writer-edge-corridor");
const hex=n=>"0x"+n.toString(16);
const bin=fs.mkdtempSync(path.join(os.tmpdir(),"gba-edge-emitter."));
try {
for(const layout of [0,1]){
    const base=0x08002000+layout*0xcc0,T=base+0x180;
    const k=n=>base+n+1,pc=n=>base+n;
    const edges=[
        {kind:"prologue",from:k(0),site:k(2),to:k(16)},
        {kind:"table",from:k(16),site:k(18),to:k(24),index:1},
        {kind:"case",from:k(24),site:k(24),to:k(32)},
        {kind:"link",from:k(32),site:k(34),to:k(96),link:k(38)}
    ];
    const ordinaryKeys=new Set([0,16,24,26,32,38,48,64,96].map(k));
    const typedEdges=new Map(edges.map(e=>[e.from,[{...e}]]));
    const plan=planCorridor({edges,ordinaryKeys,typedEdges});assert(plan);
    const config={rd:0,indexReg:2,baseReg:3,originalReadOnMiss:true,table:T,targets:[pc(48),pc(24)]};
    function makeBlocks(opt){
        const rows=[];
        function block(n,ops){rows.push({key:k(n),ninstr:ops.length,succs:[],
            lines:ops.flatMap(([a,s])=>["/* "+hex(pc(a))+": probe */",s.replaceAll("goto gba_dispatch;","return;")])});}
        function direct(kind,from,site,target,half,second){
            const original=translateThumb(half,pc(site),second);
            if(!opt)return original;
            const e=opt.edges.find(x=>x.kind===kind&&x.from===k(from)&&x.site===k(site)&&x.to===k(target));
            if(!e)return original;
            assert.equal(original.split("goto gba_dispatch;").length,2);
            // The translated branch body executes this identity, not its destination.
            return original.replace("goto gba_dispatch;","EdgeProbe.edge(g,"+opt.edges.indexOf(e)+"); goto gba_dispatch;");
        }
        const b=(site,target)=>0xe000 | ((target-site-4)>>1&2047);
        const bc=(site,target)=>0xd100 | ((target-site-4)>>1&255);
        block(0,[[0,"R[4]=R[0];"],[2,direct("prologue",0,2,16,b(2,16))]]);
        const mov=translateThumb(0x4687,pc(18),0);
        const t=opt&&opt.edges[1];
        block(16,t?[[16,"int ordinal=NativeLocalThumbDispatch.B0.target0(g);"],
            [18,mov.replace("goto gba_dispatch;",`if(ordinal==${t.index})EdgeProbe.edge(g,1); goto gba_dispatch;`)]]
            :[[16,"NativeLocalThumbDispatch.B0.target0(g);"],[18,mov]]);
        block(24,[[24,direct("case",24,24,32,bc(24,32))],[26,"R[15]="+hex(pc(26))+"; return;"]]);
        // Untyped alternative reaches the same PC as the taken BNE.
        block(26,[[26,direct("case",26,26,32,b(26,32))]]);
        block(32,[[32,"R[0]=R[4];"],[34,direct("link",32,34,96,0xf000,0xf800|((96-34-4)>>1))]]);
        for(const n of [38,48,64,96])block(n,[[n,"R[15]="+hex(pc(n))+"; return;"]]);
        return rows;
    }
    function build(name,opt) {
        const dir=path.join(bin,layout+"-"+name);fs.mkdirSync(dir);
        emit(dir,Buffer.alloc(0x200),k(0),makeBlocks(opt),true,false);
        table.emit(dir,[config]);
        if(opt){
            // Test adapter only, to verify the capture belongs to the exact
            // typed case. Production should emit the ordinal structurally
            // using the optional table-mode spec, not post-process Java.
            const p=path.join(dir,"NativeLocalThumbDispatch.java"),s=fs.readFileSync(p,"utf8");
            const changed=s
                .replace("static void target0(Game g)","static int target0(Game g)")
                .replace("return;}","return -1;}")
                .replace(/case (\d+):(g\.R\[0\]=0x[0-9a-f]+;)return;/g,"case $1:$2return $1;");
            assert.notEqual(s,changed);
            fs.writeFileSync(p,changed);
        }
        return dir;
    }
    const vanilla=build("vanilla",null),off=build("off",undefined),on=build("probe",plan);
    assert.deepEqual(fs.readdirSync(vanilla),fs.readdirSync(off));
    for(const file of fs.readdirSync(vanilla))
        assert.deepEqual(fs.readFileSync(path.join(vanilla,file)),fs.readFileSync(path.join(off,file)));
    for(const dir of [vanilla,on]){
        fs.writeFileSync(path.join(dir,"EdgeProbe.java"),`package com.gba2apk.game;
final class Game {
    final int[] R=new int[16]; final StringBuilder trace=new StringBuilder();
    int CPSR; boolean ne;
    boolean endBlock(){return true;} boolean cond(int c){return ne;}
    int rw(int address){return ${hex(pc(24))};}
    void unsupported(String s){throw new AssertionError(s);}
}
public class EdgeProbe {
  static void edge(Game g,int id) {
    if(id==3 && (g.R[14]!=${hex(k(38))}||g.R[15]!=${hex(pc(96))}||g.R[0]!=g.R[4]))throw new AssertionError("link side effects");
    g.trace.append(id);
  }
  static void good(boolean a,String label){if(!a)throw new AssertionError(label);}
  static void run(Game g,int key,int expected){
    good(Program.run(g,key)>0,"ordinary case absent");good(g.R[15]==expected,"ordinary PC");
  }
  public static void main(String[] args){
    Game g=new Game();
    g.R[0]=73;g.R[2]=${hex(T+4)};g.R[3]=${hex(T)};g.ne=true;
    run(g,${hex(k(0))},${hex(pc(16))});
    run(g,${hex(k(16))},${hex(pc(24))});
    run(g,${hex(k(24))},${hex(pc(32))});
    run(g,${hex(k(32))},${hex(pc(96))});
    good(g.trace.toString().equals(args[0].equals("on")?"0123":""),"true route");
    g.trace.setLength(0);g.ne=false;
    run(g,${hex(k(24))},${hex(pc(26))});
    run(g,${hex(k(26))},${hex(pc(32))});
    good(g.trace.length()==0,"equal branch PC reconstructed ID");
    g.R[2]=${hex(T+8)};
    run(g,${hex(k(16))},${hex(pc(24))});
    good(g.trace.length()==0,"ordinary read fallback falsely became case");
    g.R[2]=${hex(T)};
    run(g,${hex(k(16))},${hex(pc(48))});
    good(g.trace.length()==0,"sibling row identity");
    run(g,${hex(k(38))},${hex(pc(38))});
    good(g.trace.length()==0,"ordinary link target changed");
  }
}
`);
        execFileSync("javac",["-d",dir,...fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n))]);
        execFileSync("java",["-cp",dir,"com.gba2apk.game.EdgeProbe",dir===on?"on":"off"]);
    }
}
console.log("PASS: actual Java emitter, direct/typed identities, same-PC fallback, default byte-identical (2 relocations)");
} finally {fs.rmSync(bin,{recursive:true,force:true});}
