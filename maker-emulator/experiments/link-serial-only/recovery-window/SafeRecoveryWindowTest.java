package com.gitsnup.mgbaandroid.linklab;

final class SafeRecoveryWindowTest {
    static final long NOW=100, EXPIRY=600;
    static void check(boolean pass,String msg){if(!pass)throw new AssertionError(msg);}
    static SafeRecoveryWindow open(boolean sealed,boolean pending,boolean queued,boolean stepped){
        return SafeRecoveryWindow.open(2,8,NOW,500,"lab-session","lab-peer",sealed,pending,queued,stepped);
    }
    static SafeRecoveryWindow freshWindow(){return open(true,false,false,false);}
    static SafeRecoveryWindow.Result fresh(SafeRecoveryWindow w,long now,long epoch,long fence){
        return w.fresh(now,epoch,fence,"lab-session","lab-peer",true,true,true,true);
    }
    public static void main(String[] args){
        check(open(false,false,false,false)==null,"missing bilateral sealed idle fence");
        check(open(true,true,false,false)==null,"pending or asymmetric native commit cannot reconnect");
        check(open(true,false,true,false)==null,"queued old message cannot survive");
        check(open(true,false,false,true)==null,"core advanced since the boundary");
        SafeRecoveryWindow w=freshWindow();
        check(w.fresh(160,3,8,"lab-session","wrong-peer",true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "even a new authenticated wrong-peer transport is refused");
        check(w.fresh(160,3,8,"wrong-session","lab-peer",true,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "session mismatch");
        check(w.fresh(160,3,8,"lab-session","lab-peer",false,true,true,true)==SafeRecoveryWindow.Result.REFUSED,
              "unauthenticated claimed peer");
        check(fresh(w,175,3,8)==SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH,"clean fence starts one fresh epoch");
        check(fresh(w,180,3,8)==SafeRecoveryWindow.Result.REFUSED,"duplicate reconnect cannot open a second epoch");
        for(long[] p:new long[][]{{175,2,8},{175,4,8},{175,3,7},{175,3,9}}){
            w=freshWindow();
            check(fresh(w,p[0],p[1],p[2])==SafeRecoveryWindow.Result.REFUSED,"old/new epoch or checkpoint must match");
            check(fresh(w,180,3,8)==SafeRecoveryWindow.Result.REFUSED,"authenticated disagreement retires lease");
        }
        for(int flag=0;flag<3;flag++){
            w=freshWindow();
            check(w.fresh(180,3,8,"lab-session","lab-peer",true,flag!=0,flag!=1,flag!=2)
                  ==SafeRecoveryWindow.Result.REFUSED,"must retain consent, local pause and remote idle");
        }
        w=freshWindow();
        check(fresh(w,EXPIRY,3,8)==SafeRecoveryWindow.Result.EXPIRED,"deadline is half-open");
        check(fresh(w,175,3,8)==SafeRecoveryWindow.Result.REFUSED,"expired lease does not resurrect");
        w=freshWindow();
        check(fresh(w,NOW-1,3,8)==SafeRecoveryWindow.Result.EXPIRED,"clock discontinuity fails closed");
        w=freshWindow();w.cancel();
        check(fresh(w,175,3,8)==SafeRecoveryWindow.Result.REFUSED,"explicit leave is terminal");
        System.out.println("PASS clean Cable Link recovery admissions: new empty epoch only; no uncertain native apply or packet replay");
    }
}
