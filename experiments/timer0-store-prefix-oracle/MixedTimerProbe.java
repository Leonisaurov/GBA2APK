package com.gba2apk.game;

/** Reads the authored fixture's memory receipt after detached cold boot. */
public final class MixedTimerProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("requires detached Java");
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
