package app.gbamaker.maker;

import java.io.IOException;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

public final class CoverGalleryPlanTest {
    private static void check(boolean value,String detail){if(!value)throw new AssertionError(detail);}
    private static final class Recorder implements CoverGalleryPlan.Events<Integer>{
        final List<String> cards=new ArrayList<>();
        int limits;
        @Override public void throttled(){limits++;}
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
        check(fetched.equals(Collections.singletonList(10))&&limited.cards.size()==6&&limited.limits==1,"429 stops network batch and resolves placeholders");
        Recorder cached=new Recorder();fetched.clear();
        CoverGalleryPlan.load(input,i->i!=0&&i!=4,()->true,source->{
            fetched.add(source);
            if(source==30)throw new CoverGalleryPlan.Throttled();
            return new byte[]{source.byteValue()};
        },cached);
        check(fetched.equals(Arrays.asList(20,30)),"reopening must not download an existing thumbnail");
        check(cached.cards.equals(Arrays.asList("1=20:20","2=30:unavailable","3=40:unavailable","5=60:unavailable")),
            "a provider throttle cannot mark the retained previews unavailable");
        Recorder fullyCached=new Recorder();
        CoverGalleryPlan.load(input,i->false,()->true,source->{throw new AssertionError("cached gallery used network");},fullyCached);
        check(fullyCached.cards.isEmpty(),"cached tiles need no updates");
        AtomicBoolean open=new AtomicBoolean(true);
        Recorder dismissed=new Recorder();fetched.clear();
        CoverGalleryPlan.load(input,open::get,source->{
            fetched.add(source);open.set(false);return new byte[]{1};
        },dismissed);
        check(fetched.equals(Collections.singletonList(10))&&dismissed.cards.isEmpty()&&dismissed.limits==0,"dismissal drops delayed result and cancels later downloads");
        try{
            byte[] header=new byte[192]; header[0xac]='B';header[0xad]='P';header[0xae]='E';header[0xaf]='S';header[0xb2]=(byte)0x96;
            CoverIdentity es=CoverIdentity.read(new java.io.ByteArrayInputStream(header));
            CoverIdentity.Art art=es.art("Pokémon Esmeralda",false);
            check(art.initials.equals("PE")&&art.color==0xff147d58,"exact green PE fallback identity");
        }catch(IOException ex){throw new AssertionError(ex);}
        CoverGalleryPlan.load(Collections.emptyList(),()->true,source->{throw new AssertionError("offline gallery used network");},new Recorder());
        check(CoverGalleryPlan.LOCAL_LABELS.length==3&&new HashSet<>(Arrays.asList(CoverGalleryPlan.LOCAL_LABELS)).size()==3,"three distinct local choices");
        System.out.println("PASS gallery ordered thumbnail bounds, 429, dismissal, no-network green Esmeralda fallback");
    }
}
