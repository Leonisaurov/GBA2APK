package com.gba2apk.factory;

public final class FireRedProfileTest {
    public static void main(String[] args) {
        byte[] r=new byte[16*1024*1024];
        r[0xac]='B';r[0xad]='P';r[0xae]='R';r[0xaf]='E';r[0xbc]=1;
        String sig="0133a0e3023c83e2002093e5b810d3e100004fe10f402de90000a0e3b800c3e1";
        for(int i=0;i<sig.length()/2;i++)r[0x248+i]=(byte)Integer.parseInt(sig.substring(2*i,2*i+2),16);
        if(!Factory.matchesFireRedRev1(r))throw new AssertionError("valid fingerprint");
        r[0xbc]=0;
        if(Factory.matchesFireRedRev1(r))throw new AssertionError("incorrect version accepted");
        r[0xbc]=1;r[0x260]^=1;
        if(Factory.matchesFireRedRev1(r))throw new AssertionError("bad instruction prefix accepted");
        System.out.println("PASS FireRed profile: revision and observed signature required");
    }
}
