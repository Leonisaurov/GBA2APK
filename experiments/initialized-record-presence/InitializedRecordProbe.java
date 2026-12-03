package com.gba2apk.game;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
public final class InitializedRecordProbe {
    private static void check(boolean value,String help){if(!value)throw new AssertionError(help);}
    public static void main(String[] args){
        boolean padded=args[0].equals("padding");
        check(Program.NO_CARTRIDGE,"detached required");
        int src=KnownInitRecord.SOURCE,dst=KnownInitRecord.DEST;
        check(KnownInitRecord.lookup(src)==0xffffffffL,"all-ones value is present");
        check(KnownInitRecord.lookup(src+4)==(padded?-1:0x7f2300d1L),"typed record extent");
        check(KnownInitRecord.lookup(src+8)==0,"known zero is present");
        check(KnownInitRecord.lookup(src+2)<0&&KnownInitRecord.lookup(src+12)<0,"no misaligned/outside authority");
        Game g=new Game(new byte[0]);
        List<String> events=new ArrayList<>();
        g.wordObserver=(read,address,value)->{
            if(read&&(address>=src&&address<src+12)||!read&&(address>=dst&&address<dst+12))
                events.add((read?"R":"W")+Integer.toHexString(address-(read?src:dst))+":"+Integer.toHexString(value));
        };
        try{
            g.stepLogicFrame(300000);
            check(!padded,"inferred missing padding");
        }catch(IllegalStateException expected){
            if(!padded||!expected.getMessage().contains("lectura de cartucho no traducida: 0x"+Integer.toHexString(src+4)))throw expected;
        }
        g.wordObserver=null;
        check(events.equals(padded?Arrays.asList("R0:ffffffff","W0:ffffffff"):
                Arrays.asList("R0:ffffffff","W0:ffffffff","R4:7f2300d1","W4:7f2300d1","R8:0","W8:0")),events.toString());
        check(g.rw(dst)==-1&&g.rw(dst+4)==(padded?0:0x7f2300d1)&&g.rw(dst+8)==0,"written words");
        check(g.rw(0x02000100)==(padded?0:0xc4a1e953),"guest completion marker");
        // A typed address alone grants no authority at a different live call.
        Game wrong=new Game(new byte[0]);
        wrong.R[14]=KnownInitRecord.LINK+4;wrong.R[1]=src;wrong.R[2]=dst;wrong.R[3]=12;
        final int[] wrongEvents={0};
        wrong.wordObserver=(read,address,value)->wrongEvents[0]++;
        try{
            KnownInitRecord.read(wrong,src);
            throw new AssertionError("incorrect return link reached detached backing");
        }catch(IllegalStateException expected){
            check(expected.getMessage().contains("lectura de cartucho no traducida")&&wrongEvents[0]==0,"unknown read visible");
        }
        System.out.println(args[0]+" detached: "+events+"; marker "+Integer.toHexString(g.rw(0x02000100)));
    }
}
