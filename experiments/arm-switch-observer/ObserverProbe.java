package com.gba2apk.game;

public final class ObserverProbe {
    private static final int A=0x08000400,B=0x08000420,LINK=0x08100000,ARM_TARGET=0x08000340;
    private static final int RAW=0x89abcdef;
    private static final class Stop extends RuntimeException {}
    private static void require(boolean yes,String reason){
        if(!yes)throw new AssertionError(reason);
    }
    private static void checkWord(Game g,int address,int expected,boolean ordinary){
        final int[] seen={0};
        g.wordObserver=(read,a,v)->{
            require(read&&a==address&&v==expected,"read observer address/value: "+Integer.toHexString(v));
            seen[0]++;
        };
        int result=ordinary?g.rw(address):g.readProvedCartWord(address,RAW);
        require(result==expected&&seen[0]==1,"read result/event count: "+Integer.toHexString(result));
        g.wordObserver=null;
    }
    private static int guestColor(int value){
        return (value&31)<<19|((value>>>5)&31)<<11|((value>>>10)&31)<<3;
    }
    private static void dispatch(int shift){
        final boolean narrow=shift==2;
        final int address=narrow?0x08000268:0x08000280;
        final int pc=narrow?0x08000150:0x08000170;
        final int index=narrow?2:5;
        Game normal=new Game(new byte[0]);
        final int[] seen={0};
        normal.wordObserver=(read,a,v)->{
            if(!read||a!=address)return;
            require(v==ARM_TARGET&&normal.R[15]==pc+8&&normal.R[index]==2,"event before CPU write");
            seen[0]++;
            normal.R[15]=0x08000350;
            normal.R[index]=0; // cannot change a read already carried out
        };
        normal.stepLogicFrame(300000);
        normal.wordObserver=null;
        require(seen[0]==1&&normal.R[index]==0&&normal.rw(0x02000000)==33,"original target after observer mutation");

        Game interrupted=new Game(new byte[0]);
        interrupted.wordObserver=(read,a,v)->{
            if(read&&a==address){require(v==ARM_TARGET,"exception sees loaded value");throw new Stop();}
        };
        try{
            interrupted.stepLogicFrame(300000);
            throw new AssertionError("observer exception swallowed");
        }catch(Stop expected){
            interrupted.wordObserver=null;
            require(interrupted.R[15]==pc+8&&interrupted.rw(0x02000000)==0,"observer threw before PC/store");
        }

        Game alternate=new Game(new byte[0]);
        // The active palette replaces just the low two lanes of the word.
        // The real read yields an odd value, then ARM clears bits [1:0].
        alternate.beginPaletteCopy(address,LINK,new int[]{guestColor(0x0331)});
        final int[] overlaid={0};
        alternate.wordObserver=(read,a,v)->{
            if(read&&a==address){
                require(v==0x08000331&&alternate.R[15]==pc+8,"overlay value before alignment");
                overlaid[0]++;
            }
        };
        alternate.stepLogicFrame(300000);
        alternate.wordObserver=null;
        require(overlaid[0]==1&&alternate.rw(0x02000000)==32,"partial overlay selected second emitted case");
    }
    private static void relativeDispatch(int layout){
        final int address=layout==0?0x08000242:0x08000258;
        final int transfer=layout==0?0x08000114:0x08000134;
        final int second=layout==0?0x08000330:0x08000334;
        int replacement=(second-transfer-8)>>(layout==0?2:3);
        Game ordinary=new Game(new byte[0]);
        ordinary.stepLogicFrame(300000);
        require(ordinary.rw(0x02000000)==33,"original relative case");
        Game changed=new Game(new byte[0]);
        changed.beginPaletteCopy(address,LINK,new int[]{guestColor(replacement)});
        changed.wordObserver=(read,a,v)->{if(read&&a==address)throw new AssertionError("byte raised word observer");};
        changed.stepLogicFrame(300000);
        changed.wordObserver=null;
        require(changed.rw(0x02000000)==32,"overlay selected second relative case");
        System.out.println("PASS detached ARM relative table overlay and no word observer, layout "+layout);
    }
    public static void main(String[] args) {
        require(Program.NO_CARTRIDGE,"need detached");
        int mode=Integer.parseInt(args[0]);
        if(mode<2){relativeDispatch(mode);return;}
        dispatch(mode);
        Game g=new Game(new byte[0]);
        checkWord(g,B,RAW,false); // signed values are valid words, not a miss marker
        checkWord(g,A,0x89abcd42,false); // static byte overrides one lane
        g.beginPrint(A+1,LINK,"Q");
        checkWord(g,A,0x00005142,false);
        g.beginPaletteCopy(A+2,LINK,new int[]{guestColor(31)});
        checkWord(g,A,0x001f5142,false);
        checkWord(g,A,0x001f5142,true);
        require(g.readProvedCartByte(A,255)==66&&g.readProvedCartByte(A+1,255)=='Q',"byte overlay priority");
        require(g.readProvedCartHalf(A,0xbeef)==0x5142&&g.readProvedCartHalf(A+2,0xbeef)==0x001f,
            "halfword overlay reads each lane in order");
        require(g.readProvedCartHalf(B,0xbeef)==0xbeef,"halfword retains the original backing");
        g.R[12]=17; // test Program's scoped word wins over every byte overlay
        checkWord(g,A,0x10203040,false);
        checkWord(g,A,0x10203040,true);
        g.R[12]=18; // negative scoped word uses same miss contract as rw
        checkWord(g,A,0x001f5142,false);
        checkWord(g,A,0x001f5142,true);
        g.R[12]=0;
        g.CPSR=(g.CPSR&~31)|0x12; // inapplicable palette/print modes
        checkWord(g,A,0x89abcd42,false);
        Game tiles=new Game(new byte[0]);
        tiles.beginPrint(A+1,LINK,"Q");
        tiles.beginIndexedTileCopy(A+2,LINK,2,new String[]{"CDEF"});
        checkWord(tiles,A,0xfedc5142,false);
        checkWord(tiles,A,0xfedc5142,true);
        final int[] failed={0};
        tiles.wordObserver=(read,a,v)->failed[0]++;
        try{
            tiles.readProvedCartWord(B+1,RAW);
            throw new AssertionError("unaligned proof accepted");
        }catch(IllegalStateException expected){
            require(expected.getMessage().contains("lectura de cartucho no traducida")&&failed[0]==0,"unknown read not observed");
        }
        System.out.println("PASS detached ARM switch observer, aligned PC, throws and exact overlay precedence, LSL #"+args[0]);
    }
}
