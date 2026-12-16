package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.InputState.*;

/** Android-independent policy for target ordering, analog calibration and validated bindings. */
final class GamepadProfile {
    static final int[] TARGETS={A,B,START,SELECT,L,R,UP,DOWN,LEFT,RIGHT};
    static final String[] LABELS={"A","B","Start","Select","L","R","Arriba","Abajo","Izquierda","Derecha"};

    // Android IDs are session handles, never persisted as binding identities.
    static String bindingPrefix(String descriptor){return descriptor+"/";}
    static String bindingKey(String descriptor,int code){return bindingPrefix(descriptor)+code;}

    static String bindingDescription(java.util.Map<String,?> stored,String descriptor,int target,
                                     java.util.function.IntFunction<String> keyName){
        String prefix=bindingPrefix(descriptor);
        java.util.SortedSet<Integer> codes=new java.util.TreeSet<>();
        for(java.util.Map.Entry<String,?> entry:stored.entrySet()){
            if(!Integer.valueOf(target).equals(entry.getValue())||!entry.getKey().startsWith(prefix))continue;
            String suffix=entry.getKey().substring(prefix.length());
            try{
                int code=Integer.parseInt(suffix);
                if(code>0&&Integer.toString(code).equals(suffix))codes.add(code);
            }catch(NumberFormatException malformed){/* not a canonical binding key */}
        }
        StringBuilder text=new StringBuilder();
        int count=0;
        for(int code:codes){
            String label=keyName.apply(code);
            if(label==null||label.isEmpty())continue;
            if(count<3)text.append(count==0?"Personalizado: ":", ").append(label);
            count++;
        }
        if(count>3)text.append(" y ").append(count-3).append(" más");
        return text.toString();
    }

    static int storedBinding(java.util.function.IntSupplier read,int fallback){
        try{return mapped(read.getAsInt(),fallback);}
        catch(ClassCastException malformed){return fallback;}
    }
    static int mapped(int stored,int fallback) {
        for(int bit:TARGETS)if(stored==bit)return bit;
        return fallback;
    }
    /** A physical D-pad-only HID is a pad only with independent gamepad button capabilities. */
    static boolean directionalPad(boolean candidate,int expectedButtons,java.util.function.Supplier<boolean[]> inspectButtons){
        if(!candidate||expectedButtons<2)return false;
        final boolean[] buttons;
        try{buttons=inspectButtons.get();}
        catch(RuntimeException vanished){return false;} // Android can retire the handle during the query.
        if(buttons==null||buttons.length!=expectedButtons)return false;
        int found=0;
        for(boolean button:buttons)if(button&&++found==2)return true;
        return false;
    }
    // D-pad key codes are also emitted by keyboards. A composite device's
    // gamepad capability does not make its keyboard-source arrows remappable.
    static boolean remappableKey(boolean pad,boolean controllerSource,boolean gamepadKey,boolean directionalKey) {
        return pad&&(gamepadKey||(controllerSource&&directionalKey));
    }
    static boolean buttonSourceCarriesMotion(int source,int gamepad,int dpad,boolean calibrated){
        return calibrated&&((source&gamepad)==gamepad||source==dpad)&&(source&~(gamepad|dpad))==0;
    }
    static boolean joystickMotionSource(int source,int joystick,int otherPadSources){
        return (source&joystick)==joystick&&(source&~(joystick|otherPadSources))==0;
    }
    static <T> T motionSourceRange(int source,int joystickSource,int otherPadSources,
                                      java.util.function.IntFunction<T> exactLookup){
        T exact=exactLookup.apply(source);
        if(exact!=null||source==joystickSource)return exact;
        // Android's lookup requires an exact source. Accept the joystick's
        // own calibration for a joystick + gamepad/D-pad report, never for
        // unrelated sources such as a composite pointer.
        if(!joystickMotionSource(source,joystickSource,otherPadSources))return null;
        return exactLookup.apply(joystickSource);
    }
    static <T> T directionalSourceRange(int source,int joystickSource,int otherPadSources,
                                         java.util.function.IntFunction<T> exactLookup,
                                         java.util.function.Predicate<T> usable){
        return motionSourceRange(source,joystickSource,otherPadSources,candidate->{
            T range=exactLookup.apply(candidate);
            // Unusable exact metadata is absent. In a composite HID report
            // it must not mask a valid range declared for the joystick alone.
            return range!=null&&usable.test(range)?range:null;
        });
    }
    static boolean triggerRangeUsable(float min,float max,float flat) {
        return Float.isFinite(min)&&Float.isFinite(max)&&Float.isFinite(flat)
            &&flat>=0&&(double)max-min>flat;
    }
    static <T> T preferTriggerRange(T primary,T alias,java.util.function.Predicate<T> usable){
        if(primary!=null&&usable.test(primary))return primary;
        return alias!=null&&usable.test(alias)?alias:null;
    }
    /** Android shoulder axes are released at their reported minimum. */
    static float trigger(float v,float min,float max,float flat) {
        if(!Float.isFinite(v)||!triggerRangeUsable(min,max,flat))return 0;
        double travel=(double)v-min,span=(double)max-min;
        if(travel<=flat)return 0;
        return (float)Math.min(1,travel/span);
    }
    static boolean directionalRangeUsable(float min,float max,float flat) {
        if(!Float.isFinite(min)||!Float.isFinite(max)||!Float.isFinite(flat)||flat<0||min>=max)return false;
        double center=axisCenter(min,max);
        return Math.max(max-center,center-min)>flat;
    }
    private static double axisCenter(float min,float max){
        return min<0&&max>0?0:((double)min+max)*.5;
    }
    static float axis(float v,float min,float max,float flat) {
        if(!Float.isFinite(v)||!Float.isFinite(min)||!Float.isFinite(max)||
           !Float.isFinite(flat)||min>=max||flat<0)return 0;
        // Signed axes use the reported zero. Zero is not a neutral
        // position when it is an endpoint of a raw directional range.
        // Widen before calculating the midpoint and delta: a float midpoint
        // can land on an endpoint, and a finite sample can overflow on subtraction.
        double center=axisCenter(min,max);
        double delta=v-center;
        if(Math.abs(delta)<=flat)return 0;
        double span=delta>0?max-center:center-min;
        if(span<=flat)return 0;
        return (float)Math.max(-1,Math.min(1,delta/span));
    }
}
