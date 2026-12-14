package com.gitsnup.mgbaandroid;

import java.util.HashMap;

/** A remap requires a fresh non-repeated down and its exact uncanceled release. */
final class GamepadCapture {
    private int key=-1;
    private long downTime;
    private long notBefore;
    private boolean committed;
    private HashMap<Integer,Long> chord;
    // The chooser admits only Android's gamepad/D-pad key set. Remember
    // delivered initial gestures for its lifetime, even across focus resets.
    private final HashMap<Integer,Long> lastDown=new HashMap<>();
    void down(int code,long time,int repeats,boolean canceled){
        if(committed||time<notBefore)return;
        if(canceled)lastDown.merge(code,time,Math::max);
        else if(repeats==0){
            Long prior=lastDown.get(code);
            if(prior!=null&&time<=prior)return;
            lastDown.put(code,time);
        }
        if(chord!=null){
            if(canceled)releaseChord(code,time);
            else if(repeats==0)chord.merge(code,time,Math::max);
            return;
        }
        if(canceled){
            // Retire only this gesture, not a different button or a newer press.
            if(key==code&&downTime==time)clear();
            return;
        }
        if(repeats!=0||(key>=0&&time<downTime))return;
        if(key>=0&&key!=code){
            // Choosing either member of a chord would assign the wrong button.
            chord=new HashMap<>();
            chord.put(key,downTime);chord.put(code,time);
            key=-1;downTime=0;
        }else{key=code;downTime=time;}
    }
    boolean up(int code,long time,boolean canceled){
        if(chord!=null){releaseChord(code,time);return false;}
        // An older delayed UP belongs to a retired gesture, not the current press.
        if(committed||key<0||key!=code||time<downTime)return false;
        boolean accept=!canceled&&downTime==time;
        clear();
        if(accept)committed=true;
        return accept;
    }
    private void releaseChord(int code,long time){
        chord.remove(code,time);
        if(chord.isEmpty())chord=null;
    }
    void clear(){key=-1;downTime=0;chord=null;}
    void reset(long uptimeMillis){
        clear();
        notBefore=Math.max(notBefore,uptimeMillis);
    }
    /** Requires neutral, press and release; a trigger held at open is not captured. */
    static final class Trigger {
        static final int LEFT=1,RIGHT=2;
        private int ready,active;
        private long leftTime,rightTime,canceledAt=Long.MIN_VALUE;
        private float leftLevel,rightLevel;
        private boolean blocked,committed;
        Trigger(long cutoff){reset(cutoff);}
        void reset(long cutoff){
            ready=active=0;blocked=false;leftTime=rightTime=cutoff;
            leftLevel=rightLevel=Float.NaN;
        }
        void cancel(long eventTime){
            // A queued cancellation predating either newer trigger stream
            // cannot invalidate that newer gesture.
            if(committed||eventTime<=canceledAt||eventTime<Math.max(leftTime,rightTime))return;
            canceledAt=eventTime;
            reset(eventTime);
        }
        int sample(long time,float left,float right){
            if(committed||time<=canceledAt)return 0;
            // Sources can arrive in different order. Reject stale data only
            // for the trigger that actually recorded a newer sample.
            boolean freshLeft=Float.isFinite(left)&&time>=leftTime;
            boolean freshRight=Float.isFinite(right)&&time>=rightTime;
            if(!freshLeft&&!freshRight)return 0;
            if(freshLeft){leftLevel=left;leftTime=time;}
            if(freshRight){rightLevel=right;rightTime=time;}
            int neutral=(leftLevel<=.35f?LEFT:0)|(rightLevel<=.35f?RIGHT:0);
            int high=(leftLevel>=.55f?LEFT:0)|(rightLevel>=.55f?RIGHT:0);
            if(blocked){
                if(high==0&&(neutral&ready)==ready){blocked=false;ready=neutral;}
                return 0;
            }
            ready|=neutral;
            if(high==(LEFT|RIGHT)||(active!=0&&(high&~active)!=0)){
                blocked=true;
                active=0;
                return 0;
            }
            if(active!=0&&(active&neutral)!=0){
                committed=true;
                return active;
            }
            if(active==0)active=high&ready;
            return 0;
        }
    }
}
