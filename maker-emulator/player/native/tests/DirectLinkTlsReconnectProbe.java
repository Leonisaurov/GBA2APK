package com.gitsnup.mgbaandroid;

import java.io.InputStream;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

/** Rejoin the exact native cores over a fresh authenticated wire after peer FIN. */
public final class DirectLinkTlsReconnectProbe {
    private static DirectLanWire[] pair(KeyManagerFactory keys,X509Certificate cert,ExecutorService workers,
                                       AtomicInteger approvals)throws Exception {
        InetAddress loopback=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(DirectLanTls.Host h=new DirectLanTls.Host(loopback,keys.getKeyManagers(),cert,true)){
            Future<DirectLanTls.AuthorizedStream> accepted=workers.submit(()->h.acceptChannel(()->{
                approvals.incrementAndGet();return true;
            }));
            DirectLanTls.AuthorizedStream guest=null;
            try{
                guest=DirectLanTls.joinChannel(DirectLanTls.parse(h.invite.encode(),true));
                DirectLanTls.AuthorizedStream host=accepted.get(8,TimeUnit.SECONDS);
                return new DirectLanWire[]{new DirectLanWire(host),new DirectLanWire(guest)};
            }catch(Exception failure){
                accepted.cancel(true);
                if(guest!=null)guest.close();
                throw failure;
            }
        }
    }
    private static int readyFrames(DirectLinkOwner[] owners,long[] cores,int[][] pixels,int[] minimum)throws Exception{
        int ticks=0;
        int[] shown={-1,-1};
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        while(System.nanoTime()<deadline){
            for(int side=0;side<2;side++){
                int frame=owners[side].render(cores[side],0,pixels[side],ticks++);
                check(frame!=DirectLinkOwner.SOLO,"native Link retired: "+owners[side].status());
                if(frame>=0)shown[side]=frame;
            }
            if(shown[0]>minimum[0]&&shown[1]>minimum[1]
                    &&owners[0].status().startsWith("Cable listo")&&owners[1].status().startsWith("Cable listo"))
                return ticks;
            Thread.sleep(1);
        }
        throw new AssertionError("both cores must reach multiplayer readiness and publish frames: "
                +owners[0].status()+" / "+owners[1].status()+" regs="
                +Integer.toHexString(read(cores[0],0x04000128,2))+","+Integer.toHexString(read(cores[1],0x04000128,2)));
    }
    private static void start(DirectLinkOwner[] owners,long[] cores,DirectLanWire[] wire){
        for(int side=0;side<2;side++){
            check(owners[side].start(cores[side],side,new DirectLanChannel(wire[side])),"native start failed");
            check(stateSave(cores[side])==5&&stateLoad(cores[side])==5,"Link must hold native save/state lock");
        }
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[1]))){store.load(in,pass);}
        KeyManagerFactory keys=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());keys.init(store,pass);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        ExecutorService workers=Executors.newSingleThreadExecutor();
        long[] cores={open(args[2]),open(args[3])};
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        AtomicInteger approvals=new AtomicInteger();
        try{
            check(cores[0]!=0&&cores[1]!=0,"open authored carts");
            int[] solo={frameSolo(cores[0],0,pixels[0]),frameSolo(cores[1],0,pixels[1])};
            check(solo[0]>=0&&solo[1]>=0,"fixture enters standard multiplayer mode");
            DirectLanWire[] retired=pair(keys,cert,workers,approvals);
            try(DirectLanWire oldHost=retired[0];DirectLanWire oldGuest=retired[1]){
                start(owners,cores,retired);
                int ticks=readyFrames(owners,cores,pixels,solo);
                long before=cycles(cores[1]);
                oldHost.close();
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
                while(!oldGuest.isClosed()&&System.nanoTime()<until)Thread.sleep(1);
                check(oldGuest.isClosed(),"authenticated guest must see actual peer socket closure");
                check(owners[1].render(cores[1],0,pixels[1],ticks)==DirectLinkOwner.SOLO
                    &&owners[1].status().startsWith("Se perdió la conexión"),"guest native Link must retire on EOF");
                check(owners[0].render(cores[0],0,pixels[0],ticks)==DirectLinkOwner.SOLO,"host native Link must retire");
                for(int side=0;side<2;side++){
                    solo[side]=frameSolo(cores[side],0,pixels[side]);
                    check(solo[side]>=0&&stateSave(cores[side])==0&&stateLoad(cores[side])==0,
                        "same core must recover solo and real state writes after teardown");
                }
                check(cycles(cores[1])>before,"guest resumes real emulated cycles");
                DirectLanWire[] fresh=pair(keys,cert,workers,approvals);
                try(DirectLanWire freshHost=fresh[0];DirectLanWire freshGuest=fresh[1]){
                    start(owners,cores,fresh);
                    oldHost.close();oldGuest.close();
                    readyFrames(owners,cores,pixels,solo);
                    check(approvals.get()==2&&!freshHost.isClosed()&&!freshGuest.isClosed(),
                        "fresh transport requires a fresh confirmation and is independent of old teardown");
                    for(int side=0;side<2;side++)owners[side].stopByUser();
                }
            }
            for(int side=0;side<2;side++)check(stateSave(cores[side])==0,"second retirement restores local save");
            System.out.println("PASS real TLS+JNI: peer EOF restores solo, same native cores readmit a fresh explicitly approved wire");
        }finally{
            for(int side=0;side<2;side++){
                owners[side].stop();if(cores[side]!=0)close(cores[side]);
            }
            workers.shutdownNow();
        }
    }
}
