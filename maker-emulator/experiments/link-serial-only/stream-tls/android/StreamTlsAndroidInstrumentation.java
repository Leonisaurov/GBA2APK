package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Instrumentation;
import android.os.Build;
import android.os.Bundle;
import java.io.IOException;
import java.net.InetAddress;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.X509ExtendedKeyManager;

/** Exact shared stream probe; TCP only for the existing SSLSocket control. */
public final class StreamTlsAndroidInstrumentation extends Instrumentation {
    private String stage="preflight";
    @Override public void onCreate(Bundle arguments){super.onCreate(arguments);start();}

    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static void socketControl(DirectLanKeys keys) throws Exception {
        InetAddress local=InetAddress.getByAddress(new byte[]{127,0,0,1});
        for(boolean wrongPin:new boolean[]{false,true})
            try(DirectLanTls.Host host=new DirectLanTls.Host(local,keys.managers,keys.certificate,true)){
                AtomicInteger approval=new AtomicInteger();
                Future<Boolean> remote=StreamTlsLabTest.THREADS.submit(()->{
                    try(SSLSocket socket=host.accept(()->{approval.incrementAndGet();return true;})){
                        socket.setSoTimeout(2500);
                        check(socket.getInputStream().read()==21);
                        socket.getOutputStream().write(37);socket.getOutputStream().flush();
                        return true;
                    }catch(IOException e){if(!wrongPin)throw e;return false;}
                });
                String code=host.invite.encode();
                if(wrongPin){
                    String[] parts=code.split(":");
                    parts[3]=(parts[3].startsWith("A")?"B":"A")+parts[3].substring(1);
                    code=String.join(":",parts);
                }
                try(SSLSocket socket=DirectLanTls.join(DirectLanTls.parse(code,true))){
                    check(!wrongPin);
                    socket.setSoTimeout(2500);
                    socket.getOutputStream().write(21);socket.getOutputStream().flush();
                    check(socket.getInputStream().read()==37);
                }catch(IOException ex){if(!wrongPin)throw ex;}
                check(remote.get(6,TimeUnit.SECONDS)==!wrongPin&&approval.get()==(wrongPin?0:1));
            }
    }

    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            check(Build.VERSION.SDK_INT==35);
            final String alias;
            stage="keystore_create";
            try(DirectLanKeys keys=DirectLanKeys.create()){
                X509ExtendedKeyManager km=(X509ExtendedKeyManager)keys.managers[0];
                alias=km.getServerAliases("EC",null)[0];
                PrivateKey key=km.getPrivateKey(alias);
                // Check format metadata only. Never ask for encoded private key bytes.
                check(key.getFormat()==null&&"EC".equals(key.getAlgorithm()));
                byte[] pin=MessageDigest.getInstance("SHA-256").digest(keys.certificate.getEncoded());
                stage="socket_control";
                socketControl(keys);
                result.putString("socket_control","PASS(correct pin / wrong pin before approval)");
                SSLContext server=SSLContext.getInstance("TLS");server.init(keys.managers,null,null);
                for(String protocol:new String[]{"TLSv1.2","TLSv1.3"}){
                    for(StreamTlsLabTest.Case trial:StreamTlsLabTest.Case.values()){
                        stage="engine_"+protocol+"_"+trial;
                        StreamTlsLabTest.test(server,pin,trial,protocol);
                        result.putString(stage,"PASS");
                    }
                }
                stage="engine_timeout";
                StreamTlsLabTest.timeout(server);
                result.putString(stage,"PASS");
            }
            stage="keystore_cleanup";
            KeyStore fresh=KeyStore.getInstance("AndroidKeyStore");fresh.load(null);
            check(!fresh.containsAlias(alias));
            result.putString("keystore_nonexportable_and_deleted","PASS");
            result.putString("gba_link_stream_android","PASS");
            finish(Activity.RESULT_OK,result);
        }catch(Exception|AssertionError|LinkageError ex){
            result.putString("failure_stage",stage);
            result.putString("failure_class",ex.getClass().getSimpleName());
            // Test result must never include certificate, alias, credentials, IDs, or exception text.
            finish(Activity.RESULT_CANCELED,result);
        }finally{StreamTlsLabTest.THREADS.shutdownNow();}
    }
}
