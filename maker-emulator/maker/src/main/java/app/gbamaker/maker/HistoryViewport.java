package app.gbamaker.maker;

/** Preserves the visible item's pixel offset across history refresh and removal. */
final class HistoryViewport {
    private HistoryViewport(){}
    static int scrollY(int previous,int anchoredTop,int offset,int max){
        long requested=anchoredTop<0?previous:(long)anchoredTop+offset;
        return (int)Math.max(0,Math.min(Math.max(0,max),requested));
    }
}
