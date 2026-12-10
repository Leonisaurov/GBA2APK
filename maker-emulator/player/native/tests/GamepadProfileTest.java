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
        System.out.println("PASS "+checks+" gamepad checks");
    }
}
