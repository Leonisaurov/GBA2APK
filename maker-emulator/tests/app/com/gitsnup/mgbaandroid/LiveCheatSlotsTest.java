package com.gitsnup.mgbaandroid;

import java.util.Arrays;

public final class LiveCheatSlotsTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static int unexpected(int i,boolean on){throw new AssertionError("Called native unnecessarily");}
    public static void main(String[] args)throws Exception{
        StoredCheats saved=new StoredCheats();
        for(int i=0;i<25;i++)saved.add(0,"Truco "+i,String.format("82000000 %04X",i),"");
        String original=saved.encode();
        long[] slots=new long[16];
        check(LiveCheatSlots.change(slots,0,true,LiveCheatSlotsTest::unexpected)<0);
        check(LiveCheatSlots.change(slots,4,false,LiveCheatSlotsTest::unexpected)==0);
        for(int i=0;i<16;i++){
            final int expected=i;
            check(LiveCheatSlots.change(slots,1+i,true,(slot,on)->{
                check(slot==expected&&on&&slots[slot]==0);return 0;
            })==0);
        }
        check(LiveCheatSlots.change(slots,4,true,LiveCheatSlotsTest::unexpected)==0);
        check(LiveCheatSlots.change(slots,25,true,LiveCheatSlotsTest::unexpected)==LiveCheatSlots.FULL);
        long[] before=slots.clone();
        check(LiveCheatSlots.change(slots,4,false,(slot,on)->{check(slot==3&&!on);return -1;})==-1);
        check(Arrays.equals(before,slots));
        check(LiveCheatSlots.change(slots,4,false,(slot,on)->{check(slot==3&&!on);return 0;})==0);
        check(LiveCheatSlots.change(slots,25,true,(slot,on)->{check(slot==3&&on);return -2;})==-2);
        check(slots[3]==0);
        check(LiveCheatSlots.change(slots,25,true,(slot,on)->{check(slot==3&&on);return 0;})==0);
        check(slots[3]==25&&saved.encode().equals(original));
        check(StoredCheats.decode(original).entries().size()==25);
        System.out.println("PASS direct cheat toggles commit only on native success; capacity, no-op, and saved library unchanged");
    }
}
