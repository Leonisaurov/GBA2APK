package com.gba2apk.game;

import java.util.BitSet;

/** Pure inspection of owned checkpoint geometry. Does not run guest DMA. */
final class CheckpointDmaGate {
    enum Status { QUIET, ACTIVE_TRANSFER, PENDING_QUEUE, INVALID_STATE }
    private static final int EW=0x02000000,IW=0x03000000,MAX_QUEUES=16;

    private CheckpointDmaGate(){}

    /**
     * The owner-thread caller supplies the generated, compiler-owned set
     * of addresses, never addresses decoded from the checkpoint payload.
     * For capture use live storage; for restore use decoded candidate
     * arrays before publishing any value to the live Game instance.
     *
     * hostTransferActive includes active frame/callback, timed DMA scheduler,
     * typed DMA/skin arming, native queue append/activation and typed writes.
     * An old completed queue receipt is not, by itself, an active transfer.
     */
    static Status inspect(int[] counts,byte[] ewram,byte[] iwram,BitSet missing,
                          BitSet executableIwram,boolean[] dmaRunning,boolean hostTransferActive){
        if(counts==null||counts.length>MAX_QUEUES||ewram==null||ewram.length!=0x40000||
                iwram==null||iwram.length!=0x8000||dmaRunning==null||dmaRunning.length!=4)
            return Status.INVALID_STATE;
        boolean active=hostTransferActive,pending=false;
        for(boolean b:dmaRunning)active|=b;
        int previous=0;
        for(int addr:counts){
            if(addr<=previous)return Status.INVALID_STATE;
            previous=addr;
            if(addr>=EW&&addr<EW+ewram.length){
                int index=addr-EW;
                if(missing!=null&&missing.get(index+0x8000))return Status.INVALID_STATE;
                int value=ewram[index]&255;if(value>20)return Status.INVALID_STATE;
                pending|=value!=0;
            }else if(addr>=IW&&addr<IW+iwram.length){
                int index=addr-IW;
                if((missing!=null&&missing.get(index))||(executableIwram!=null&&executableIwram.get(index)))
                    return Status.INVALID_STATE;
                int value=iwram[index]&255;if(value>20)return Status.INVALID_STATE;
                pending|=value!=0;
            }else return Status.INVALID_STATE;
        }
        return active?Status.ACTIVE_TRANSFER:pending?Status.PENDING_QUEUE:Status.QUIET;
    }
}
