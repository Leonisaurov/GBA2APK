package com.gba2apk.game;

import java.net.InetAddress;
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
}
