package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import javax.net.ssl.KeyManagerFactory;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

/** A single desktop endpoint for the authored A-gated diagnostics only.
 * Server always binds loopback. Never emits invitations into stdout logs. */
public final class DirectLinkFixturePeer {
    private static final InetAddress LOOPBACK;
    static {
        try{LOOPBACK=InetAddress.getByAddress(new byte[]{127,0,0,1});}
        catch(Exception impossible){throw new ExceptionInInitializerError(impossible);}
    }
    private static final int WAIT1=0x11,WAIT2=0x12,MAX_WALL_SEC=150;
    private static final long FRAME=16_742_706L;
    private static final class Monitor implements DirectLinkOwner.Channel {
        final DirectLanChannel channel;
        final int[][] words=new int[5][3];
        Monitor(DirectLanTls.AuthorizedStream s){channel=new DirectLanChannel(new DirectLanWire(s));}
        public boolean send(DirectLinkOwner.Packet p){
            if(!channel.send(p))return false;
            if(p.kind!=DirectLinkOwner.MODE){
                check(p.epoch<words.length,"unexpected Link generation");
                ++words[(int)p.epoch][p.kind];
            }
            return true;
        }
        public DirectLinkOwner.Packet poll(){return channel.poll();}
        public boolean isClosed(){return channel.isClosed();}
        public void close(){channel.close();}
    }
    private static boolean requested(Path control,String name){return Files.isRegularFile(control.resolve(name));}
    private static boolean awaitApproval(Path control){
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(20);
        while(System.nanoTime()<until){
            if(requested(control,"cancel"))return false;
            if(requested(control,"approve"))return true;
            LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(25));
            if(Thread.currentThread().isInterrupted())return false;
        }
        return false;
    }
    private static void publish(Path control,String code) throws Exception {
        Path invite=control.resolve("invite.txt");
        // Created privately from the start; never regenerate an old secret.
        Files.createFile(invite,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.write(invite,(code+"\n").getBytes(StandardCharsets.US_ASCII),StandardOpenOption.WRITE);
        System.out.println("INVITATION_READY (read the private test control file)");
    }
    private static int peek(long core,int slot){return read(core,BASE+slot*4,4);}
    private static void run(Path control,int role,DirectLanTls.AuthorizedStream socket) throws Exception {
        long core=open(control.resolve("cart.gba").toString());
        check(core!=0,"open fixture");
        DirectLinkOwner owner=new DirectLinkOwner();
        Monitor wire=new Monitor(socket);
        int[] pixels=new int[LEN];
        boolean sawBlue=false,sawAmber=false;
        int previous=-1,frames=0,kind=role==0?DirectLinkOwner.OFFER:DirectLinkOwner.ANSWER;
        try{
            check(owner.start(core,role,wire),owner.status());
            check(stateSave(core)==5 && stateLoad(core)==5,"snapshot guard stays enabled");
            System.out.println("PAIRED_FOREGROUND role="+role);
            long start=System.nanoTime(),next=start,deadline=start+TimeUnit.SECONDS.toNanos(MAX_WALL_SEC);
            for(;;){
                long now=System.nanoTime();
                check(now<deadline,"fixture deadline");
                if(requested(control,"cancel")){
                    wire.close();
                    check(owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(now-start))==DirectLinkOwner.SOLO,
                        "clean explicit cancel");
                    check(frameSolo(core,0,pixels)>=0 && stateSave(core)==0,"local player resumes after cancel");
                    System.out.println("CANCELLED_LOCAL_OK");
                    return;
                }
                int phase=peek(core,3);
                if(phase==WAIT1 || phase==WAIT2) {
                    int expected=phase==WAIT1?0:4;
                    check(peek(core,2)==expected,"no extra cable completion behind A gate");
                    check((read(core,0x04000134,4)&0xc000)==0x8000,"no MULTI while waiting for A");
                    if(phase!=previous){
                        System.out.println(phase==WAIT1?"WAIT_A_1":"WAIT_A_2");
                        previous=phase;
                    }
                } else if((phase==0x100 || phase==0x101) && phase!=previous) {
                    System.out.println(phase==0x100?"PLAYING_ROUND_1":"PLAYING_ROUND_2");
                    previous=phase;
                }
                boolean down=requested(control,"hold-a") ||
                    (phase==WAIT1 && requested(control,"press-a-1")) ||
                    (phase==WAIT2 && requested(control,"press-a-2"));
                int rendered=owner.render(core,down?1:0,pixels,TimeUnit.NANOSECONDS.toMillis(now-start));
                check(rendered!=DirectLinkOwner.SOLO,"Link disconnected: "+owner.status());
                int err=peek(core,4);
                check(err==0,"fixture error " + err + ", phase " + Integer.toHexString(peek(core,3)));
                if(rendered>=0 && pixels[55*240+110]==0xffffffff) {
                    sawBlue|=pixels[9]==0xff0000ff;
                    sawAmber|=pixels[9]==0xffffff00;
                }
                if(peek(core,7)==1 && rendered>=0) {
                    check(sawBlue && sawAmber && pixels[9]==0xff00ff00,"rendered both A gates and green success");
                    check(peek(core,0)==0x414b4e4c && peek(core,1)==1 && peek(core,2)==8 &&
                        peek(core,6)==255 && peek(core,8)==2 && frames>=15,"fixture milestones");
                    check(wire.words[1][kind]==4 && wire.words[2][kind]==4,"four cable words per generation");
                    check(read(core,0x0e000008,1)==(role==0?0x62:0xae) &&
                        read(core,0x0e00000c,1)==0x13,"private SRAM marker and local trade result");
                    Path done=control.resolve("verified");
                    Files.write(done,"8 cable transactions in two rounds\n".getBytes(StandardCharsets.US_ASCII),
                        StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE);
                    System.out.println("PASS FIXTURE role="+role+" boots=1 presses=2 cable=8 modes=2 frames="+frames);
                    // Keep the peer alive for the other endpoint to paint
                    // green and for screenshot capture. No new game packets.
                    long hold=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
                    while(!wire.isClosed() && !requested(control,"cancel") && System.nanoTime()<hold)
                        LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(30));
                    return;
                }
                if(rendered>=0){
                    ++frames;
                    next=Math.max(next+FRAME,System.nanoTime());
                    long sleep=next-System.nanoTime();
                    if(sleep>0)LockSupport.parkNanos(sleep);
                }else LockSupport.parkNanos(500_000L);
            }
        }finally{owner.stop();close(core);}
    }
    public static void main(String[] args)throws Exception {
        Path home=Paths.get(args[0]).toAbsolutePath(),control=Paths.get(args[1]).toAbsolutePath();
        System.load(home.resolve("link.so").toString());
        if("join-local".equals(args[2])) {
            String code=new String(Files.readAllBytes(Paths.get(args[3])),StandardCharsets.US_ASCII).trim();
            DirectLanTls.Invite invite=DirectLanTls.parse(code,true);
            check(invite.addr.equals(LOOPBACK),"desktop self-test only dials 127.0.0.1");
            try(DirectLanTls.AuthorizedStream s=DirectLanTls.joinChannel(invite)){run(control,1,s);}
            return;
        }
        boolean sdk="listen-sdk".equals(args[2]);
        check(sdk || "listen-local".equals(args[2]),"unknown launcher mode");
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(control.resolve("lab-key.p12"))){store.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(store,pass);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        try(DirectLanTls.Host h=new DirectLanTls.Host(LOOPBACK,km.getKeyManagers(),cert,true)){
            String invitation=h.invite.encode();
            if(sdk) invitation=invitation.replaceFirst("^gbalink1:127\\.0\\.0\\.1:", "gbalink1:10.0.2.2:");
            publish(control,invitation);
            try(DirectLanTls.AuthorizedStream s=h.acceptChannel(()->awaitApproval(control))){run(control,0,s);}
        }finally{Files.deleteIfExists(control.resolve("invite.txt"));}
    }
}
