package com.gba2apk.game;

// Test fixture Program for the disposable Game instrumented by
// tools/tests/verified-edge-frame.js. Not a ROM or a translated program.
final class Program {
    public static final int ENTRY=0x08000100, NEXT=0x08000200, IDLE=0x08000300;
    public static final int ROM_LENGTH=0x1000, SAVE_KIND=0;
    public static final boolean NO_CARTRIDGE=true;
    public static final String ROM_SHA256="";
    static int stringResourceByte(int address){return -1;}
    static int scopedStringWord(Game g,int address){return -1;}
    static boolean isNew(int key){ return (key&~1)==NEXT; }
    static boolean edge(int from,int to){ return from==ENTRY && to==NEXT; }
    static int run(Game g,int k){
        if(k==ENTRY){
            if(g.R[0]==1)return run(g,NEXT); // Nested call without a top-level edge.
            g.R[15]=NEXT;
            if(g.R[0]==2)throw new IllegalStateException("probe exception");
            return g.R[0]==3 ? 280896 : 1;
        }
        if(k==NEXT){
            if(!g.testEdges.enterBody(k))throw new IllegalStateException("cuerpo AOT sin transición");
            g.R[7]++;
            g.R[15]=IDLE;
            return 1;
        }
        if(k==IDLE){ g.R[15]=IDLE; return 280896; }
        return 0;
    }
}

final class VerifiedAotEdgeFrameProbe {
    private static int checks;
    private static void check(boolean result,String why) {
        if(!result)throw new AssertionError(why);
        checks++;
    }
    private static Game fresh(){return new Game(new byte[0]);}
    private static void rejects(Game g,String prefix) {
        int old=g.R[7];
        try { g.stepLogicFrame(32); }
        catch(IllegalStateException e){
            check(e.getMessage().startsWith(prefix),e.toString());
            check(g.R[7]==old,"body executed on rejection");
            return;
        }
        throw new AssertionError("expected rejection");
    }
    public static void main(String[] args) {
        Game g=fresh();g.stepLogicFrame(32);check(g.R[7]==1,"valid entry executes exactly once");
        g.R[15]=Program.NEXT;rejects(g,"entrada AOT sin transición");

        g=fresh();g.R[15]=Program.NEXT;rejects(g,"entrada AOT sin transición");
        g=fresh();g.R[0]=1;rejects(g,"cuerpo AOT sin transición");
        g=fresh();g.R[0]=2;rejects(g,"probe exception");
        rejects(g,"entrada AOT sin transición");

        g=fresh();g.R[0]=3;g.stepLogicFrame(32);
        check(g.R[7]==0,"frame ended before successor");
        rejects(g,"entrada AOT sin transición");

        g=fresh();
        final Game mode=g; mode.blockObserver=k->{if(k==Program.NEXT)mode.CPSR|=32;};
        rejects(g,"entrada AOT sin transición");
        g=fresh();
        final Game dma=g; dma.blockObserver=k->{if(k==Program.NEXT)dma.wh(0x040000ba,0x9000);};
        rejects(g,"entrada AOT sin transición");

        g=fresh();g.testEdges.interrupt(); // Model host invalidation before restore.
        rejects(g,"entrada AOT sin transición");
        System.out.println("Verified AOT edge through Game frame: "+checks+" checks");
    }
}
