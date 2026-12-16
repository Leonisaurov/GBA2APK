package com.gitsnup.mgbaandroid;
import java.util.ArrayDeque;

final class DirectLinkFrameExitTest {
    private static final int MODE=DirectLinkOwner.MODE, OFFER=DirectLinkOwner.OFFER;
    private static final int ANSWER=DirectLinkOwner.ANSWER;
    static void check(boolean p,String why){if(!p)throw new AssertionError(why);}
    static final class Channel implements DirectLinkOwner.Channel {
        final ArrayDeque<DirectLinkOwner.Packet> in=new ArrayDeque<>(),out=new ArrayDeque<>();
        boolean closed, refuseOffer, refuseModeExit;
        int closes;
        public boolean send(DirectLinkOwner.Packet p){
            return !closed && !(refuseOffer&&p.kind==OFFER)
                && !(refuseModeExit&&p.kind==MODE&&p.word==0) && out.add(p);
        }
        public DirectLinkOwner.Packet poll(){return in.poll();}
        public boolean isClosed(){return closed;}
        public void close(){closed=true;++closes;}
        void mode(long epoch,boolean ready){in.add(new DirectLinkOwner.Packet(MODE,epoch,0,ready?1:0,0));}
        void answer(long epoch,int word){in.add(new DirectLinkOwner.Packet(ANSWER,epoch,1,word,0));}
    }
    static final class Core implements DirectLinkOwner.Core {
        long generation;
        int pending,frames,accepts,cancels,peers,word;
        boolean emit, postFrameOffer, end, leftMode, frameEnd;
        Runnable duringEnd=()->{};
        boolean inMulti=true;
        public int begin(long c,long g,int role){
            check(g>generation,"native generation must grow");generation=g;return 1;
        }
        public boolean multi(long c){return inMulti;}
        public boolean peer(long c,long g,boolean mode){
            check(generation==g && mode,"bad native peer readiness");++peers;return true;
        }
        public int transfer(long c){return pending;}
        public boolean take(long c,long[] e){
            if(!emit)return false;
            emit=false;e[0]=generation;e[1]=1;e[2]=0x1122;e[3]=OFFER;e[4]=0;return true;
        }
        public boolean accept(long c,long g,DirectLinkOwner.Packet p){
            check(generation==g && p.kind==ANSWER && pending==1,"unsolicited answer reached native");
            pending=2;word=p.word;++accepts;return true;
        }
        public long work(long c,int k,int n,int[] p){
            if(end){
                end=false;
                if(leftMode)inMulti=false;
                duringEnd.run();
                if(frameEnd){ p[0]=0x7a5c; return DirectLinkOwner.NATIVE_FRAME_END_TAG | ++frames; }
                return DirectLinkOwner.NATIVE_END;
            }
            if(pending==1)return DirectLinkOwner.NATIVE_WAIT;
            if(pending==2){
                pending=0;p[0]=word;
            }
            if(postFrameOffer){p[0]=0x7a5c;start();postFrameOffer=false;}
            return ++frames;
        }
        public void cancel(long c){++cancels;pending=0;emit=false;}
        void start(){pending=1;emit=true;}
    }
    static void packet(Channel ch,int kind,long epoch,int word){
        DirectLinkOwner.Packet p=ch.out.poll();
        check(p!=null && p.kind==kind && p.epoch==epoch && p.word==word,"bad outbound packet");
    }
    static void completedFrameSurvivesSendFailure(){
        checkSendFailure(true);
        checkSendFailure(false);
    }
    static void checkSendFailure(boolean afterFrame){
        int[] pixels=new int[1];
        Channel ch=new Channel();Core core=new Core();DirectLinkOwner owner=new DirectLinkOwner(core);
        check(owner.start(1,0,ch),"start separate failure scenario");
        ch.mode(1,true);ch.refuseOffer=true;
        if(afterFrame)core.postFrameOffer=true;
        else core.start();
        int shown=owner.render(1,0,pixels,1);
        if(afterFrame)check(shown==1 && pixels[0]==0x7a5c && core.frames==1,
            "completed native frame discarded by same-slice offer enqueue failure");
        else check(shown==DirectLinkOwner.SOLO && pixels[0]==0 && core.frames==0,
            "no committed frame may be invented on pre-slice send failure");
        check(!owner.running() && ch.closed && core.cancels==1,
            "failure still retires native and transport");
        check(owner.status().equals("Se cortó el envío del enlace"),"failure status preserved");
        check(owner.render(1,0,pixels,2)==DirectLinkOwner.SOLO && core.cancels==1,
            "completed frame cannot be replayed on the next tick");
    }
    static void nativeEnd(boolean leaves,boolean refuse,String failure){
        Channel ch=new Channel();Core core=new Core();DirectLinkOwner owner=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        check(owner.start(1,0,ch),"start native END scenario");
        ch.mode(1,true);
        check(owner.render(1,0,pixels,0)==1 && core.peers==1,"wire needs a linked peer");
        packet(ch,MODE,1,1);
        ch.refuseModeExit=refuse;core.end=true;core.leftMode=leaves;
        int result=owner.render(1,0,pixels,1);
        if(failure!=null){
            check(result==DirectLinkOwner.SOLO && !owner.running(),"failed END retires Link");
            check(failure.equals(owner.status()),"precise END diagnosis overwritten: "+owner.status());
            check(core.generation==1 && core.cancels==1 && ch.closes==1,
                "terminal END closes and cancels native exactly once");
            check(owner.render(1,0,pixels,2)==DirectLinkOwner.SOLO && failure.equals(owner.status())
                && core.cancels==1 && ch.closes==1,"next render cannot reinterpret retired Link");
        }else{
            check(result==DirectLinkOwner.PENDING && owner.running()
                && core.generation==2 && core.cancels==1 && ch.closes==0,
                "normal mode exit announces replacement without retiring transport");
            packet(ch,MODE,1,0);packet(ch,MODE,2,0);
        }
    }
    static void frameAndEnd(boolean leaves, boolean refuse, boolean fin){
        Channel ch=new Channel();Core core=new Core();DirectLinkOwner owner=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        check(owner.start(1,0,ch),"start combined frame/end");
        ch.mode(1,true);
        check(owner.render(1,0,pixels,0)==1 && core.peers==1,"initial linked frame");
        packet(ch,MODE,1,1);
        core.end=true;core.leftMode=leaves;core.frameEnd=true;ch.refuseModeExit=refuse;
        if(fin)core.duringEnd=()->ch.closed=true;
        check(owner.render(1,0,pixels,1)==2 && pixels[0]==0x7a5c && core.frames==2,
            "publish the exact completed frame without stepping a second one");
        if(leaves&&!refuse&&!fin){
            packet(ch,MODE,1,0);packet(ch,MODE,2,0);
            check(ch.out.isEmpty() && owner.running() && core.generation==2 &&
                core.cancels==1 && ch.closes==0,"one old-epoch END and one reentry");
            core.inMulti=true;ch.mode(2,true);
            check(owner.render(1,0,pixels,2)==3 && core.peers==2 &&
                core.generation==2 && core.cancels==1,"same wire reenters without replay");
            packet(ch,MODE,2,1);
            check(ch.out.isEmpty(),"no stale END notification on the new generation");
            return;
        }
        String expected=fin?"Se perdió la conexión de Link. Tu partida local continúa.":
            refuse?"Se cortó el envío del enlace":"El cable se interrumpió; la partida local continúa";
        check(!owner.running() && core.generation==1 && core.cancels==1 && ch.closes==1 &&
            ch.out.isEmpty() && expected.equals(owner.status()),"combined frame preserves terminal cause");
        check(owner.render(1,0,pixels,2)==DirectLinkOwner.SOLO && core.frames==2 &&
            core.cancels==1 && ch.closes==1,"terminal frame is not published twice");
    }
    public static void main(String[] args){
        frameAndEnd(true,false,false);frameAndEnd(true,true,false);
        frameAndEnd(false,false,false);frameAndEnd(true,false,true);
        System.out.println("PASS combined FRAME_END publishes once under live reentry, send refusal, unexpected END and channel-close fence");
        nativeEnd(true,true,"Se cortó el envío del enlace");
        nativeEnd(true,false,null);
        nativeEnd(false,false,"El cable se interrumpió; la partida local continúa");
        System.out.println("PASS native Link END preserves exact send failure, normal mode exit and unexpected END");
        completedFrameSurvivesSendFailure();
        System.out.println("PASS completed Link frame survives send failure without hiding teardown");
        int[] pixels=new int[1];
        Channel ch=new Channel();Core core=new Core();DirectLinkOwner owner=new DirectLinkOwner(core);
        check(owner.start(1,0,ch),"start");
        ch.mode(1,true);core.start();
        check(owner.render(1,0,pixels,0)==DirectLinkOwner.PENDING,"first offer waits");
        packet(ch,MODE,1,1);packet(ch,OFFER,1,0x1122);
        ch.answer(1,0x3456);ch.mode(1,false);
        check(owner.render(1,0,pixels,1)==1 && pixels[0]==0x3456,"publish old completed frame once");
        check(owner.render(1,0,pixels,2)==2,"continues to serve frames while peer in menus");
        check(core.generation==2 && core.cancels==1 && core.peers==1,"must retire generation even when every slice produces FRAME");
        packet(ch,MODE,2,1);
        ch.mode(1,true);ch.answer(1,0xeeee);ch.mode(2,true);
        check(owner.render(1,0,pixels,3)==3 && core.peers==2 && core.accepts==1,"new MODE accepted, stale input fenced");
        core.start();check(owner.render(1,0,pixels,4)==DirectLinkOwner.PENDING,"next offer waits");
        packet(ch,OFFER,2,0x1122);
        ch.answer(2,0x789a);
        check(owner.render(1,0,pixels,5)==4 && pixels[0]==0x789a && core.accepts==2 &&
              ch.out.isEmpty()&&!ch.closed,"complete fresh native exchange");
        owner.stopByUser();
        check(ch.closed && !owner.running() && owner.status().equals("Saliste de Link. Tu partida local continúa."),
              "a local exit closes once and reports the local choice");
        check(owner.render(1,0,pixels,6)==DirectLinkOwner.SOLO &&
              owner.status().startsWith("Saliste de Link"),"closed wire must not reinterpret the local exit as EOF");
        Channel peerDropped=new Channel();
        check(owner.start(1,0,peerDropped),"new explicit session remains possible");
        peerDropped.close();
        check(owner.render(1,0,pixels,7)==DirectLinkOwner.SOLO &&
              owner.status().equals("Se perdió la conexión de Link. Tu partida local continúa."),
              "undifferentiated remote EOF reports loss, not voluntary exit");
        System.out.println("PASS explicit local exit and unexpected EOF report distinct terminal messages");
        System.out.println("PASS MODE=false during clock -> completed frame -> retired epoch -> new v1 exchange");
    }
}
