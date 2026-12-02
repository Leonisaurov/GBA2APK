package com.gba2apk.game;

// The guarded helpers have no cartridge. A stack-table miss preserves the
// original bus read; this stub distinguishes readable RAM from an unmapped word.
class Game {
    final int[] R=new int[16];
    int spill,reads;
    int rw(int address){
        reads++;
        if(address==R[13]+32)return spill;
        if(address==0x0200010c)return 0x08000430;
        throw new IllegalStateException("untranslated bus word");
    }
    void unsupported(String reason){throw new IllegalStateException(reason);}
}

public final class SemanticRamTablesProbe {
    private static void eq(int want,int got,String label){
        if(want!=got)throw new AssertionError(label+": "+Integer.toHexString(got));
    }
    private static void expectReject(Runnable call){
        try{call.run();}catch(IllegalStateException expected){return;}
        throw new AssertionError("wrong Thumb context accepted");
    }
    public static void main(String[] args){
        Game g=new Game();
        g.R[0]=0x02000200;g.R[13]=0x03007000;g.R[1]=g.spill=0x080016a0;g.R[14]=0x08009005;
        if(!NativeVramTiles.Grid0.matches(g))throw new AssertionError("valid relocated row refused");
        NativeVramTiles.Grid0.apply(g);
        eq(0x080016c0,g.R[1],"source writeback");eq(0x00310021,g.R[3],"packed halfwords");
        if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("wrong live spill accepted");
        g.R[1]=g.spill=0x08001684;
        if(NativeVramTiles.Grid0.matches(g))throw new AssertionError("misaligned row accepted");
        g.R[0]=0x08000800;g.R[1]=5*4;
        NativeLocalThumbDispatch.B0.target0(g);
        eq(0x0800024a,g.R[1],"even Thumb target for MOV PC");
        g.R[3]=0x08000a20;g.R[4]=3*4;
        NativeLocalThumbDispatch.B0.target1(g);
        eq(0x08000466,g.R[3],"uses scaled selector reg, not result/table reg");
        eq(3*4,g.R[4],"index register unchanged");
        g.R[3]=0x08000a24;expectReject(()->NativeLocalThumbDispatch.B0.target1(g));
        g.R[3]=0x08000a20;g.R[4]=20;expectReject(()->NativeLocalThumbDispatch.B0.target1(g));
        int testedReads=g.reads;
        g.R[3]=0x02000100;g.R[4]=12;
        NativeLocalThumbDispatch.B0.target1(g);
        eq(0x08000430,g.R[3],"unmatched table uses original emitted bus read");
        eq(testedReads+1,g.reads,"one original bus access on mismatch");
        g.R[9]=2;g.R[0]=g.R[4]=0x06010200;g.R[2]=0;g.R[14]=0x080090f1;
        g.R[1]=NativeVramTiles.Pointer0.pointer(2);
        eq(0x080069c0,g.R[1],"permuted pointer table preserves address");
        if(!NativeVramTiles.Pointer0.matches(g))throw new AssertionError("valid pointer tile refused");
        NativeVramTiles.Pointer0.apply(g);
        eq(0x080069e0,g.R[1],"tile pointer writeback");
        g.R[1]=NativeVramTiles.Pointer0.pointer(1);
        if(NativeVramTiles.Pointer0.matches(g))throw new AssertionError("tile from unrelated column accepted");
        System.out.println("PASS generated grid packing and both Thumb table registers/guards");
    }
}
