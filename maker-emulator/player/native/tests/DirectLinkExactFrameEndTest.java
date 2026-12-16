package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;

public final class DirectLinkExactFrameEndTest {
    private static native long open(String path);
    private static native void close(long handle);
    private static native void stepSolo(long handle);
    private static native int frame(long handle);
    private static native void copy(long handle,int[] pixels);
    private static void check(boolean good,String message){
        if(!good)throw new AssertionError(message);
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        nativeOnly(args[1]);
        exactOwnerOverTls(args[1],args[2]);
    }
    private static void nativeOnly(String path){
        long handle=open(path);
        check(handle!=0,"open authored guest");
        try{
            int[] pixels=new int[240*160], expected=new int[240*160];
            final int sentinel=0x10203040;
            Arrays.fill(pixels,sentinel);
            long generation=0;
            boolean linked=false;
            for(int i=0;i<2_000_000;i++){
                if(!linked&&DirectLinkNative.multi(handle)){
                    check(DirectLinkNative.begin(handle,++generation,0)==1,"attach new generation");
                    check(DirectLinkNative.peer(handle,generation,true),"confirm peer");
                    linked=true;
                }
                if(!linked){stepSolo(handle);continue;}
                int before=frame(handle);
                long result=DirectLinkNative.work(handle,0,1,pixels);
                int after=frame(handle);
                if(result>=DirectLinkOwner.NATIVE_FRAME_END_TAG){
                    check(after==before+1 && result==(DirectLinkOwner.NATIVE_FRAME_END_TAG|after),
                        "combined tag contains exact completed frame");
                    check(!DirectLinkNative.multi(handle),"SIO actually exited multiplayer");
                    copy(handle,expected);
                    check(pixels[0]!=sentinel&&Arrays.equals(pixels,expected),"JNI returned the actual framebuffer");
                    Arrays.fill(pixels,sentinel);
                    check(DirectLinkNative.work(handle,0,1,pixels)==DirectLinkOwner.NATIVE_LOCAL &&
                        frame(handle)==after && pixels[0]==sentinel,
                        "native bridge retired the lease without duplicate delivery or extra step");
                    System.out.println("PASS exact JNI copies all "+pixels.length+
                        " final pixels once, carries frame "+after+", and leaves native solo without advancing");
                    return;
                }
                if(result==DirectLinkOwner.NATIVE_END){
                    check(after==before,"END-only did not hide a completed frame");
                    linked=false;
                }else if(result>=0){
                    check(result==after&&after==before+1,"ordinary JNI frame");
                    Arrays.fill(pixels,sentinel);
                }else{
                    check(result==DirectLinkOwner.NATIVE_YIELD&&after==before,"bounded JNI slice");
                }
            }
            throw new AssertionError("no same-step frame/end collision");
        }finally{close(handle);}
    }
    private static void exactOwnerOverTls(String cart,String keystore)throws Exception{
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] password="lab-only-password".toCharArray();
        try(InputStream stream=Files.newInputStream(Paths.get(keystore))){
            store.load(stream,password);
        }
        KeyManagerFactory keys=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        keys.init(store,password);
        Arrays.fill(password,'\0');
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        InetAddress local=InetAddress.getByAddress(new byte[]{127,0,0,1});
        ExecutorService worker=Executors.newSingleThreadExecutor();
        AtomicInteger approvals=new AtomicInteger();
        long handle=open(cart);
        check(handle!=0,"open exact TLS fixture");
        try(DirectLanTls.Host auth=new DirectLanTls.Host(local,keys.getKeyManagers(),cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=worker.submit(()->auth.acceptChannel(()->{
                approvals.incrementAndGet();return true;
            }));
            try(DirectLanWire peer=new DirectLanWire(DirectLanTls.joinChannel(
                        DirectLanTls.parse(auth.invite.encode(),true)));
                DirectLanWire ownerWire=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                check(approvals.get()==1,"exactly one authenticated approval");
                // First collision observed by the exact pinned C control.
                // Advance only to its previous instruction, without a Link driver.
                for(int i=0;i<86216;i++)stepSolo(handle);
                check(frame(handle)==3 && DirectLinkNative.multi(handle),"exact pre-collision GBA state");
                DirectLinkOwner owner=new DirectLinkOwner();
                check(owner.start(handle,0,new DirectLanChannel(ownerWire)),"native/owner admission");
                check(peer.send(new DirectLanWire.Event(DirectLinkOwner.MODE,1,0,1,0)),"peer mode");
                // Wait outside the owner, without consuming the actual TCP
                // packet. The owner still performs all parsing and delivery.
                Field field=DirectLanWire.class.getDeclaredField("incoming");
                field.setAccessible(true);
                BlockingQueue<?> incoming=(BlockingQueue<?>)field.get(ownerWire);
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(incoming.peek()==null && System.nanoTime()<deadline)Thread.sleep(1);
                check(incoming.peek()!=null,"real peer MODE must arrive before rendering");
                int[] pixels=new int[240*160], exact=new int[240*160];
                Arrays.fill(pixels,0x10203040);
                check(owner.render(handle,0,pixels,0)==4 && frame(handle)==4 && owner.running(),
                    "real owner/JNI publishes the terminal frame without a second core frame");
                copy(handle,exact);
                check(pixels[0]!=0x10203040 && Arrays.equals(exact,pixels),"exact final frame contents");
                packet(peer,1,1);packet(peer,1,0);packet(peer,2,0);
                // A marker on this same reliable stream cannot overtake a
                // duplicate terminal announcement hidden in the TX queue.
                check(ownerWire.send(new DirectLanWire.Event(DirectLinkOwner.OFFER,2,1,0x7a5c,0)),
                    "enqueue order marker");
                DirectLanWire.Event marker=next(peer);
                check(marker.kind==DirectLinkOwner.OFFER && marker.epoch==2 && marker.word==0x7a5c,
                    "duplicate mode exit before the ordered marker");
                check(!peer.isClosed()&&approvals.get()==1,"same authenticated wire remains open");
                System.out.println("PASS exact owner/JNI/TLS final frame, one MODE exit, and fresh epoch on same wire");
            }
        }finally{worker.shutdownNow();close(handle);}
    }
    private static DirectLanWire.Event next(DirectLanWire peer)throws InterruptedException{
        long limit=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(System.nanoTime()<limit){
            DirectLanWire.Event event=peer.poll();
            if(event!=null)return event;
            Thread.sleep(1);
        }
        throw new AssertionError("wire did not publish expected event");
    }
    private static void packet(DirectLanWire peer,long epoch,int word)throws InterruptedException{
        DirectLanWire.Event event=next(peer);
        check(event.kind==DirectLinkOwner.MODE && event.epoch==epoch && event.word==word,
            "bad MODE sequence: expected "+epoch+":"+word+", got "+event.epoch+":"+event.word);
    }

}
