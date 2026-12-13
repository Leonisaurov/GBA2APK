package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.InputState.*;

public final class GamepadHeldGestureTest {
    private static void require(boolean value,String reason){if(!value)throw new AssertionError(reason);}
    public static void main(String[] args){
        InputState before=new InputState();
        before.key(7,96,A);
        before.disconnect(7);
        before.key(7,96,B);
        before.frame(); // Prove the loss affects held input, not just its latched initial frame.
        before.key(7,96,0); // An old UP had only (device ID,keycode) ownership.
        require(before.held()==0,"old path reproduces releasing the replacement press");

        InputState input=new InputState();
        require(input.hidKey(7,96,100,true,0,false,A),"old gamepad down");
        input.disconnect(7);
        require(!input.hidKey(7,96,100,true,1,false,A)&&input.frame()==0,"retired press cannot repeat after reconnect");
        require(input.hidKey(7,96,201,true,0,false,B),"new mapped press after logical ID reuse");
        input.key(8,32,L);
        require(input.frame()==(B|L),"live inputs before delayed release");
        require(!input.hidKey(7,96,100,false,0,false,0),"old up rejected");
        require(!input.hidKey(7,96,100,true,0,false,A),"earlier down cannot replace newer active press");
        require(input.held()==(B|L)&&input.frame()==(B|L),"delayed old edges preserve replacement and other input");
        require(input.hidKey(7,96,201,false,0,true,0)&&input.held()==L,"exact canceled up still releases its press");

        require(input.hidKey(7,97,300,true,0,false,A),"other code");
        require(input.hidKey(7,96,301,true,0,false,R),"independent button");
        require(input.hidKey(7,96,301,false,0,false,0)&&input.held()==(A|L),"matching release affects only its code");
        input.clear();
        require(!input.hidKey(7,97,300,false,0,false,0),"focus/pause clear retires gamepad ownership");
        require(!input.hidKey(7,97,300,true,2,false,A)&&input.frame()==0,"repeat after clear cannot resurrect a press");
        System.out.println("PASS gamepad held gesture ownership on logically recycled IDs");
    }
}
