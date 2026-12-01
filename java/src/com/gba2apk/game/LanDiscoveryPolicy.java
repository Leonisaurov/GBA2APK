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
}
