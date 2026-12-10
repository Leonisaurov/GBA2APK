package com.gba2apk.game;

import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.Locale;

final class LanDiscoveryPolicy {
    static final String TYPE="_gba2apk._tcp.";
    static boolean type(String value){
        return value!=null&&(TYPE.equalsIgnoreCase(value)||"_gba2apk._tcp".equalsIgnoreCase(value));
    }
    static String id(String type,String name){
        return type(type)&&name!=null&&name.matches("GBA2APK-[0-9a-f]{8}( \\([2-9][0-9]*\\)| \\([1-9][0-9]+\\))?")
            ?name.toLowerCase(Locale.ROOT):null;
    }
    // Legacy NsdService.SERVICE_RESOLVED slices from the first dot
    // of the full instance name before removing .local.; only this
    // exact known callback shape may have an extra leading dot.
    static String resolvedId(String type,String name){
        if(type!=null&&("._gba2apk._tcp".equalsIgnoreCase(type)||"._gba2apk._tcp.".equalsIgnoreCase(type)))
            return id(TYPE,name);
        return id(type,name);
    }
    static boolean port(int port){return port>0&&port<=65535;}
    static boolean local(InetAddress value){
        if(value==null)return false;
        byte[] b=value.getAddress();
        if(b.length!=4||value.isAnyLocalAddress()||value.isLoopbackAddress())return false;
        int a=b[0]&255,c=b[1]&255;
        return a==10||a==172&&c>=16&&c<=31||a==192&&c==168;
    }
    static boolean peer(InetAddress local,int prefix,InetAddress remote){
        if(prefix<=0||prefix>=32||!local(local)||!local(remote)||local.equals(remote))return false;
        int mask=-1<<(32-prefix),from=number(local),to=number(remote),host=to&~mask;
        return (from&mask)==(to&mask)&&(prefix==31||host!=0&&host!=~mask);
    }
    private static int number(InetAddress value){
        byte[] b=value.getAddress();
        return (b[0]&255)<<24|(b[1]&255)<<16|(b[2]&255)<<8|(b[3]&255);
    }
    // Numeric form only: this manual path must never invoke DNS.
    static java.net.InetAddress parseIpv4(String text){
        String[] parts=text.split("\\.",-1);
        if(parts.length!=4)return null;
        byte[] bytes=new byte[4];
        for(int i=0;i<4;i++){
            String part=parts[i];
            if(part.length()==0||part.length()>3)return null;
            int n=0;
            for(int j=0;j<part.length();j++){
                char ch=part.charAt(j);if(ch<'0'||ch>'9')return null;
                n=n*10+ch-'0';
            }
            if(n>255)return null;
            bytes[i]=(byte)n;
        }
        try{return java.net.InetAddress.getByAddress(bytes);}
        catch(java.net.UnknownHostException impossible){throw new AssertionError(impossible);}
    }
    // Admission only, not authenticated. Separate from the SIO session message version.
    static byte[] approval(){return new byte[]{'L','A','N',1};}
    static boolean approved(byte[] frame){return java.util.Arrays.equals(approval(),frame);}

    /** One deadline for all bytes, rather than SO_TIMEOUT restarting after every successful read. */
    static final class ApprovalInput extends InputStream {
        private final Socket socket;
        private final InputStream input;
        private final long deadline;
        private boolean limited=true;
        ApprovalInput(Socket socket,int timeoutMs)throws IOException{
            if(timeoutMs<=0)throw new IllegalArgumentException("Tiempo de espera inválido");
            this.socket=socket;input=socket.getInputStream();
            deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        }
        private long left()throws SocketTimeoutException{
            long ns=deadline-System.nanoTime();
            if(ns<=0)throw new SocketTimeoutException("El anfitrión no confirmó a tiempo");
            return ns;
        }
        private void limit()throws IOException{
            if(limited)
                socket.setSoTimeout((int)((left()+999999)/1000000));
        }
        @Override public int read()throws IOException{limit();return input.read();}
        @Override public int read(byte[] b,int off,int len)throws IOException{limit();return input.read(b,off,len);}
        void admit()throws IOException{
            left();
            socket.setSoTimeout(0);limited=false;
        }
    }

    /** User confirmation is one-shot. A late button event cannot reverse cancel or dismiss. */
    static final class Consent {
        private final CountDownLatch resolved=new CountDownLatch(1);
        private final AtomicReference<Boolean> allowed=new AtomicReference<>();
        private final long deadline;
        Consent(int timeoutMs){
            if(timeoutMs<=0)throw new IllegalArgumentException("Tiempo de espera inválido");
            deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        }
        void decide(boolean accepted){
            if(allowed.compareAndSet(null,accepted&&deadline-System.nanoTime()>0))resolved.countDown();
        }
        boolean await()throws InterruptedException{
            long left=Math.max(0,deadline-System.nanoTime());
            if(!resolved.await(left,TimeUnit.NANOSECONDS))decide(false);
            return Boolean.TRUE.equals(allowed.get());
        }
    }
}
