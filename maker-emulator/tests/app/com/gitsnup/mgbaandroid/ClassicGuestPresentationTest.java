package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.Certificate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import javax.net.ssl.*;

final class ClassicGuestPresentationTest {
    private static final long START=122;
    private static final long EDGE=START+ClassicInvitationDeadline.TTL_MS;

    static void check(boolean it,String label) {
        if(!it)throw new AssertionError(label);
    }

    static void trial(SSLContext hostTls,Certificate cert,String mode)throws Exception {
        AtomicInteger approvals=new AtomicInteger(),checkpoints=new AtomicInteger();
        AtomicLong now=new AtomicLong(EDGE-1);
        AtomicBoolean canceled=new AtomicBoolean();
        ClassicInvitationDeadline deadline=new ClassicInvitationDeadline(START);
        byte[] key=new byte[24];new SecureRandom().nextBytes(key);
        Base64.Encoder b64=Base64.getUrlEncoder().withoutPadding();
        String invite="CB1."+b64.encodeToString(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()))
            +"."+b64.encodeToString(key);
        boolean valid=mode.equals("valid");
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        ExecutorService workers=Executors.newSingleThreadExecutor();
        try(ServerSocket listener=new ServerSocket(0,1,loop);Socket local=new Socket(loop,listener.getLocalPort());
            Socket remote=listener.accept()){
            local.setSoTimeout(3000);remote.setSoTimeout(3000);
            Future<Boolean> admitted=workers.submit(()->{
                SSLEngine engine=hostTls.createSSLEngine();engine.setUseClientMode(false);
                try(ClassicTlsStream wire=new ClassicTlsStream(engine,remote.getInputStream(),remote.getOutputStream(),remote)){
                    try{
                        wire.handshake();
                        wire.host(key,()->{approvals.incrementAndGet();return true;});
                        return true;
                    }catch(EOFException rejected){return false;}
                }
            });
            OutputStream out=new FilterOutputStream(local.getOutputStream()){
                @Override public void write(byte[] b,int at,int len)throws IOException{
                    super.out.write(b,at,len);
                    if(checkpoints.get()==1&&mode.equals("after-hello"))now.set(EDGE);
                }
            };
            try{
                ClassicAsyncChannel wire=ClassicPeerTls.guest(invite,local.getInputStream(),out,local,()->{
                    checkpoints.incrementAndGet();
                    if(mode.equals("after-connect"))now.set(EDGE);
                    return deadline.mayPresent(now::get,canceled::get,()->!mode.equals("permission"),()->{
                        if(mode.equals("slow-bond"))now.set(EDGE);
                        if(mode.equals("cancel-in-bond"))canceled.set(true);
                        if(mode.equals("bond-exception"))throw new SecurityException("revoked");
                        return !mode.equals("unpaired");
                    });
                });
                wire.close();
                check(valid,"expired/retired guest admitted: "+mode);
            }catch(SSLException rejected){
                check(!valid&&"Bluetooth invitation unavailable".equals(rejected.getMessage()),"unexpected rejection: "+rejected);
            }
            check(admitted.get(6,TimeUnit.SECONDS)==valid,"host admission mismatch "+mode);
            check(approvals.get()==(valid?1:0),"stale token crossed TLS in "+mode);
            check(checkpoints.get()==((valid||mode.equals("after-hello"))?2:1),"unexpected guest checkpoint count "+mode);
        }finally{workers.shutdownNow();Arrays.fill(key,(byte)0);}
    }
    static void hostApproval(SSLContext hostTls,Certificate cert,String mode)throws Exception {
        byte[] token=new byte[24];new SecureRandom().nextBytes(token);
        Base64.Encoder b64=Base64.getUrlEncoder().withoutPadding();
        String invite="CB1."+b64.encodeToString(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()))
            +"."+b64.encodeToString(token);
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        ExecutorService host=Executors.newSingleThreadExecutor();
        boolean valid=mode.equals("accept");
        try(ServerSocket listener=new ServerSocket(0,1,loop);Socket local=new Socket(loop,listener.getLocalPort());
            Socket remote=listener.accept()) {
            local.setSoTimeout(3000);remote.setSoTimeout(3000);
            Future<Boolean> admitted=host.submit(()->{
                SSLEngine engine=hostTls.createSSLEngine();engine.setUseClientMode(false);
                try(ClassicTlsStream wire=new ClassicTlsStream(engine,remote.getInputStream(),remote.getOutputStream(),remote)) {
                    wire.handshake();
                    try {
                        wire.host(token,()->{
                            AtomicLong now=new AtomicLong(47);
                            ClassicPermissionFence.HostApproval decision=new ClassicPermissionFence.HostApproval(
                                    now::get,100,TimeUnit.NANOSECONDS);
                            switch(mode){
                                case "accept":now.addAndGet(99);decision.answer(true,true);decision.dismiss();break;
                                case "reject": decision.answer(true,false);decision.answer(true,true);break;
                                case "dismiss": decision.dismiss();decision.answer(true,true);break;
                                case "stale": decision.answer(false,true);decision.dismiss();break;
                                case "late": now.addAndGet(100);decision.answer(true,true);break;
                                case "late-wake":decision.answer(true,true);now.addAndGet(100);break;
                                default: throw new AssertionError(mode);
                            }
                            try{return decision.await(0,TimeUnit.MILLISECONDS);}
                            catch(InterruptedException interrupted){Thread.currentThread().interrupt();return false;}
                        });
                        return true;
                    }catch(SSLException denied){
                        check("not approved".equals(denied.getMessage()),"unexpected host error "+denied);
                        return false;
                    }
                }
            });
            try{
                ClassicAsyncChannel channel=ClassicPeerTls.guest(invite,local.getInputStream(),local.getOutputStream(),local,()->true);
                channel.close();
                check(valid,"declined or stale dialog reached real TLS admission: "+mode);
            }catch(SSLException denied){
                check(!valid&&"host did not approve".equals(denied.getMessage()),"unexpected guest error "+denied);
            }
            check(admitted.get(6,TimeUnit.SECONDS)==valid,"host and guest did not agree: "+mode);
        }finally{host.shutdownNow();Arrays.fill(token,(byte)0);}
    }
    static ClassicAsyncChannel[] openPair(SSLContext hostTls,Certificate cert,ExecutorService workers)throws Exception {
        byte[] token=new byte[24];new SecureRandom().nextBytes(token);
        Base64.Encoder b64=Base64.getUrlEncoder().withoutPadding();
        String invite="CB1."+b64.encodeToString(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()))
            +"."+b64.encodeToString(token);
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(ServerSocket listener=new ServerSocket(0,1,loop)){
            Socket guest=new Socket(loop,listener.getLocalPort()),host=listener.accept();
            boolean handedOff=false;
            try{
                guest.setSoTimeout(3000);host.setSoTimeout(3000);
                Future<ClassicAsyncChannel> server=workers.submit(()->{
                    SSLEngine engine=hostTls.createSSLEngine();engine.setUseClientMode(false);
                    ClassicTlsStream stream=new ClassicTlsStream(engine,host.getInputStream(),host.getOutputStream(),host);
                    stream.handshake();stream.host(token,()->true);
                    return new ClassicAsyncChannel(stream);
                });
                ClassicAsyncChannel client=ClassicPeerTls.guest(invite,guest.getInputStream(),guest.getOutputStream(),guest,()->true);
                ClassicAsyncChannel remote=server.get(6,TimeUnit.SECONDS);
                guest.setSoTimeout(0);host.setSoTimeout(0);
                handedOff=true;return new ClassicAsyncChannel[]{client,remote};
            }finally{if(!handedOff){guest.close();host.close();}}
        }finally{Arrays.fill(token,(byte)0);}
    }

    private static void awaitClosed(ClassicAsyncChannel wire){
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(!wire.isClosed()&&deadline-System.nanoTime()>0){
            try{Thread.sleep(5);}catch(InterruptedException e){Thread.currentThread().interrupt();throw new AssertionError(e);}
        }
        check(wire.isClosed(),"real Classic TLS reader did not observe disconnect");
    }

    static void eofDuringBondRecheck(SSLContext hostTls,Certificate cert)throws Exception {
        ExecutorService workers=Executors.newSingleThreadExecutor();
        ClassicAsyncChannel[] old=null,next=null;
        try{
            old=openPair(hostTls,cert,workers);final ClassicAsyncChannel[] departing=old;
            next=openPair(hostTls,cert,workers);final ClassicAsyncChannel[] replacement=next;
            AtomicReference<ClassicPermissionFence.BondLease<ClassicAsyncChannel>> current=new AtomicReference<>();
            AtomicInteger checked=new AtomicInteger(),expired=new AtomicInteger();
            ClassicPermissionFence.BondLease<ClassicAsyncChannel> first=new ClassicPermissionFence.BondLease<>(
                old[0],old[0]::isClosed,()->{
                    checked.incrementAndGet();
                    departing[1].close();awaitClosed(departing[0]);return true;
                });
            ClassicPermissionFence.BondLease<ClassicAsyncChannel> fresh=new ClassicPermissionFence.BondLease<>(
                next[0],next[0]::isClosed,()->true);
            check(first.admission.complete(true,true,true)&&first.admission.ready(),"initial live owner");
            current.set(first);
            first.revalidate(current::get,true,()->true,(expected,reason)->{
                check(expected==first&&reason==ClassicPermissionFence.CableLoss.DISCONNECTED,"wrong owner or loss reason");
                check(current.compareAndSet(expected,null),"retired the wrong lease");
                expired.incrementAndGet();
            });
            check(checked.get()==1&&expired.get()==1&&current.get()==null&&!first.admission.ready(),
                "Classic cable survived EOF during its bond lookup");
            current.set(fresh);
            first.revalidate(current::get,true,()->{throw new AssertionError("queried a replaced cable");},
                (expected,reason)->{throw new AssertionError("retired the replacement");});
            check(fresh.admission.complete(true,true,true)&&fresh.admission.ready(),"replacement still live");
            check(replacement[1].send(new DirectLinkOwner.Packet(DirectLinkOwner.OFFER,2,3,0x7529,1)),
                "replacement wire failed to enqueue");
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            DirectLinkOwner.Packet arrived;
            while((arrived=replacement[0].poll())==null&&end-System.nanoTime()>0)Thread.sleep(5);
            check(arrived!=null&&arrived.kind==DirectLinkOwner.OFFER&&arrived.epoch==2&&arrived.round==3
                &&arrived.word==0x7529&&arrived.baud==1,"replacement real wire frame mismatch");
        }finally{
            if(old!=null)for(ClassicAsyncChannel channel:old)channel.close();
            if(next!=null)for(ClassicAsyncChannel channel:next)channel.close();
            workers.shutdownNow();
        }
    }
    private static void selectedClassicPeerMustRemainEligibleAfterIdentityLookup()throws Exception {
        InetAddress loop=InetAddress.getLoopbackAddress();
        for(String scenario:new String[]{"live","revoked-during-lookup","expired-during-lookup"}){
            AtomicBoolean eligible=new AtomicBoolean(true);
            AtomicLong now=new AtomicLong(EDGE-1);
            AtomicInteger accepted=new AtomicInteger(),inspected=new AtomicInteger();
            ClassicInvitationDeadline deadline=new ClassicInvitationDeadline(START);
            try(ServerSocket listener=new ServerSocket(0,1,loop);
                Socket peer=new Socket(loop,listener.getLocalPort())){
                peer.setSoTimeout(2000);
                if(!scenario.equals("live")){
                    try(Socket ignored=deadline.acceptSelected(now::get,eligible::get,ms->{
                            accepted.incrementAndGet();
                            listener.setSoTimeout(ms);
                            return listener.accept();
                        },transport->{
                            inspected.incrementAndGet();
                            if(scenario.equals("revoked-during-lookup"))eligible.set(false);
                            else now.set(EDGE);
                            return true;
                        })){
                        throw new AssertionError("Classic passed an ineligible socket to TLS after matching peer identity: "+scenario);
                    }catch(IOException rejected){
                        check("Bluetooth invitation unavailable".equals(rejected.getMessage()),"wrong refusal: "+rejected);
                        check(peer.getInputStream().read()==-1,"rejected former transport did not close");
                    }
                }else{
                    try(Socket retained=deadline.acceptSelected(now::get,eligible::get,ms->{
                            accepted.incrementAndGet();
                            listener.setSoTimeout(ms);
                            return listener.accept();
                        },transport->{inspected.incrementAndGet();return true;})){
                        retained.getOutputStream().write(17);
                        check(peer.getInputStream().read()==17,"live selected socket did not reach its caller");
                    }
                }
            }
            check(accepted.get()==1&&inspected.get()==1,"retried matching the same socket: "+scenario);
        }
    }
    public static void main(String[] args)throws Exception{
        selectedClassicPeerMustRemainEligibleAfterIdentityLookup();
        System.out.println("PASS matching Classic socket is closed when eligibility changes during the remote identity lookup");
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] password="temporary-test".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[0]))){store.load(in,password);}
        KeyManagerFactory keys=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        keys.init(store,password);Arrays.fill(password,'\0');
        SSLContext host=SSLContext.getInstance("TLS");host.init(keys.getKeyManagers(),null,null);
        for(String mode:new String[]{"reject","dismiss","stale","late","late-wake","accept"})
            hostApproval(host,store.getCertificate("test"),mode);
        System.out.println("PASS Classic TLS host: timely acceptance succeeds; reject, dismiss, stale and deadline-crossing callbacks cannot admit");
        if(args.length>1&&args[1].equals("--host-approval-only"))return;
        for(String mode:new String[]{"valid","after-connect","after-hello","slow-bond","cancel-in-bond",
                "permission","unpaired","bond-exception"})
            trial(host,store.getCertificate("test"),mode);
        System.out.println("PASS Classic TLS guest: valid admission at TTL-1; seven retired cases never presented the token");
        eofDuringBondRecheck(host,store.getCertificate("test"));
        System.out.println("PASS Classic TCP TLS EOF during bond lookup retires only its cable; replacement transfers an exact packet");
    }
}
