package com.gitsnup.mgbaandroid;

/** A remap requires a fresh non-repeated down and its exact uncanceled release. */
final class GamepadCapture {
    private int key=-1;
    private long downTime;
    private boolean committed;
    void down(int code,long time,int repeats,boolean canceled){
        if(committed)return;
        if(canceled){
            // Retire only this gesture, not a different button or a newer press.
            if(key==code&&downTime==time)clear();
            return;
        }
        if(repeats!=0||(key>=0&&time<downTime))return;
        key=code;downTime=time;
    }
    boolean up(int code,long time,boolean canceled){
        // An older delayed UP belongs to a retired gesture, not the current press.
        if(committed||key<0||key!=code||time<downTime)return false;
        boolean accept=!canceled&&downTime==time;
        clear();
        if(accept)committed=true;
        return accept;
    }
    void clear(){key=-1;downTime=0;}
}
