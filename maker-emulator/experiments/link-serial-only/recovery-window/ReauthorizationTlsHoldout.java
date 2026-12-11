package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.InetAddress;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;

/** Exact production TLS carrier; logical session/boundary input is from the fixture. */
final class ReauthorizationTlsHoldout {
    private static final String SESSION="host-window", PEER="logical-peer";
    private static final InetAddress LOOPBACK=InetAddress.getLoopbackAddress();
    private static void check(boolean yes,String stage){if(!yes)throw new AssertionError(stage);}
    interface IO {void run() throws Exception;}
    private static void denied(IO action,String stage)throws Exception {
        try{action.run();throw new AssertionError(stage);}
        catch(IOException expected){/* No private certificate/token codes in logs. */}
    }
    private static void hostDenied(Future<?> future,String stage)throws Exception {
        try{future.get(5,TimeUnit.SECONDS);throw new AssertionError(stage);}
        catch(ExecutionException expected){check(expected.getCause() instanceof IOException,stage);}
    }
    private static SafeRecoveryWindow window(){
        return SafeRecoveryWindow.open(2,8,10,500,SESSION,PEER,true,false,false,false);
    }
    private static SafeRecoveryWindow.Result gate(SafeRecoveryWindow w,boolean approved){
        return w.fresh(20,3,8,SESSION,PEER,true,approved,true,true);
    }
    private static String parts(String code,int position){return code.split(":",-1)[position];}

    public static void main(String[] args)throws Exception {
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] password="lab-only-password".toCharArray();
        try(InputStream input=Files.newInputStream(Paths.get(args[0]))){store.load(input,password);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(store,password);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        ExecutorService workers=Executors.newSingleThreadExecutor();
        AtomicInteger prompts=new AtomicInteger();
        String obsolete;
        try{
            try(DirectLanTls.Host old=new DirectLanTls.Host(LOOPBACK,km.getKeyManagers(),cert,true)){
                obsolete=old.invite.encode();
                Future<DirectLanTls.AuthorizedStream> a=workers.submit(()->old.acceptChannel(()->{prompts.incrementAndGet();return true;}));
                try(DirectLanTls.AuthorizedStream g=DirectLanTls.joinChannel(DirectLanTls.parse(obsolete,true));
                    DirectLanTls.AuthorizedStream h=a.get(5,TimeUnit.SECONDS)){
                    check(prompts.get()==1,"old real authorized carrier required");
                }
            }
            // Same host/certificate, valid address and port, but stale old
            // token. The stale attempt consumes this one-shot listener:
            // even the legitimately held new code cannot reuse it afterward.
            try(DirectLanTls.Host attempted=new DirectLanTls.Host(LOOPBACK,km.getKeyManagers(),cert,true)){
                String current=attempted.invite.encode();
                check(parts(obsolete,3).equals(parts(current,3))&&!parts(obsolete,4).equals(parts(current,4)),
                      "same actual leaf certificate, independent token");
                String stale=current.substring(0,current.lastIndexOf(':')+1)+parts(obsolete,4);
                Future<DirectLanTls.AuthorizedStream> a=workers.submit(()->attempted.acceptChannel(()->{prompts.incrementAndGet();return true;}));
                denied(()->DirectLanTls.joinChannel(DirectLanTls.parse(stale,true)).close(),"old token must not authenticate");
                hostDenied(a,"host must reject before prompting");
                check(prompts.get()==1,"wrong token never asked host");
                denied(()->attempted.acceptChannel(()->{prompts.incrementAndGet();return true;}).close(),
                       "authenticated listener must not rearm after a stale attempt");
                denied(()->DirectLanTls.joinChannel(DirectLanTls.parse(current,true)).close(),
                       "fresh code for the spent listener must fail");
                check(prompts.get()==1,"spent listener must not prompt for retries");
            }
            SafeRecoveryWindow clean=window();
            try(DirectLanTls.Host fresh=new DirectLanTls.Host(LOOPBACK,km.getKeyManagers(),cert,true)){
                Future<DirectLanTls.AuthorizedStream> a=workers.submit(()->fresh.acceptChannel(()->{prompts.incrementAndGet();return true;}));
                try(DirectLanTls.AuthorizedStream g=DirectLanTls.joinChannel(DirectLanTls.parse(fresh.invite.encode(),true));
                    DirectLanTls.AuthorizedStream h=a.get(5,TimeUnit.SECONDS)){
                    check(gate(clean,true)==SafeRecoveryWindow.Result.NEW_CLEAN_EPOCH&&prompts.get()==2,
                          "new token, current approval and intact bound together");
                    check(gate(clean,true)==SafeRecoveryWindow.Result.REFUSED,"real reauthorization still one-shot");
                }
            }
            SafeRecoveryWindow cancelled=window();
            try(DirectLanTls.Host denied=new DirectLanTls.Host(LOOPBACK,km.getKeyManagers(),cert,true)){
                Future<DirectLanTls.AuthorizedStream> a=workers.submit(()->denied.acceptChannel(()->{
                    prompts.incrementAndGet();
                    cancelled.cancel(); // lab owner treats deliberate reject as terminal
                    return false;
                }));
                denied(()->DirectLanTls.joinChannel(DirectLanTls.parse(denied.invite.encode(),true)).close(),
                       "valid fresh token does not replace user approval");
                hostDenied(a,"host did not authorize after refusal");
                check(prompts.get()==3&&gate(cancelled,true)==SafeRecoveryWindow.Result.REFUSED,
                      "explicit denial cannot reopen with matching logical boundary");
            }
            System.out.println("PASS real pinned TLS reauthorization: stale token refused without prompt and spent listener never reopens");
            System.out.println("PASS new invitation and explicit approval permit one clean epoch; explicit rejection is terminal");
        }finally{workers.shutdownNow();}
    }
}
