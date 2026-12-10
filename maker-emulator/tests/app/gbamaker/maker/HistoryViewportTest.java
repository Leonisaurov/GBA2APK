package app.gbamaker.maker;

public final class HistoryViewportTest {
    private static void eq(int expected,int actual){if(expected!=actual)throw new AssertionError(expected+" != "+actual);}
    public static void main(String[]args){
        eq(342,HistoryViewport.scrollY(182,327,15,720)); // same visible row moved down
        eq(134,HistoryViewport.scrollY(612,124,10,720)); // regenerated row moved towards top
        eq(0,HistoryViewport.scrollY(40,3,-12,301));    // first visible row originally below top
        eq(180,HistoryViewport.scrollY(390,-1,0,180));  // deleted anchor clamps to physical end
        eq(145,HistoryViewport.scrollY(145,-1,15,240)); // removed anchor otherwise holds old pixels
        eq(0,HistoryViewport.scrollY(90,40,12,0));      // short list can't scroll
        eq(700,HistoryViewport.scrollY(0,Integer.MAX_VALUE,Integer.MAX_VALUE,700)); // no overflow
        System.out.println("PASS history viewport: regenerated, reordered, deleted and short list anchors");
    }
}
