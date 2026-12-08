package com.gba2apk.game;

import java.security.MessageDigest;
import java.util.Arrays;

public final class FragmentedThumbCodeProbe {
    private static final String ID="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static final int S1=0x02000100,S2=0x03000200,P1=0x08000108,P2=0x08000148;
    private static final int[] LO={0xf123}, HI={0xf987,0xcafe,0x55aa,0x4567,0x89ab};
    private static int checks;

    private static void ok(boolean b,String label){
        if(!b)throw new AssertionError(label);
        checks++;
    }

    private static String digest(int... words)throws Exception{
        MessageDigest h=MessageDigest.getInstance("SHA-256");
        for(int w:words){h.update((byte)w);h.update((byte)(w>>>8));}
        StringBuilder s=new StringBuilder();
        for(byte b:h.digest())s.append(String.format("%02x",b&255));
        return s.toString();
    }

    private static int latch(int... words){int w=words[words.length-1];return w|(w<<16);}

    private static FragmentedThumbCode.Signature sig(int site,int src,int dest,int... words)throws Exception{
        return new FragmentedThumbCode.Signature(site,src,dest,words.length,latch(words),digest(words));
    }

    private static FragmentedThumbCode.Ticket begin(FragmentedThumbCode f,int site,int src,int dest,int n){
        FragmentedThumbCode.Ticket t=f.begin(site,3,src,dest,0x8000,n,true);
        ok(t!=null,"exact begin");return t;
    }

    private static void beats(FragmentedThumbCode f,FragmentedThumbCode.Ticket t,int src,int dest,int... words){
        for(int i=0;i<words.length;i++){
            f.invalidate(dest+i*2,1,t);f.invalidate(dest+i*2+1,1,t);
            ok(f.beat(t,src+i*2,dest+i*2,words[i]),"actual ordered write and beat");
        }
    }

    private static void complete(FragmentedThumbCode f,int site,int src,int dest,int... words){
        FragmentedThumbCode.Ticket t=begin(f,site,src,dest,words.length);
        beats(f,t,src,dest,words);
        ok(f.finish(t,src+words.length*2,dest+words.length*2,0,latch(words),true,true),"exact finish");
    }

    private static void deny(Runnable r,String label){
        try{r.run();}catch(IllegalArgumentException expected){checks++;return;}
        throw new AssertionError(label);
    }

