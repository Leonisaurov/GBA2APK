package com.gitsnup.mgbaandroid;

/** Owner-thread slots: commit only a successful native action; never store enablement on disk. */
final class LiveCheatSlots {
    static final int FULL=-50;
    interface NativeChange { int run(int slot,boolean enabled); }
    private LiveCheatSlots(){}
    static int change(long[] slots,long id,boolean enable,NativeChange update){
        if(id<=0)return -1;
        int slot=-1,free=-1;
        for(int i=0;i<slots.length;i++){
            if(slots[i]==id){slot=i;break;}
            if(free<0&&slots[i]==0)free=i;
        }
        if(enable==(slot>=0))return 0;
        if(enable){if(free<0)return FULL;slot=free;}
        int status=update.run(slot,enable);
        if(status==0)slots[slot]=enable?id:0;
        return status;
    }
}
