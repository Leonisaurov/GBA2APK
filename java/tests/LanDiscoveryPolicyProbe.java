package com.gba2apk.game;
import java.net.InetAddress;
public final class LanDiscoveryPolicyProbe {
    private static InetAddress ip(int a,int b,int c,int d) throws Exception {
        return InetAddress.getByAddress(new byte[]{(byte)a,(byte)b,(byte)c,(byte)d});
    }
    private static void check(boolean value){if(!value)throw new AssertionError("LAN policy");}
    public static void main(String[] args) throws Exception {
        check(LanDiscoveryPolicy.id("_GBA2APK._TCP","GBA2APK-1abcdef0").equals("gba2apk-1abcdef0"));
        check(LanDiscoveryPolicy.id(LanDiscoveryPolicy.TYPE,"GBA2APK-1abcdef0 (2)")!=null);
        check(LanDiscoveryPolicy.id(LanDiscoveryPolicy.TYPE,"Juan 192.168.1.2")==null);
        check(LanDiscoveryPolicy.id("_http._tcp.","GBA2APK-1abcdef0")==null);
        String instance="GBA2APK-1abcdef0._gba2apk._tcp.local.";
        String legacyType=instance.substring(instance.indexOf('.')).replace(".local.","");
        check("gba2apk-1abcdef0".equals(LanDiscoveryPolicy.resolvedId(legacyType,"GBA2APK-1abcdef0")));
        check("gba2apk-1abcdef0".equals(LanDiscoveryPolicy.resolvedId("._GBA2APK._TCP.","GBA2APK-1abcdef0")));
        check(LanDiscoveryPolicy.id(legacyType,"GBA2APK-1abcdef0")==null);
        check(LanDiscoveryPolicy.resolvedId(legacyType,"unrelated") == null);
        check(LanDiscoveryPolicy.resolvedId(".._gba2apk._tcp","GBA2APK-1abcdef0") == null);
        check(LanDiscoveryPolicy.resolvedId("evil._gba2apk._tcp","GBA2APK-1abcdef0") == null);
        check(LanDiscoveryPolicy.resolvedId("._gba2apk._tcp.local.","GBA2APK-1abcdef0") == null);
        check(LanDiscoveryPolicy.resolvedId("._gba2apk._udp.","GBA2APK-1abcdef0") == null);
        check(!LanDiscoveryPolicy.port(0)&&!LanDiscoveryPolicy.port(65536)&&LanDiscoveryPolicy.port(1));
        InetAddress local=ip(192,168,1,21);
        check(LanDiscoveryPolicy.peer(local,24,ip(192,168,1,34)));
        check(!LanDiscoveryPolicy.peer(local,24,local));
        check(!LanDiscoveryPolicy.peer(local,24,ip(192,168,1,0)));
        check(!LanDiscoveryPolicy.peer(local,24,ip(192,168,1,255)));
        check(!LanDiscoveryPolicy.peer(local,24,ip(192,168,2,34)));
        check(!LanDiscoveryPolicy.peer(ip(8,8,8,1),24,ip(8,8,8,8)));
        check(!LanDiscoveryPolicy.peer(ip(127,0,0,1),24,ip(127,0,0,2)));
        check(!LanDiscoveryPolicy.peer(ip(224,0,0,1),24,ip(224,0,0,2)));
        check(!LanDiscoveryPolicy.peer(local,0,ip(192,168,1,34)));
        check(LanDiscoveryPolicy.peer(ip(10,0,0,4),31,ip(10,0,0,5)));
        check(LanDiscoveryPolicy.parseIpv4("192.168.1.21").equals(local));
        check(LanDiscoveryPolicy.parseIpv4("192.168.1.256")==null);
        check(LanDiscoveryPolicy.parseIpv4("127.1")==null);
        check(LanDiscoveryPolicy.parseIpv4("HOST.local")==null);
        check(LanDiscoveryPolicy.parseIpv4("192.168.1.-1")==null);
        check(LanDiscoveryPolicy.approved(LanDiscoveryPolicy.approval()));
        check(!LanDiscoveryPolicy.approved(null)&&!LanDiscoveryPolicy.approved(new byte[]{'L','A','N',2}));
        System.out.println("PASS NSD service ID/type, port, private on-link IPv4, numeric manual IP and consent framing");
    }
}