    private static void run(int p,int mirror)throws Exception{
        int v=p+mirror, d1=p+mirror,d2=p+2+mirror*2;
        FragmentedThumbCode.Signature lo=sig(P1,S1,d1,LO),hi=sig(P2,S2,d2,HI),
            hiOtherAlias=sig(P2+4,S2,d2+mirror,HI);
        int[] heads={v,4,v+4,2,v+6,2,v+8,2,v+10,2};
        FragmentedThumbCode f=new FragmentedThumbCode(ID,p,12,v,heads,lo,hi,hiOtherAlias);
        ok(!f.check(ID,v,4),"initial blank");
        ok(f.begin(P1,2,S1,d1,0x8000,1,true)==null,"wrong DMA channel");
        ok(f.begin(P1,3,S1,d1,0x8400,1,true)==null,"wrong control");
        ok(f.begin(P1,3,S1,d1,0x8000,0,true)==null,"unknown count");
        ok(f.begin(P1,3,S1,d1,0x8000,1,false)==null,"busy");
        ok(f.begin(P1,3,S1+2,d1,0x8000,1,true)==null,"source mismatch");
        ok(f.begin(P1+4,3,S1,d1,0x8000,1,true)==null,"wrong site");
        ok(f.begin(P1,3,S1,d1+mirror,0x8000,1,true)==null,"physical alias is not raw DMA signature");
        for(boolean reversed:new boolean[]{false,true}){
            f.clear();
            if(reversed)complete(f,P2+4,S2,d2+mirror,HI);
            else complete(f,P1,S1,d1,LO);
            ok(!f.check(ID,v,4),"split BL denied after either lone fragment");
            if(reversed)complete(f,P1,S1,d1,LO);else complete(f,P2,S2,d2,HI);
            ok(f.check(ID,v,4),"both fragments grants exact BL");
            ok(f.check(ID,v+4,2),"continuation");
            ok(!f.check(ID,v+2,2),"BL suffix not a head");
            ok(!f.check(ID,v,2),"BL width exact");
            ok(!f.check(ID,p,4),"physical address not logical key");
            ok(!f.check(ID,v|1,4),"odd PC not key");
            ok(!f.check("f"+ID.substring(1),v,4),"image identity mismatch");
            f.invalidate(p-1+mirror*3,1);f.invalidate(p+12+mirror*3,1);
            ok(f.check(ID,v,4),"unrelated writes do not revoke");
            for(int i=0;i<4;i++){
                f.invalidate(p+mirror*3+i,1);
                ok(!f.check(ID,v,4),"any overwritten byte kills fused BL");
                ok(f.check(ID,v+8,2),"unrelated head remains");
                if(i<2)complete(f,P1,S1,d1,LO);else complete(f,P2,S2,d2,HI);
            }
        }
        FragmentedThumbCode.Ticket t=begin(f,P2,S2,d2,HI.length);
        ok(f.begin(P1,3,S1,d1,0x8000,1,true)==null,"only one active DMA");
        ok(!f.check(ID,v,4),"restarted fragment cannot inherit previous coverage");
        ok(!f.beat(t,S2,d2,HI[0]),"report without actual store lanes fails");
        complete(f,P1,S1,d1,LO);complete(f,P2,S2,d2,HI);
        int[] mutant=HI.clone();mutant[0]^=1;
        t=begin(f,P2,S2,d2,HI.length);beats(f,t,S2,d2,mutant);
        ok(latch(mutant)==latch(HI),"attack control keeps exact final latch");
        ok(!f.finish(t,S2+10,d2+10,0,latch(HI),true,true),"full digest, not last beat");
        ok(!f.check(ID,v,4),"failed digest does not restore old receipt");

        t=begin(f,P2,S2,d2,HI.length);beats(f,t,S2,d2,HI);
        ok(!f.finish(t,S2+10,d2+10,0,latch(HI),false,true),"unknown post-DMA latch");
        t=begin(f,P2,S2,d2,HI.length);beats(f,t,S2,d2,HI);
        ok(!f.finish(t,S2+8,d2+10,0,latch(HI),true,true),"wrong post-DMA SAD");
        t=begin(f,P2,S2,d2,HI.length);beats(f,t,S2,d2,HI);
        ok(!f.finish(t,S2+10,d2+10,0x8000,latch(HI),true,true),"enable did not clear");
        t=begin(f,P2,S2,d2,HI.length);f.abort(t);f.abort(t);
        ok(!f.finish(t,S2+10,d2+10,0,latch(HI),true,true),"abort ticket is permanently invalid");
        t=begin(f,P2,S2,d2,HI.length);f.invalidate(d2,1,t);f.invalidate(d2+1,1);
        ok(!f.beat(t,S2,d2,HI[0]),"foreign write interrupts ticket");
        complete(f,P2,S2,d2,HI);ok(f.check(ID,v,4),"unrelated sealed fragment preserved");
        f.clear();ok(!f.check(ID,v,4),"reset/restore with no provenance");

        FragmentedThumbCode unpinned=new FragmentedThumbCode(ID,p,12,v,heads,
            new FragmentedThumbCode.Signature(P1,S1,d1,LO.length,digest(LO)),
            new FragmentedThumbCode.Signature(P2,S2,d2,HI.length,digest(HI)));
        complete(unpinned,P1,S1,d1,LO);
        t=begin(unpinned,P2,S2,d2,HI.length);beats(unpinned,t,S2,d2,HI);
        ok(!unpinned.finish(t,S2+10,d2+10,0,latch(HI)^1,true,true),"latch must match observed beat without a literal");
        ok(!unpinned.check(ID,v,4),"latch mismatch blocks split BL");
        complete(unpinned,P2,S2,d2,HI);
        ok(unpinned.check(ID,v,4),"digest-only signatures use true bus latch");

        deny(()->new FragmentedThumbCode(ID,p,12,v,heads,lo,lo),"duplicate site");
        deny(()->new FragmentedThumbCode(ID,p,12,v,new int[]{v,4,v+2,2},lo,hi),"overlapping heads");
        deny(()->new FragmentedThumbCode(ID,p,12,v,heads,lo,hiOtherAlias,
            new FragmentedThumbCode.Signature(P2,S2+2,d2,HI.length,hi.lastLatch,digestUnchecked(HI))),"competing donor");
        deny(()->new FragmentedThumbCode(ID,p,12,v+2,heads,lo,hi),"virtual base mismatch");
        int[] partial=Arrays.copyOf(HI,4);
        FragmentedThumbCode.Signature incomplete=sig(P2,S2,d2,partial);
        deny(()->new FragmentedThumbCode(ID,p,12,v,heads,lo,incomplete),"uncovered image bytes");
    }

    private static String digestUnchecked(int[] words){
        try{return digest(words);}catch(Exception e){throw new AssertionError(e);}
    }

    public static void main(String[] args)throws Exception{
        run(0x02003240,0x40000);run(0x03001680,0x8000);
        System.out.println("Fragmented Thumb code: "+checks+" receipt, digest, geometry and revocation checks");
    }
}
