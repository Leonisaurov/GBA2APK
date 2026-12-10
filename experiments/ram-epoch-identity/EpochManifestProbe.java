package com.gba2apk.game;

import java.io.IOException;
import java.security.SecureRandom;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

public final class EpochManifestProbe {
    static class Stop extends RuntimeException{}
    static Game afterInstall(int image){
        Game g=new Game(new byte[0]);
        g.blockObserver=k->{if(k==EpochBank.key(image)&&g.experimentalRamImage==image)throw new Stop();};
        try{g.stepLogicFrame(300000);throw new AssertionError("missing emitted install");}catch(Stop expected){}
        g.blockObserver=null;
        return g;
    }
    static int runRestoredBody(Game g,int image){
        if(g.experimentalRamImage!=image)throw new AssertionError("wrong installed identity");
        for(int i=0;i<8;i++){
            int pc=g.R[15],key=pc|((g.CPSR&32)>>>5);
            if((pc>>>24)!=3)return g.R[0];
            if(Program.run(g,key)<=0)throw new AssertionError("exact installed code did not run");
        }
        throw new AssertionError("did not return");
    }
    static void refuseLegacy(Game g){
        try{Program.run(g,g.R[15]|((g.CPSR&32)>>>5));throw new AssertionError("legacy dispatched");}
        catch(IllegalStateException e){if(!e.getMessage().contains("sin imagen válida"))throw e;}
    }
    static void refused(EpochSnapshotManifest m,Game live,byte[] token,String reason)throws Exception{
        byte[] before=EpochSnapshotManifest.captureLegacy(live);
        int identity=live.experimentalRamImage,length=live.experimentalRamSize;
        try{m.restoreAuthenticated(live,token);throw new AssertionError("invalid snapshot was accepted");}
        catch(IOException e){if(!e.getMessage().contains(reason))throw e;}
        if(identity!=live.experimentalRamImage||length!=live.experimentalRamSize||
           !Arrays.equals(before,EpochSnapshotManifest.captureLegacy(live)))
            throw new AssertionError("invalid snapshot mutated target");
    }
    public static void run(int expectedB,byte[] key,Path otherEnvelope)throws Exception{
        Game a=afterInstall(1),b=afterInstall(2);
        byte[] payloadA=EpochSnapshotManifest.captureLegacy(a),payloadB=EpochSnapshotManifest.captureLegacy(b);
        EpochSnapshotManifest m=new EpochSnapshotManifest(key);
        byte[] envA=m.capture(a),envB=m.capture(b);
        Game live=new Game(new byte[0]);
        if(expectedB==120)Files.write(otherEnvelope,envA);
        else refused(m,b,Files.readAllBytes(otherEnvelope),"ROM identity");
        m.restoreAuthenticated(live,envA);if(runRestoredBody(live,1)!=9)throw new AssertionError("fresh A");
        m.restoreAuthenticated(live,envB);if(runRestoredBody(live,2)!=expectedB)throw new AssertionError("same-instance B");
        m.restoreAuthenticated(live,envA);if(runRestoredBody(live,1)!=9)throw new AssertionError("same-instance A after B");
        Game freshB=new Game(new byte[0]);m.restoreAuthenticated(freshB,envB);
        if(runRestoredBody(freshB,2)!=expectedB)throw new AssertionError("fresh B");
        Game legacy=afterInstall(2);EpochSnapshotManifest.loadLegacyRevoked(legacy,payloadA);refuseLegacy(legacy);
        EpochSnapshotManifest.loadLegacyRevoked(new Game(new byte[0]),payloadB);
        Game invalidLegacy=afterInstall(2);
        try{EpochSnapshotManifest.loadLegacyRevoked(invalidLegacy,new byte[1]);throw new AssertionError();}
        catch(IOException expected){if(invalidLegacy.experimentalRamImage!=0)throw new AssertionError("failed legacy restore left token");}
        byte[] tampered=envA.clone();tampered[tampered.length-1]^=1;
        refused(m,live,tampered,"authentication");
        tampered=envA.clone();tampered[tampered.length-40]^=1;
        refused(m,live,tampered,"authentication");
        byte[] other=new byte[32];new SecureRandom().nextBytes(other);
        refused(new EpochSnapshotManifest(other),live,envA,"authentication");
        String schema=EpochSnapshotManifest.SCHEMA,rom=Program.ROM_SHA256,idA=EpochBank.descriptor(1);
        refused(m,live,m.encode("old-"+schema,rom,idA,1,payloadA),"schema");
        refused(m,live,m.encode(schema,"different-"+rom,idA,1,payloadA),"ROM identity");
        refused(m,live,m.encode(schema,rom,EpochBank.descriptor(2),1,payloadA),"bank descriptor");
        byte[] badPayload=payloadA.clone();badPayload[badPayload.length-40]^=1;
        refused(m,live,m.encode(schema,rom,idA,1,badPayload),"dañado");
        Game mutilated=afterInstall(1);mutilated.wb(0x03002002,0xff);
        refused(m,live,m.encode(schema,rom,idA,1,EpochSnapshotManifest.captureLegacy(mutilated)),"prepared span invalid");
        Game wrongPC=afterInstall(1);wrongPC.R[15]+=2;
        refused(m,live,m.encode(schema,rom,idA,1,EpochSnapshotManifest.captureLegacy(wrongPC)),"entry/ISA");
        if(expectedB==63)refused(m,live,m.encode(schema,rom,idA,1,payloadB),"entry/ISA");
        System.out.printf("PASS legacy revoke and A/B restore incl B->A; rejection is atomic; B=%d%n",expectedB);
    }
}
