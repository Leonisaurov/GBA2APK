#!/usr/bin/env python3
"""Extract the actual two Android callback bodies; replay them on a host JVM with NSD DTOs.

This checks callback policy/state, not Android delivery, timing, Wi-Fi or UI rendering.
"""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE=Path(__file__).resolve().parent
SOURCE=HERE.parents[1]/"player/src/main/java/com/gitsnup/mgbaandroid"


def method(java,name):
    head=f"public void {name}(NsdServiceInfo s){{"
    m=list(re.finditer(re.escape(head),java))
    assert len(m)==1,f"expected sole {name} callback"
    i=m[0].end()
    end=java.index("\n                    }",i)
    return head+java[i:end]+"\n}"


def run():
    src=(SOURCE/"DirectLanPresencePanel.java").read_text()
    found,lost=(method(src,n) for n in ("onServiceFound","onServiceLost"))
    fixture=r'''
package com.gitsnup.mgbaandroid;
import java.util.*;
final class NsdFoundReplay {
    // Simulated DTO only; values include shapes attested in AOSP NsdServiceTest.
    static final String TYPE="_gba2apk-r._tcp";
    static final String ID="0123456789abcdef0123456789abcdef";
    static final String ALIAS="Jugador abcdef";
    static final String NAME="p1-"+ID+"-"+ALIAS;
    static final class NsdServiceInfo{
        final Integer handle;final String name,type;
        NsdServiceInfo(Integer n,String alias,String t){handle=n;name=alias;type=t;}
        Integer getNetwork(){return handle;} String getServiceName(){return name;}
        String getServiceType(){return type;}
    }
    static final class EndPoint {
        final NsdServiceInfo service;EndPoint(NsdServiceInfo s){service=s;}
    }
    final Integer network=71;
    final Map<String,EndPoint> services=new HashMap<>();
    List<LanPresence.Row> rendered=List.of();
    long epoch,now;
    boolean alive=true;
    final LanPresence presence=new LanPresence(new LanPresence.Port(){
        public void start(LanPresence.Mode m,long token){epoch=token;}
        public void stop(long token){services.clear();rendered=List.of();}
    },()->now);
    boolean live(){return alive;}
    void redraw(List<LanPresence.Row> rows){rendered=rows;}
    void start(){ok(presence.consent(LanPresence.Mode.SEARCH,true,true,true),"search lease");}
    @FOUND@
    @LOST@
    static void ok(boolean value,String why){if(!value)throw new AssertionError(why);}
    void none(){ok(rendered.isEmpty()&&services.isEmpty(),"denied candidate rendered a row or became actionable");}
    static NsdFoundReplay browser(){NsdFoundReplay r=new NsdFoundReplay();r.start();return r;}
    public static void main(String[] args){
        // Existing announcement in cache (0), late announcement (~30s),
        // near-end event and exact expired boundary, all with real callback body.
        for(long time:new long[]{0,30_000,59_999})for(String type:new String[]{TYPE+".","."+TYPE,TYPE}){
            NsdFoundReplay r=browser();r.now=time;
            NsdServiceInfo s=new NsdServiceInfo(71,NAME,type);
            r.onServiceFound(s);
            ok(r.rendered.size()==1&&ALIAS.equals(r.rendered.get(0).alias)&&r.services.get(ID).service==s,
               "expected exact admitted row in same scoped Network");
            r.onServiceFound(s);
            ok(r.rendered.size()==1,"duplicate callback added a row");
            r.onServiceLost(s);r.none();
        }
        for(String type:new String[]{null,"","."+TYPE+".",TYPE+".local.",TYPE+"..",TYPE+",_x","_gba2apk-r._udp"," "+TYPE}){
            NsdFoundReplay r=browser();r.onServiceFound(new NsdServiceInfo(71,NAME,type));r.none();
        }
        for(Integer wrong:new Integer[]{null,72}){
            NsdFoundReplay r=browser();r.onServiceFound(new NsdServiceInfo(wrong,NAME,TYPE+"."));r.none();
        }
        for(String bad:new String[]{null,"p1-tooshort",NAME.substring(0,8)+"z"+NAME.substring(9),"p1-"+ID+"-bad*alias"}){
            NsdFoundReplay r=browser();r.onServiceFound(new NsdServiceInfo(71,bad,TYPE+"."));r.none();
        }
        NsdFoundReplay stale=browser();stale.alive=false;stale.onServiceFound(new NsdServiceInfo(71,NAME,TYPE+"."));stale.none();
        NsdFoundReplay expired=browser();expired.now=60_000;
        expired.onServiceFound(new NsdServiceInfo(71,NAME,TYPE+"."));expired.none();
        System.out.println("PASS replay actual Android Found/Lost bodies: three AOSP forms x three lease times; duplicate, unrelated type/Network, malformed alias, stale and expired controls");
    }
}
'''.replace("@FOUND@",found).replace("@LOST@",lost)
    with tempfile.TemporaryDirectory(prefix="maker-found-host-") as dirname:
        root=Path(dirname)
        for f in ("DirectLanRequest.java","DirectLanTls.java","LanPresence.java"):
            shutil.copyfile(SOURCE/f,root/f)
        (root/"NsdFoundReplay.java").write_text(fixture)
        java_home=os.environ.get("JAVA_HOME")
        command=lambda name:str(Path(java_home)/"bin"/name) if java_home else name
        subprocess.run([command("javac"),"-d",str(root),*(str(p) for p in sorted(root.glob("*.java")))],check=True)
        subprocess.run([command("java"),"-cp",str(root),"com.gitsnup.mgbaandroid.NsdFoundReplay"],check=True)


if __name__=="__main__":run()
