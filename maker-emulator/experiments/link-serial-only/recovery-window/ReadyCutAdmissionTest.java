package com.gitsnup.mgbaandroid;

import java.nio.file.*;
import java.nio.charset.StandardCharsets;

final class ReadyCutAdmissionTest {
    private static void check(boolean ok,String stage){if(!ok)throw new AssertionError(stage);}
    public static void main(String[] args)throws Exception {
        int seen=0;
        for(String line:Files.readAllLines(Paths.get(args[0]),StandardCharsets.US_ASCII)){
            if(!line.startsWith("NATIVE_READY_CUT "))continue;
            String[] v=line.split(" ",-1);
            check(v.length==8,"exact native cut evidence record");
            boolean before="before".equals(v[1]),after="after".equals(v[1]);
            check(before!=after,"expected explicit native cut boundary");
            int bit=before?1:2;
            check((seen&bit)==0,"native boundary not reported twice");
            seen|=bit;
            int hostBarrier=Integer.parseInt(v[2]),guestBarrier=Integer.parseInt(v[3]);
            int hostTransfer=Integer.parseInt(v[4]),guestTransfer=Integer.parseInt(v[5]);
            int hostIrq=Integer.parseInt(v[6]),guestIrq=Integer.parseInt(v[7]);
            check(hostBarrier==0&&guestBarrier==1,"READY output succeeded locally but recipient never released");
            check(hostTransfer!=0&&hostIrq==0,"host pending without completion IRQ");
            check(before?guestTransfer!=0&&guestIrq==0:guestTransfer==0&&guestIrq==1,
                "actual guest native commit differs across the two cut points");
            // Intentionally propose matching peer and checkpoints. They
            // must not override the unequal native/receipt state.
            boolean bothSealed=hostBarrier==1&&guestBarrier==1;
            boolean pending=hostTransfer!=0||guestTransfer!=0;
            SafeRecoveryWindow window=SafeRecoveryWindow.open(3,1,10,500,"synthetic-peer-pair","same-peer",
                bothSealed,pending,false,hostIrq!=guestIrq);
            check(window==null,"uncertain final READY cannot become a fresh reconnect window");
        }
        check(seen==3,"both real native READY cut observations required");
        System.out.println("PASS same-peer/position reconnect rejected under actual final READY cuts before and after guest native commit");
    }
}
