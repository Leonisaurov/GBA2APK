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
    // observed gestures for its lifetime, even across focus resets.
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
            if(canceled)releaseChord(code,time,false);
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
        if(committed||time<notBefore)return false;
        // If the device delivered UP first, replaying its DOWN later must
        // not revive that already finished gesture.
        lastDown.merge(code,time,Math::max);
        if(chord!=null){releaseChord(code,time,true);return false;}
        // An older delayed UP belongs to a retired gesture, not the current press.
        if(key<0||key!=code||time<downTime)return false;
        boolean accept=!canceled&&downTime==time;
        clear();
        if(accept)committed=true;
        return accept;
    }
    private void releaseChord(int code,long time,boolean fromUp){
        Long heldAt=chord.get(code);
        // A newer UP can retire an earlier press of this button whose UP
        // was lost, but it is never eligible for assignment.
        if(heldAt!=null&&(time==heldAt||(fromUp&&time>heldAt)))chord.remove(code);
        if(chord.isEmpty())chord=null;
    }
    void clear(){key=-1;downTime=0;chord=null;}
    void reset(long uptimeMillis){
        clear();
        notBefore=Math.max(notBefore,uptimeMillis);
    }
    private boolean held(){return key>=0||chord!=null;}
    private boolean holdsOther(int code){
        if(chord==null)return key>=0&&key!=code;
        for(int member:chord.keySet())if(member!=code)return true;
        return false;
    }

    /** Reject chords across Android's key and motion streams, not aliases of one trigger. */
    static final class Mixed {
        private final GamepadCapture keys=new GamepadCapture();
        private final Trigger triggers;
        private final int leftKey,rightKey;
        private boolean ambiguous,committed;
        private long canceledLeftAt=Long.MIN_VALUE,canceledRightAt=Long.MIN_VALUE;
        private long motionCanceledLeftAt=Long.MIN_VALUE,motionCanceledRightAt=Long.MIN_VALUE;
        Mixed(long cutoff,int leftKey,int rightKey){
            this.leftKey=leftKey;this.rightKey=rightKey;
            keys.reset(cutoff);
            triggers=new Trigger(cutoff);
        }
        void reset(long cutoff){
            keys.reset(cutoff);triggers.reset(cutoff);ambiguous=false;
        }
        private void inspect(){
            int held=triggers.held();
            // A chord can already have been rejected within either stream.
            // An alias arriving after its first release must not revive it.
            if(keys.chord!=null||triggers.blocked
                ||((held&Trigger.LEFT)!=0&&keys.holdsOther(leftKey))
                ||((held&Trigger.RIGHT)!=0&&keys.holdsOther(rightKey)))ambiguous=true;
        }
        private int result(int code){
            if(ambiguous){
                // Continue processing releases for the entire rejected chord.
                keys.committed=false;triggers.committed=false;
                if(!keys.held()&&triggers.held()==0)ambiguous=false;
                return -1;
            }
            if(code>=0)committed=true;
            return code;
        }
        private void fenceCanceledAlias(int code,long time,long eventTime,boolean canceled,boolean fromUp){
            if(!canceled)return;
            int side=code==leftKey?Trigger.LEFT:code==rightKey?Trigger.RIGHT:0;
            if(side==0)return;
            boolean matching=keys.key==code&&keys.downTime==time;
            if(!matching){
                // An orphan canceled UP can precede delivery of batched
                // motion from the same trigger. Fence only unseen history:
                // no open capture from another gesture can be invalidated.
                Long seen=keys.lastDown.get(code);
                if(!fromUp||time<keys.notBefore||keys.key==code
                    ||(seen!=null&&time<=seen)||(triggers.held()&side)!=0)return;
            }
            // History can reach the dialog after this KeyEvent. Fence by
            // actual cancellation time, not the start of the digital press.
            long canceledAt=Math.max(time,eventTime);
            if(side==Trigger.LEFT)canceledLeftAt=Math.max(canceledLeftAt,canceledAt);
            if(side==Trigger.RIGHT)canceledRightAt=Math.max(canceledRightAt,canceledAt);
            // Match the beginning of the physical press, not its newest sample.
            // A delayed KeyEvent cannot cancel an analog press that began later.
            if(matching&&triggers.heldAt(side,canceledAt))ambiguous=true;
        }
        void down(int code,long time,int repeats,boolean canceled){
            down(code,time,time,repeats,canceled);
        }
        void down(int code,long time,long eventTime,int repeats,boolean canceled){
            if(committed)return;
            // The digital DOWN may arrive after its analog alias was canceled.
            // Fence its physical start, not when Android delivered the event.
            if(!canceled&&((code==leftKey&&time<=motionCanceledLeftAt)
                ||(code==rightKey&&time<=motionCanceledRightAt)))return;
            fenceCanceledAlias(code,time,eventTime,canceled,false);
            keys.down(code,time,repeats,canceled);
            inspect();result(-1);
        }
        int up(int code,long time,boolean canceled){
            return up(code,time,time,canceled);
        }
        int up(int code,long time,long eventTime,boolean canceled){
            if(committed)return -1;
            inspect();
            fenceCanceledAlias(code,time,eventTime,canceled,true);
            return result(keys.up(code,time,canceled)?code:-1);
        }
        int sample(long time,float left,float right){
            if(committed)return -1;
            inspect();
            int side=triggers.sample(time,time<=canceledLeftAt?Float.NaN:left,
                time<=canceledRightAt?Float.NaN:right);
            inspect();
            return result(side==Trigger.LEFT?leftKey:side==Trigger.RIGHT?rightKey:-1);
        }
        void cancelMotion(long time){cancelMotion(time,Trigger.LEFT|Trigger.RIGHT);}
        void cancelMotion(long time,int axes){
            if(committed)return;
            int heldBefore=triggers.held();
            int held=heldBefore&triggers.cancel(time,axes);
            if(held==0)return;
            if((held&Trigger.LEFT)!=0)motionCanceledLeftAt=time;
            if((held&Trigger.RIGHT)!=0)motionCanceledRightAt=time;
            int keySide=keys.key==leftKey?Trigger.LEFT:keys.key==rightKey?Trigger.RIGHT:0;
            // Android can report a trigger as an axis and a key. Canceling
            // the axis must not let the other lane commit that same press.
            // A digital press that started after the cancel is independent.
            if((held&keySide)!=0&&keys.downTime<=time)ambiguous=true;
            result(-1);
        }
    }

    /** Requires neutral, press and release; a trigger held at open is not captured. */
    static final class Trigger {
        static final int LEFT=1,RIGHT=2;
        private int ready,active,physicalHeld;
        private long leftTime,rightTime;
        private long leftHeldSince,rightHeldSince;
        private long leftCanceledAt=Long.MIN_VALUE,rightCanceledAt=Long.MIN_VALUE;
        private float leftLevel,rightLevel;
        private boolean blocked,committed;
        Trigger(long cutoff){reset(cutoff);}
        void reset(long cutoff){
            ready=active=physicalHeld=0;blocked=false;leftTime=rightTime=cutoff;
            leftLevel=rightLevel=Float.NaN;
        }
        boolean cancel(long eventTime){return cancel(eventTime,LEFT|RIGHT)!=0;}
        int cancel(long eventTime,int axes){
            if(committed)return 0;
            // The two-axis stream retains its atomic cancellation rule.
            // A calibrated one-axis report may cancel only its own side,
            // regardless of newer samples from the other stream.
            if(axes==(LEFT|RIGHT)&&eventTime<Math.max(leftTime,rightTime))return 0;
            int retired=0;
            if((axes&LEFT)!=0&&eventTime>=leftTime&&eventTime>leftCanceledAt){
                retired|=LEFT;
                leftCanceledAt=leftTime=eventTime;
                leftLevel=Float.NaN;
            }
            if((axes&RIGHT)!=0&&eventTime>=rightTime&&eventTime>rightCanceledAt){
                retired|=RIGHT;
                rightCanceledAt=rightTime=eventTime;
                rightLevel=Float.NaN;
            }
            if(retired==0)return 0;
            ready&=~retired;
            active&=~retired;
            physicalHeld&=~retired;
            int neutral=(leftLevel<=.35f?LEFT:0)|(rightLevel<=.35f?RIGHT:0);
            if(physicalHeld==0&&(neutral&ready)==ready)blocked=false;
            return retired;
        }
        private int held(){return physicalHeld;}
        private boolean heldAt(int side,long time){
            return (physicalHeld&side)!=0&&(side==LEFT?leftHeldSince:rightHeldSince)<=time;
        }
        int sample(long time,float left,float right){
            if(committed)return 0;
            // Sources can arrive in different order. Reject stale data only
            // for the trigger that actually recorded a newer sample.
            boolean freshLeft=Float.isFinite(left)&&time>=leftTime&&time>leftCanceledAt;
            boolean freshRight=Float.isFinite(right)&&time>=rightTime&&time>rightCanceledAt;
            if(!freshLeft&&!freshRight)return 0;
            if(freshLeft){leftLevel=left;leftTime=time;}
            if(freshRight){rightLevel=right;rightTime=time;}
            int neutral=(leftLevel<=.35f?LEFT:0)|(rightLevel<=.35f?RIGHT:0);
            int high=(leftLevel>=.55f?LEFT:0)|(rightLevel>=.55f?RIGHT:0);
            int newPresses=high&~physicalHeld;
            if((newPresses&LEFT)!=0)leftHeldSince=leftTime;
            if((newPresses&RIGHT)!=0)rightHeldSince=rightTime;
            physicalHeld=(physicalHeld|high)&~neutral;
            if(blocked){
                if(physicalHeld==0&&(neutral&ready)==ready){blocked=false;ready=neutral;}
                return 0;
            }
            ready|=neutral;
            // A trigger latched above the press threshold stays held until it
            // crosses the lower release threshold, even before it was armed.
            if(physicalHeld==(LEFT|RIGHT)||(active!=0&&(high&~active)!=0)){
                blocked=true;
                active=0;
                return 0;
            }
            if(active!=0&&(active&neutral)!=0){
                committed=true;
                int selected=active;
                active=0;
                return selected;
            }
            if(active==0)active=high&ready;
            return 0;
        }
    }
}
