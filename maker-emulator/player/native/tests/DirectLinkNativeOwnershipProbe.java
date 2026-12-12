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
    }
}
