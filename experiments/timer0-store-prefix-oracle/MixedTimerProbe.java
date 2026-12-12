package com.gba2apk.game;

/** Reads the authored fixture's memory receipt after detached cold boot. */
public final class MixedTimerProbe {
    private static void equal(int actual,int expected,String cue) {
        if(actual!=expected) throw new AssertionError(cue+": "+actual+" != "+expected);
    }
    private static void guardProbe() throws ReflectiveOperationException {
        final int code=0x08000300, wr=0x02006000;
        for(int n=0;n<7;n++){
            Game g=new Game(new byte[0]);
            g.ww(wr,0x11223344);
            if(n==2)g.wh(0x04000204,0x4000);
            if(n==4)g.wh(0x04000208,1);
            if(n==5)g.wh(0x040000ba,0xa000); // armed HBlank DMA, not triggered here
            if(n==6){
                java.lang.reflect.Field field=Game.class.getDeclaredField("lockedCrtBank");
                field.setAccessible(true);
                java.util.BitSet locked=new java.util.BitSet();
                locked.set(0x6000);
                field.set(g,locked);
            }
            g.startFetchBlock();
            g.fetchTick(code,2);
            switch(n){
                case 0: equal(g.beat_rw(wr),0x11223344,"ordinary data");break;
                case 1: equal(g.beat_ldrh(wr+1),0x44000033,"unchanged unaligned rotation");break;
                case 2:case 4:case 5: equal(g.beat_rw(wr),0x11223344,"unsupported timing state leaves load semantics");break;
                case 3: equal(g.beat_rw(wr+0x40000),0x11223344,"ordinary mirror semantics");break;
                case 6:
                    try {
                        g.beat_ww(0x03006000,0x557799aa);
                        throw new AssertionError("locked write allowed");
                    } catch(IllegalStateException expected){ /* legacy rejection */ }
                    break;
                default:throw new AssertionError();
            }
            g.fetchTick(code+2,2);
            equal(g.endFetchBlock(),n==0?17:8,"ordered WRAM/nonseq receipt "+n);
        }
        System.out.println("PASS seven scoped WRAM transfer guards");
    }
    public static void main(String[] args) throws ReflectiveOperationException {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("requires detached Java");
        if(args.length==1&&args[0].equals("guards")){guardProbe();return;}
        Game g = new Game(new byte[0]);
        g.stepLogicFrame(900000);
        final int off = 0x02000300;
        final boolean alias = args[0].equals("1");
        if (g.rw(off) != 1 || g.rw(off + 8) != (alias ? 0x492eca73 : 0xa65d783f)
                || g.rw(off + 12) != 0x492eca73) throw new AssertionError("bad completion/store/load receipt");
        final int start = Integer.parseUnsignedInt(args[1],16);
        final int end = Integer.parseUnsignedInt(args[2],16);
        if (g.R[15] != end) throw new AssertionError(String.format("wrong terminal PC: %08x != %08x",g.R[15],end));
        if (Integer.compareUnsigned(start,end) >= 0) throw new AssertionError("invalid timed span");
        if(args.length==4&&args[3].equals("if"))
            System.out.println(g.rh(off+4)+" "+(g.rw(off+16)&8));
        else System.out.println(g.rh(off + 4));
    }
}
