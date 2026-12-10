package com.gba2apk.game;
public final class PairedFifoOffsetsProbe {
    public static void main(String[] args){
        int selector=Integer.parseInt(args[0]),source=Integer.parseInt(args[1]),table=Integer.parseInt(args[2]),
            fifo=Integer.parseInt(args[3]),control=Integer.parseInt(args[4]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still attached");
        for(int rate=0;rate<3;rate++){
            Game g=new Game(new byte[0]);g.wb(selector,rate);g.stepLogicFrame(700000);
            int address=source+Integer.parseInt(args[rate+5]);
            if(g.rw(0x040000c8)!=address||g.rw(0x040000cc)!=fifo||g.rh(0x040000d2)!=control)
                throw new AssertionError("wrong FIFO setup for rate "+rate+
                    ": "+Integer.toHexString(g.rw(0x040000c8))+" "+Integer.toHexString(g.rw(0x040000cc))+
                    " "+Integer.toHexString(g.rh(0x040000d2)));
            try{g.rw(table);throw new AssertionError("profile became globally readable");}
            catch(IllegalStateException correct){}
        }
        Game bad=new Game(new byte[0]);bad.wb(selector,3);
        try{bad.stepLogicFrame(700000);throw new AssertionError("unsupported FIFO rate read");}
        catch(IllegalStateException correct){
            if(!correct.getMessage().contains(Integer.toHexString(table+12)))throw correct;
        }
        System.out.println("PASS ROM detached: all three FIFO buffer offsets, exact destination and enable; rate four rejected");
    }
}
