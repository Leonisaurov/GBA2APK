package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.*;
import javax.net.SocketFactory;

public final class DirectLanTest {
    private static void ok(boolean condition){if(!condition)throw new AssertionError();}
    private static void fail(Callable<?> action) throws Exception {
        try{action.call();throw new AssertionError("accepted");}
        catch(IOException|GeneralSecurityException|IllegalArgumentException expected){}
    }
    private static void waitFor(Callable<Boolean> f) throws Exception {
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
        while(!f.call()){if(System.nanoTime()>until)throw new AssertionError("timeout");Thread.sleep(10);}
    }
    private static void same(DirectLanWire.Event a,DirectLanWire.Event b){
        ok(a.kind==b.kind&&a.epoch==b.epoch&&a.round==b.round&&a.word==b.word&&a.baud==b.baud);
    }
    private static void legacyFrames(SSLSocket old,DirectLanWire modern) throws Exception {
        // Frozen v1 frame, independent of the production encoder/decoder.
        byte[] packet={1,2,(byte)0xf1,0x23,0,0,0,0,0,0,0,7,0,0,0,1};
        DirectLanWire.Event sample=new DirectLanWire.Event(1,7,1,0xf123,2);
        old.setSoTimeout(2000);
        old.getOutputStream().write(packet);old.getOutputStream().flush();
        DirectLanWire.Event[] got={null};
        waitFor(()->(got[0]=modern.poll())!=null);same(sample,got[0]);
        ok(modern.send(sample));
        byte[] bytes=new byte[packet.length];new DataInputStream(old.getInputStream()).readFully(bytes);
        ok(Arrays.equals(packet,bytes));
    }
    private static void legacyCompatibility(InetAddress local,KeyManager[] keys,X509Certificate cert,ExecutorService e)
        throws Exception {
        try(DirectLanTls.Host h=new DirectLanTls.Host(local,keys,cert,true)){
            Future<SSLSocket> old=e.submit(()->h.accept(()->true));
            try(DirectLanWire guest=new DirectLanWire(DirectLanTls.joinChannel(h.invite));
                SSLSocket host=old.get(8,TimeUnit.SECONDS)){legacyFrames(host,guest);}
        }
        try(DirectLanTls.Host h=new DirectLanTls.Host(local,keys,cert,true)){
            Future<DirectLanTls.AuthorizedStream> newHost=e.submit(()->h.acceptChannel(()->true));
            try(SSLSocket guest=DirectLanTls.join(h.invite);
                DirectLanWire host=new DirectLanWire(newHost.get(8,TimeUnit.SECONDS))){legacyFrames(guest,host);}
        }
    }
    private static void replacementWireBoundsAndInvalidRecord(InetAddress local,KeyManager[] keys,
            X509Certificate cert,ExecutorService worker) throws Exception {
        AtomicInteger approvals=new AtomicInteger();
        for(int visit=0;visit<2;visit++){
            try(DirectLanTls.Host listener=new DirectLanTls.Host(local,keys,cert,true)){
                Future<DirectLanTls.AuthorizedStream> accepted=worker.submit(()->listener.acceptChannel(()->{
                    approvals.incrementAndGet();return true;
                }));
                try(SSLSocket guest=DirectLanTls.join(listener.invite);
                    DirectLanWire host=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                    OutputStream out=guest.getOutputStream();
                    DataOutputStream frames=new DataOutputStream(out);
                    java.lang.reflect.Field rx=DirectLanWire.class.getDeclaredField("incoming");
                    rx.setAccessible(true);
                    BlockingQueue<?> queue=(BlockingQueue<?>)rx.get(host);
                    if(visit==0){
                        // Bypass only the sender queue, not TLS or the receiver decoder.
                        // The actual authenticated receive capacity is sixteen records.
                        for(int i=1;i<=17;i++)
                            DirectLanWire.writeEvent(frames,new DirectLanWire.Event(1,1,i,0x1500+i,2));
                        frames.flush();
                        waitFor(()->queue.size()==16);
                        ok(queue.remainingCapacity()==0&&!host.isClosed());
                        for(int i=1;i<=17;i++){
                            DirectLanWire.Event[] got={null};
                            waitFor(()->(got[0]=host.poll())!=null);
                            same(new DirectLanWire.Event(1,1,i,0x1500+i,2),got[0]);
                        }
                        ok(host.poll()==null&&!host.isClosed()&&approvals.get()==1);
                    }else{
                        DirectLanWire.Event sentinel=new DirectLanWire.Event(1,1,1,0x2961,3);
                        DirectLanWire.writeEvent(frames,sentinel);frames.flush();
                        // See this replacement's own data before making it invalid.
                        DirectLanWire.Event[] got={null};
                        waitFor(()->(got[0]=host.poll())!=null);same(sentinel,got[0]);
                        DirectLanWire.writeEvent(frames,new DirectLanWire.Event(1,1,2,0x2962,3));
                        frames.flush();
                        waitFor(()->queue.size()==1);
                        // Frozen v1 MODE fixture with non-zero round, which is
                        // outside the MODE contract. Use only disposable TLS peers.
                        frames.write(new byte[]{0,0,0,1,0,0,0,0,0,0,0,1,0,0,0,1});
                        frames.flush();
                        waitFor(host::isClosed);
                        ok(host.poll()==null&&!host.send(sentinel)&&approvals.get()==2);
                    }
                }
            }
        }
        System.out.println("PASS TLS wire backpressure: 17 frames drain FIFO at capacity 16; invalid replacement frame retires only its wire");
    }

