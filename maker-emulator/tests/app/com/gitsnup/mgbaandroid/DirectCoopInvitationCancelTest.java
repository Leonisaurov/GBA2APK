package com.gitsnup.mgbaandroid;

public final class DirectCoopInvitationCancelTest {
    private static int checks;
    private static void require(boolean ok,String message){
        checks++;
        if(!ok)throw new AssertionError(message);
    }
    static final class Flow {
        final Object invite=new Object(),first=new Object(),approval=new Object(),second=new Object();
        Object dialog=invite,attempt=first;
        boolean permitted=true,cancelled,destroyed;
        int stops;
        void stop(){stops++;dialog=attempt=null;}
        void cancel(Object prompting,Object expected){
            DirectCoopInvitationCancel.run(dialog==prompting,
                    attempt==expected&&permitted&&!cancelled&&!destroyed,this::stop);
        }
    }
    public static void main(String[] ignored){
        Flow old=new Flow();
        old.dialog=old.approval;old.stop(); // Old Cancel callback was an unconditional stop().
        require(old.stops==1&&old.dialog==null,"baseline did not stop current consent");
        Flow f=new Flow();
        f.dialog=f.approval;
        f.cancel(f.invite,f.first);
        require(f.stops==0&&f.attempt==f.first&&f.dialog==f.approval,"retired invite cancelled same attempt's consent");
        f.attempt=f.second;
        f.cancel(f.invite,f.first);
        require(f.stops==0&&f.attempt==f.second,"retired invite stopped replacement attempt");
        f.cancel(f.approval,f.first);
        require(f.stops==0,"matching prompt alone allowed cancellation");
        f.dialog=f.invite;
        f.permitted=false;f.cancel(f.invite,f.second);
        f.permitted=true;f.cancelled=true;f.cancel(f.invite,f.second);
        f.cancelled=false;f.destroyed=true;f.cancel(f.invite,f.second);
        require(f.stops==0,"disabled, cancelled or dead attempt got a second stop");
        f.destroyed=false;f.cancel(f.invite,f.second);
        require(f.stops==1&&f.dialog==null&&f.attempt==null,"current invitation lost explicit Cancel");
        f.cancel(f.invite,f.second);
        require(f.stops==1,"repeated Cancel stopped twice");
        System.out.println("PASS public co-op host invitation cancellation; checks="+checks);
    }
}
