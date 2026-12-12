package app.gbamaker.maker;

import java.io.IOException;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

public final class CoverGalleryPlanTest {
    private static void check(boolean value,String detail){if(!value)throw new AssertionError(detail);}
    private static final class Recorder implements CoverGalleryPlan.Events<Integer>{
        final List<String> cards=new ArrayList<>();
        @Override public void ready(int i,Integer source,byte[] png){cards.add(i+"="+source+":"+png[0]);}
        @Override public void unavailable(int i,Integer source){cards.add(i+"="+source+":unavailable");}
    }
    public static void main(String[] args){
        List<Integer> input=Arrays.asList(10,20,30,40,50,60,70);
        List<Integer> fetched=new ArrayList<>();
        Recorder mixed=new Recorder();
        CoverGalleryPlan.load(input,()->true,source->{
            fetched.add(source);
            if(source==20)throw new IOException("broken thumb");
            return new byte[]{source.byteValue()};
        },mixed);
        check(fetched.equals(Arrays.asList(10,20,30,40,50,60)),"network bounded and ordered");
        check(mixed.cards.equals(Arrays.asList("0=10:10","1=20:unavailable","2=30:30","3=40:40","4=50:50","5=60:60")),
            "failed tile does not hide other selectables or shuffle images");
        Recorder limited=new Recorder();fetched.clear();
        CoverGalleryPlan.load(input,()->true,source->{
            fetched.add(source);throw new CoverGalleryPlan.Throttled();
        },limited);
        check(fetched.equals(Collections.singletonList(10))&&limited.cards.size()==6,"429 stops network batch and resolves placeholders");
        byte[][] previews={new byte[]{1},null,null,new byte[]{4},null,new byte[]{6},null};
        boolean[] unavailable={false,false,true,false,false,false,false};
        BitSet loadMissing=CoverGalleryPlan.pending(previews,unavailable);
        check(loadMissing.equals(BitSet.valueOf(new long[]{18})),"only missing + unresolved within result limit");
        Recorder restored=new Recorder();fetched.clear();
        CoverGalleryPlan.load(input,loadMissing::get,()->true,source->{
            fetched.add(source);
            if(source==20)throw new IOException("offline");
            return new byte[]{source.byteValue()};
        },restored);
        check(fetched.equals(Arrays.asList(20,50)),"reopened gallery never fetches existing thumbnails");
        check(restored.cards.equals(Arrays.asList("1=20:unavailable","4=50:50")),
            "offline callback never relabels a saved selectable preview; original tile indexes preserved");
        Recorder missingLimited=new Recorder();fetched.clear();
        CoverGalleryPlan.load(input,loadMissing::get,()->true,source->{
            fetched.add(source);throw new CoverGalleryPlan.Throttled();
        },missingLimited);
        check(fetched.equals(Collections.singletonList(20))&&
            missingLimited.cards.equals(Arrays.asList("1=20:unavailable","4=50:unavailable")),
            "429 resolves only requested placeholders, never cached ready/failed tiles");
        byte[][] cachedOnly={new byte[]{1},new byte[]{2},new byte[]{3}};
        BitSet none=CoverGalleryPlan.pending(cachedOnly,new boolean[3]);
        Recorder fullyRestored=new Recorder();
        CoverGalleryPlan.load(input.subList(0,3),none::get,()->true,
            source->{throw new AssertionError("fully restored gallery reached network");},fullyRestored);
        check(none.isEmpty()&&fullyRestored.cards.isEmpty(),"fully cached reopening leaves cards untouched");
        AtomicBoolean open=new AtomicBoolean(true);
        Recorder dismissed=new Recorder();fetched.clear();
        CoverGalleryPlan.load(input,open::get,source->{
            fetched.add(source);open.set(false);return new byte[]{1};
        },dismissed);
        check(fetched.equals(Collections.singletonList(10))&&dismissed.cards.isEmpty(),"dismissal drops delayed result and cancels later downloads");
        try{
            byte[] header=new byte[192]; header[0xac]='B';header[0xad]='P';header[0xae]='E';header[0xaf]='S';header[0xb2]=(byte)0x96;
            CoverIdentity es=CoverIdentity.read(new java.io.ByteArrayInputStream(header));
            CoverIdentity.Art art=es.art("Pokémon Esmeralda",false);
            check(art.initials.equals("PE")&&art.color==0xff147d58,"exact green PE fallback identity");
        }catch(IOException ex){throw new AssertionError(ex);}
        CoverGalleryPlan.load(Collections.emptyList(),()->true,source->{throw new AssertionError("offline gallery used network");},new Recorder());
        check(CoverGalleryPlan.LOCAL_LABELS.length==3&&new HashSet<>(Arrays.asList(CoverGalleryPlan.LOCAL_LABELS)).size()==3,"three distinct local choices");
        System.out.println("PASS gallery ordered thumbnail bounds, 429, cached re-open and dismissal, no-network green Esmeralda fallback");
    }
}