    private static final class AuthorizedPair implements AutoCloseable {
        final DirectLanWire here,other;
        final String invite;
        AuthorizedPair(InetAddress local,KeyManager[] keys,X509Certificate cert,ExecutorService worker)
                throws Exception{
            try(DirectLanTls.Host listener=new DirectLanTls.Host(local,keys,cert,true)){
                Future<DirectLanTls.AuthorizedStream> accepted=worker.submit(()->listener.acceptChannel(()->true));
                invite=listener.invite.encode();
                other=new DirectLanWire(DirectLanTls.joinChannel(listener.invite));
                try{here=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS));}
                catch(Exception ex){other.close();throw ex;}
            }
        }
        public void close(){other.close();here.close();}
    }
    private static void refusedOwnerDepartureClosesPeerAndAllowsNewWire(InetAddress local,KeyManager[] keys,
            X509Certificate cert,ExecutorService worker) throws Exception {
        DirectCableAttempt cable=new DirectCableAttempt();
        try(AuthorizedPair old=new AuthorizedPair(local,keys,cert,worker)){
            long oldLease=cable.reserve(DirectCableAttempt.Transport.WIFI);
            cable.complete(oldLease);
            AtomicInteger queued=new AtomicInteger();
            DirectLanInvitationActions.leaveCable(old.here,()->cable.depart(DirectCableAttempt.Transport.WIFI,
                    task->{queued.incrementAndGet();return false;},
                    ()->{throw new AssertionError("no core owner available");}));
            if(!old.here.isClosed())throw new AssertionError("refused owner departure stranded the authorized wire");
            waitFor(old.other::isClosed);
            ok(queued.get()==1&&!cable.current(oldLease));
            try(AuthorizedPair fresh=new AuthorizedPair(local,keys,cert,worker)){
                long freshLease=cable.reserve(DirectCableAttempt.Transport.WIFI);
                cable.complete(freshLease);
                old.here.close();
                AtomicInteger unrelated=new AtomicInteger();
                ok(!cable.depart(DirectCableAttempt.Transport.BLUETOOTH,
                        task->{unrelated.incrementAndGet();return true;},fresh.here::close));
                ok(unrelated.get()==0&&cable.current(freshLease)&&!old.invite.equals(fresh.invite));
                DirectLanWire.Event offer=new DirectLanWire.Event(1,1,1,0x1357,2);
                DirectLanWire.Event answer=new DirectLanWire.Event(2,1,1,0x2468,2);
                DirectLanWire.Event[] received={null};
                ok(fresh.here.send(offer));
                waitFor(()->(received[0]=fresh.other.poll())!=null);same(offer,received[0]);
                ok(fresh.other.send(answer));
                waitFor(()->(received[0]=fresh.here.poll())!=null);same(answer,received[0]);
                // The healthy owner still performs close on its own queue.
                java.util.ArrayDeque<Runnable> owner=new java.util.ArrayDeque<>();
                DirectLanInvitationActions.leaveCable(fresh.here,()->cable.depart(
                        DirectCableAttempt.Transport.WIFI,owner::offer,fresh.here::close));
                ok(owner.size()==1&&!fresh.here.isClosed()&&!fresh.other.isClosed());
                owner.remove().run();waitFor(fresh.other::isClosed);
            }
        }
        System.out.println("PASS retired owner cannot strand TLS peer; fresh invitation exchanges both cable words");
    }

    private static void wifiHandoffRejectsAuthorizedEOF(InetAddress local,KeyManager[] keys,
            X509Certificate cert,ExecutorService worker) throws Exception {
        for(boolean duringDismiss:new boolean[]{false,true}){
            try(AuthorizedPair pair=new AuthorizedPair(local,keys,cert,worker)){
                if(!duringDismiss){pair.other.close();waitFor(pair.here::isClosed);}
                AtomicInteger refresh=new AtomicInteger(),dismissed=new AtomicInteger();
                AtomicInteger retired=new AtomicInteger(),paired=new AtomicInteger();
                DirectLanAdmissionReceipt.handoff(pair.here,()->{refresh.incrementAndGet();return true;},()->{
                    dismissed.incrementAndGet();pair.other.close();
                    try{waitFor(pair.here::isClosed);}
                    catch(Exception e){throw new AssertionError("auth'd peer EOF during cleanup",e);}
                },retired::incrementAndGet,r->paired.incrementAndGet());
                ok(refresh.get()==(duringDismiss?2:1)&&dismissed.get()==(duringDismiss?1:0));
                ok(retired.get()==1&&paired.get()==0);
            }
        }
        try(AuthorizedPair old=new AuthorizedPair(local,keys,cert,worker);
            AuthorizedPair replacement=new AuthorizedPair(local,keys,cert,worker)){
            AtomicInteger oldSideEffect=new AtomicInteger(),paired=new AtomicInteger();
            DirectLanAdmissionReceipt.handoff(old.here,()->false,oldSideEffect::incrementAndGet,
                oldSideEffect::incrementAndGet,r->oldSideEffect.incrementAndGet());
            ok(oldSideEffect.get()==0&&old.here.isClosed()&&!replacement.here.isClosed());
            // An obsolete callback may also lose ownership while dismissing.
            try(AuthorizedPair stale=new AuthorizedPair(local,keys,cert,worker)){
                java.util.concurrent.atomic.AtomicBoolean current=new java.util.concurrent.atomic.AtomicBoolean(true);
                DirectLanAdmissionReceipt.handoff(stale.here,current::get,()->current.set(false),
                    oldSideEffect::incrementAndGet,r->oldSideEffect.incrementAndGet());
                ok(oldSideEffect.get()==0&&stale.here.isClosed()&&!replacement.here.isClosed());
            }
            DirectLanAdmissionReceipt.handoff(replacement.here,()->true,()->{},oldSideEffect::incrementAndGet,r->{
                ok(r.wire==replacement.here&&r.complete(true)&&r.ready());
                ok(!r.complete(true));paired.incrementAndGet();
            });
            ok(oldSideEffect.get()==0&&paired.get()==1);
            DirectLanWire.Event probe=new DirectLanWire.Event(1,31,1,0xabc1,2);
            ok(replacement.other.send(probe));
            DirectLanWire.Event[] received={null};
            waitFor(()->(received[0]=replacement.here.poll())!=null);
            same(probe,received[0]);
        }
        System.out.println("PASS authorized Wi-Fi EOF before/during UI handoff, stale tickets and live replacement");
    }
    private static void queuedWifiDialogActions(InetAddress local,KeyManager[] keys,
            X509Certificate cert,ExecutorService worker)throws Exception{
        Object menu=new Object(),chooser=new Object(),paste=new Object(),later=new Object();
        Object[] dialog={menu};
        boolean[] idle={true},endpoint={true};
        AtomicInteger policies=new AtomicInteger(),lookup=new AtomicInteger(),parse=new AtomicInteger();
        AtomicInteger retireCount=new AtomicInteger(),joined=new AtomicInteger();
        Runnable retire=()->{dialog[0]=null;retireCount.incrementAndGet();};
        java.util.function.BooleanSupplier usable=()->{policies.incrementAndGet();return idle[0];};
        java.util.function.BooleanSupplier selected=()->{
            if(dialog[0]!=null||!idle[0])return false;
            lookup.incrementAndGet();return endpoint[0];
        };
        try(AuthorizedPair replacement=new AuthorizedPair(local,keys,cert,worker)){
            Runnable disable=()->DirectLanInvitationActions.finishCurrentDialog(dialog[0],menu,usable,retire,
                ()->dialog[0]==null&&idle[0],replacement.here::close);
            Runnable pick=()->DirectLanInvitationActions.finishCurrentDialog(dialog[0],chooser,usable,retire,
                selected,()->dialog[0]=paste);
            Runnable join=()->DirectLanInvitationActions.finishCurrentDialog(dialog[0],paste,usable,retire,
                selected,()->{
                    // Read and parse the captured input only after the exact dialog is consumed.
                    parse.incrementAndGet();
                    try{ok(DirectLanTls.parse(replacement.invite.replace("127.0.0.1","192.168.43.7")).addr.isSiteLocalAddress());}
                    catch(IOException ex){throw new AssertionError("current invite failed the production parser",ex);}
                    joined.incrementAndGet();
                });
            Runnable cancel=()->DirectLanInvitationActions.runCurrentDialog(dialog[0],paste,usable,retire);
            dialog[0]=later;
            disable.run();pick.run();join.run();cancel.run();
            ok(dialog[0]==later&&!replacement.here.isClosed()
                &&policies.get()==0&&lookup.get()==0&&parse.get()==0&&retireCount.get()==0);
            // With the correct dialog but a background/new attempt, even a
            // network lookup or read of the invitation is out of scope.
            dialog[0]=paste;idle[0]=false;
            join.run();cancel.run();
            ok(dialog[0]==paste&&policies.get()==2&&lookup.get()==0&&parse.get()==0);
            idle[0]=true;
            cancel.run();join.run();cancel.run();
            ok(dialog[0]==null&&retireCount.get()==1&&lookup.get()==0&&parse.get()==0);
            // A changed Wi-Fi endpoint cannot use clipboard/text prepared for
            // the previous location. No parse or reconnect after the recheck.
            dialog[0]=paste;endpoint[0]=false;
            join.run();join.run();
            ok(dialog[0]==null&&retireCount.get()==2&&lookup.get()==1&&parse.get()==0);
            endpoint[0]=true;dialog[0]=chooser;
            DirectLanInvitationActions.finishCurrentDialog(dialog[0],chooser,usable,
                ()->dialog[0]=later,selected,()->{throw new AssertionError("reentrant replacement executed old choice");});
            ok(dialog[0]==later&&lookup.get()==1);
            dialog[0]=chooser;pick.run();
            ok(dialog[0]==paste&&lookup.get()==2&&retireCount.get()==3);
            // A current deferred tap still works when Android no longer
            // paints its alert. Visible state is deliberately not a policy.
            join.run();join.run();
            ok(joined.get()==1&&parse.get()==1&&lookup.get()==3&&retireCount.get()==4);
            DirectLanWire.Event probe=new DirectLanWire.Event(1,33,1,0x55ac,2);
            ok(replacement.other.send(probe));
            DirectLanWire.Event[] received={null};
            waitFor(()->(received[0]=replacement.here.poll())!=null);
            same(probe,received[0]);
            dialog[0]=menu;disable.run();
            ok(replacement.here.isClosed()&&dialog[0]==null&&retireCount.get()==5);
        }
        System.out.println("PASS stale/manual Wi-Fi menu, network and paste callbacks cannot act on replacement");
    }
    private static void optInAndSubnet() throws Exception {
        DirectLanOptIn setup=new DirectLanOptIn(false);
        ok(!setup.permits(true)&&!setup.permits(false));
        setup.setEnabled(true);
        ok(setup.permits(true)&&!setup.permits(false));
        setup.setEnabled(false);
        ok(!setup.permits(true));
        InetAddress us=InetAddress.getByName("192.168.43.130");
        InetAddress close=InetAddress.getByName("192.168.43.131");
        InetAddress other=InetAddress.getByName("192.168.43.5");
        ok(DirectLanOptIn.sameSubnet(us,25,close));
        ok(DirectLanOptIn.sameSubnet(us,24,other));
        ok(!DirectLanOptIn.sameSubnet(us,25,other));
        ok(!DirectLanOptIn.sameSubnet(us,24,us));
        ok(!DirectLanOptIn.sameSubnet(us,0,other));
        ok(!DirectLanOptIn.sameSubnet(us,33,other));
        ok(!DirectLanOptIn.sameSubnet(us,1,InetAddress.getByName("8.8.8.8")));
        ok(!DirectLanOptIn.sameSubnet(us,1,InetAddress.getByName("::1")));
        Object wifi=new Object(),replacement=new Object();
        ok(DirectLanOptIn.sameEndpoint(wifi,us,24,wifi,us,24));
        ok(!DirectLanOptIn.sameEndpoint(wifi,us,24,replacement,us,24));
        ok(!DirectLanOptIn.sameEndpoint(wifi,us,24,wifi,close,24));
        ok(!DirectLanOptIn.sameEndpoint(wifi,us,24,wifi,us,25));
        ok(!DirectLanOptIn.sameEndpoint(wifi,us,24,null,null,0));
        ok(!DirectLanOptIn.sameEndpoint(wifi,us,0,wifi,us,0));
    }
    private static final String NETWORK_FAILURE="No se pudo enlazar. Confirma la misma red e intenta otra vez.";
    private static IOException joinFailure(DirectLanTls.Invite invite)throws Exception{
        try(DirectLanTls.AuthorizedStream ignored=DirectLanTls.joinChannel(invite)){
            throw new AssertionError("unauthorized Wi-Fi join was admitted");
        }catch(IOException rejected){return rejected;}
    }

    private static void manualTlsReportsApprovalSeparatelyFromNetworkFailure(InetAddress loop,
            KeyManager[] keys,X509Certificate cert,ExecutorService worker)throws Exception {
        try(DirectLanTls.Host denied=new DirectLanTls.Host(loop,keys,cert,true)){
            AtomicInteger prompts=new AtomicInteger();
            Future<String> hostMessage=worker.submit(()->{
                try(DirectLanTls.AuthorizedStream ignored=denied.acceptChannel(()->{
                    prompts.incrementAndGet();return false;
                })){
                    throw new AssertionError("host published denied Wi-Fi");
                }catch(IOException rejected){return DirectLanInvitationActions.failureMessage(rejected,true);}
            });
            String guestMessage=DirectLanInvitationActions.failureMessage(joinFailure(denied.invite),false);
            String host=hostMessage.get(8,TimeUnit.SECONDS);
            if(!guestMessage.equals("El anfitrión no aprobó la invitación de Link.")||
               !host.equals("La invitación de Link no se aprobó.")||prompts.get()!=1)
                throw new AssertionError("authenticated refusal was shown as a network failure: "+guestMessage);
        }
        // Without this invitation's exact token, no approval prompt can be
        // reached, and a transport EOF must not be shown as a human decision.
        try(DirectLanTls.Host wrong=new DirectLanTls.Host(loop,keys,cert,true)){
            Future<String> hostMessage=worker.submit(()->{
                try(DirectLanTls.AuthorizedStream ignored=wrong.acceptChannel(()->{
                    throw new AssertionError("foreign token reached approval");
                })){
                    throw new AssertionError("foreign token published a wire");
                }catch(IOException rejected){return DirectLanInvitationActions.failureMessage(rejected,true);}
            });
            String code=wrong.invite.encode();
            int token=code.lastIndexOf(':')+1;
            String altered=code.substring(0,token)+(code.charAt(token)=='A'?'B':'A')+code.substring(token+1);
            IOException guest=joinFailure(DirectLanTls.parse(altered,true));
            ok(NETWORK_FAILURE.equals(DirectLanInvitationActions.failureMessage(guest,false)));
            ok(NETWORK_FAILURE.equals(hostMessage.get(8,TimeUnit.SECONDS)));
        }
        try(AuthorizedPair fresh=new AuthorizedPair(loop,keys,cert,worker)){
            DirectLanWire.Event offer=new DirectLanWire.Event(1,1,1,0x1234,2);
            DirectLanWire.Event answer=new DirectLanWire.Event(2,1,1,0x4321,2);
            DirectLanWire.Event[] incoming={null};
            ok(fresh.here.send(offer));
            waitFor(()->(incoming[0]=fresh.other.poll())!=null);same(offer,incoming[0]);
            ok(fresh.other.send(answer));
            waitFor(()->(incoming[0]=fresh.here.poll())!=null);same(answer,incoming[0]);
        }
        System.out.println("PASS authenticated Wi-Fi non-approval is distinct from bad token/EOF; fresh invitation exchanges both words");
    }

    private static void failedTlsJoinReleasesOnlyItsTransport(InetAddress localhost,KeyManager[] keys,
                                                           X509Certificate cert,ExecutorService worker)
            throws Exception {
        DirectLanTls.AttemptSocket attempt=new DirectLanTls.AttemptSocket();
        try(DirectLanTls.Host denied=new DirectLanTls.Host(localhost,keys,cert,true)){
            Future<?> rejected=worker.submit(()->{
                fail(()->denied.acceptChannel(()->false));return null;
            });
            fail(()->DirectLanTls.joinChannel(denied.invite,SocketFactory.getDefault(),attempt));
            rejected.get(8,TimeUnit.SECONDS);
        }

        // No new approval or socket survived the previous denial. An
        // otherwise-live cancellation lease can oversee a newly approved join.
        try(DirectLanTls.Host fresh=new DirectLanTls.Host(localhost,keys,cert,true)){
            AtomicInteger approvals=new AtomicInteger();
            Future<DirectLanTls.AuthorizedStream> accepted=worker.submit(()->fresh.acceptChannel(()->{
                approvals.incrementAndGet();return true;
            }));
            try(DirectLanWire guest=new DirectLanWire(
                    DirectLanTls.joinChannel(fresh.invite,SocketFactory.getDefault(),attempt));
                DirectLanWire host=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                attempt.release(); // UI handoff
                attempt.stop();    // delayed cancellation must not stop the handed-off stream
                DirectLanWire.Event event=new DirectLanWire.Event(1,1,1,0x7531,2);
                ok(guest.send(event));
                DirectLanWire.Event[] incoming={null};
                waitFor(()->(incoming[0]=host.poll())!=null);
                same(event,incoming[0]);
                ok(approvals.get()==1&&!host.isClosed()&&!guest.isClosed());
            }finally{accepted.cancel(true);}
        }finally{attempt.stop();}
        Socket late=new Socket();
        fail(()->{attempt.register(late);return null;});
        ok(late.isClosed());
        DirectLanTls.AttemptSocket pending=new DirectLanTls.AttemptSocket();
        try(DirectLanTls.Host fresh=new DirectLanTls.Host(localhost,keys,cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=worker.submit(()->fresh.acceptChannel(()->true));
            try(DirectLanWire guest=new DirectLanWire(
                    DirectLanTls.joinChannel(fresh.invite,SocketFactory.getDefault(),pending));
                DirectLanWire host=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                fail(()->DirectLanTls.joinChannel(fresh.invite,SocketFactory.getDefault(),pending));
                ok(!guest.isClosed()&&!host.isClosed());
                pending.stop(); // duplicate release must not disown the first pre-handoff stream
                waitFor(()->guest.isClosed()&&host.isClosed());
            }finally{accepted.cancel(true);}
        }finally{pending.stop();}
        System.out.println("PASS declined TLS join retires only its failed socket; fresh approval transfers data");
    }

    private static void cancelAndRetry(InetAddress localhost,KeyManager[] km,X509Certificate cert)
            throws Exception {
        ExecutorService both=Executors.newFixedThreadPool(2);
        try{
            DirectLanTls.AttemptSocket previous=new DirectLanTls.AttemptSocket();
            try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km,cert,true)){
                CountDownLatch approvalReached=new CountDownLatch(1),approvalRelease=new CountDownLatch(1);
                Future<?> host=both.submit(()->{
                    try{
                        h.accept(()->{
                            approvalReached.countDown();
                            try{approvalRelease.await(8,TimeUnit.SECONDS);}catch(InterruptedException ex){Thread.currentThread().interrupt();}
                            return false;
                        }).close();
                        throw new AssertionError("cancelled attempt was accepted");
                    }catch(IOException expected){}
                });
                Future<?> guest=both.submit(()->{
                    try{
                        DirectLanTls.join(h.invite,SocketFactory.getDefault(),previous).close();
                        throw new AssertionError("cancelled attempt was accepted");
                    }catch(IOException expected){}catch(GeneralSecurityException ex){throw new AssertionError(ex);}
                });
                try{
                    ok(approvalReached.await(8,TimeUnit.SECONDS));
                    previous.stop();
                    guest.get(3,TimeUnit.SECONDS); // interrupted while host was still awaiting approval
                }finally{approvalRelease.countDown();}
                host.get(8,TimeUnit.SECONDS);
            }
            Socket late=new Socket();
            fail(()->{previous.register(late);return null;});
            ok(late.isClosed());
            try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km,cert,true)){
                Future<SSLSocket> accepted=both.submit(()->h.accept(address->localhost.equals(address),()->true));
                DirectLanTls.AttemptSocket fresh=new DirectLanTls.AttemptSocket();
                try(SSLSocket guest=DirectLanTls.join(h.invite,SocketFactory.getDefault(),fresh);
                    SSLSocket host=accepted.get(8,TimeUnit.SECONDS)){
                    fresh.release();
                    previous.stop(); // delayed cancellation cannot close the replacement
                    fresh.stop();    // after handoff it cannot close the wire either
                    guest.getOutputStream().write(41);
                    guest.getOutputStream().flush();
                    host.setSoTimeout(2000);
                    ok(host.getInputStream().read()==41);
                }
            }
            try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km,cert,true)){
                Future<?> denied=both.submit(()->{
                    try{h.accept(address->false,()->{throw new AssertionError("approval before subnet");}).close();throw new AssertionError("foreign subnet accepted");}
                    catch(IOException expected){}
                });
                fail(()->DirectLanTls.join(h.invite));
                denied.get(8,TimeUnit.SECONDS);
            }
        }finally{both.shutdownNow();}
    }
    private static void completeInvitationHasOneDeadline(InetAddress loopback) throws Exception {
        ExecutorService reader=Executors.newSingleThreadExecutor();
        try(ServerSocket listener=new ServerSocket(0,1,loopback)){
            for(boolean delayed:new boolean[]{false,true}){
                try(Socket sender=new Socket(loopback,listener.getLocalPort());Socket receiver=listener.accept()){
                    CountDownLatch started=new CountDownLatch(1);
                    byte[] a=new byte[2],b=new byte[2];
                    OutputStream out=sender.getOutputStream();
                    out.write(new byte[]{11,22});out.flush();
                    Future<Boolean> parsed=reader.submit(()->{
                        started.countDown();
                        try{DirectLanTls.readInvitationWithin(receiver,600,a,b);}
                        catch(SocketTimeoutException expected){return false;}
                        return true;
                    });
                    ok(started.await(2,TimeUnit.SECONDS));
                    if(delayed)Thread.sleep(370);
                    out.write(33);out.flush();
                    if(delayed)Thread.sleep(370);
                    out.write(44);out.flush(); // Receiver stays open so this exercises a deadline, not EOF.
                    boolean accepted=parsed.get(2,TimeUnit.SECONDS);
                    if(delayed&&accepted)throw new AssertionError("fragmented invitation extended the full read deadline");
                    ok(accepted==!delayed&&Arrays.equals(a,new byte[]{11,22})
                        &&Arrays.equals(b,delayed?new byte[]{33,0}:new byte[]{33,44}));
                }
            }
        }finally{reader.shutdownNow();}
        System.out.println("PASS split invitation preserves timely bytes and cannot extend the record deadline");
    }
    private static void declineOneDiscoveryRequestKeepsOriginalListener(InetAddress loop)throws Exception{
        String id="0123456789abcdef0123456789abcdef";
        AtomicInteger prompts=new AtomicInteger();
        CountDownLatch answers=new CountDownLatch(2);
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,
                ignored->prompts.incrementAndGet()==2,ok->answers.countDown())){
            int oldPort=host.port();
            int first=DirectLanRequest.send(loop,oldPort,id,SocketFactory.getDefault(),loop::equals,new DirectLanTls.AttemptSocket());
            ok(first==DirectLanRequest.DECLINE);
            // The host deliberately throttles repeated approval dialogs for two seconds.
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(4);
            int next=DirectLanRequest.BUSY;
            do{
                Thread.sleep(75);
                next=DirectLanRequest.send(loop,oldPort,id,SocketFactory.getDefault(),loop::equals,new DirectLanTls.AttemptSocket());
            }while(next==DirectLanRequest.BUSY&&System.nanoTime()<end);
            ok(next==DirectLanRequest.ACCEPT&&host.port()==oldPort&&prompts.get()==2&&answers.await(2,TimeUnit.SECONDS));
        }
        System.out.println("PASS discovery decline leaves the same TCP listener available for another explicit choice");
    }
    private static void withdrawnDiscoveryRequestCannotBeAccepted(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        CountDownLatch prompting=new CountDownLatch(1),respond=new CountDownLatch(1),finished=new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicReference<Boolean> outcome=new java.util.concurrent.atomic.AtomicReference<>();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,ignored->{
                prompting.countDown();
                return respond.await(3,TimeUnit.SECONDS);
            },ok->{outcome.set(ok);finished.countDown();});
            Socket peer=new Socket(loop,host.port())){
            peer.setSoTimeout(3000);
            DataOutputStream send=new DataOutputStream(peer.getOutputStream());
            send.writeInt(DirectLanRequest.VERSION);send.write(DirectLanRequest.id(id));send.write(new byte[16]);send.flush();
            ok(prompting.await(2,TimeUnit.SECONDS));
            // Peer stops speaking while the host prompt is open. Keep the
            // read side open to detect any spurious acceptance deterministically.
            peer.shutdownOutput();
            respond.countDown();
            ok(finished.await(2,TimeUnit.SECONDS));
            if(!Boolean.FALSE.equals(outcome.get()))throw new AssertionError("withdrawn discovery request was accepted");
            ok(peer.getInputStream().read()==-1);
        }
        System.out.println("PASS withdrawn LAN request cannot publish acceptance after peer FIN");
    }
    private static void withdrawnDiscoveryRequestDismissesUnansweredPrompt(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        CountDownLatch prompting=new CountDownLatch(1),noDecision=new CountDownLatch(1),finished=new CountDownLatch(1);
        AtomicInteger prompts=new AtomicInteger(),declines=new AtomicInteger();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,peer->{
                if(prompts.incrementAndGet()!=1)return true;
                prompting.countDown();
                return DirectLanRequest.awaitConsent(noDecision,peer,18000);
            },ok->{if(!ok){declines.incrementAndGet();finished.countDown();}});
            Socket withdrawn=new Socket(loop,host.port())){
            withdrawn.setSoTimeout(2000);
            DataOutputStream out=new DataOutputStream(withdrawn.getOutputStream());
            out.writeInt(DirectLanRequest.VERSION);out.write(DirectLanRequest.id(id));out.write(new byte[16]);out.flush();
            ok(prompting.await(2,TimeUnit.SECONDS));
            withdrawn.shutdownOutput();
            if(!finished.await(1,TimeUnit.SECONDS))
                throw new AssertionError("withdrawal left the unanswered prompt occupied");
            ok(noDecision.getCount()==1&&withdrawn.getInputStream().read()==-1&&declines.get()==1);
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(4);
            int next;
            do{
                Thread.sleep(75);
                next=DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),loop::equals,new DirectLanTls.AttemptSocket());
            }while(next==DirectLanRequest.BUSY&&System.nanoTime()<end);
            ok(next==DirectLanRequest.ACCEPT&&prompts.get()==2);
        }
        System.out.println("PASS peer FIN retires unanswered LAN prompt and leaves original listener available");
    }
    private static void expirationWhileDiscoveryPromptIsOpen(InetAddress loop)throws Exception{
        String id="0123456789abcdef0123456789abcdef";
        for(boolean expire:new boolean[]{false,true}){
            AtomicInteger elapsed=new AtomicInteger(59999);
            CountDownLatch prompting=new CountDownLatch(1),respond=new CountDownLatch(1),finished=new CountDownLatch(1);
            java.util.concurrent.atomic.AtomicReference<Boolean> published=new java.util.concurrent.atomic.AtomicReference<>();
            try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,()->elapsed.get()<60000,ignored->{
                    prompting.countDown();return respond.await(3,TimeUnit.SECONDS);
                },choice->{published.set(choice);finished.countDown();});
                Socket peer=new Socket(loop,host.port())){
                peer.setSoTimeout(3000);
                DataOutputStream out=new DataOutputStream(peer.getOutputStream());
                out.writeInt(DirectLanRequest.VERSION);out.write(DirectLanRequest.id(id));out.write(new byte[16]);out.flush();
                ok(prompting.await(2,TimeUnit.SECONDS));
                if(expire)elapsed.set(60000);
                respond.countDown();
                ok(finished.await(2,TimeUnit.SECONDS));
                if(expire){
                    if(!Boolean.FALSE.equals(published.get())||peer.getInputStream().read()!=-1)
                        throw new AssertionError("host accepted past the exact original presence deadline");
                }else{
                    DataInputStream in=new DataInputStream(peer.getInputStream());byte[] nonce=new byte[16];
                    ok(in.readInt()==DirectLanRequest.VERSION);
                    in.readFully(nonce);
                    ok(in.readUnsignedByte()==DirectLanRequest.ACCEPT&&Boolean.TRUE.equals(published.get()));
                }
            }
        }
        AtomicInteger prompts=new AtomicInteger();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,()->false,ignored->{
                prompts.incrementAndGet();return true;
            },choice->{throw new AssertionError("expired window published a choice");});
            Socket peer=new Socket(loop,host.port())){
            peer.setSoTimeout(3000);
            DataOutputStream out=new DataOutputStream(peer.getOutputStream());
            out.writeInt(DirectLanRequest.VERSION);out.write(DirectLanRequest.id(id));out.write(new byte[16]);out.flush();
            ok(peer.getInputStream().read()==-1&&prompts.get()==0);
        }
        System.out.println("PASS same TCP consent admitted before, rejected at original discovery deadline");
    }
    private static void delayedDeclineCannotOvertakeNextPrompt(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        CountDownLatch finishing=new CountDownLatch(1), release=new CountDownLatch(1), published=new CountDownLatch(1);
        AtomicInteger prompts=new AtomicInteger(), completions=new AtomicInteger();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,
                peer->prompts.incrementAndGet()!=1, allow->{
                    if(completions.incrementAndGet()!=1)return;
                    finishing.countDown();
                    try{
                        if(release.await(8,TimeUnit.SECONDS))published.countDown();
                    }catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
                })){
            Callable<Integer> knock=()->DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),
                    loop::equals,new DirectLanTls.AttemptSocket());
            try{
                ok(knock.call()==DirectLanRequest.DECLINE&&finishing.await(2,TimeUnit.SECONDS));
                // Go beyond the old host's throttle while its result is still
                // unposted. Another genuine socket may not own a fresh prompt.
                Thread.sleep(2150);
                if(knock.call()!=DirectLanRequest.BUSY||prompts.get()!=1||completions.get()!=1)
                    throw new AssertionError("new prompt overtook unpublished decline");
            }finally{release.countDown();}
            ok(published.await(2,TimeUnit.SECONDS));
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            int response;
            do{
                response=knock.call();
                if(response==DirectLanRequest.BUSY)Thread.sleep(75);
            }while(response==DirectLanRequest.BUSY&&System.nanoTime()<deadline);
            ok(response==DirectLanRequest.ACCEPT&&prompts.get()==2);
            waitFor(()->completions.get()==2);
        }
        System.out.println("PASS delayed localhost decline can't displace a newer prompt; same listener remains usable");
    }
    private static void completedDiscoveryRetiresOldWindow(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        DirectLanRequest.Host[] listener={null};
        long[] now={105},epoch={0},timeout={0};
        AtomicInteger stopped=new AtomicInteger(),shown=new AtomicInteger(),actions=new AtomicInteger();
        Object old=new Object(),fresh=new Object(),stale=new Object();
        Object[] dialog={old};
        LanPresence presence=new LanPresence(new LanPresence.Port(){
            @Override public void start(LanPresence.Mode mode,long generation){epoch[0]=generation;}
            @Override public void stop(long generation){if(listener[0]!=null)listener[0].close();}
        },()->now[0]);
        ok(presence.consent(LanPresence.Mode.AVAILABLE,true,true,true));
        long original=timeout[0]=presence.deadline();long window=epoch[0];
        CountDownLatch accepted=new CountDownLatch(1);
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,
                peer->true,yes->{if(yes)accepted.countDown();})){
            listener[0]=host;
            ok(DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),loop::equals,
                    new DirectLanTls.AttemptSocket())==DirectLanRequest.ACCEPT);
            ok(accepted.await(2,TimeUnit.SECONDS));
            now[0]=original-1;
            Runnable retire=()->{presence.stop();timeout[0]=0;dialog[0]=null;stopped.incrementAndGet();};
            Runnable show=()->{
                if(!host.server.isClosed()||timeout[0]!=0)throw new AssertionError("result still owns advertisement or timer");
                dialog[0]=fresh;shown.incrementAndGet();
            };
            ok(presence.finishAccepted(window,LanPresence.Mode.AVAILABLE,retire,show));
            now[0]=original;
            presence.tick();
            ok(dialog[0]==fresh&&shown.get()==1&&stopped.get()==1);
            ok(!presence.finishAccepted(window,LanPresence.Mode.AVAILABLE,retire,show));
            DirectLanInvitationActions.finishCurrentDialog(dialog[0],stale,()->true,retire,()->true,actions::incrementAndGet);
            ok(dialog[0]==fresh&&actions.get()==0);
            DirectLanInvitationActions.finishCurrentDialog(dialog[0],fresh,()->true,retire,()->true,actions::incrementAndGet);
            DirectLanInvitationActions.finishCurrentDialog(dialog[0],fresh,()->true,retire,()->true,actions::incrementAndGet);
            ok(dialog[0]==null&&actions.get()==1&&stopped.get()==2);
            ok(presence.consent(LanPresence.Mode.SEARCH,true,true,true));long replacement=epoch[0];
            ok(!presence.finishAccepted(window,LanPresence.Mode.AVAILABLE,retire,show));
            ok(presence.searching(replacement));
        }
        System.out.println("PASS localhost presence acceptance stops advertising before its result; old expiry/duplicate actions inert");
    }
    private static void discoveryConsentWakeAfterDeadlineDeclines(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        AtomicInteger reachedLateWake=new AtomicInteger(),delivered=new AtomicInteger();
        CountDownLatch reported=new CountDownLatch(1);
        // Reproduce a scheduler overshoot: the worker finally wakes with
        // a Yes, but the monotonic prompt deadline has already passed.
        CountDownLatch late=new CountDownLatch(1){
            @Override public boolean await(long timeout,TimeUnit unit)throws InterruptedException {
                Thread.sleep(470);
                reachedLateWake.incrementAndGet();
                countDown();
                return super.await(timeout,unit);
            }
        };
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,
                peer->DirectLanRequest.awaitConsent(late,peer,400),allow->{
                    delivered.set(allow?DirectLanRequest.ACCEPT:DirectLanRequest.DECLINE);
                    reported.countDown();
                })){
            int result=DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),
                    loop::equals,new DirectLanTls.AttemptSocket());
            ok(reachedLateWake.get()==1&&reported.await(2,TimeUnit.SECONDS));
            if(result!=DirectLanRequest.DECLINE||delivered.get()!=DirectLanRequest.DECLINE)
                throw new AssertionError("Wi-Fi presence accepted a decision observed after the consent deadline");
        }
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,peer->{
                CountDownLatch timely=new CountDownLatch(1){
                    @Override public boolean await(long timeout,TimeUnit unit)throws InterruptedException{
                        countDown();return super.await(timeout,unit);
                    }
                };
                return DirectLanRequest.awaitConsent(timely,peer,400);
            },allow->{})){
            ok(DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),
                    loop::equals,new DirectLanTls.AttemptSocket())==DirectLanRequest.ACCEPT);
        }
        System.out.println("PASS localhost discovery declines a late consent wake; a timely decision still accepts");
    }

    private static void duplicateDiscoverySendCannotReleaseFirstSocket(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        DirectLanTls.AttemptSocket cancellation=new DirectLanTls.AttemptSocket();
        CountDownLatch observed=new CountDownLatch(1),decision=new CountDownLatch(1),withdrawn=new CountDownLatch(1);
        AtomicInteger prompts=new AtomicInteger();
        ExecutorService worker=Executors.newSingleThreadExecutor();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,peer->{
                prompts.incrementAndGet();observed.countDown();
                return DirectLanRequest.awaitConsent(decision,peer,18000);
            },ok->{if(!ok)withdrawn.countDown();})){
            Future<Integer> first=worker.submit(()->DirectLanRequest.send(loop,host.port(),id,
                SocketFactory.getDefault(),loop::equals,cancellation));
            ok(observed.await(2,TimeUnit.SECONDS)&&!first.isDone());
            try{
                DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),loop::equals,cancellation);
                throw new AssertionError("same attempt registered another socket while first was alive");
            }catch(IOException alreadyOwned){
                ok("Invitación cerrada".equals(alreadyOwned.getMessage()));
            }
            cancellation.stop();
            try{
                first.get(2,TimeUnit.SECONDS);
                throw new AssertionError("cancelled original request returned a discovery decision");
            }catch(ExecutionException interrupted){
                ok(interrupted.getCause() instanceof IOException);
            }catch(TimeoutException leaked){
                throw new AssertionError("cancel lost original socket after rejected second send",leaked);
            }
            ok(withdrawn.await(2,TimeUnit.SECONDS)&&prompts.get()==1&&decision.getCount()==1);
        }finally{cancellation.stop();worker.shutdownNow();}
        System.out.println("PASS rejected duplicate discovery send cannot detach original TCP socket from cancellation");
    }

    private static void manualTlsConsentTracksWaitingGuest(InetAddress loop,KeyManager[] keys,
                                                           X509Certificate cert)throws Exception {
        ExecutorService peers=Executors.newFixedThreadPool(2);
        try{
            for(boolean alreadyAccepted:new boolean[]{false,true}){
                DirectLanInvitationActions.Approval decision=new DirectLanInvitationActions.Approval();
                DirectLanTls.AttemptSocket cancellation=new DirectLanTls.AttemptSocket();
                CountDownLatch prompted=new CountDownLatch(1),continueHandoff=new CountDownLatch(1);
                try(DirectLanTls.Host host=new DirectLanTls.Host(loop,keys,cert,true)){
                    Future<Void> rejected=peers.submit(()->{
                        try(DirectLanTls.AuthorizedStream ignored=host.acceptChannelWhileConnected(loop::equals,waiting->{
                            prompted.countDown();
                            try{
                                if(alreadyAccepted){
                                    // Freeze the recorded Yes before the wire acknowledgment.
                                    if(!decision.await(3,TimeUnit.SECONDS)
                                            ||!continueHandoff.await(5,TimeUnit.SECONDS))
                                        throw new AssertionError("decision or handoff not reached");
                                    return true;
                                }
                                return decision.awaitWhileConnected(20,TimeUnit.SECONDS,waiting);
                            }catch(InterruptedException interrupted){
                                Thread.currentThread().interrupt();throw new InterruptedIOException();
                            }
                        })){throw new AssertionError("departed TLS guest was handed to the core");}
                        catch(IOException expected){return null;}
                    });
                    Future<Void> left=peers.submit(()->{
                        try(SSLSocket ignored=DirectLanTls.join(host.invite,SocketFactory.getDefault(),cancellation)){
                            throw new AssertionError("departed TLS guest was admitted");
                        }
                        catch(IOException expected){return null;}
                    });
                    try{
                        if(!prompted.await(8,TimeUnit.SECONDS))throw new AssertionError("TLS prompt not reached");
                        if(alreadyAccepted)decision.respond(true,true,true);
                        cancellation.stop();
                        left.get(3,TimeUnit.SECONDS);
                        continueHandoff.countDown();
                        try{rejected.get(2,TimeUnit.SECONDS);}
                        catch(TimeoutException dangling){throw new AssertionError("TLS consent outlived its disconnected guest",dangling);}
                        if(!alreadyAccepted){
                            decision.respond(true,true,true);
                            ok(!decision.await(0,TimeUnit.MILLISECONDS));
                        }
                    }finally{decision.cancel();continueHandoff.countDown();}
                }
            }
            // A quiet, live peer still survives repeated liveness samples and
            // can become a new authorized connection for ordinary Link data.
            DirectLanInvitationActions.Approval nextDecision=new DirectLanInvitationActions.Approval();
            CountDownLatch threeSamples=new CountDownLatch(3);
            try(DirectLanTls.Host host=new DirectLanTls.Host(loop,keys,cert,true)){
                Future<DirectLanTls.AuthorizedStream> accepted=peers.submit(()->host.acceptChannelWhileConnected(
                    loop::equals,waiting->{
                        try{return nextDecision.awaitWhileConnected(8,TimeUnit.SECONDS,()->{
                            waiting.check();threeSamples.countDown();
                        });}
                        catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new InterruptedIOException();}
                    }));
                Future<DirectLanTls.AuthorizedStream> guest=peers.submit(()->DirectLanTls.joinChannel(host.invite));
                ok(threeSamples.await(8,TimeUnit.SECONDS));nextDecision.respond(true,true,true);
                try(DirectLanWire first=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS));
                    DirectLanWire second=new DirectLanWire(guest.get(8,TimeUnit.SECONDS))){
                    DirectLanWire.Event sent=new DirectLanWire.Event(1,9,1,0x374a,1);
                    DirectLanWire.Event[] received={null};ok(first.send(sent));
                    waitFor(()->(received[0]=second.poll())!=null);same(sent,received[0]);
                }
            }finally{nextDecision.cancel();}
        }finally{peers.shutdownNow();}
        System.out.println("PASS manual localhost TLS withdrawal retires consent and cannot cross handoff; live replacement sends");
    }

    private static void manualTlsConsentStartsBeforeQueuedPrompt(InetAddress loop,KeyManager[] keys,
                                                                    X509Certificate certificate)throws Exception{
        ExecutorService peers=Executors.newCachedThreadPool();
        try{
            for(boolean late:new boolean[]{true,false}){
                java.util.concurrent.atomic.AtomicLong clock=new java.util.concurrent.atomic.AtomicLong(100);
                DirectLanInvitationActions.Approval approval=new DirectLanInvitationActions.Approval(clock::get);
                try(DirectLanTls.Host host=new DirectLanTls.Host(loop,keys,certificate,true)){
                    Future<Boolean> hostAccepted=peers.submit(()->{
                        try(DirectLanTls.AuthorizedStream ignored=host.acceptChannelWhileConnected(loop::equals,peer->{
                            ok(approval.beginWindow(20,TimeUnit.SECONDS));
                            clock.addAndGet(TimeUnit.SECONDS.toNanos(20)-(late?0:1));
                            // Model the owner's delayed dispatch before the waiter starts.
                            ok(approval.pending()!=late);
                            approval.respond(true,true,true);
                            try{return approval.awaitWhileConnected(20,TimeUnit.SECONDS,peer);}
                            catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new InterruptedIOException();}
                        })){return true;}
                        catch(DirectLanTls.NotApproved refused){return false;}
                    });
                    Future<Boolean> guestAccepted=peers.submit(()->{
                        try(DirectLanTls.AuthorizedStream ignored=DirectLanTls.joinChannel(host.invite)){return true;}
                        catch(DirectLanTls.NotApproved refused){return false;}
                    });
                    ok(hostAccepted.get(8,TimeUnit.SECONDS)!=late&&guestAccepted.get(8,TimeUnit.SECONDS)!=late);
                }
            }
        }finally{peers.shutdownNow();}
        System.out.println("PASS manual localhost TLS retains its original prompt deadline before dispatch");
    }

    private static void expiredOutgoingSearchCannotWriteKnock(InetAddress loop)throws Exception{
        String id="0123456789abcdef0123456789abcdef";
        AtomicInteger creates=new AtomicInteger();
        java.util.concurrent.atomic.AtomicBoolean fresh=new java.util.concurrent.atomic.AtomicBoolean(true);
        SocketFactory delayedConnect=new SocketFactory(){
            @Override public Socket createSocket(){
                creates.incrementAndGet();
                return new Socket(){
                    @Override public void connect(SocketAddress endpoint,int timeout)throws IOException{
                        super.connect(endpoint,timeout);
                        fresh.set(false);
                    }
                };
            }
            @Override public Socket createSocket(String host,int port)throws IOException{throw new IOException("unexpected factory path");}
            @Override public Socket createSocket(String host,int port,InetAddress from,int fromPort)throws IOException{throw new IOException("unexpected factory path");}
            @Override public Socket createSocket(InetAddress host,int port)throws IOException{throw new IOException("unexpected factory path");}
            @Override public Socket createSocket(InetAddress host,int port,InetAddress from,int fromPort)throws IOException{throw new IOException("unexpected factory path");}
        };
        ExecutorService peer=Executors.newSingleThreadExecutor();
        try(ServerSocket listener=new ServerSocket(0,1,loop)){
            listener.setSoTimeout(2500);
            Future<Integer> first=peer.submit(()->{
                try(Socket accepted=listener.accept()){
                    accepted.setSoTimeout(2500);
                    return accepted.getInputStream().read();
                }
            });
            fail(()->DirectLanRequest.send(loop,listener.getLocalPort(),id,delayedConnect,loop::equals,
                new DirectLanTls.AttemptSocket(),fresh::get));
            if(first.get(3,TimeUnit.SECONDS)!=-1)
                throw new AssertionError("expired Wi-Fi search wrote a knock after its delayed connect");
            fail(()->DirectLanRequest.send(loop,listener.getLocalPort(),id,delayedConnect,loop::equals,
                new DirectLanTls.AttemptSocket(),fresh::get));
            ok(creates.get()==1);
        }finally{peer.shutdownNow();}
        try(DirectLanRequest.Host next=new DirectLanRequest.Host(loop,id,loop::equals,pending->true,allow->{})){
            ok(DirectLanRequest.send(loop,next.port(),id,SocketFactory.getDefault(),loop::equals,
                new DirectLanTls.AttemptSocket(),()->true)==DirectLanRequest.ACCEPT);
        }
        System.out.println("PASS original discovery deadline prevents a late outgoing knock; new timely search still works");
    }

    private static void discoveryReadCannotReturnACompletedFrameAfterDeadline(InetAddress loop)throws Exception{
        byte[] record=new byte[4+16+16];
        for(int i=0;i<record.length;i++)record[i]=(byte)(i+1);
        for(boolean late:new boolean[]{false,true}){
            AtomicInteger bytesSeen=new AtomicInteger(),fragments=new AtomicInteger();
            try(ServerSocket listener=new ServerSocket(0,1,loop);
                Socket reader=new Socket(){
                    @Override public InputStream getInputStream()throws IOException{
                        return new FilterInputStream(super.getInputStream()){
                            @Override public int read(byte[] b,int off,int length)throws IOException{
                                int n=in.read(b,off,Math.min(3,length));
                                if(n>0){
                                    fragments.incrementAndGet();
                                    if(bytesSeen.addAndGet(n)==record.length&&late){
                                        // Real TCP delivered the entire last fragment,
                                        // but the Java read did not return within the frame budget.
                                        try{Thread.sleep(500);}
                                        catch(InterruptedException ex){
                                            Thread.currentThread().interrupt();throw new InterruptedIOException();
                                        }
                                    }
                                }
                                return n;
                            }
                        };
                    }
                }){
                reader.connect(new InetSocketAddress(loop,listener.getLocalPort()),2000);
                try(Socket sender=listener.accept()){
                    sender.getOutputStream().write(record);
                    sender.getOutputStream().flush();
                    if(late){
                        try{
                            DirectLanRequest.readExact(reader,record.length,400);
                            throw new AssertionError("presence reader accepted a fully returned record after the absolute deadline");
                        }catch(SocketTimeoutException expected){
                            ok(bytesSeen.get()==record.length&&fragments.get()>1);
                        }
                    }else{
                        ok(Arrays.equals(DirectLanRequest.readExact(reader,record.length,400),record)
                            &&bytesSeen.get()==record.length&&fragments.get()>1);
                    }
                }
            }
        }
        System.out.println("PASS presence localhost record must finish before its absolute read deadline");
    }

    private static void discoveryReplyCannotOutliveOriginalSearch(InetAddress loop)throws Exception{
        final String id="1234567890abcdef1234567890abcdef";
        java.util.concurrent.atomic.AtomicBoolean fresh=new java.util.concurrent.atomic.AtomicBoolean(true);
        AtomicInteger consent=new AtomicInteger();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,pending->{
            consent.incrementAndGet();
            // The peer legitimately answers, but only after the local search ended.
            fresh.set(false);
            return true;
        },allow->{})){
            try{
                if(DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),loop::equals,
                    new DirectLanTls.AttemptSocket(),fresh::get)==DirectLanRequest.ACCEPT)
                    throw new AssertionError("expired search returned a valid peer acceptance");
                throw new AssertionError("expired search returned an unexpected outcome");
            }catch(IOException expected){
                if(!"La búsqueda de Link terminó".equals(expected.getMessage()))throw expected;
            }
            ok(consent.get()==1);
        }
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,pending->true,allow->{})){
            ok(DirectLanRequest.send(loop,host.port(),id,SocketFactory.getDefault(),loop::equals,
                new DirectLanTls.AttemptSocket(),()->true)==DirectLanRequest.ACCEPT);
        }
        System.out.println("PASS discovery reply cannot complete an expired search; fresh acceptance still works");
    }

    private static void cancelledDiscoveryCannotPublishBufferedDecision(InetAddress loop)throws Exception {
        String id="0123456789abcdef0123456789abcdef";
        DirectLanTls.AttemptSocket cancellation=new DirectLanTls.AttemptSocket();
        CountDownLatch received=new CountDownLatch(1),resumeRead=new CountDownLatch(1);
        SocketFactory delayedRead=new SocketFactory(){
            @Override public Socket createSocket(){
                return new Socket(){
                    @Override public InputStream getInputStream()throws IOException{
                        return new FilterInputStream(super.getInputStream()){
                            private int bytes;
                            @Override public int read(byte[] b,int off,int length)throws IOException{
                                int read=in.read(b,off,length);
                                if(read>0 && (bytes+=read)==21){
                                    received.countDown(); // real TCP delivered version, nonce and choice
                                    try{if(!resumeRead.await(3,TimeUnit.SECONDS))throw new SocketTimeoutException();}
                                    catch(InterruptedException ex){
                                        Thread.currentThread().interrupt();throw new InterruptedIOException();
                                    }
                                }
                                return read;
                            }
                        };
                    }
                };
            }
            @Override public Socket createSocket(String h,int p){throw new AssertionError();}
            @Override public Socket createSocket(String h,int p,InetAddress f,int q){throw new AssertionError();}
            @Override public Socket createSocket(InetAddress h,int p){throw new AssertionError();}
            @Override public Socket createSocket(InetAddress h,int p,InetAddress f,int q){throw new AssertionError();}
        };
        ExecutorService worker=Executors.newSingleThreadExecutor();
        try(DirectLanRequest.Host host=new DirectLanRequest.Host(loop,id,loop::equals,pending->true,allow->{})){
            Future<Integer> old=worker.submit(()->DirectLanRequest.send(loop,host.port(),id,delayedRead,
                    loop::equals,cancellation,()->true)); // independently of search freshness
            ok(received.await(3,TimeUnit.SECONDS)&&!old.isDone());
            cancellation.stop();
            resumeRead.countDown();
            try{
                old.get(3,TimeUnit.SECONDS);
                throw new AssertionError("cancelled discovery published a buffered peer decision");
            }catch(ExecutionException actual){
                if(!(actual.getCause() instanceof IOException))throw actual;
                ok("Invitación cerrada".equals(actual.getCause().getMessage()));
            }
        }finally{resumeRead.countDown();cancellation.stop();worker.shutdownNow();}
        try(DirectLanRequest.Host fresh=new DirectLanRequest.Host(loop,id,loop::equals,pending->true,allow->{})){
            ok(DirectLanRequest.send(loop,fresh.port(),id,SocketFactory.getDefault(),loop::equals,
                    new DirectLanTls.AttemptSocket())==DirectLanRequest.ACCEPT);
        }
        System.out.println("PASS cancellation wins over a buffered localhost discovery result; new search still accepts");
    }

    public static void main(String[] args) throws Exception {
        cancelledDiscoveryCannotPublishBufferedDecision(InetAddress.getByAddress(new byte[]{127,0,0,1}));
        KeyStore store=KeyStore.getInstance("PKCS12");char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[0]))){store.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(store,pass);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        InetAddress localhost=InetAddress.getByAddress(new byte[]{127,0,0,1});
        optInAndSubnet();
        expirationWhileDiscoveryPromptIsOpen(localhost);
        withdrawnDiscoveryRequestCannotBeAccepted(localhost);
        withdrawnDiscoveryRequestDismissesUnansweredPrompt(localhost);
        delayedDeclineCannotOvertakeNextPrompt(localhost);
        declineOneDiscoveryRequestKeepsOriginalListener(localhost);
        completeInvitationHasOneDeadline(localhost);
        completedDiscoveryRetiresOldWindow(localhost);
        discoveryConsentWakeAfterDeadlineDeclines(localhost);
        expiredOutgoingSearchCannotWriteKnock(localhost);
        discoveryReadCannotReturnACompletedFrameAfterDeadline(localhost);
        discoveryReplyCannotOutliveOriginalSearch(localhost);
        duplicateDiscoverySendCannotReleaseFirstSocket(localhost);
        cancelAndRetry(localhost,km.getKeyManagers(),cert);
        manualTlsConsentTracksWaitingGuest(localhost,km.getKeyManagers(),cert);
        manualTlsConsentStartsBeforeQueuedPrompt(localhost,km.getKeyManagers(),cert);
        ExecutorService e=Executors.newSingleThreadExecutor();
        try{
            manualTlsReportsApprovalSeparatelyFromNetworkFailure(localhost,km.getKeyManagers(),cert,e);
            failedTlsJoinReleasesOnlyItsTransport(localhost,km.getKeyManagers(),cert,e);
            legacyCompatibility(localhost,km.getKeyManagers(),cert,e);
            refusedOwnerDepartureClosesPeerAndAllowsNewWire(localhost,km.getKeyManagers(),cert,e);
            wifiHandoffRejectsAuthorizedEOF(localhost,km.getKeyManagers(),cert,e);
            queuedWifiDialogActions(localhost,km.getKeyManagers(),cert,e);
            replacementWireBoundsAndInvalidRecord(localhost,km.getKeyManagers(),cert,e);
            try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km.getKeyManagers(),cert,true)){
                final String code=h.invite.encode();
                for(String bad:new String[]{code,code.replace("127.0.0.1","8.8.8.8"),
                    code.replace("127.0.0.1","local.test"),code.replace("127.0.0.1","192.168.1.256"),
                    code.replace("127.0.0.1","192.168.01.2"),code.replaceFirst(":[0-9]+:",":65536:"),
                    code+"!",code.replace("gbalink1","gbalink2")})fail(()->DirectLanTls.parse(bad));
                ok(DirectLanTls.parse(code.replace("127.0.0.1","192.168.1.2")).addr.isSiteLocalAddress());
                Future<DirectLanTls.AuthorizedStream> accepted=e.submit(()->h.acceptChannel(()->true));
                try(DirectLanWire guest=new DirectLanWire(DirectLanTls.joinChannel(DirectLanTls.parse(code,true)));
                    DirectLanWire host=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                    DirectLanWire.Event[] tests={new DirectLanWire.Event(0,1,0,1,0),
                        new DirectLanWire.Event(1,7,1,0xf123,2),new DirectLanWire.Event(2,7,0xffffffffL,0x2345,3)};
                    for(DirectLanWire.Event p:tests){
                        for(int side=0;side<2;side++){
                            DirectLanWire tx=side==0?guest:host,rx=side==0?host:guest;
                            ok(tx.send(p));DirectLanWire.Event[] got={null};
                            waitFor(()->(got[0]=rx.poll())!=null);same(p,got[0]);
                        }
                    }
                    // Flood the peer's bounded receive buffer, which must close instead of dropping records.
                    for(int i=0;i<100;i++)if(!guest.send(tests[1]))break;
                    waitFor(()->host.isClosed()&&guest.isClosed());
                }
                fail(()->h.accept(()->true));
            }
            for(int n=0;n<3;n++)try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km.getKeyManagers(),cert,true)){
                String[] f=h.invite.encode().split(":");
                if(n<2){int i=n==0?3:4;f[i]=(f[i].startsWith("A")?"B":"A")+f[i].substring(1);}
                final String bad=String.join(":",f);
                AtomicInteger approvals=new AtomicInteger();
                Future<Void> server=e.submit(()->{
                    try(DirectLanTls.AuthorizedStream s=h.acceptChannel(()->{approvals.incrementAndGet();return false;})){throw new AssertionError("accepted");}
                    catch(IOException expected){return null;}
                });
                fail(()->DirectLanTls.joinChannel(DirectLanTls.parse(bad,true)));
                server.get(8,TimeUnit.SECONDS);
                ok(approvals.get()==(n==2?1:0));
            }
            fail(()->new DirectLanWire.Event(0,1,0,0,1));
            fail(()->new DirectLanWire.Event(1,1,0,1,0));
            fail(()->new DirectLanWire.Event(3,1,1,1,0));
            fail(()->new DirectLanWire.Event(1,0,1,1,0));
            fail(()->new DirectLanWire.Event(2,1,1,65536,0));
        }finally{e.shutdownNow();}
        System.out.println("PASS LAN opt-in, same subnet, cancellation and retry, TLS pin/secret, bilateral approval, legacy v1 in both roles, and bounded wire");
    }
}
