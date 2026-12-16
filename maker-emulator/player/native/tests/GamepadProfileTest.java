package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.InputState.*;

public final class GamepadProfileTest {
    private static int checks;
    static void expect(boolean ok) {
        ++checks;
        if(!ok)throw new AssertionError("check "+checks);
    }
    public static void main(String[] args){
        for(int bit:GamepadProfile.TARGETS)expect(GamepadProfile.mapped(bit,B)==bit);
        for(int bad:new int[]{-1,0,3,1023,1024})expect(GamepadProfile.mapped(bad,L)==L);
        expect(GamepadProfile.axis(.04f,-1,1,.05f)==0);
        expect(GamepadProfile.axis(-.5f,-2,1,.01f)==-.25f);
        expect(GamepadProfile.axis(.75f,-2,1,.01f)==.75f);
        expect(GamepadProfile.axis(20,-2,1,.01f)==1);
        expect(GamepadProfile.axis(-20,-2,1,.01f)==-1);
        expect(GamepadProfile.axis(10,0,10,.01f)==1);
        expect(GamepadProfile.axis(15,10,20,.01f)==0);
        // A directional axis spans both sides of center even when Android
        // gives us a nonnegative/raw range instead of a signed range.
        for(float[] range:new float[][]{{0,255},{-255,0},{32,224}}){
            float lo=range[0],hi=range[1],center=(lo+hi)*.5f;
            expect(GamepadProfile.axis(lo,lo,hi,3)==-1);
            expect(GamepadProfile.axis(center,lo,hi,3)==0);
            expect(GamepadProfile.axis(center+2,lo,hi,3)==0);
            expect(GamepadProfile.axis(hi,lo,hi,3)==1);
        }
        InputState rawStick=new InputState();
        rawStick.motion(7,GamepadProfile.axis(0,0,255,3),GamepadProfile.axis(255,0,255,3),0,0);
        expect(rawStick.frame()==(LEFT|DOWN));
        rawStick.motion(7,GamepadProfile.axis(128,0,255,3),GamepadProfile.axis(127,0,255,3),0,0);
        expect(rawStick.frame()==0);
        rawStick.disconnect(7);expect(rawStick.frame()==0);
        expect(GamepadProfile.axis(Float.NaN,-1,1,0)==0);
        expect(GamepadProfile.axis(1,1,1,0)==0);
        expect(GamepadProfile.axis(1,-1,1,Float.NaN)==0);
        InputState input=new InputState();
        input.motion(1,GamepadProfile.axis(.60f,-1,1,.2f),0,0,-1);
        input.key(2,100,GamepadProfile.mapped(SELECT,A));
        input.touch(0,B);
        expect(input.frame()==(RIGHT|UP|SELECT|B));
        input.motion(1,GamepadProfile.axis(.40f,-1,1,.2f),0,0,0);
        expect(input.frame()==(RIGHT|SELECT|B));
        input.disconnect(1);
        expect(input.frame()==(SELECT|B));
        input.key(2,100,0);
        input.touch(0,0);
        expect(input.frame()==0);
        triggerCapabilities();
        directionalCapabilities();
        directionalCalibrationPrecision();
        keySourceOwnership();
        compositeMotionSource();
        compositeDirectionalRange();
        buttonSourceMotion();
        compositeJoystickCancellation();
        bindingDescriptions();
        digitalPadRecognition();
        storedBindingTypes();
        System.out.println("PASS "+checks+" gamepad checks");
    }
    private static void digitalPadRecognition(){
        expect(!GamepadProfile.directionalPad(false,6,()->{throw new AssertionError("not a candidate");}));
        expect(!GamepadProfile.directionalPad(true,6,()->new boolean[6]));
        expect(!GamepadProfile.directionalPad(true,6,()->new boolean[]{true,false,false,false,false,false}));
        expect(GamepadProfile.directionalPad(true,6,()->new boolean[]{true,true,false,false,false,false}));
        expect(GamepadProfile.directionalPad(true,6,()->new boolean[]{false,false,false,true,false,true}));
        expect(!GamepadProfile.directionalPad(true,6,()->new boolean[]{true,true}));
        expect(!GamepadProfile.directionalPad(true,6,()->null));
        expect(!GamepadProfile.directionalPad(true,6,()->{throw new IllegalStateException("device removed");}));
        boolean[] numbered=new boolean[22];
        numbered[6]=true;
        expect(!GamepadProfile.directionalPad(true,22,()->numbered));
        numbered[21]=true;
        expect(GamepadProfile.directionalPad(true,22,()->numbered));
        expect(!GamepadProfile.directionalPad(true,6,()->numbered));
        expect(!GamepadProfile.directionalPad(true,1,()->{throw new AssertionError("impossible probe");}));
        System.out.println("PASS digital pad recognition requires two independent Android button capabilities");
    }
    private static void directionalCalibrationPrecision(){
        // Android exposes floating-point ranges. A finite but noisy sample
        // outside a raw range should saturate, not appear as a center/release.
        float max=Float.MAX_VALUE;
        expect(GamepadProfile.directionalRangeUsable(1,max,0));
        expect(GamepadProfile.axis(-max,1,max,0)==-1);
        expect(GamepadProfile.axis(max,-max,-1,0)==1);

        // The exact midpoint of adjacent floats is not itself a float.
        // Do not round it onto an endpoint and lose a direction.
        float low=1, high=Math.nextUp(low);
        expect(GamepadProfile.directionalRangeUsable(low,high,0));
        expect(GamepadProfile.axis(low,low,high,0)==-1);
        expect(GamepadProfile.axis(high,low,high,0)==1);
        expect(!GamepadProfile.directionalRangeUsable(low,high,high-low));
        expect(GamepadProfile.axis(low,low,high,high-low)==0);

        InputState pad=new InputState();
        pad.motion(3,GamepadProfile.axis(low,low,high,0),0,0,0);
        expect(pad.frame()==LEFT);
        pad.motion(3,GamepadProfile.axis(high,low,high,0),0,0,0);
        expect(pad.frame()==RIGHT);
        pad.cancelMotion(3);expect(pad.frame()==0);
    }
    private static void compositeMotionSource(){
        int joystick=0x01000010,gamepad=0x00000401,mouse=0x00002002;
        int composite=joystick|gamepad;
        String signed="joystick range",raw="composite range",pointer="mouse range";
        expect(GamepadProfile.motionSourceRange(joystick,joystick,gamepad,s->s==joystick?signed:null)==signed);
        expect(GamepadProfile.motionSourceRange(composite,joystick,gamepad,s->s==joystick?signed:null)==signed);
        expect(GamepadProfile.motionSourceRange(composite,joystick,gamepad,s->s==composite?raw:s==joystick?signed:null)==raw);
        expect(GamepadProfile.motionSourceRange(gamepad,joystick,gamepad,s->s==joystick?signed:null)==null);
        expect(GamepadProfile.motionSourceRange(composite,joystick,gamepad,s->s==mouse?pointer:null)==null);
        expect(GamepadProfile.motionSourceRange(joystick|mouse,joystick,gamepad,s->s==joystick?signed:null)==null);
        float[] axis={-1,1,.1f};
        float[] trigger={0,255,3};
        float[] alias={0,100,.1f};
        expect(GamepadProfile.motionSourceRange(composite,joystick,gamepad,s->
            GamepadProfile.preferTriggerRange(s==joystick?trigger:null,s==composite?alias:null,
                r->GamepadProfile.triggerRangeUsable(r[0],r[1],r[2])))==alias);
        float[] chosenAxis=GamepadProfile.motionSourceRange(composite,joystick,gamepad,s->s==joystick?axis:null);
        float[] chosenTrigger=GamepadProfile.motionSourceRange(composite,joystick,gamepad,s->s==joystick?trigger:null);
        InputState state=new InputState();
        state.motionBatch(3,1,n->10,(n,ch)->ch==0?
            GamepadProfile.axis(.8f,chosenAxis[0],chosenAxis[1],chosenAxis[2]):
            GamepadProfile.trigger(210,chosenTrigger[0],chosenTrigger[1],chosenTrigger[2]),1|16,L,R);
        expect(state.frame()==(RIGHT|L));
        state.motionBatch(3,1,n->11,(n,ch)->0,1|16,L,R);
        expect(state.frame()==0);
    }
    private static void compositeDirectionalRange(){
        int joystick=0x01000010,gamepad=0x401,dpad=0x201,mouse=0x2002;
        float[] signed={-1,1,.1f},raw={0,255,3},broken={1,1,0};
        java.util.function.Predicate<float[]> usable=r->GamepadProfile.directionalRangeUsable(r[0],r[1],r[2]);
        for(int source:new int[]{joystick|gamepad,joystick|dpad,joystick|gamepad|dpad}){
            float[] fallback=GamepadProfile.directionalSourceRange(source,joystick,gamepad|dpad,
                s->s==source?broken:s==joystick?signed:null,usable);
            expect(fallback==signed);
            InputState state=new InputState();
            state.motion(7,GamepadProfile.axis(.8f,fallback[0],fallback[1],fallback[2]),0,0,0);
            expect(state.frame()==RIGHT);
            expect(GamepadProfile.directionalSourceRange(source,joystick,gamepad|dpad,
                s->s==source?raw:signed,usable)==raw);
            expect(GamepadProfile.directionalSourceRange(source,joystick,gamepad|dpad,s->broken,usable)==null);
        }
        expect(GamepadProfile.directionalSourceRange(joystick,joystick,gamepad|dpad,s->broken,usable)==null);
        expect(GamepadProfile.directionalSourceRange(joystick|mouse,joystick,gamepad|dpad,
            s->s==joystick?signed:broken,usable)==null);
        expect(GamepadProfile.directionalSourceRange(gamepad,joystick,gamepad|dpad,
            s->s==joystick?signed:broken,usable)==null);
    }
    private static void compositeJoystickCancellation(){
        int joystick=0x01000010,gamepad=0x401,dpad=0x201,mouse=0x2002,touch=0x1002,keyboard=0x101;
        int padSources=gamepad|dpad;
        for(int source:new int[]{joystick,joystick|gamepad,joystick|dpad,joystick|padSources})
            expect(GamepadProfile.joystickMotionSource(source,joystick,padSources));
        InputState input=new InputState();
        input.motionBatch(7,1,i->100,(i,ch)->.8f,1,L,R);
        expect(input.frame()==RIGHT);
        for(int source:new int[]{joystick|mouse,joystick|touch,joystick|keyboard,joystick|gamepad|mouse}){
            expect(!GamepadProfile.joystickMotionSource(source,joystick,padSources));
            if(GamepadProfile.joystickMotionSource(source,joystick,padSources))input.cancelMotion(7,101);
        }
        expect(input.frame()==RIGHT);
        if(GamepadProfile.joystickMotionSource(joystick|dpad,joystick,padSources))input.cancelMotion(7,102);
        expect(input.frame()==0);
    }
    private static void buttonSourceMotion(){
        int gamepad=0x401,dpad=0x201,mouse=0x2002,touch=0x1002;
        expect(GamepadProfile.buttonSourceCarriesMotion(gamepad,gamepad,dpad,true));
        expect(GamepadProfile.buttonSourceCarriesMotion(gamepad|dpad,gamepad,dpad,true));
        expect(!GamepadProfile.buttonSourceCarriesMotion(gamepad,gamepad,dpad,false));
        expect(GamepadProfile.buttonSourceCarriesMotion(dpad,gamepad,dpad,true));
        expect(!GamepadProfile.buttonSourceCarriesMotion(dpad,gamepad,dpad,false));
        expect(!GamepadProfile.buttonSourceCarriesMotion(dpad|mouse,gamepad,dpad,true));
        expect(!GamepadProfile.buttonSourceCarriesMotion(dpad|0x101,gamepad,dpad,true));
        expect(!GamepadProfile.buttonSourceCarriesMotion(mouse,gamepad,dpad,true));
        expect(!GamepadProfile.buttonSourceCarriesMotion(gamepad|mouse,gamepad,dpad,true));
        expect(!GamepadProfile.buttonSourceCarriesMotion(gamepad|touch,gamepad,dpad,true));
    }
    private static void bindingDescriptions(){
        java.util.Map<String,Object> prefs=new java.util.HashMap<>();
        prefs.put("same/105",B);
        prefs.put("same/98",B);
        prefs.put("same/97",B);
        prefs.put("same/96",B);
        prefs.put("same/15",A);
        prefs.put("other/22",B);
        prefs.put("same-other/22",B);
        prefs.put("same//19",B);
        prefs.put("same/099",B);
        prefs.put("same/0",B);
        prefs.put("same/100",""+B);
        prefs.put("same/102",3);
        java.util.function.IntFunction<String> names=code->"botón "+code;
        String first=GamepadProfile.bindingDescription(prefs,"same",B,names);
        expect(first.equals("Personalizado: botón 96, botón 97, botón 98 y 1 más"));
        expect(GamepadProfile.bindingDescription(prefs,"same",A,names).equals("Personalizado: botón 15"));
        expect(GamepadProfile.bindingDescription(prefs,"same",UP,names).isEmpty());
        expect(GamepadProfile.bindingDescription(prefs,"other",B,names).equals("Personalizado: botón 22"));
        expect(GamepadProfile.bindingDescription(prefs,"same",B,names).equals(first)); // new handle, same descriptor
        prefs.keySet().removeIf(k->k.startsWith(GamepadProfile.bindingPrefix("same")));
        expect(GamepadProfile.bindingDescription(prefs,"same",B,names).isEmpty());
        expect(!GamepadProfile.bindingDescription(prefs,"other",B,names).isEmpty());
    }
    private static void storedBindingTypes(){
        java.util.Map<String,Object> prefs=new java.util.HashMap<>();
        prefs.put("same/96","2"); // Restored malformed or obsolete profile representation.
        prefs.put("same/97",L);
        prefs.put("other/96",B);
        java.util.function.Function<String,java.util.function.IntSupplier> read=key->()->
            (int)prefs.getOrDefault(key,0);
        expect(GamepadProfile.storedBinding(read.apply("same/96"),A)==A);
        expect(GamepadProfile.storedBinding(read.apply("same/97"),A)==L);
        expect(GamepadProfile.storedBinding(read.apply("other/96"),A)==B);
        expect(GamepadProfile.storedBinding(read.apply("same/98"),R)==R);
        prefs.put("same/96",B);
        expect(GamepadProfile.storedBinding(read.apply("same/96"),A)==B);
        prefs.put("same/96",3);
        expect(GamepadProfile.storedBinding(read.apply("same/96"),A)==A);
    }
    private static void keySourceOwnership(){
        expect(!GamepadProfile.remappableKey(true,false,false,true)); // composite keyboard arrow
        expect(GamepadProfile.remappableKey(true,true,false,true)); // declared D-pad, gamepad or joystick route
        expect(GamepadProfile.remappableKey(true,true,true,false)); // physical controller button
        expect(GamepadProfile.remappableKey(true,false,true,false)); // compatibility: distinctive pad button
        expect(!GamepadProfile.remappableKey(true,true,false,false)); // media and volume still go to Android
        expect(!GamepadProfile.remappableKey(false,true,false,true)); // ordinary D-pad remote, not a selected pad
        expect(!GamepadProfile.remappableKey(false,false,true,false)); // no gamepad/joystick device
    }
    private static void triggerCapabilities(){
        float[] usable={0,255,3},alias={-1,1,.2f};
        java.util.function.Predicate<float[]> valid=a->GamepadProfile.triggerRangeUsable(a[0],a[1],a[2]);
        expect(GamepadProfile.preferTriggerRange(usable,alias,valid)==usable);
        expect(GamepadProfile.preferTriggerRange(null,alias,valid)==alias);
        for(float[] impossible:new float[][]{{0,0,0},{0,1,1},{0,1,-1},{Float.NaN,1,0},{0,Float.POSITIVE_INFINITY,0}}){
            expect(GamepadProfile.preferTriggerRange(impossible,alias,valid)==alias);
            expect(GamepadProfile.preferTriggerRange(impossible,impossible,valid)==null);
        }
        expect(GamepadProfile.preferTriggerRange(null,null,valid)==null);
        expect(GamepadProfile.trigger(1,0,1,1)==0);
        expect(GamepadProfile.trigger(1,-1,1,.2f)==1);
    }
    private static void directionalCapabilities(){
        expect(!GamepadProfile.directionalRangeUsable(1,1,0));
        expect(!GamepadProfile.directionalRangeUsable(-1,1,1));
        expect(!GamepadProfile.directionalRangeUsable(0,255,130));
        expect(!GamepadProfile.directionalRangeUsable(Float.NEGATIVE_INFINITY,1,0));
        expect(!GamepadProfile.directionalRangeUsable(0,1,-1));
        expect(GamepadProfile.directionalRangeUsable(-2,1,1.2f)); // only negative side travels past flat
        expect(GamepadProfile.directionalRangeUsable(0,255,5));
        InputState input=new InputState();
        input.motionBatch(7,1,i->100,(sample,channel)->1,1,L,R);
        expect(input.frame()==RIGHT);
        boolean available=GamepadProfile.directionalRangeUsable(0,255,130);
        input.motionBatch(7,1,i->101,(sample,channel)->channel==0?
            GamepadProfile.axis(128,0,255,130):-1,(available?1:0)|2,L,R);
        expect(input.held()==(RIGHT|UP)&&input.frame()==(RIGHT|UP));
        input.motionBatch(7,1,i->102,(sample,channel)->0,1,L,R);
        expect(input.frame()==UP);
    }
}
