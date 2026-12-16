package com.gitsnup.mgbaandroid;

import java.io.*;
import java.lang.reflect.Constructor;
import java.net.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.BlockingQueue;

/** Real TCP half-close, production wire/owner, synthetic core; no TLS authentication claim. */
public final class DirectLinkLoopbackCutTest {
    static int checks;
    static void check(boolean yes,String detail){
        checks++;
        if(!yes)throw new AssertionError(detail);
    }
    static final class Pair implements AutoCloseable{
        final Socket owner,peer;
        final DataInputStream in;final DataOutputStream out;
        final DirectLanChannel channel;
        final DirectLanWire wire;
        Pair()throws Exception{
            InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
            try(ServerSocket server=new ServerSocket(0,1,loop)){
                peer=new Socket(loop,server.getLocalPort());
                owner=server.accept();
            }
            peer.setSoTimeout(2500);
            in=new DataInputStream(peer.getInputStream());out=new DataOutputStream(peer.getOutputStream());
            // Only the harness bypasses TLS to exercise exact TCP read and EOF handling without keys.
            Constructor<DirectLanTls.AuthorizedStream> builder=DirectLanTls.AuthorizedStream.class
                    .getDeclaredConstructor(InputStream.class,OutputStream.class,Closeable.class);
            builder.setAccessible(true);
            wire=new DirectLanWire(builder.newInstance(owner.getInputStream(),owner.getOutputStream(),owner));
            channel=new DirectLanChannel(wire);
        }
        public void close()throws IOException{channel.close();peer.close();owner.close();}
        void send(DirectLanWire.Event... events)throws Exception{
            for(DirectLanWire.Event event:events)DirectLanWire.writeEvent(out,event);
            out.flush();
            // Test-only barrier: wait for production RX to frame the whole batch.
            // Do not poll it here: only the owner consumes these packets.
            java.lang.reflect.Field field=DirectLanWire.class.getDeclaredField("incoming");
            field.setAccessible(true);
            BlockingQueue<?> queue=(BlockingQueue<?>)field.get(wire);
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
            while(queue.size()<events.length&&!channel.isClosed()&&System.nanoTime()<end)Thread.sleep(1);
            check(queue.size()==events.length&&!channel.isClosed(),"RX did not enqueue the exact wire batch");
        }
        void awaitClosed()throws Exception{
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(!channel.isClosed()&&System.nanoTime()<end)Thread.sleep(1);
            check(channel.isClosed(),"reader did not publish actual TCP FIN");
        }
    }
    // Saturate only the background reader, not the owner. Peer remains open:
    // an EOF/error would still retire the whole lease, not replay queued data.
    static void burstFollowsFifo(boolean voluntaryClose)throws Exception{
        try(Pair p=new Pair()){
            java.lang.reflect.Field field=DirectLanWire.class.getDeclaredField("read");
            field.setAccessible(true);
            Thread reader=(Thread)field.get(p.wire);
            final int events=35;
            for(int i=0;i<events;i++)
                DirectLanWire.writeEvent(p.out,new DirectLanWire.Event(
                        DirectLinkOwner.ANSWER,1,i+1,0x6000+i,i%4));
            p.out.flush();
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(reader.getState()!=Thread.State.WAITING&&!p.channel.isClosed()
                    &&System.nanoTime()<end)Thread.sleep(1);
            check(!p.channel.isClosed()&&reader.getState()==Thread.State.WAITING,
                    "valid serial burst closed the wire instead of applying receive backpressure");
            if(voluntaryClose){
                p.channel.close();
                reader.join(2000);
                check(!reader.isAlive()&&p.channel.poll()==null&&p.in.read()==-1,
                        "closing a backpressured reader did not release the queue and socket");
                return;
            }
            for(int i=0;i<events;i++){
                DirectLinkOwner.Packet packet=p.channel.poll();
                end=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                while(packet==null&&!p.channel.isClosed()&&System.nanoTime()<end){
                    Thread.sleep(1);packet=p.channel.poll();
                }
                check(packet!=null&&packet.kind==DirectLinkOwner.ANSWER&&packet.epoch==1
                        &&packet.round==i+1&&packet.word==0x6000+i&&packet.baud==i%4,
                        "packet lost, changed or reordered after bounded receive pause: "+i);
            }
            check(!p.channel.isClosed()&&p.channel.poll()==null,"draining the burst retired a healthy wire");
        }
    }
    static class Core implements DirectLinkOwner.Core {
        boolean held,sendOffer,offer;long generation;int begins,cancels,work,accepts;
        public int begin(long h,long g,int r){if(held)return 0;held=true;generation=g;begins++;return 1;}
        public boolean multi(long h){return true;}
        public boolean peer(long h,long g,boolean m){offer=sendOffer&&m;return held;}
        public int transfer(long h){return 1;}
        public boolean take(long h,long[] e){
            if(!offer)return false;
            offer=false;e[0]=generation;e[1]=1;e[2]=7;e[3]=DirectLinkOwner.OFFER;e[4]=0;
            return true;
        }
        public boolean accept(long h,long g,DirectLinkOwner.Packet e){accepts++;return true;}
        public long work(long h,int k,int b,int[] p){work++;return DirectLinkOwner.NATIVE_WAIT;}
        public void cancel(long h){held=false;cancels++;}
    }
    static void ready(DirectLinkOwner link,Pair p,long now)throws Exception{
        check(link.start(1,0,p.channel),"reservation failed");
        check(link.render(1,0,new int[1],now)==DirectLinkOwner.PENDING,"owner did not enter wait");
        DirectLanWire.Event evt=DirectLanWire.readEvent(p.in);
        check(evt.kind==0&&evt.epoch==1&&evt.word==1,"fresh wire did not announce its own MODE");
    }
    static void leaveOrTimeoutWithoutFin(boolean leave)throws Exception{
        Core core=new Core();core.sendOffer=true;
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair p=new Pair()){
            ready(link,p,100);
            DirectLanWire.writeEvent(p.out,new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,1,0));
            p.out.flush();
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
            while(link.status().startsWith("Ambos:")&&System.nanoTime()<end){
                if(link.render(1,0,new int[1],100)!=DirectLinkOwner.PENDING)throw new AssertionError("offer setup abandoned live link");
                if(link.status().startsWith("Ambos:"))Thread.sleep(1);
            }
            DirectLanWire.Event offer=DirectLanWire.readEvent(p.in);
            check(offer.kind==DirectLinkOwner.OFFER&&offer.round==1,"owner did not send its pending offer");
            int before=core.work;
            check(link.render(1,0,new int[1],1599)==DirectLinkOwner.PENDING
                    &&core.held&&core.work==before+1&&core.accepts==0&&!p.channel.isClosed(),
                    "owner retired a live unanswered offer before the deadline");
            if(leave)link.stopByUser();
            else check(link.render(1,0,new int[1],1600)==DirectLinkOwner.SOLO,
                    "live wire without a receipt did not time out at deadline");
            check(core.cancels==1&&!core.held&&core.accepts==0,"pending offer advanced or retained its reservation");
            check(link.status().contains(leave?"Saliste de Link":"no respondió"),"wrong status for unanswered offer retirement");
            check(p.in.read()==-1,"wire did not close from owner side");
            int work=core.work;
            check(link.render(1,0,new int[1],2000)==DirectLinkOwner.SOLO
                    &&core.cancels==1&&core.work==work,"retired pending offer rendered or canceled twice");
        }
    }
    static DirectLanWire.Event mode(long epoch,boolean ready){
        return new DirectLanWire.Event(DirectLinkOwner.MODE,epoch,0,ready?1:0,0);
    }
    static DirectLanWire.Event answer(long epoch,int word){
        return new DirectLanWire.Event(DirectLinkOwner.ANSWER,epoch,1,word,0);
    }
    static void expect(Pair p,int kind,long epoch,int word)throws Exception{
        DirectLanWire.Event event=DirectLanWire.readEvent(p.in);
        check(event.kind==kind&&event.epoch==epoch&&event.word==word,
                "unexpected socket event: kind="+event.kind+" epoch="+event.epoch+" word="+event.word);
    }
    static void completeOldClockBeforeNewEpoch()throws Exception{
        int[] pixels=new int[1];
        DirectLinkFrameExitTest.Core core=new DirectLinkFrameExitTest.Core();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair p=new Pair()){
            check(link.start(1,0,p.channel),"start for same-wire recovery");
            p.send(mode(1,true));core.start();
            check(link.render(1,0,pixels,0)==DirectLinkOwner.PENDING,"old offer waits");
            expect(p,DirectLinkOwner.MODE,1,1);
            expect(p,DirectLinkOwner.OFFER,1,0x1122);
            p.send(answer(1,0x3456),mode(1,false));
            check(link.render(1,0,pixels,1)==1&&pixels[0]==0x3456&&core.accepts==1,
                    "peer leaving its cable menu must publish the already accepted word and frame once");
            check(core.cancels==1&&core.generation==2&&link.running()&&!p.channel.isClosed(),
                    "retire old native generation, not the open transport");
            expect(p,DirectLinkOwner.MODE,2,1);
            p.send(mode(1,true),answer(1,0xeeee),mode(2,true));
            check(link.render(1,0,pixels,2)==2&&core.peers==2&&core.accepts==1,
                    "same-wire new epoch must fence the old ready and response");
            core.start();
            check(link.render(1,0,pixels,3)==DirectLinkOwner.PENDING,"replacement offer waits for its own answer");
            expect(p,DirectLinkOwner.OFFER,2,0x1122);
            p.send(answer(2,0x789a));
            check(link.render(1,0,pixels,4)==3&&pixels[0]==0x789a&&core.accepts==2,
                    "new exchange publishes its own word once over retained transport");
            check(core.cancels==1&&link.running(),"new epoch suffered a spurious native cancel");
            link.stop();
            check(core.cancels==2&&p.in.read()==-1,"final stop retires only the remaining reservation");
        }
    }
    // Native direct_link_slice yields while its accepted guest reply is in its
    // output queue. Without flushing it, the accepted clock never reaches IRQ.
    static class GuestClockCore implements DirectLinkOwner.Core {
        long generation;
        int phase,accepts,frames,cancels;
        boolean queued,held;
        public int begin(long c,long g,int role){
            if(held||role!=1)return 0;
            held=true;generation=g;return 1;
        }
        public boolean multi(long c){return true;}
        public boolean peer(long c,long g,boolean mode){return held&&generation==g&&mode;}
        public int transfer(long c){return phase;}
        public boolean take(long c,long[] e){
            if(!queued)return false;
            queued=false;e[0]=generation;e[1]=1;e[2]=0x8877;e[3]=DirectLinkOwner.ANSWER;e[4]=2;
            return true;
        }
        public boolean accept(long c,long g,DirectLinkOwner.Packet p){
            if(!held||g!=generation||phase!=0||p.kind!=DirectLinkOwner.OFFER||p.round!=1||p.word!=0x1234||p.baud!=2)
                return false;
            phase=2;queued=true;accepts++;return true;
        }
        public long work(long c,int k,int b,int[] p){
            if(queued)return DirectLinkOwner.NATIVE_YIELD;
            if(phase==2){phase=0;p[0]=0x1234;}
            return ++frames;
        }
        public void cancel(long c){cancels++;held=false;phase=0;queued=false;}
    }
    static void guestReplyLeavesBeforePeerMenuExit()throws Exception{
        GuestClockCore core=new GuestClockCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair p=new Pair()){
            check(link.start(1,1,p.channel),"start guest role");
            p.send(mode(1,true),new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1234,2),mode(1,false));
            check(link.render(1,0,pixels,20)==1&&pixels[0]==0x1234&&core.frames==1&&core.accepts==1,
                    "guest shunted its accepted reply and never finished its already-clocked frame");
            expect(p,DirectLinkOwner.MODE,1,1);
            DirectLanWire.Event reply=DirectLanWire.readEvent(p.in);
            check(reply.kind==DirectLinkOwner.ANSWER&&reply.epoch==1&&reply.round==1&&reply.word==0x8877&&reply.baud==2,
                    "guest reply did not precede the new epoch on the wire");
            expect(p,DirectLinkOwner.MODE,2,1);
            check(core.cancels==1&&core.generation==2&&link.running()&&!p.channel.isClosed(),
                    "ordinary guest menu exit must preserve the live transport");
            p.send(mode(1,true),mode(2,true));
            check(link.render(1,0,pixels,21)==2&&core.accepts==1,
                    "subsequent generation did not continue or repeated the accepted clock");
            link.stop();
            check(core.cancels==2&&p.in.read()==-1,"retired exactly both reservations, and no duplicate answer");
        }
    }
    // Native may finish a clock and start the next before the next frame or
    // slice boundary; the combined call returns WAIT for the new clock.
    static final class BackToBackCore implements DirectLinkOwner.Core {
        long generation,round=1;
        int phase=1,accepts,completions,cancels,lastWord;
        boolean emit,held;
        public int begin(long c,long g,int role){
            if(held||role!=0)return 0;
            held=true;generation=g;return 1;
        }
        public boolean multi(long c){return true;}
        public boolean peer(long c,long g,boolean mode){return emit=held&&generation==g&&mode;}
        public int transfer(long c){return phase;}
        public boolean take(long c,long[] e){
            if(!emit)return false;
            emit=false;e[0]=generation;e[1]=round;e[2]=0x1122;e[3]=DirectLinkOwner.OFFER;e[4]=0;
            return true;
        }
        public boolean accept(long c,long g,DirectLinkOwner.Packet p){
            if(!held||g!=generation||phase!=1||p.round!=round||p.kind!=DirectLinkOwner.ANSWER||p.baud!=0)return false;
            lastWord=p.word;phase=2;accepts++;return true;
        }
        public long work(long c,int k,int b,int[] p){
            if(phase==2){completions++;++round;emit=true;phase=1;}
            return DirectLinkOwner.NATIVE_WAIT;
        }
        public void cancel(long c){cancels++;held=false;phase=0;emit=false;}
    }
    static void backToBackClockGetsOwnTimeout()throws Exception{
        BackToBackCore core=new BackToBackCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair p=new Pair()){
            check(link.start(1,0,p.channel),"start back-to-back link");
            p.send(mode(1,true));
            check(link.render(1,0,pixels,100)==DirectLinkOwner.PENDING,"first offer waits");
            expect(p,DirectLinkOwner.MODE,1,1);
            DirectLanWire.Event first=DirectLanWire.readEvent(p.in);
            check(first.kind==DirectLinkOwner.OFFER&&first.epoch==1&&first.round==1,"first round wire");
            check(link.render(1,0,pixels,1599)==DirectLinkOwner.PENDING,"first round pending before deadline");
            p.send(answer(1,0x3456));
            check(link.render(1,0,pixels,1600)==DirectLinkOwner.PENDING&&link.running()
                    &&core.cancels==0&&core.completions==1&&core.accepts==1&&core.lastWord==0x3456,
                    "clock 2 inherited clock 1's deadline after a valid answer");
            DirectLanWire.Event second=DirectLanWire.readEvent(p.in);
            check(second.kind==DirectLinkOwner.OFFER&&second.epoch==1&&second.round==2,"fresh round uses same wire");
            // A duplicate answer is properly framed but refused by native;
            // it cannot extend the second clock's own deadline.
            p.send(answer(1,0x789a));
            check(link.render(1,0,pixels,3099)==DirectLinkOwner.PENDING
                    &&core.cancels==0&&core.accepts==1,"second round waits its own full budget");
            p.send(answer(1,0xaaaa));
            check(link.render(1,0,pixels,3100)==DirectLinkOwner.SOLO&&core.cancels==1
                    &&core.completions==1&&core.accepts==1&&link.status().contains("no respondió"),
                    "refused old answer rearmed the waiting round's deadline");
            check(p.in.read()==-1,"second-round timeout closes wire");
        }
    }
    static void goodRoundsRearmOnlyTheOutOfRoundBudget()throws Exception{
        BackToBackCore core=new BackToBackCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair p=new Pair()){
            check(link.start(1,0,p.channel),"start round validation link");
            p.send(mode(1,true));
            check(link.render(1,0,pixels,1)==DirectLinkOwner.PENDING,"first offer waits");
            expect(p,DirectLinkOwner.MODE,1,1);
            expect(p,DirectLinkOwner.OFFER,1,0x1122);
            for(int round=1;round<=5;round++){
                DirectLanWire.Event[] batch=new DirectLanWire.Event[round==1?1:6];
                for(int i=0;i<batch.length-1;i++)batch[i]=new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,round-1,0x9966,0);
                batch[batch.length-1]=new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,round,0x4500+round,0);
                p.send(batch);
                check(link.render(1,0,pixels,2+round)==DirectLinkOwner.PENDING&&link.running()
                        &&core.accepts==round&&core.completions==round&&core.lastWord==0x4500+round,
                        "stale answers across healthy clocks consumed one permanent failure budget");
                DirectLanWire.Event offer=DirectLanWire.readEvent(p.in);
                check(offer.kind==DirectLinkOwner.OFFER&&offer.epoch==1&&offer.round==round+1,
                        "round after genuine native progress did not remain usable");
            }
            DirectLanWire.Event[] blocked=new DirectLanWire.Event[16];
            java.util.Arrays.fill(blocked,new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,5,0x9966,0));
            blocked[10]=mode(1,true);
            p.send(blocked);
            check(link.render(1,0,pixels,9)==DirectLinkOwner.PENDING&&link.running()&&core.accepts==5,
                    "15 refused frames retired a live clock");
            p.send(new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,5,0x9966,0));
            check(link.render(1,0,pixels,10)==DirectLinkOwner.SOLO&&!link.running()&&core.accepts==5
                    &&link.status().contains("fuera de ronda")&&core.cancels==1,
                    "repeated MODE masked an uninterrupted burst of stale rounds");
            check(p.in.read()==-1,"out-of-round flood did not retire the cable");
        }
    }

    static void bufferedAnswerGetsItsTurnAtDeadline(boolean answered)throws Exception{
        int[] pixels=new int[1];
        DirectLinkFrameExitTest.Core core=new DirectLinkFrameExitTest.Core();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair p=new Pair()){
            check(link.start(1,0,p.channel),"start lagged owner");
            p.send(mode(1,true));core.start();
            check(link.render(1,0,pixels,100)==DirectLinkOwner.PENDING,"offer starts at 100 ms");
            expect(p,DirectLinkOwner.MODE,1,1);
            expect(p,DirectLinkOwner.OFFER,1,0x1122);
            DirectLanWire.Event[] queued=new DirectLanWire.Event[16];
            java.util.Arrays.fill(queued,mode(1,true));
            if(answered)queued[15]=answer(1,0x6c43);
            p.send(queued); // Full receive queue before the deadline check.
            int result=link.render(1,0,pixels,1600);
            if(answered){
                check(result==1&&pixels[0]==0x6c43&&core.accepts==1&&link.running()
                        &&core.cancels==0&&core.peers==1,"already queued answer must not expire behind readiness notices");
                check(link.render(1,0,pixels,1601)==2&&core.accepts==1,"buffered answer may not complete twice");
                link.stop();
            }else{
                check(result==DirectLinkOwner.SOLO&&core.accepts==0&&core.frames==0&&!link.running()
                        &&link.status().contains("no respondió"),"a full queue without an answer still expires on time");
            }
            check(core.cancels==1&&p.in.read()==-1,"deadline scenario retires exactly once");
        }
    }
    static final class FinDuringRender extends Core {
        Pair peer;
        boolean beforeWork;
        int cutResult;
        int pieces;
        void cut(){
            Pair stopped=peer;
            peer=null;
            try{stopped.peer.shutdownOutput();stopped.awaitClosed();}
            catch(Exception e){throw new AssertionError("test did not publish actual peer FIN",e);}
        }
        public boolean multi(long c){
            if(peer!=null&&beforeWork)cut();
            return true;
        }
        public long work(long c,int k,int b,int[] p){
            if(peer!=null){
                pieces++;
                // If the slice has a frame, the native path has already
                // copied the pixels when it returns its frame number.
                if(cutResult>=0)p[0]=0x1357;
                cut();
                return cutResult;
            }
            return super.work(c,k,b,p);
        }
    }
    static void finDuringRenderStopsAdvancement(boolean beforeWork,int cutResult)throws Exception{
        FinDuringRender core=new FinDuringRender();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair p=new Pair();Pair replacement=new Pair()){
            ready(link,p,0);
            core.peer=p;core.beforeWork=beforeWork;core.cutResult=cutResult;
            final int result=link.render(1,0,pixels,1);
            final boolean frame=!beforeWork&&cutResult>=0;
            check(result==(frame?cutResult:DirectLinkOwner.SOLO),
                    "a TCP FIN published inside render was ignored or lost a completed frame");
            check(core.work==1&&core.pieces==(beforeWork?0:1)&&pixels[0]==(frame?0x1357:0),
                    "retired link advanced across a slice boundary or invented a frame");
            check(!link.running()&&!core.held&&core.cancels==1
                    &&link.status().contains("Se perdió la conexión")&&p.in.read()==-1,
                    "same-tick FIN did not retire once as an unexpected loss");
            check(link.render(1,0,pixels,2)==DirectLinkOwner.SOLO&&core.cancels==1&&core.work==1,
                    "retired link replayed a completed frame");
            ready(link,replacement,3);
            p.channel.close();
            check(link.render(1,0,pixels,4)==DirectLinkOwner.PENDING&&link.running()&&core.cancels==1,
                    "old FIN affected a replacement session");
            link.stop();
            check(core.cancels==2&&replacement.in.read()==-1,"replacement teardown was not independent");
        }
    }
    // direct_link_slice may start waiting during its final guest-CPU step
    // and return FRAME rather than WAIT when that step also ends a frame.
    static final class OfferOnFrameCore extends Core {
        int phase,frames;
        public int transfer(long c){return phase;}
        public boolean accept(long c,long g,DirectLinkOwner.Packet p){
            if(phase!=1||p.round!=1||p.kind!=DirectLinkOwner.ANSWER||p.word!=0x6789)return false;
            phase=2;accepts++;return true;
        }
        public long work(long c,int k,int b,int[] p){
            work++;
            if(phase==1)return DirectLinkOwner.NATIVE_WAIT;
            if(phase==2){phase=0;p[0]=0x6789;return ++frames;}
            if(frames==0){phase=1;offer=true;p[0]=0x1234;return ++frames;}
            return ++frames;
        }
    }
    static void frameBoundaryOfferKeepsEnqueueDeadline(boolean answered)throws Exception{
        OfferOnFrameCore core=new OfferOnFrameCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair p=new Pair()){
            check(link.start(1,0,p.channel),"start frame-boundary offer owner");
            p.send(mode(1,true));
            check(link.render(1,0,pixels,100)==1&&pixels[0]==0x1234,
                    "frame that produced the offer did not publish its pixels");
            expect(p,DirectLinkOwner.MODE,1,1);
            expect(p,DirectLinkOwner.OFFER,1,7);
            if(answered)p.send(answer(1,0x6789));
            // The host next renders only at the deadline: the clock was
            // already waiting on the wire throughout this display delay.
            int result=link.render(1,0,pixels,1600);
            if(answered){
                check(result==2&&pixels[0]==0x6789&&core.accepts==1&&link.running(),
                        "an already-buffered valid response lost at the enqueue deadline");
                link.stop();
            }else{
                check(result==DirectLinkOwner.SOLO&&core.accepts==0&&core.frames==1
                        &&!link.running()&&link.status().contains("no respondió"),
                        "offer emitted with FRAME received a second timeout budget on first WAIT");
            }
            check(core.cancels==1&&p.in.read()==-1,"frame-boundary offer did not tear down independently");
        }
    }
    static final class FinDuringBegin extends Core {
        Pair peer;
        boolean grant;
        public int begin(long h,long g,int role){
            if(peer==null)return super.begin(h,g,role);
            Pair stopped=peer;
            peer=null;
            int result=grant?super.begin(h,g,role):0;
            try{stopped.peer.shutdownOutput();stopped.awaitClosed();}
            catch(Exception e){throw new AssertionError("test did not publish peer FIN during admission",e);}
            return result;
        }
    }
    static void finDuringBeginDoesNotPublishLink(boolean granted)throws Exception{
        FinDuringBegin core=new FinDuringBegin();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair first=new Pair();Pair replacement=new Pair()){
            core.peer=first;core.grant=granted;
            check(!link.start(1,0,first.channel)&&!link.running(),
                    "native admission published a cable after its peer was gone");
            final int canceled=granted?1:0;
            check(core.cancels==canceled&&!core.held&&core.work==0
                    &&link.status().contains(granted?"Se perdió la conexión":"juego está ocupado"),
                    "closed admission canceled a lease it never acquired, or left its own lease active");
            check(first.in.read()==-1,"closed admission emitted a readiness packet");
            check(link.render(1,0,new int[1],1)==DirectLinkOwner.SOLO&&core.cancels==canceled,
                    "rejected admission became visible on the next render");
            ready(link,replacement,2);
            first.channel.close();
            check(link.render(1,0,new int[1],3)==DirectLinkOwner.PENDING&&link.running()
                    &&core.cancels==canceled,"old admission retirement touched the replacement");
            link.stop();
            check(core.cancels==canceled+1&&replacement.in.read()==-1,
                    "replacement released its own lease exactly once");
        }
    }
    static void delayedHostInvitationCallbacksCannotTouchReplacement()throws Exception{
        Object oldPrompt=new Object(), replacementPrompt=new Object(), oldAttempt=new Object(), replacementAttempt=new Object();
        Object[] shown={oldPrompt,oldAttempt};
        boolean[] focused={true};
        int[] copies={0};
        try(Pair first=new Pair();Pair replacement=new Pair()){
            // Deferred delivery evaluates current identities at invocation;
            // the actual old actions canceled whatever was current or copied
            // their own stale invitation regardless of visible dialog.
            Runnable cancel=()->DirectLanInvitationActions.run(shown[0]==oldPrompt,shown[1]==oldAttempt,replacement.channel::close);
            Runnable copy=()->DirectLanInvitationActions.run(shown[0]==oldPrompt,shown[1]==oldAttempt&&focused[0],()->copies[0]++);
            first.channel.close();
            shown[0]=replacementPrompt;shown[1]=replacementAttempt;
            cancel.run();copy.run();
            check(!replacement.channel.isClosed()&&copies[0]==0,
                    "retired invitation callback touched a new wire or replaced the clipboard");
            shown[1]=oldAttempt; // Same pairing attempt, but its UI has advanced.
            cancel.run();copy.run();
            check(!replacement.channel.isClosed()&&copies[0]==0,"superseded window could act on its former pairing");
            shown[0]=oldPrompt;shown[1]=replacementAttempt; // Reused identity cannot authorize another pairing.
            cancel.run();copy.run();
            check(!replacement.channel.isClosed()&&copies[0]==0,"unmatched attempt passed invitation guard");
            shown[1]=oldAttempt;focused[0]=false;
            copy.run();
            check(copies[0]==0,"unfocused invitation wrote to clipboard");
            focused[0]=true;
            copy.run();check(copies[0]==1,"current invitation must still support copy");
            cancel.run();check(replacement.channel.isClosed()&&replacement.in.read()==-1,
                    "the current invitation must still support explicit cancellation");
        }
    }
    static void deferredAutoSaveCanRunAfterActualDisconnect()throws Exception{
        // This tests the production schedule and cable owner. Activity calls
        // the schedule only on a displayed frame, not a native WAIT/YIELD.
        DirectAutoSaveSchedule saves=new DirectAutoSaveSchedule();
        DirectLinkFrameExitTest.Core core=new DirectLinkFrameExitTest.Core();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        check(!saves.shouldSave(1000,false)&&!saves.shouldSave(30999,false),
                "startup may not save before the first interval");
        try(Pair p=new Pair()){
            check(link.start(1,0,p.channel),"start actual local cable wire");
            p.send(mode(1,true));
            check(link.render(1,0,pixels,31000)==1&&link.running(),
                    "cable advances a display frame while the autosave is due");
            expect(p,DirectLinkOwner.MODE,1,1);
            check(!saves.shouldSave(31000,link.running())&&!saves.shouldSave(60000,link.running()),
                    "a due autosave ran while the cable was live");
            p.peer.shutdownOutput();p.awaitClosed();
            check(link.render(1,0,pixels,60001)==DirectLinkOwner.SOLO
                    &&!link.running()&&core.cancels==1,"remote FIN did not retire Link before solo frame");
            check(saves.shouldSave(60001,link.running()),
                    "Link consumed the pending autosave instead of deferring it to the first eligible frame");
            check(!saves.shouldSave(60001,false)&&!saves.shouldSave(90000,false)
                    &&saves.shouldSave(90001,false),"deferred autosave must be unique and establish the next interval");
        }
    }
    static void failedLaunchDoesNotChangeSoloPlayback()throws Exception {
        final boolean[] cheats={true};
        Core core=new Core(){
            public int begin(long h,long g,int role){return cheats[0]?-1:super.begin(h,g,role);}
        };
        DirectLinkOwner link=new DirectLinkOwner(core);
        final int twoX=4;
        FramePacer pacer=new FramePacer();pacer.reset(100,twoX);
        int[] rate={twoX}, pcm={twoX}, effects={0};
        try(Pair rejected=new Pair();Pair accepted=new Pair()){
            Runnable enter=()->{
                check(link.running(),"playback transition ran before native admission");
                rate[0]=pcm[0]=FramePacer.NORMAL;
                pacer.reset(100,FramePacer.NORMAL);
                effects[0]++;
            };
            check(!link.start(1,0,rejected.channel,enter)&&core.cancels==0
                    &&link.status().startsWith("Desactiva los trucos")&&rejected.in.read()==-1,
                    "real channel rejection must close only the unsuccessful wire");
            check(rate[0]==twoX&&pcm[0]==twoX&&pacer.advance(100)==108&&effects[0]==0,
                    "failed Link changed solo playback state");
            cheats[0]=false;
            check(link.start(1,0,accepted.channel,enter)&&link.running()&&!accepted.channel.isClosed(),
                    "replacement channel failed to start after the condition was cleared");
            check(rate[0]==FramePacer.NORMAL&&pcm[0]==FramePacer.NORMAL
                    &&pacer.advance(100)==116&&effects[0]==1,"accepted Link must apply 1× exactly once");
            link.stop();
            check(core.cancels==1&&accepted.in.read()==-1,"only successful lease canceled");
        }
    }
    static void wifiUiReadyRequiresLiveAdmissionReceipt()throws Exception {
        for(int result=0;result<3;result++){
            final boolean rejected=result==0, finBeforeReceipt=result==2;
            Core core=new Core(){
                public int begin(long h,long g,int role){return rejected?0:super.begin(h,g,role);}
            };
            DirectLinkOwner link=new DirectLinkOwner(core);
            try(Pair p=new Pair()){
                DirectLanAdmissionReceipt pending=new DirectLanAdmissionReceipt(p.wire);
                check(!pending.ready(),"live encrypted wire was labeled ready before admission");
                boolean admitted=link.start(1,0,p.channel);
                check(admitted!=rejected&&!pending.ready(),"owner result bypassed the pending receipt");
                if(finBeforeReceipt){p.peer.shutdownOutput();p.awaitClosed();}
                check(pending.complete(admitted)&&pending.ready()==(!rejected&&!finBeforeReceipt),
                        "denied or closed wire became ready, or live accepted wire did not");
                check(!pending.complete(!admitted)&&pending.ready()==(!rejected&&!finBeforeReceipt),
                        "duplicate receipt changed the result");
                if(admitted){link.stop();check(!pending.ready()&&core.cancels==1,"retired wire stayed ready");}
                check(p.in.read()==-1,"finished receipt case did not close TCP");
            }
        }
    }
    private static final class PausedSendQueue extends java.util.concurrent.ArrayBlockingQueue<DirectLanWire.Event> {
        final java.util.concurrent.CountDownLatch entered=new java.util.concurrent.CountDownLatch(1);
        final java.util.concurrent.CountDownLatch resume=new java.util.concurrent.CountDownLatch(1);
        PausedSendQueue(){super(16);}
        @Override public boolean offer(DirectLanWire.Event event){
            entered.countDown();
            try{
                if(!resume.await(2,TimeUnit.SECONDS))throw new AssertionError("paused send was never released");
            }catch(InterruptedException ex){Thread.currentThread().interrupt();throw new AssertionError(ex);}
            return super.offer(event);
        }
    }
    static void closeRetiresLateEnqueueOnRealWire()throws Exception{
        try(Pair p=new Pair();Pair replacement=new Pair()){
            PausedSendQueue queue=new PausedSendQueue();
            java.lang.reflect.Field field=DirectLanWire.class.getDeclaredField("outgoing");
            field.setAccessible(true);field.set(p.wire,queue);
            java.util.concurrent.FutureTask<Boolean> send=new java.util.concurrent.FutureTask<>(()->
                p.channel.send(new DirectLinkOwner.Packet(DirectLinkOwner.MODE,1,0,1,0)));
            Thread worker=new Thread(send,"PausedLinkOfferTest");worker.setDaemon(true);worker.start();
            try{
                check(queue.entered.await(2,TimeUnit.SECONDS),"send did not pass its pre-enqueue open check");
                p.channel.close();
                check(p.channel.isClosed()&&p.in.read()==-1,"local teardown did not close actual old peer");
            }finally{queue.resume.countDown();}
            check(!send.get(2,TimeUnit.SECONDS)&&queue.isEmpty(),
                    "a send that reports failure retained a late packet on the retired wire");
            check(replacement.channel.send(new DirectLinkOwner.Packet(DirectLinkOwner.MODE,1,0,1,0)),
                    "late retired enqueue interfered with the new wire");
            expect(replacement,DirectLinkOwner.MODE,1,1);
        }
    }
    static void retiredWireCannotPostLossOverReplacement()throws Exception {
        DirectCableAttempt attempts=new DirectCableAttempt();
        Core core=new Core();
        DirectLinkOwner owner=new DirectLinkOwner(core);
        java.util.ArrayDeque<Runnable> ui=new java.util.ArrayDeque<>();
        java.util.List<String> shown=new java.util.ArrayList<>();
        try(Pair old=new Pair();Pair replacement=new Pair()){
            long first=attempts.reserve(DirectCableAttempt.Transport.WIFI);ready(owner,old,0);attempts.complete(first);
            long observed=attempts.ticket();
            old.peer.shutdownOutput();old.awaitClosed();
            check(owner.render(1,0,new int[1],1)==DirectLinkOwner.SOLO,"old EOF retires real wire");
            final String loss=owner.status();
            check(loss.startsWith("Se perdió la conexión"),"the loss was not captured");
            ui.add(()->attempts.reportIfCurrent(observed,loss,shown::add));
            check(attempts.revoke(DirectCableAttempt.Transport.WIFI),"voluntary departure retires first UI ticket");
            owner.stopByUser();
            long next=attempts.reserve(DirectCableAttempt.Transport.BLUETOOTH);ready(owner,replacement,2);attempts.complete(next);
            check(owner.running()&&attempts.current(next),"replacement transport owns UI ticket");
            ui.remove().run();
            check(shown.isEmpty(),"old EOF notified over an explicitly started replacement");
            // The current wire still delivers its own remote EOF exactly as
            // captured, even if its owner starts elsewhere before UI renders.
            long current=attempts.ticket();
            replacement.peer.shutdownOutput();replacement.awaitClosed();
            check(owner.render(1,0,new int[1],3)==DirectLinkOwner.SOLO,"replacement gets genuine EOF");
            final String recent=owner.status();
            ui.add(()->attempts.reportIfCurrent(current,recent,shown::add));
            owner.stopByUser(); // A mutable status read would now show the wrong result.
            ui.remove().run();
            check(shown.size()==1&&shown.get(0).equals(recent)&&recent.startsWith("Se perdió la conexión"),
                    "current logical ticket did not report its captured loss");
        }
    }
    static void oneDecisionFromCurrentWifiPrompt()throws Exception{
        DirectLanInvitationActions.Approval declined=new DirectLanInvitationActions.Approval();
        declined.respond(true,true,false);
        declined.respond(true,true,true); // Both callbacks arrive before the worker reads its decision.
        check(!declined.await(0,TimeUnit.MILLISECONDS),"queued acceptance overrode explicit rejection");
        DirectLanInvitationActions.Approval stale=new DirectLanInvitationActions.Approval();
        stale.respond(false,true,true);
        stale.respond(true,false,true);
        check(!stale.await(0,TimeUnit.MILLISECONDS),"superseded prompt or attempt authorized the peer");
        stale.respond(true,true,true);
        check(!stale.await(0,TimeUnit.MILLISECONDS),"approval arrived after the waiting worker retired");
        DirectLanInvitationActions.Approval live=new DirectLanInvitationActions.Approval();
        live.respond(false,true,false);
        live.respond(true,true,true);
        live.respond(true,true,false);
        check(live.await(0,TimeUnit.MILLISECONDS),"current first approval was lost or reversed");
    }
    private static void canceledLanWorkDoesNotOccupyTheOnlyWaitingSlot()throws Exception{
        java.util.concurrent.ThreadPoolExecutor worker=new java.util.concurrent.ThreadPoolExecutor(1,1,0,
            TimeUnit.MILLISECONDS,new java.util.concurrent.ArrayBlockingQueue<>(1));
        CountDownLatch active=new CountDownLatch(1),release=new CountDownLatch(1),freshRan=new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicBoolean abandonedRan=new java.util.concurrent.atomic.AtomicBoolean();
        DirectLanInvitationActions.WorkSlot old=new DirectLanInvitationActions.WorkSlot(worker);
        DirectLanInvitationActions.WorkSlot middle=new DirectLanInvitationActions.WorkSlot(worker);
        DirectLanInvitationActions.WorkSlot next=new DirectLanInvitationActions.WorkSlot(worker);
        try{
            old.submit(()->{active.countDown();try{release.await();}catch(InterruptedException e){Thread.currentThread().interrupt();}});
            if(!active.await(2,TimeUnit.SECONDS))throw new AssertionError("first worker never ran");
            old.cancel(); // First attempt is still unwinding a running call.
            middle.submit(()->abandonedRan.set(true));
            middle.cancel();
            try{next.submit(freshRan::countDown);}
            catch(java.util.concurrent.RejectedExecutionException e){
                throw new AssertionError("canceled LAN attempt occupied the only waiting slot",e);
            }
            middle.cancel(); // Late cleanup must not discard the replacement.
            if(worker.getQueue().size()!=1)throw new AssertionError("replacement did not retain its sole slot");
            release.countDown();
            if(!freshRan.await(2,TimeUnit.SECONDS)||abandonedRan.get())throw new AssertionError("wrong LAN work executed");
        }finally{release.countDown();worker.shutdownNow();}
    }

    static void revocationDuringNativeAdmissionDoesNotSwitchPacing()throws Exception {
        DirectCableAttempt reservation=new DirectCableAttempt();
        long first=reservation.reserve(DirectCableAttempt.Transport.WIFI);
        long[] replacement={0};
        Core core=new Core(){
            @Override public int begin(long h,long g,int r){
                int rc=super.begin(h,g,r);
                if(begins==1){
                    check(reservation.revoke(DirectCableAttempt.Transport.WIFI),"old lease must be revocable");
                    replacement[0]=reservation.reserve(DirectCableAttempt.Transport.BLUETOOTH);
                }
                return rc;
            }
        };
        try(Pair old=new Pair();Pair later=new Pair()){
            DirectLinkOwner owner=new DirectLinkOwner(core);
            java.util.concurrent.atomic.AtomicInteger pacing=new java.util.concurrent.atomic.AtomicInteger();
            check(!owner.start(1,0,old.channel,()->reservation.current(first),pacing::incrementAndGet),
                "native success published an already revoked UI lease");
            check(!owner.running()&&pacing.get()==0&&core.cancels==1&&!core.held&&core.work==0,
                "revoked lease mutated pacing, rendered, or retained its own native lock");
            check(old.in.read()==-1&&!later.channel.isClosed()&&reservation.current(replacement[0]),
                "retiring startup did not close exactly the old wire");
            check(owner.start(1,0,later.channel,()->reservation.current(replacement[0]),pacing::incrementAndGet)&&
                owner.running()&&pacing.get()==1&&core.cancels==1&&core.begins==2,
                "current replacement could not publish its own admission once");
            owner.stop();
            check(core.cancels==2&&later.in.read()==-1,"replacement preserves normal teardown");
        }
    }

    static void peerFinDuringFinalAuthorizationCannotPublishAdmission()throws Exception {
        Core core=new Core();
        DirectLinkOwner owner=new DirectLinkOwner(core);
        java.util.concurrent.atomic.AtomicInteger paced=new java.util.concurrent.atomic.AtomicInteger();
        try(Pair retired=new Pair(); Pair fresh=new Pair()){
            check(!owner.start(1,0,retired.channel,()->{
                try {
                    retired.peer.shutdownOutput();
                    retired.awaitClosed();
                    return true; // The UI consent is current, but the wire no longer is.
                }catch(Exception e){throw new AssertionError("FIN during final authorization",e);}
            },paced::incrementAndGet),"EOF during final authorization published admission");
            check(!owner.running()&&paced.get()==0&&core.cancels==1&&!core.held&&core.work==0,
                "rejected admission switched pacing or left a native lease");
            check(retired.in.read()==-1&&!fresh.channel.isClosed(),"retirement affected replacement");
            check(owner.start(1,0,fresh.channel,()->true,paced::incrementAndGet)
                &&owner.running()&&paced.get()==1&&core.begins==2&&core.cancels==1,
                "healthy replacement must publish once");
            owner.stop();
            check(core.cancels==2&&fresh.in.read()==-1,"replacement did not tear down normally");
        }
    }

    // Involuntary close after a guest accepted a real, typed OFFER
    // but before the owner drains the corresponding native ANSWER.
    static final class CloseDuringGuestAccept extends Core {
        Pair drop;
        boolean answerQueued;
        int pulledAnswers;
        @Override public boolean accept(long h,long g,DirectLinkOwner.Packet packet){
            if(g!=generation||packet.kind!=DirectLinkOwner.OFFER||packet.round!=1)return false;
            accepts++;answerQueued=true;
            if(drop!=null){
                Pair old=drop;
                drop=null;
                try{old.peer.shutdownOutput();old.awaitClosed();}
                catch(Exception e){throw new AssertionError("TCP FIN did not reach the production reader",e);}
            }
            return true;
        }
        @Override public boolean take(long h,long[] e){
            if(!answerQueued)return false;
            answerQueued=false;pulledAnswers++;
            e[0]=generation;e[1]=1;e[2]=0x2468;e[3]=DirectLinkOwner.ANSWER;e[4]=2;
            return true;
        }
        @Override public void cancel(long h){answerQueued=false;super.cancel(h);}
    }
    static void guestCutBetweenNativeAcceptAndAnswerDrain()throws Exception {
        CloseDuringGuestAccept core=new CloseDuringGuestAccept();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair cut=new Pair(); Pair replacement=new Pair()){
            check(link.start(1,1,cut.channel),"guest failed to take the first reservation");
            cut.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,1,0),
                     new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1357,2));
            core.drop=cut;
            check(link.render(1,0,new int[1],0)==DirectLinkOwner.SOLO&&!link.running()
                    &&core.accepts==1&&core.work==0&&core.cancels==1,
                    "old guest did not retire before advancing the accepted clock");
            check(core.pulledAnswers==0&&!core.answerQueued
                    &&link.status().contains("Se perdió la conexión"),
                    "owner drained an accepted guest answer after observing transport loss");
            check(link.render(1,0,new int[1],1)==DirectLinkOwner.SOLO&&core.begins==1,
                    "retired guest started a new reservation without a separate offer");
            check(link.start(1,1,replacement.channel),"fresh guest admission failed");
            cut.channel.close();
            replacement.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,1,0),
                             new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1379,2));
            check(link.render(1,0,new int[1],2)==DirectLinkOwner.PENDING&&link.running()
                    &&core.accepts==2&&core.pulledAnswers==1&&core.work==1&&core.cancels==1,
                    "old guest loss prevented the independent admission and reply");
            expect(replacement,DirectLinkOwner.MODE,1,1);
            DirectLanWire.Event reply=DirectLanWire.readEvent(replacement.in);
            check(reply.kind==DirectLinkOwner.ANSWER&&reply.epoch==1&&reply.round==1
                    &&reply.word==0x2468&&reply.baud==2,"fresh guest did not send exactly the expected answer");
            link.stop();
            check(core.cancels==2&&replacement.in.read()==-1,"replacement did not close independently");
        }
    }

    // The peer announced menu exit after the accepted clock. A separate
    // receive-side FIN arrives only while the guest samples the phase again
    // to decide whether it is still permitted to drain its pending ANSWER.
    static void guestFinDuringAcceptedClockPhaseDoesNotDrainReply()throws Exception {
        class CutCore extends GuestClockCore {
            Pair cut;
            int samples,drained;
            @Override public int transfer(long c){
                if(cut!=null && ++samples==2){
                    Pair closing=cut;
                    cut=null;
                    try{closing.peer.shutdownOutput();closing.awaitClosed();}
                    catch(Exception e){throw new AssertionError("real TCP FIN unavailable after phase sampling",e);}
                }
                return super.transfer(c);
            }
            @Override public boolean take(long c,long[] e){
                if(!super.take(c,e))return false;
                drained++;
                return true;
            }
        }
        CutCore core=new CutCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair old=new Pair(); Pair fresh=new Pair()){
            check(link.start(1,1,old.channel),"guest admission before ordered exit");
            old.send(mode(1,true),new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1234,2),mode(1,false));
            core.cut=old;
            check(link.render(1,0,pixels,20)==DirectLinkOwner.SOLO&&!link.running()
                    &&core.samples==2&&core.accepts==1&&core.frames==0&&core.cancels==1,
                    "guest failed to retire the cut accepted clock");
            check(core.drained==0&&!core.queued&&link.status().contains("Se perdió la conexión"),
                    "retired guest drained its native ANSWER after phase sampling saw real TCP FIN");

            check(link.start(1,1,fresh.channel),"separate guest admission after phase cut");
            fresh.send(mode(1,true),new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1234,2));
            check(link.render(1,0,pixels,21)==1&&pixels[0]==0x1234&&core.drained==1&&core.accepts==2,
                    "fresh guest did not independently complete its accepted clock");
            expect(fresh,DirectLinkOwner.MODE,1,1);
            DirectLanWire.Event reply=DirectLanWire.readEvent(fresh.in);
            check(reply.kind==DirectLinkOwner.ANSWER&&reply.epoch==1&&reply.round==1&&reply.word==0x8877&&reply.baud==2,
                    "fresh guest answer was missing or changed");
            link.stop();
            check(core.cancels==2&&fresh.in.read()==-1,"fresh guest did not independently close");
        }
    }

    static final class DuringEpochReset extends Core {
        Pair cut;
        int at;
        private void loseWire(int checkpoint){
            if(cut==null||at!=checkpoint)return;
            Pair old=cut;
            cut=null;
            try{old.peer.shutdownOutput();old.awaitClosed();}
            catch(Exception e){throw new AssertionError("real TCP FIN did not retire the epoch",e);}
        }
        @Override public int transfer(long c){loseWire(1);return super.transfer(c);}
        @Override public void cancel(long c){super.cancel(c);loseWire(2);}
        @Override public int begin(long c,long g,int r){
            int rc=super.begin(c,g,r);
            if(rc==1)loseWire(3);
            return rc;
        }
    }
    static void peerFinFencesSameWireEpochReset(int checkpoint)throws Exception{
        DuringEpochReset core=new DuringEpochReset();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair cut=new Pair();Pair replacement=new Pair()){
            ready(link,cut,0);
            cut.send(mode(1,true));
            check(link.render(1,0,pixels,1)==DirectLinkOwner.PENDING&&link.running(),"old wire failed to become linked");
            int work=core.work;
            core.at=checkpoint;
            core.cut=cut;
            cut.send(mode(1,false));
            check(link.render(1,0,pixels,2)==DirectLinkOwner.SOLO&&!link.running()
                    &&link.status().contains("Se perdió la conexión")&&core.work==work,
                    "old epoch reported the wrong failure or advanced after real FIN at "+checkpoint);
            int reservations=checkpoint==3?2:1;
            check(core.begins==reservations&&core.cancels==reservations&&!core.held,
                    "observed FIN acquired or leaked a native reservation at "+checkpoint);
            check(cut.in.read()==-1,"retired wire published a new MODE");
            core.sendOffer=true;
            ready(link,replacement,3);
            replacement.send(mode(1,true));
            check(link.render(1,0,pixels,4)==DirectLinkOwner.PENDING&&link.running()
                    &&core.generation==reservations+1,"separately admitted replacement was disturbed");
            expect(replacement,DirectLinkOwner.OFFER,1,7);
            link.stop();
            check(core.cancels==reservations+1&&replacement.in.read()==-1,"fresh reservation did not close separately");
        }
    }

    // A completed frame can have no pending serial output. An empty
    // native queue observation still crosses the transport lifecycle.
    static void finDuringEmptyOutputSampleRetiresCopiedFrameOnce()throws Exception {
        class CoreWithEmptyOutput extends Core {
            Pair cut;
            @Override public long work(long h,int k,int b,int[] pixels){
                pixels[0]=0x3100+work;
                return ++work;
            }
            @Override public boolean take(long h,long[] e){
                if(cut!=null && work==1){
                    Pair old=cut;cut=null;
                    try{old.peer.shutdownOutput();old.awaitClosed();}
                    catch(Exception ex){throw new AssertionError("TCP FIN unavailable during empty output sample",ex);}
                }
                return false;
            }
        }
        CoreWithEmptyOutput core=new CoreWithEmptyOutput();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair old=new Pair();Pair fresh=new Pair()){
            check(link.start(1,0,old.channel),"first empty-output cable failed admission");
            old.send(mode(1,true));
            core.cut=old;
            check(link.render(1,0,pixels,10)==1&&pixels[0]==0x3100,
                    "empty output sample lost a copied frame");
            check(!link.running()&&core.cancels==1&&link.status().contains("Se perdió la conexión"),
                    "host stayed linked after TCP FIN during its empty native output sample");
            check(link.render(1,0,pixels,11)==DirectLinkOwner.SOLO&&core.work==1,
                    "old cable republished or advanced its frame");
            check(link.start(1,0,fresh.channel),"independent replacement was not admitted");
            fresh.send(mode(1,true));
            check(link.render(1,0,pixels,12)==2&&pixels[0]==0x3101&&link.running(),
                    "clean empty output retired the live replacement");
            expect(fresh,DirectLinkOwner.MODE,1,1);
            link.stop();
            check(core.cancels==2&&fresh.in.read()==-1,"fresh reservation did not close separately");
        }
    }

    static final class HostFinDuringOfferTake extends Core {
        Pair cut;
        boolean produceFrame=true;
        int pulled,frames;
        @Override public long work(long c,int keys,int budget,int[] p){
            work++;
            if(!produceFrame)return DirectLinkOwner.NATIVE_WAIT;
            offer=true;
            p[0]=0x2300+frames;
            return ++frames;
        }
        @Override public boolean take(long c,long[] event){
            if(!super.take(c,event))return false;
            pulled++;
            if(cut!=null){
                Pair old=cut;
                cut=null;
                try{old.peer.shutdownOutput();old.awaitClosed();}
                catch(Exception e){throw new AssertionError("TCP FIN did not reach the production reader",e);}
            }
            return true;
        }
        @Override public void cancel(long c){offer=false;super.cancel(c);}
    }
    static void hostFinInsideOfferTakePreservesFrame()throws Exception{
        HostFinDuringOfferTake core=new HostFinDuringOfferTake();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        int[] writesAfterFin=new int[1];
        try(Pair old=new Pair();Pair replacement=new Pair()){
            DirectLinkOwner.Channel observed=new DirectLinkOwner.Channel(){
                public boolean send(DirectLinkOwner.Packet p){
                    if(old.channel.isClosed())writesAfterFin[0]++;
                    return old.channel.send(p);
                }
                public DirectLinkOwner.Packet poll(){return old.channel.poll();}
                public boolean isClosed(){return old.channel.isClosed();}
                public void close(){old.channel.close();}
            };
            check(link.start(1,0,observed),"first host cable was not admitted");
            old.send(mode(1,true));
            core.cut=old;
            check(link.render(1,0,pixels,10)==1&&pixels[0]==0x2300&&core.frames==1&&core.pulled==1,
                    "completed frame disappeared when TCP FIN arrived inside host take");
            check(!link.running()&&core.cancels==1&&writesAfterFin[0]==0
                    &&link.status().contains("Se perdió la conexión"),
                    "host tried to enqueue an offer after its receive-side TCP FIN was observed");
            // The previous MODE may have been queued for transmission just
            // before FIN; no OFFER can reach this closed wire.
            DirectLanWire.Event announce=null;
            try{announce=DirectLanWire.readEvent(old.in);}
            catch(java.io.EOFException allowed){}
            if(announce!=null)check(announce.kind==DirectLinkOwner.MODE&&old.in.read()==-1,
                    "old wire sent a host offer after the cut");
            check(link.render(1,0,pixels,11)==DirectLinkOwner.SOLO&&core.frames==1,
                    "retired host performed another cable slice or duplicated the frame");
            check(link.start(1,0,replacement.channel),"fresh host cable was not separately admitted");
            replacement.send(mode(1,true));
            check(link.render(1,0,pixels,12)==2&&pixels[0]==0x2301&&link.running()
                    &&core.begins==2&&core.pulled==2&&core.cancels==1,"fresh cable did not preserve its own frame/offer");
            expect(replacement,DirectLinkOwner.MODE,1,1);
            expect(replacement,DirectLinkOwner.OFFER,1,7);
            link.stop();
            check(core.cancels==2&&replacement.in.read()==-1,"fresh host did not retire independently");
        }
    }

    static void tcpFinDuringEnqueueKeepsCopiedFrameAndTransportCause()throws Exception{
        HostFinDuringOfferTake core=new HostFinDuringOfferTake();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair old=new Pair(); Pair replacement=new Pair()){
            core.produceFrame=false;
            ready(link,old,10);
            core.produceFrame=true;
            java.lang.reflect.Field field=DirectLanWire.class.getDeclaredField("outgoing");
            field.setAccessible(true);
            PausedSendQueue queue=new PausedSendQueue();
            field.set(old.wire,queue);
            old.send(mode(1,true));
            java.util.concurrent.FutureTask<Integer> render=new java.util.concurrent.FutureTask<>(
                    ()->link.render(1,0,pixels,11));
            Thread worker=new Thread(render,"LinkNativeOfferEnqueueTest");
            worker.setDaemon(true);worker.start();
            try{
                check(queue.entered.await(2,TimeUnit.SECONDS),"native offer did not enter the exact queue");
                old.peer.shutdownOutput();
                old.awaitClosed();
            }finally{queue.resume.countDown();}
            check(render.get(2,TimeUnit.SECONDS)==1&&pixels[0]==0x2300&&core.frames==1,
                    "TCP cut during offer enqueue dropped or repeated the completed frame");
            check(!link.running()&&queue.isEmpty()&&core.pulled==1&&core.cancels==1&&old.in.read()==-1,
                    "TCP cut during offer enqueue left old work live or sent an offer");
            check(link.status().contains("Se perdió la conexión"),
                    "observed TCP loss during enqueue was reported only as a send failure");
            check(link.render(1,0,pixels,12)==DirectLinkOwner.SOLO&&core.frames==1,
                    "retired render duplicated its completed frame");
            check(link.start(1,0,replacement.channel),"replacement cable could not be admitted");
            replacement.send(mode(1,true));
            check(link.render(1,0,pixels,14)==2&&pixels[0]==0x2301&&link.running()&&core.cancels==1,
                    "replacement could not render independently after the old enqueue");
            expect(replacement,DirectLinkOwner.MODE,1,1);
            expect(replacement,DirectLinkOwner.OFFER,1,7);
            link.stop();
            check(core.cancels==2&&replacement.in.read()==-1,"replacement result did not retire independently");
        }
    }

    static void hostFinAfterPollDoesNotApplyBufferedAnswer()throws Exception{
        Core core=new Core();
        core.sendOffer=true;
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair old=new Pair();Pair replacement=new Pair()){
            DirectLinkOwner.Channel afterPollCut=new DirectLinkOwner.Channel(){
                public boolean send(DirectLinkOwner.Packet p){return old.channel.send(p);}
                public DirectLinkOwner.Packet poll(){
                    DirectLinkOwner.Packet p=old.channel.poll();
                    if(p!=null&&p.kind==DirectLinkOwner.ANSWER){
                        try{old.peer.shutdownOutput();old.awaitClosed();}
                        catch(Exception e){throw new AssertionError("TCP FIN was not observed after poll",e);}
                    }
                    return p;
                }
                public boolean isClosed(){return old.channel.isClosed();}
                public void close(){old.channel.close();}
            };
            check(link.start(1,0,afterPollCut),"initial host admission failed");
            old.send(mode(1,true));
            check(link.render(1,0,pixels,10)==DirectLinkOwner.PENDING,"initial offer not pending");
            expect(old,DirectLinkOwner.MODE,1,1);
            expect(old,DirectLinkOwner.OFFER,1,7);
            int work=core.work;
            old.send(answer(1,0x1234));
            check(link.render(1,0,pixels,11)==DirectLinkOwner.SOLO&&!link.running()
                    &&link.status().contains("Se perdió la conexión"),"old wire did not retire on FIN");
            check(core.accepts==0&&core.work==work&&core.cancels==1&&old.in.read()==-1,
                    "owner passed a buffered answer from an already closed wire to native state");

            ready(link,replacement,12);
            replacement.send(mode(1,true));
            check(link.render(1,0,pixels,13)==DirectLinkOwner.PENDING,"new offer not pending");
            expect(replacement,DirectLinkOwner.OFFER,1,7);
            replacement.send(answer(1,0x5678));
            check(link.render(1,0,pixels,14)==DirectLinkOwner.PENDING&&link.running()
                    &&core.accepts==1&&core.begins==2&&core.cancels==1,"new wire failed to deliver its own answer");
            link.stop();
            check(core.cancels==2&&replacement.in.read()==-1,"new wire did not close independently");
        }
    }

    static final class FinDuringModeCheck extends Core {
        Pair cut;
        int samples, peerAdmits, cutAt;
        @Override public boolean multi(long h){
            if(++samples==cutAt && cut!=null){
                try{cut.peer.shutdownOutput();cut.awaitClosed();}
                catch(Exception e){throw new AssertionError("TCP FIN was not observed during mode check",e);}
            }
            return true;
        }
        @Override public boolean peer(long h,long g,boolean m){
            if(m)peerAdmits++;
            return super.peer(h,g,m);
        }
    }

    static void finDuringModeSamplingCannotReadyNativePeer()throws Exception{
        FinDuringModeCheck core=new FinDuringModeCheck();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair old=new Pair();Pair replacement=new Pair()){
            check(link.start(1,0,old.channel),"old mode session failed admission");
            old.send(mode(1,true));
            // The first multi() sends our MODE; the second follows receipt
            // of the peer MODE and otherwise would directly mutate native.
            core.cutAt=2;
            core.cut=old;
            check(link.render(1,0,new int[1],10)==DirectLinkOwner.SOLO&&!link.running()
                    &&link.status().contains("Se perdió la conexión"),"old MODE wire failed to retire");
            check(core.peerAdmits==0&&core.work==0&&core.cancels==1,
                    "native peer became ready after TCP FIN during local mode sampling");
            core.cut=null;
            ready(link,replacement,11);
            replacement.send(mode(1,true));
            check(link.render(1,0,new int[1],12)==DirectLinkOwner.PENDING
                    &&core.peerAdmits==1&&core.begins==2&&core.cancels==1&&link.running(),
                    "replacement wire could not independently make native peer ready");
            link.stop();
            check(replacement.in.read()==-1&&core.cancels==2,"replacement did not retire normally");
        }
    }

    // A Disconnect button can have been shown just before TCP reports EOF.
    // Unlike an ordinary voluntary leave, it must not revoke the already
    // interrupted owner ticket and hide its pending unexpected-loss reason.
    static void lateWifiDisconnectKeepsObservedLoss()throws Exception {
        Core core=new Core();
        DirectLinkOwner owner=new DirectLinkOwner(core);
        int[] localLeaves={0};
        try(Pair old=new Pair();Pair fresh=new Pair()){
            ready(owner,old,0);
            old.peer.shutdownOutput();
            old.awaitClosed();
            DirectLanInvitationActions.leaveCable(old.wire,()->{
                localLeaves[0]++;owner.stopByUser();return true;
            });
            check(localLeaves[0]==0,"late Wi-Fi Disconnect relabeled an observed remote TCP cut as a voluntary leave");
            check(owner.render(1,0,new int[1],10)==DirectLinkOwner.SOLO&&!owner.running()&&core.cancels==1
                    &&owner.status().contains("Se perdió la conexión"),"core did not retain its unexpected-loss reason");
            ready(owner,fresh,11);
            DirectLanInvitationActions.leaveCable(fresh.wire,()->{
                localLeaves[0]++;owner.stopByUser();return true;
            });
            check(localLeaves[0]==1&&core.cancels==2&&fresh.in.read()==-1
                    &&owner.status().contains("Saliste de Link"),"actual voluntary Disconnect lost its distinct reason");
        }
    }

    static void refusedOwnerPostReleasesOldAdmission()throws Exception{
        Core core=new Core();
        DirectLinkOwner owner=new DirectLinkOwner(core);
        DirectCableAttempt attempts=new DirectCableAttempt();
        int[] refused={0};
        try(Pair old=new Pair();Pair replacement=new Pair()){
            long ticket=attempts.reserve(DirectCableAttempt.Transport.WIFI);
            attempts.dispatch(ticket,task->false,()->{
                throw new AssertionError("rejecting owner ran the admission");
            },()->{refused[0]++;old.channel.close();});
            check(refused[0]==1&&!attempts.starting()&&!attempts.current(ticket)&&core.begins==0,
                "refused owner queue stranded an authorized TCP wire and pending reservation");
            check(old.in.read()==-1,"rejected owner wire did not close");

            long anotherOld=attempts.reserve(DirectCableAttempt.Transport.WIFI);
            long[] confirmed={0};
            attempts.dispatch(anotherOld,task->{
                check(attempts.revoke(DirectCableAttempt.Transport.WIFI),"fresh dismissal expected");
                confirmed[0]=attempts.reserve(DirectCableAttempt.Transport.BLUETOOTH);
                return false;
            },()->{throw new AssertionError("refused old admission ran");},()->refused[0]++);
            check(refused[0]==2&&attempts.current(confirmed[0])&&attempts.starting(),
                "refusal for an old post unlocked a newer pending admission");
            long next=confirmed[0];
            attempts.dispatch(next,task->{task.run();return true;},()->{
                check(owner.start(1,0,replacement.channel),"fresh owner failed exact admission");
                attempts.complete(next);
            },()->{throw new AssertionError("accepted owner reported rejection");});
            check(attempts.current(next)&&!attempts.starting()&&core.begins==1,"replacement did not admit independently");
            replacement.send(mode(1,true));
            check(owner.render(1,0,new int[1],0)==DirectLinkOwner.PENDING&&owner.running(),
                "fresh owner did not use its authorized wire");
            expect(replacement,DirectLinkOwner.MODE,1,1);
            owner.stop();
            check(replacement.in.read()==-1&&core.cancels==1,"fresh owner did not close independently");
        }
    }

    static void tcpLossDuringEndModeCheckKeepsTransportCause()throws Exception{
        class EndCore extends Core {
            boolean endNext, sampledEnd;
            Pair cut;
            @Override public long work(long h,int k,int b,int[] pixels){
                if(!endNext)return super.work(h,k,b,pixels);
                endNext=false;sampledEnd=true;work++;
                return DirectLinkOwner.NATIVE_END;
            }
            @Override public boolean multi(long h){
                if(sampledEnd&&cut!=null){
                    Pair old=cut;cut=null;
                    try{old.peer.shutdownOutput();old.awaitClosed();}
                    catch(Exception ex){throw new AssertionError("EOF unavailable during END mode sample",ex);}
                }
                return true;
            }
            @Override public void cancel(long h){sampledEnd=false;super.cancel(h);}
        }
        EndCore core=new EndCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair old=new Pair();Pair fresh=new Pair()){
            ready(link,old,0);
            old.send(mode(1,true));
            check(link.render(1,0,pixels,1)==DirectLinkOwner.PENDING&&link.running(),"first cable linked");
            core.endNext=true;core.cut=old;
            check(link.render(1,0,pixels,2)==DirectLinkOwner.SOLO&&!link.running()&&core.cancels==1,
                "ended Link did not retire exactly once");
            check(link.status().contains("Se perdió la conexión"),
                "Link END mode check hid the real TCP loss behind a game interruption");
            check(old.in.read()==-1,"ended Link did not close its transport");

            ready(link,fresh,3);
            fresh.send(mode(1,true));
            check(link.render(1,0,pixels,4)==DirectLinkOwner.PENDING&&link.running(),"fresh cable linked");
            core.endNext=true;
            check(link.render(1,0,pixels,5)==DirectLinkOwner.SOLO&&!link.running()&&core.cancels==2
                    &&link.status().contains("El cable se interrumpió"),
                "an END with no transport loss should keep its own reason");
            check(fresh.in.read()==-1,"fresh cable did not close independently");
        }
    }

    // Close the real wire during the final native rejection. The same
    // rejection on a live wire must still exhaust the round budget.
    static void finDuringRejectedNativeAnswer(boolean cut)throws Exception {
        try(Pair p=new Pair()){
            Core core=new Core(){
                @Override public boolean accept(long h,long g,DirectLinkOwner.Packet packet){
                    if(++accepts==16 && cut){
                        try{p.peer.shutdownOutput();p.awaitClosed();}
                        catch(Exception e){throw new AssertionError("FIN during native rejection",e);}
                    }
                    return false;
                }
            };
            DirectLinkOwner link=new DirectLinkOwner(core);
            ready(link,p,0);
            p.send(mode(1,true));
            check(link.render(1,0,new int[1],1)==DirectLinkOwner.PENDING&&link.running(),"link mode did not settle");
            DirectLanWire.Event stale=new DirectLanWire.Event(DirectLinkOwner.ANSWER,1,1,0x2345,0);
            DirectLanWire.Event[] rejects=new DirectLanWire.Event[16];
            java.util.Arrays.fill(rejects,stale);
            p.send(rejects);
            int slices=core.work;
            check(link.render(1,0,new int[1],2)==DirectLinkOwner.SOLO&&!link.running()
                    &&core.accepts==16&&core.work==slices&&core.cancels==1,
                    "last rejected answer did not retire exactly once before more native work");
            check(link.status().contains(cut?"Se perdió la conexión":"fuera de ronda"),
                    "native round limit masked an observed transport cut (or live limit changed): "+link.status());
            check(p.in.read()==-1,"retired wire did not close");
        }
    }

    // A completed video frame need not finish the current serial clock.
    // Lose only the wire while inspecting that clock after the native slice.
    static void finDuringPostFrameClockSampleSkipsNativeMode()throws Exception{
        class CutCore extends GuestClockCore {
            Pair old;
            int sampled, multiAfterFin;
            @Override public boolean multi(long c){
                if(old!=null&&old.channel.isClosed())multiAfterFin++;
                return super.multi(c);
            }
            @Override public int transfer(long c){
                if(old!=null&&++sampled==3){
                    try{old.peer.shutdownOutput();old.awaitClosed();}
                    catch(Exception e){throw new AssertionError("real TCP FIN unavailable after completed frame",e);}
                }
                return super.transfer(c);
            }
            @Override public long work(long c,int k,int b,int[] p){
                if(old==null)return super.work(c,k,b,p);
                if(phase!=2||queued)throw new AssertionError("native clock/answer setup");
                p[0]=0x1357;
                return ++frames;
            }
        }
        CutCore core=new CutCore();
        DirectLinkOwner link=new DirectLinkOwner(core);
        int[] pixels=new int[1];
        try(Pair old=new Pair();Pair fresh=new Pair()){
            check(link.start(1,1,old.channel),"guest admission before ordered exit");
            old.send(mode(1,true),new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1234,2),mode(1,false));
            core.old=old;
            check(link.render(1,0,pixels,20)==1&&pixels[0]==0x1357&&core.frames==1
                    &&core.sampled==3&&core.multiAfterFin==0&&!link.running()&&core.cancels==1
                    &&link.status().contains("Se perdió la conexión"),
                    "post-frame clock sample advanced the retired wire or lost its already-copied frame");
            check(link.render(1,0,pixels,21)==DirectLinkOwner.SOLO&&core.frames==1,
                    "the retired wire copied its frame twice");
            core.old=null;
            check(link.start(1,1,fresh.channel),"replacement guest admission failed");
            fresh.send(mode(1,true),new DirectLanWire.Event(DirectLinkOwner.OFFER,1,1,0x1234,2));
            check(link.render(1,0,pixels,22)==2&&pixels[0]==0x1234&&core.accepts==2,
                    "fresh guest did not independently complete its accepted clock");
            expect(fresh,DirectLinkOwner.MODE,1,1);
            DirectLanWire.Event reply=DirectLanWire.readEvent(fresh.in);
            check(reply.kind==DirectLinkOwner.ANSWER&&reply.epoch==1&&reply.round==1&&reply.word==0x8877,
                    "fresh guest answer was missing or wrong");
            link.stop();
            check(core.cancels==2&&fresh.in.read()==-1,"replacement did not close independently");
        }
    }

    public static void main(String[] args)throws Exception{
        finDuringPostFrameClockSampleSkipsNativeMode();
        System.out.println("PASS TCP FIN during the post-frame clock sample preserves the frame without sampling native mode again");
        finDuringRejectedNativeAnswer(true);
        finDuringRejectedNativeAnswer(false);
        System.out.println("PASS FIN during final native answer rejection preserves transport cause; live budget still applies");
        tcpLossDuringEndModeCheckKeepsTransportCause();
        System.out.println("PASS TCP loss during the END mode sample preserves its reason without disturbing new admission");
        goodRoundsRearmOnlyTheOutOfRoundBudget();
        System.out.println("PASS native round progress clears old refusals; repeated MODE does not hide an invalid burst");
        refusedOwnerPostReleasesOldAdmission();
        System.out.println("PASS rejected owner post retires its pending TCP admission and allows a fresh owner");
        lateWifiDisconnectKeepsObservedLoss();
        System.out.println("PASS late Wi-Fi Disconnect preserves observed loss; live Disconnect remains voluntary");
        finDuringModeSamplingCannotReadyNativePeer();
        System.out.println("PASS FIN during mode sampling cannot make a retired wire ready in native");
        tcpFinDuringEnqueueKeepsCopiedFrameAndTransportCause();
        System.out.println("PASS TCP FIN inside native offer enqueue reports a transport cut and preserves the frame once");
        hostFinAfterPollDoesNotApplyBufferedAnswer();
        System.out.println("PASS FIN observed after polling a real TCP answer prevents native apply on the retired wire");
        finDuringEmptyOutputSampleRetiresCopiedFrameOnce();
        System.out.println("PASS TCP FIN during empty native output sampling retires Link without losing a copied frame");
        hostFinInsideOfferTakePreservesFrame();
        System.out.println("PASS FIN inside native host offer take discards output and publishes the copied frame once");
        for(int at=1;at<=3;at++)peerFinFencesSameWireEpochReset(at);
        System.out.println("PASS TCP FIN fences same-wire native epoch renewal before, during and after release");
        guestFinDuringAcceptedClockPhaseDoesNotDrainReply();
        System.out.println("PASS guest phase sampling FIN does not drain a reply after ordered peer exit");
        guestCutBetweenNativeAcceptAndAnswerDrain();
        System.out.println("PASS guest never drains a native answer after the receive-side TCP cut; a fresh admission replies");
        peerFinDuringFinalAuthorizationCannotPublishAdmission();
        System.out.println("PASS Link rejects actual TCP FIN during final authorization before publishing pacing");
        canceledLanWorkDoesNotOccupyTheOnlyWaitingSlot();
        revocationDuringNativeAdmissionDoesNotSwitchPacing();
        System.out.println("PASS revocation during native Link reservation never starts pacing and closes only its old TCP wire");
        Core core=new Core();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair first=new Pair();Pair second=new Pair()){
            ready(link,first,0);
            // Valid ANSWER prefix, deliberately stop midway through its round field.
            first.out.writeByte(2);first.out.writeByte(0);first.out.writeShort(123);
            first.out.writeLong(1);first.out.writeShort(0);first.out.flush();
            first.peer.shutdownOutput();
            first.awaitClosed();
            check(link.render(1,0,new int[1],1)==DirectLinkOwner.SOLO,"cut should end this reservation, not reenter wait");
            check(!core.held&&core.cancels==1&&core.accepts==0&&core.work==1,"partial response progressed the core or leaked reservation");
            check(link.status().contains("Se perdió la conexión"),"transport cut was shown as voluntary");
            ready(link,second,2);
            first.channel.close(); // Idempotent late teardown from retired channel.
            check(link.render(1,0,new int[1],3)==DirectLinkOwner.PENDING&&core.held&&core.cancels==1,
                    "late old-wire close changed the replacement reservation");
            link.stopByUser();
            check(!core.held&&core.cancels==2&&core.begins==2&&link.status().contains("Saliste de Link"),
                    "voluntary close was not independent of the prior transport cut");
            check(second.in.read()==-1,"voluntary close did not deliver EOF to the second loopback peer");
        }
        burstFollowsFifo(false);burstFollowsFifo(true);
        leaveOrTimeoutWithoutFin(true);leaveOrTimeoutWithoutFin(false);
        completeOldClockBeforeNewEpoch();
        guestReplyLeavesBeforePeerMenuExit();
        backToBackClockGetsOwnTimeout();
        bufferedAnswerGetsItsTurnAtDeadline(true);
        bufferedAnswerGetsItsTurnAtDeadline(false);
        finDuringRenderStopsAdvancement(true,DirectLinkOwner.NATIVE_YIELD);
        finDuringRenderStopsAdvancement(false,DirectLinkOwner.NATIVE_YIELD);
        finDuringRenderStopsAdvancement(false,DirectLinkOwner.NATIVE_WAIT);
        finDuringRenderStopsAdvancement(false,9);
        System.out.println("PASS real TCP FIN fences unfinished slices, preserves a copied frame once, and leaves replacement independent");
        frameBoundaryOfferKeepsEnqueueDeadline(true);
        frameBoundaryOfferKeepsEnqueueDeadline(false);
        System.out.println("PASS Link offer emitted with FRAME uses enqueue deadline without discarding a buffered reply");
        finDuringBeginDoesNotPublishLink(true);
        finDuringBeginDoesNotPublishLink(false);
        System.out.println("PASS Link rejects admission if the wire closes during native begin; only owned reservations retire");
        delayedHostInvitationCallbacksCannotTouchReplacement();
        System.out.println("PASS stale host invitation Cancel/Copy actions cannot retire a replacement TCP wire or write the clipboard");
        deferredAutoSaveCanRunAfterActualDisconnect();
        System.out.println("PASS first eligible solo frame after TCP FIN recovers one deferred autosave");
        failedLaunchDoesNotChangeSoloPlayback();
        System.out.println("PASS rejected Link preserves solo rate; admitted replacement changes rate exactly once");
        wifiUiReadyRequiresLiveAdmissionReceipt();
        System.out.println("PASS LAN readiness waits for live core admission; rejection and EOF are not ready");
        closeRetiresLateEnqueueOnRealWire();
        System.out.println("PASS closed LAN wire discards late enqueue and leaves replacement independent");
        retiredWireCannotPostLossOverReplacement();
        System.out.println("PASS old cable EOF cannot present a late toast for the replacement, current loss retains exact cause");
        oneDecisionFromCurrentWifiPrompt();
        System.out.println("PASS Wi-Fi host approval uses exactly one decision from the current prompt");
        System.out.println("PASS Link RX backpressure preserves 35 TCP events in order and closes while saturated");
        System.out.println("PASS Link checks the full buffered receive batch before expiring, but notices do not extend the deadline");
        System.out.println("PASS Link back-to-back host clocks have independent timeouts; refused answers cannot extend wait");
        System.out.println("PASS Link guest answer leaves before peer menu reentry without a stalled IRQ/frame");
        System.out.println("PASS Link TCP cable-menu exit preserves accepted frame and fences old words across same-wire reentry");
        System.out.println("PASS Link voluntary leave vs live unanswered offer timeout; pending reservation released once");
        System.out.println("PASS Link loopback resilience checks="+checks);
    }
}
