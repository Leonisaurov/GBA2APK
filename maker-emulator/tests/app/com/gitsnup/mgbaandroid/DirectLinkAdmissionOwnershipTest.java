package com.gitsnup.mgbaandroid;

public final class DirectLinkAdmissionOwnershipTest {
    private static int checks;
    private static void check(boolean yes,String reason){checks++;if(!yes)throw new AssertionError(reason);}
    private static final class Channel implements DirectLinkOwner.Channel{
        int closes,sends;
        DirectLinkOwner.Packet incoming;
        public boolean send(DirectLinkOwner.Packet packet){sends++;return closes==0;}
        public DirectLinkOwner.Packet poll(){DirectLinkOwner.Packet next=incoming;incoming=null;return next;}
        public boolean isClosed(){return closes!=0;}
        public void close(){closes++;}
    }
    // Matches direct.c: begin denied while link_lock kept by the existing owner;
    // native cancel itself is not generation-scoped, and will release that lock.
    private static final class LockedCore implements DirectLinkOwner.Core{
        boolean locked,allow=true;
        int begun,canceled,work;
        public int begin(long core,long generation,int role){
            if(locked)return 0;
            if(!allow)return -1;
            locked=true;begun++;return 1;
        }
        public boolean multi(long core){return true;}
        public boolean peer(long core,long generation,boolean mode){return locked;}
        public int transfer(long core){return 0;}
        public boolean take(long core,long[] event){return false;}
        public boolean accept(long core,long generation,DirectLinkOwner.Packet event){return locked;}
        public long work(long core,int keys,int budget,int[] pixels){return locked?++work:-1;}
        public void cancel(long core){canceled++;locked=false;}
    }
    public static void main(String[] args){
        LockedCore core=new LockedCore();
        DirectLinkOwner current=new DirectLinkOwner(core),contender=new DirectLinkOwner(core);
        Channel live=new Channel(),rejected=new Channel();
        check(current.start(1,0,live)&&core.locked,"existing owner acquires native lease");
        check(!contender.start(1,1,rejected),"contender should fail acquiring held core");
        check(core.locked&&core.canceled==0,"unowned native generation canceled by rejected admission");
        check(rejected.closes==1&&live.closes==0,"rejection closes only its own endpoint");
        check(current.render(1,0,new int[1],0)==1&&live.sends==1,"existing owner still renders");
        contender.stop();
        check(core.locked&&core.canceled==0,"retired failed owner cannot cancel again");
        Channel invalid=new Channel();
        check(!current.start(1,9,invalid)&&invalid.closes==1&&live.closes==0,"invalid role leaks endpoint or closes live channel");
        check(!current.start(0,0,live)&&live.closes==0,"invalid duplicate must not close owned endpoint");
        current.stop();
        check(!core.locked&&core.canceled==1&&live.closes==1,"actual owner releases exactly once");
        core.allow=false;
        Channel cheats=new Channel();
        check(!contender.start(1,0,cheats)&&cheats.closes==1&&core.canceled==1,"cheat refusal neither acquires nor cancels native lease");
        core.allow=true;
        Channel newWire=new Channel();
        check(contender.start(1,1,newWire)&&core.locked,"fresh owner can acquire released core");
        contender.stopByUser();
        check(!core.locked&&core.canceled==2&&newWire.closes==1,"voluntary stop releases exact owned native lease");
        Channel rearm=new Channel();
        check(contender.start(1,0,rearm),"start before epoch advance");
        rearm.incoming=new DirectLinkOwner.Packet(DirectLinkOwner.MODE,2,0,1,0);
        check(contender.render(1,0,new int[1],3)>=0 && core.locked&&core.canceled==3&&rearm.closes==0,
            "accepted next epoch releases old lease and acquires new without closing wire");
        core.allow=false;
        rearm.incoming=new DirectLinkOwner.Packet(DirectLinkOwner.MODE,3,0,1,0);
        check(contender.render(1,0,new int[1],4)==DirectLinkOwner.SOLO&&!core.locked
            &&core.canceled==4&&rearm.closes==1,"refused next epoch closes wire without duplicate native cancel");
        System.out.println("PASS native Link begin ownership, rejected endpoint and exact owner cancellation controls="+checks);
    }
}
