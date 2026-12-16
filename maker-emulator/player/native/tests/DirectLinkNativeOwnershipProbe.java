package com.gitsnup.mgbaandroid;

/** Actual DirectLinkNative/JNI ownership; endpoints use in-memory packet counters. */
public final class DirectLinkNativeOwnershipProbe {
    private static final class Channel implements DirectLinkOwner.Channel{
        int closes,sends;
        public boolean send(DirectLinkOwner.Packet p){sends++;return closes==0&&p.valid();}
        public DirectLinkOwner.Packet poll(){return null;}
        public boolean isClosed(){return closes>0;}
        public void close(){closes++;}
    }
    private static void require(boolean ok,String reason){if(!ok)throw new AssertionError(reason);}
    public static void main(String[] args){
        System.load(args[0]);
        long core=DirectLinkHostTest.open(args[1]);
        require(core!=0,"authored cartridge did not open in pinned native core");
        int[] pixels=new int[240*160];
        DirectLinkOwner owner=new DirectLinkOwner(),contender=new DirectLinkOwner();
        Channel live=new Channel(),rejected=new Channel();
        try{
            require(DirectLinkHostTest.frameSolo(core,0,pixels)>=0,"initial solo frame");
            require(owner.start(core,0,live),"first owner did not acquire real native link_lock");
            require(DirectLinkHostTest.stateSave(core)==5&&DirectLinkHostTest.stateLoad(core)==5
                &&DirectLinkHostTest.frameSolo(core,0,pixels)==-1,"native Link lock not observed");
            require(!contender.start(core,1,rejected),"second Java owner unexpectedly acquired the native lock");
            require(rejected.closes==1&&live.closes==0,"rejected owner must close only its own endpoint");
            require(DirectLinkHostTest.stateSave(core)==5&&DirectLinkHostTest.stateLoad(core)==5
                &&DirectLinkHostTest.frameSolo(core,0,pixels)==-1,"second owner released real native Link lock");
            long before=DirectLinkHostTest.cycles(core);
            int first=-1,second=-1;
            for(int i=0;i<1600&&second<0;i++){
                int frame=owner.render(core,0,pixels,i);
                require(frame!=DirectLinkOwner.SOLO,"first owner lost native execution: "+owner.status());
                if(frame>=0){if(first<0)first=frame;else if(frame>first)second=frame;}
            }
            require(first>=0&&second>first&&live.sends>0&&DirectLinkHostTest.cycles(core)!=before,
                "existing owner must advance real native frames and publish its MODE");
            contender.stop();
            require(DirectLinkHostTest.stateSave(core)==5&&live.closes==0,"denied contender stop changed active owner");
            owner.stopByUser();
            require(live.closes==1&&rejected.closes==1&&DirectLinkHostTest.frameSolo(core,0,pixels)>second
                &&DirectLinkHostTest.stateSave(core)==0&&DirectLinkHostTest.stateLoad(core)==0,
                "actual owner stop did not restore solo, save and load");
            System.out.println("DIRECT_LINK_REAL_JNI_ADMISSION_OWNERSHIP_OK frames="+first+","+second
                +" real-lock-and-local-save-restored");
        }finally{
            owner.stop();contender.stop();DirectLinkHostTest.close(core);
        }
        checkGuestRetirement(args[2]);
    }
    private static void checkGuestRetirement(String cart){
        long core=DirectLinkHostTest.open(cart);
        require(core!=0,"could not open idle multiplayer guest");
        DirectLinkOwner owner=new DirectLinkOwner();
        int[] pixels=new int[240*160];
        try{
            require(DirectLinkHostTest.frameSolo(core,0,pixels)>=0,"initial idle multiplayer frame");
            // The cartridge is still in MULTI after disconnect. A guest
            // must not leave its terminal-as-slave SI pin in the solo core.
            final int rcnt=0x04000134, serialInput=0x0004;
            require((DirectLinkHostTest.read(core,0x04000128,2)&0x3000)==0x2000,
                "authored guest must stay in multiplayer mode");
            int soloRcnt=DirectLinkHostTest.read(core,rcnt,2);
            require((soloRcnt&serialInput)==0,"driverless multiplayer RCNT starts without the guest role");
            Channel guest=new Channel();
            require(owner.start(core,1,guest),"fresh guest link did not acquire core");
            require(DirectLinkHostTest.read(core,rcnt,2)==(soloRcnt|serialInput),
                "active guest needs SI asserted and other RCNT pins preserved");
            owner.stopByUser();
            require(guest.closes==1&&DirectLinkNative.multi(core)&&DirectLinkHostTest.read(core,rcnt,2)==soloRcnt,
                "retiring guest Link left a stale RCNT role in the solo core");
            System.out.println("DIRECT_LINK_REAL_JNI_GUEST_RCNT_RESTORED_OK");
        }finally{
            owner.stop();DirectLinkHostTest.close(core);
        }
    }
}
