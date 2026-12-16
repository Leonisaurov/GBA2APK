package com.gitsnup.mgbaandroid;

/** Bounds vibration independently from emulation or fast-forward speed. */
final class RumblePulse {
    static final int IGNORE=-1, STOP=0, DURATION_MS=48, REFRESH_MS=32;
    private long last;
    private boolean playing,focused;

    boolean focused(){return focused;}
    /** Returns whether Android has a live pulse to cancel. Selection is independent. */
    boolean focus(boolean enabled){
        focused=enabled;
        return !enabled&&stop();
    }

    int onFrame(int strength,long now){
        if(!focused)return IGNORE;
        int bounded=Math.max(0,Math.min(255,strength));
        if(bounded==0){
            return stop()?STOP:IGNORE;
        }
        if(playing && now>=last && now-last<REFRESH_MS)return IGNORE;
        last=now;
        playing=true;
        return bounded;
    }

    boolean stop(){
        boolean had=playing;
        playing=false;
        return had;
    }
    /** Keep the device identity that the user actually saw in the picker. */
    static final class ControllerChoice {
        private final PadRegistry.Pad offered;
        ControllerChoice(int id,String descriptor,String name){
            offered=new PadRegistry.Pad(id,descriptor,name);
        }
        String label(){return "Mando: "+offered.name;}
        boolean matches(int id,String descriptor,String name){
            return offered.ownsEvent(id,descriptor,name);
        }
    }
    /** One visible picker owns its offered device handles until selected, dismissed or retired. */
    static final class Options {
        static final class Lease {
            private final java.util.Set<Integer> offered=new java.util.HashSet<>();
            Lease(int[] ids){for(int id:ids)offered.add(id);}
        }
        private Lease current;
        Lease open(int[] ids){return current=new Lease(ids);}
        void retire(int id){if(id>=0&&current!=null)current.offered.remove(id);}
        void retireControllers(){if(current!=null)current.offered.removeIf(id->id>=0);}
        void end(Lease lease){if(lease==current)current=null;}
        boolean consume(Lease lease,int id){
            if(lease!=current||lease==null||!lease.offered.contains(id))return false;
            current=null;
            return true;
        }
    }
}
