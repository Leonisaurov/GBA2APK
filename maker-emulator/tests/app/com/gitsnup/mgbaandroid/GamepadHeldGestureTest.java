package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.InputState.*;

public final class GamepadHeldGestureTest {
    private static void require(boolean value,String reason){if(!value)throw new AssertionError(reason);}
    public static void main(String[] args){
        sequentialOpposingDpadTaps();
        disabledPadKeys();
        releaseBeforeDown();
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
        sharedButtonAtDisconnect();
        canceledHidEdge();
        staleInitialDownAfterDetach();
        exactBoundaryReplayAfterDetach();
        repeatedCompletedDown();
        touchAfterPadDetach();
        replacementDownAfterMissingUp();
        fallbackReplacementAfterMissingHidUp();
        releaseWithoutSourceOrMapping();
        fallbackDownDuringOwnedGesture();
        untaggedKeyAfterDisconnectOrFocus();
        fallbackDownRecognizedAsHidAtRelease();
        completedGestureDoesNotCrossClassification();
        fallbackTapOverlappingHeldPad();
        System.out.println("PASS gamepad held gesture ownership on logically recycled IDs");
    }
    private static void sharedButtonAtDisconnect(){
        InputState input=new InputState();
        input.hidKey(4,96,10,true,0,false,A);
        require(input.frame()==A,"first pad holds A across a previous frame");
        input.hidKey(5,96,20,true,0,false,A);
        input.hidKey(5,96,20,false,0,false,A);
        input.disconnect(4);
        require(input.held()==0&&input.frame()==A,"surviving pad's short overlapping press is owned by that pad");
        require(input.frame()==0,"short press appears just once");

        input.hidKey(4,96,30,true,0,false,A);
        require(input.frame()==A,"first pad still works");
        input.hidKey(5,96,40,true,0,false,A);
        input.hidKey(5,96,40,false,0,false,A);
        input.disconnect(5);
        input.disconnect(4);
        require(input.frame()==0,"retired pad must not leak its overlapping edge");

        input.hidKey(4,97,50,true,0,false,LEFT);
        require(input.frame()==LEFT,"first pad holds left");
        input.hidKey(5,97,60,true,0,false,LEFT);
        input.key(6,24,RIGHT);
        input.hidKey(5,97,60,false,0,false,LEFT);
        input.disconnect(4);
        require(input.frame()==RIGHT,"conflict clears the pending overlapping direction");
        input.clear();
        input.hidKey(4,97,61,true,0,false,LEFT);
        require(input.frame()==LEFT,"prior directional frame");
        input.hidKey(5,97,62,true,0,false,LEFT);
        input.hidKey(5,97,62,false,0,false,LEFT);
        input.disconnect(4);
        input.key(6,24,RIGHT);
        require(input.frame()==RIGHT,"old overlapping direction cannot suppress new opposite direction");
        input.clear();
        input.touch(1,B);
        require(input.frame()==B,"touch remains active");
        input.hidKey(5,97,70,true,0,false,B);
        input.hidKey(5,97,70,false,0,false,B);
        input.cancelTouch();
        require(input.frame()==B&&input.frame()==0,"touch cancel cannot discard a surviving physical press");
    }
    private static void canceledHidEdge(){
        InputState input=new InputState();
        input.hidKey(7,96,100,true,0,false,A);
        input.hidKey(7,97,101,true,0,false,B);
        input.hidKey(7,97,101,false,0,false,0);
        input.hidKey(7,96,100,false,0,true,0);
        require(input.frame()==B&&input.frame()==0,
            "canceled gesture must not reach the frame or erase another pulse from the same pad");
        input.hidKey(7,96,102,true,0,false,A);
        input.hidKey(7,96,102,false,0,false,0);
        input.hidKey(7,96,103,true,0,false,A);
        input.hidKey(7,96,103,false,0,true,0);
        require(input.frame()==A&&input.frame()==0,"canceled press preserves earlier completed press of same key");
        input.hidKey(7,96,104,true,0,false,A);
        require(input.frame()==A,"held press was already delivered");
        input.hidKey(7,96,104,false,0,true,0);
        require(input.frame()==0,"cancel after delivery releases without another edge");
        input.hidKey(7,96,105,true,0,false,A);
        input.hidKey(7,97,106,true,0,false,A);
        input.hidKey(7,96,105,false,0,true,0);
        input.hidKey(7,97,106,false,0,false,0);
        require(input.frame()==A&&input.frame()==0,"same-bit remap still respects exact gesture ownership");
    }
    private static void exactBoundaryReplayAfterDetach(){
        InputState s=new InputState();
        require(s.hidKey(7,96,120,true,0,false,A),"old physical DOWN already observed");
        require(s.fallbackKey(7,97,120,B)&&s.fallbackKey(7,97,120,0),"second edge already completed via fallback lane");
        require(s.hidKey(8,96,118,true,0,false,L),"independent controller remains held");
        s.disconnect(7,120);
        require(s.held()==L,"disconnect releases both old lanes");
        require(!s.hidKey(7,96,120,true,0,false,A),"exact old DOWN replayed at retirement millisecond");
        require(!s.hidKey(7,97,120,true,0,false,B),"completed fallback DOWN replayed as HID");
        require(s.fallbackKey(7,98,120,R),"different physical key with equal timestamp is not a replay");
        require(s.frame()==(L|R),"only current input reaches GBA");
        require(s.hidKey(7,96,121,true,0,false,A),"later real press of the same button remains valid");
        require(!s.hidKey(7,96,120,false,0,false,0)&&s.frame()==(A|L|R),
            "old UP rejected without changing replacement");
    }

    private static void staleInitialDownAfterDetach(){
        InputState s=new InputState();
        s.hidKey(7,96,100,true,0,false,A);
        require(s.frame()==A,"old controller press started normally");
        s.disconnect(7,120);
        require(!s.hidKey(7,97,110,true,0,false,B)&&s.frame()==0,
            "queued initial DOWN predating retirement must not reach replacement");
        require(s.hidKey(8,97,110,true,0,false,B)&&s.frame()==B,
            "retirement never affects a different controller");
        s.key(7,96,L);
        require(s.frame()==(B|L),"ordinary keyboard path unaffected");
        s.key(7,96,0);
        require(s.hidKey(7,97,120,true,0,false,A)&&s.frame()==(A|B),
            "equal-millisecond replacement press remains possible");
        require(!s.hidKey(7,97,110,false,0,false,B)&&s.held()==(A|B),
            "retired release still cannot end the replacement press");
        s.disconnect(7,130);
        require(!s.hidKey(7,97,121,true,0,false,A)&&s.frame()==B,
            "new retirement supersedes earlier cutoff");
        require(s.hidKey(7,97,131,true,0,false,A)&&s.frame()==(A|B),
            "later fresh press reaches replacement");
        s.clear();
        require(!s.hidKey(7,97,122,true,0,false,A)&&s.frame()==0,
            "focus reset must not erase the device retirement fence");
        require(s.hidKey(7,97,134,true,0,false,A)&&s.frame()==A,"fresh event works after focus reset");
    }
    private static void repeatedCompletedDown(){
        InputState s=new InputState();
        s.hidKey(7,96,100,true,0,false,A);
        s.hidKey(7,96,100,false,0,false,A);
        require(s.frame()==A&&s.frame()==0,"ordinary completed tap reaches exactly one frame");
        require(!s.hidKey(7,96,100,true,0,false,A)&&s.frame()==0,"duplicate completed DOWN cannot produce a ghost tap");
        require(s.hidKey(8,96,100,true,0,false,B)&&s.hidKey(7,97,100,true,0,false,L),
            "another pad or another key does not inherit completion cutoff");
        require(s.frame()==(B|L),"independent inputs still work");
        s.hidKey(7,96,101,true,0,false,A);
        s.hidKey(7,96,101,false,0,true,A);
        require(!s.hidKey(7,96,101,true,0,false,A)&&s.frame()==(B|L),
            "completed canceled gesture cannot restart itself");
        s.clear();
        require(!s.hidKey(7,96,100,true,0,false,A)&&s.frame()==0,"older press after UI clear cannot regress completion");
        require(s.hidKey(7,96,102,true,0,false,A)&&s.frame()==A,"genuinely newer press remains usable");
    }
    private static void releaseWithoutSourceOrMapping(){
        InputState legacy=new InputState();
        legacy.hidKey(7,96,100,true,0,false,A);
        legacy.frame();
        legacy.key(7,96,0); // ACTION_UP fell back to keyboard after HID metadata disappeared.
        require(legacy.held()==0,"legacy path loses fresh physical press on stale UP");
        legacy.hidKey(7,97,101,true,0,false,B);
        legacy.frame();
        // A source-less UP with no fallback mapping was ignored altogether.
        require(legacy.frame()==B,"legacy zero-fallback route leaves a remapped button held");

        InputState s=new InputState();
        s.hidKey(7,96,200,true,0,false,A);
        s.key(8,32,R);
        require(s.frame()==(A|R),"fresh pad and keyboard held");
        require(s.consumeHeldHidRelease(7,96,100,true)&&s.frame()==(A|R),"old UP stays consumed without clearing fresh press");
        require(s.consumeHeldHidRelease(7,96,200,false)&&s.frame()==R,"exact source-less UP clears original mapping");
        require(!s.consumeHeldHidRelease(8,32,100,false),"unrelated keyboard still gets its own UP");
        s.key(8,32,0);
        require(s.frame()==0,"keyboard release works normally");

        // A remapped key with no default mapping may release without a descriptor.
        s.hidKey(7,97,201,true,0,false,B);
        require(s.consumeHeldHidRelease(7,97,201,false)&&s.frame()==B&&s.frame()==0,
            "matching source-less tap survives exactly once");
        s.hidKey(7,97,202,true,0,false,B);
        require(s.consumeHeldHidRelease(7,97,202,true)&&s.frame()==0,
            "matching canceled source-less release never leaks provisional edge");
        s.hidKey(7,97,203,true,0,false,B);
        s.disconnect(7,204);
        require(!s.consumeHeldHidRelease(7,97,203,false)&&s.frame()==0,
            "detach retires mapping, edge and exact ownership");
    }
    private static void untaggedKeyAfterDisconnectOrFocus(){
        InputState s=new InputState();
        require(s.hidKey(7,96,100,true,0,false,B)&&s.frame()==B,"old remapped pad was recognized");
        s.disconnect(7,120);
        require(!s.consumeHeldHidFallbackDown(7,96,100,0,false),"old pad no longer owns the gesture");
        require(!s.fallbackKey(7,96,100,A)&&s.frame()==0,"source-less old DOWN cannot become a keyboard tap");
        require(s.fallbackKey(8,96,100,L)&&s.frame()==L,"retirement does not fence another keyboard");
        require(s.fallbackKey(7,96,120,R)&&s.frame()==(R|L),"same-millisecond new device input remains usable");
        require(!s.fallbackKey(7,96,100,0)&&s.frame()==(R|L),"abandoned source-less UP cannot stop a new key");
        require(s.fallbackKey(7,96,120,0)&&s.frame()==L,"fresh keyboard releases normally");
        s.clearAt(140);
        require(!s.fallbackKey(7,96,139,A)&&!s.fallbackKey(8,96,140,L)&&s.frame()==0,
            "queued and boundary-equal fallback events cannot leak across focus reset");
        require(s.fallbackKey(8,96,141,L)&&s.fallbackKey(7,96,142,A)&&s.frame()==(L|A),
            "fresh keyboard input works after refocus for both devices");
        require(!s.fallbackKey(8,96,132,0)&&s.frame()==(L|A),"old fallback release cannot affect refocused keys");
        require(s.fallbackKey(8,96,141,0)&&s.frame()==A,"refocused keyboard release survives the fence");
    }
    private static void fallbackDownRecognizedAsHidAtRelease(){
        InputState s=new InputState();
        s.touch(1,L);
        require(s.fallbackKey(7,96,100,A)&&s.fallbackKey(8,96,101,R),"fallback and independent keyboard");
        require(s.frame()==(A|L|R),"initial source-less button reached the game");
        require(!s.hidKey(7,96,100,true,0,false,B)&&s.frame()==(A|L|R),
            "metadata changing mid-gesture must not silently remap the held button");
        require(s.consumeOwnedRelease(7,96,99,false)&&s.frame()==(A|L|R),
            "a stale HID-classified UP is consumed without clearing the fallback gesture");
        require(s.consumeOwnedRelease(7,96,100,false)&&s.frame()==(L|R),
            "matching HID-classified UP clears original fallback gesture");
        require(s.fallbackKey(7,96,110,A)&&s.frame()==(A|L|R),"fresh fallback press at same address");
        require(s.hidKey(7,96,111,true,0,false,B)&&s.frame()==(B|L|R),
            "genuinely new HID gesture still uses remapping");
        require(s.consumeOwnedRelease(7,96,110,false)&&s.frame()==(B|L|R),
            "former fallback release cannot clear new HID press");
        require(s.consumeOwnedRelease(7,96,111,false)&&s.frame()==(L|R),"new HID releases normally");
        require(s.fallbackKey(7,96,120,A),"device optionally starts in fallback again");
        s.disconnect(7,121);
        require(!s.hidKey(7,96,120,false,0,false,0)&&s.frame()==(L|R),"device retirement clears fallback owner");
        require(s.fallbackKey(7,96,121,A)&&s.frame()==(A|L|R),"replacement pad works");
        s.clearAt(122);
        require(!s.consumeOwnedRelease(7,96,121,false)&&s.frame()==0,"focus resets fallback owner");
    }
    private static void completedGestureDoesNotCrossClassification(){
        InputState s=new InputState();
        require(s.fallbackKey(7,96,100,A)&&s.fallbackKey(7,96,100,0),
            "one complete source-less gesture");
        require(s.frame()==A&&s.frame()==0,"ordinary fallback tap stays exactly one frame");
        require(!s.hidKey(7,96,100,true,0,false,B)&&s.frame()==0,
            "completed fallback DOWN cannot replay as a remapped controller press");
        require(!s.fallbackKey(7,96,100,A)&&s.frame()==0,
            "completed fallback DOWN cannot replay without metadata either");
        require(s.hidKey(7,96,110,true,0,false,B)&&s.hidKey(7,96,110,false,0,false,0),
            "fresh controller gesture with the same key remains valid");
        require(s.frame()==B&&s.frame()==0,"fresh controller tap lasts exactly one frame");
        require(!s.fallbackKey(7,96,110,A)&&s.frame()==0,
            "completed HID DOWN cannot replay with missing metadata");
        s.disconnect(7,120);
        require(!s.fallbackKey(7,96,120,A,1)&&s.frame()==0,"orphan repeat cannot start a replacement gesture");
        require(s.fallbackKey(7,96,120,A)&&s.frame()==A,"recycled device can start its own gesture");
    }
    private static void fallbackTapOverlappingHeldPad(){
        InputState s=new InputState();
        s.hidKey(7,96,100,true,0,false,A);
        require(s.frame()==A,"first pad holds A in an earlier frame");
        require(s.fallbackKey(8,96,110,A)&&s.consumeOwnedRelease(8,96,110,false),
            "independent pad taps A before Android supplies its metadata");
        s.disconnect(7,120);
        require(s.held()==0&&s.frame()==A&&s.frame()==0,
            "the independent short fallback tap reaches exactly one frame");

        s.hidKey(7,96,130,true,0,false,A);
        s.frame();
        s.fallbackKey(8,96,140,A);
        require(s.consumeOwnedRelease(8,96,140,true),"owner retires a canceled fallback tap");
        s.disconnect(7,150);
        require(s.frame()==0,"cancellation revokes this overlapping fallback edge");

        s.fallbackKey(8,96,160,A);
        require(s.consumeOwnedRelease(8,96,160,true)&&s.frame()==0,
            "canceled non-overlapping fallback gesture does not leave a pulse either");
        require(s.fallbackKey(8,96,161,A)&&s.consumeOwnedRelease(8,96,161,false),
            "fresh normal gesture follows the cancellation");
        require(s.frame()==A&&s.frame()==0,"fresh gesture remains exactly one frame");

        s.hidKey(7,97,180,true,0,false,LEFT);
        s.frame();
        s.fallbackKey(8,96,181,LEFT);
        s.consumeOwnedRelease(8,96,181,false);
        s.disconnect(7,190);
        s.hidKey(9,96,191,true,0,false,RIGHT);
        require(s.frame()==RIGHT,"an overlapped fallback direction cannot mask a live opposite");
    }
    private static void fallbackDownDuringOwnedGesture(){
        InputState old=new InputState();
        old.hidKey(7,96,101,true,0,false,B);
        old.frame();
        old.key(7,96,A); // A source-less repeat was routed through keyboard fallback.
        require(old.frame()==A,"legacy fallback overwrites the held remap with the default button");

        InputState s=new InputState();
        s.hidKey(7,96,101,true,0,false,B);
        s.key(8,32,L);
        require(s.frame()==(B|L),"pad and keyboard held");
        require(s.consumeHeldHidFallbackDown(7,96,101,0,false)&&s.frame()==(B|L),
            "source-less repeat must not change the active mapping");
        require(s.consumeHeldHidFallbackDown(7,96,100,0,true)&&s.frame()==(B|L),
            "older canceled DOWN cannot steal the current gesture");
        require(s.consumeHeldHidFallbackDown(7,96,101,0,true)&&s.frame()==L,
            "exact canceled DOWN retires the owned gesture even with no fallback mapping");
        require(!s.consumeHeldHidFallbackDown(8,32,101,0,false),"normal keyboard still handled independently");
        s.key(8,32,0);
        require(s.frame()==0,"keyboard releases normally");

        s.hidKey(7,97,103,true,0,false,R);
        require(s.consumeHeldHidFallbackDown(7,97,103,0,true)&&s.frame()==0,
            "exact cancellation before first frame revokes the provisional pulse");
        require(!s.consumeHeldHidFallbackDown(7,97,103,0,false),"nothing left to consume after release");
        require(s.hidKey(7,97,104,true,0,false,R)&&s.frame()==R,"next real HID gesture still accepted");
    }
    private static void fallbackReplacementAfterMissingHidUp(){
        InputState s=new InputState();
        require(s.hidKey(7,96,101,true,0,false,B)&&s.frame()==B,"original remapped press");
        require(s.consumeHeldHidFallbackDown(7,96,201,1,false)&&s.frame()==B,
            "orphan source-less repeat with newer downTime cannot replace an active mapping");
        require(!s.consumeHeldHidFallbackDown(7,96,202,0,false),
            "new source-less initial DOWN must retire a HID press whose UP was lost");
        require(s.fallbackKey(7,96,202,A)&&s.frame()==A,"new fallback replaces retired mapped bit");
        require(s.consumeOwnedRelease(7,96,101,false)&&s.frame()==A,"late original release does not affect new press");
        require(s.consumeOwnedRelease(7,96,202,false)&&s.frame()==0,"new press releases normally");
    }
    private static void replacementDownAfterMissingUp(){
        InputState s=new InputState();
        require(s.hidKey(7,96,100,true,0,false,A)&&s.frame()==A,"old gesture reached its first frame");
        require(s.hidKey(7,96,200,true,0,false,A),"new zero-repeat DOWN replaces gesture whose UP never arrived");
        require(!s.hidKey(7,96,100,false,0,true,A)&&s.held()==A,"late canceled UP cannot retire replacement");
        require(s.hidKey(7,96,200,false,0,false,A)&&s.held()==0,"replacement completes before next frame");
        require(s.frame()==A&&s.frame()==0,"replacement tap reaches exactly one frame despite same binding");

        s.hidKey(7,96,300,true,0,false,A);s.frame();
        s.hidKey(7,96,400,true,0,false,A);
        s.hidKey(7,96,400,false,0,true,A);
        require(s.frame()==0,"replacement's provisional tap remains revocable");
        s.hidKey(7,96,500,true,0,false,LEFT);s.frame();
        s.hidKey(7,96,600,true,0,false,LEFT);
        s.hidKey(7,96,600,false,0,false,LEFT);
        s.hidKey(8,97,601,true,0,false,RIGHT);
        require(s.frame()==RIGHT,"replacement does not manufacture an opposing direction");
    }
    private static void disabledPadKeys(){
        InputState s=new InputState();
        require(s.hidKey(8,97,80,true,0,false,B,true)&&s.frame()==B,"other pad already active");
        require(!s.hidKey(7,96,100,true,0,false,A,false)&&s.held()==B&&s.frame()==B,
            "queued DOWN after Android disables a pad cannot start a mapped gesture");
        require(!s.consumeOwnedRelease(7,96,100,false)&&s.frame()==B,
            "disabled DOWN does not create release ownership");
        require(s.hidKey(7,96,110,true,0,false,A,true)&&s.frame()==(A|B),
            "the first fresh press after re-enable works");
        require(s.hidKey(7,96,110,false,0,false,A,false)&&s.frame()==B,
            "disable does not swallow the exact release of a previously admitted key");
        require(s.hidKey(7,96,120,true,0,false,A,true),"pre-disable press is provisional");
        require(s.hidKey(7,96,120,true,1,true,A,false)&&s.frame()==B,
            "canceled DOWN after disable revokes an unconsumed pulse");
        require(s.hidKey(7,96,130,true,0,false,A,true)&&s.frame()==(A|B),
            "disabled input did not affect the independent pad and does not lock future presses");
    }
    private static void digitalTap(InputState s,int device,int code,long time,int bit,boolean canceled){
        require(s.hidKey(device,code,time,true,0,false,bit),"D-pad DOWN accepted");
        require(s.hidKey(device,code,time,false,0,canceled,0),"D-pad UP accepted");
    }
    private static void sequentialOpposingDpadTaps(){
        InputState s=new InputState();
        digitalTap(s,7,21,100,LEFT,false);
        digitalTap(s,7,22,110,RIGHT,false);
        require(s.held()==0&&s.frame()==RIGHT&&s.frame()==0,
            "separate same-pad digital taps deliver the most recent direction once");
        digitalTap(s,7,19,120,UP,false);
        digitalTap(s,7,20,130,DOWN,true);
        require(s.frame()==UP&&s.frame()==0,"canceled reversal cannot eat an earlier completed tap");
        digitalTap(s,7,20,140,DOWN,false);
        digitalTap(s,7,19,150,UP,false);
        digitalTap(s,7,21,160,LEFT,false);
        require(s.frame()==(UP|LEFT)&&s.frame()==0,"arbitrate vertical separately from horizontal");

        digitalTap(s,7,21,170,LEFT,false);
        digitalTap(s,8,22,180,RIGHT,false);
        require(s.frame()==0,"opposing taps on different controllers remain conflicted");
        s.hidKey(7,21,190,true,0,false,LEFT);
        s.hidKey(7,22,200,true,0,false,RIGHT);
        require(s.held()==0&&s.frame()==0,"same-pad simultaneous D-pad opposites still cancel");
        s.disconnect(7);
        require(s.frame()==0,"disconnect clears the tested HID pending state");

        s.fallbackKey(7,21,210,LEFT);
        s.consumeOwnedRelease(7,21,210,false);
        digitalTap(s,7,22,220,RIGHT,false);
        require(s.frame()==0,"controller reversal does not erase a separate fallback source");
        digitalTap(s,7,32,240,RIGHT,false);
        digitalTap(s,7,31,230,LEFT,false);
        require(s.frame()==RIGHT&&s.frame()==0,"later delivery of an older independent key does not reverse chronology");
        digitalTap(s,7,32,250,RIGHT,false);
        digitalTap(s,7,32,270,RIGHT,true);
        digitalTap(s,7,31,260,LEFT,false);
        require(s.frame()==LEFT&&s.frame()==0,"cancellation does not change an earlier pulse's timestamp");
    }
    private static void releaseBeforeDown(){
        InputState s=new InputState();
        require(!s.hidKey(7,96,100,false,0,false,0)&&s.frame()==0,
            "an unowned HID release has no immediate effect");
        require(!s.fallbackKey(7,96,100,A)&&!s.hidKey(7,96,100,true,0,false,A)&&s.frame()==0,
            "late DOWN cannot revive an already released HID gesture across source changes");
        require(!s.fallbackKey(7,97,110,0,0,true)&&s.frame()==0,
            "an unowned canceled source-less release is harmless");
        require(!s.hidKey(7,97,110,true,0,false,B)&&!s.fallbackKey(7,97,110,B)&&s.frame()==0,
            "late DOWN cannot revive a canceled fallback gesture");
        require(s.hidKey(8,96,100,true,0,false,L)&&s.frame()==L,
            "completion is local to the original handle and key");
        require(s.hidKey(7,96,101,true,0,false,A)&&s.frame()==(A|L),
            "later independent press of the same key is still admitted");
        require(!s.hidKey(7,96,100,false,0,false,0)&&s.frame()==(A|L),
            "older duplicate release does not retire a new press");
    }
    private static void touchAfterPadDetach(){
        InputState s=new InputState();
        s.hidKey(7,96,100,true,0,false,A);
        require(s.frame()==A,"physical A held in prior frame");
        s.touch(12,A);s.touch(12,0);
        s.disconnect(7);
        require(s.held()==0&&s.frame()==A&&s.frame()==0,"touch tap must survive overlap with disconnected pad");
        s.hidKey(7,97,110,true,0,false,B);
        s.frame();
        s.touches(java.util.Collections.singletonMap(12,B));
        s.touches(java.util.Collections.emptyMap());
        s.disconnect(7);
        require(s.frame()==B&&s.frame()==0,"atomic pointer batch preserves same short touch tap");
        s.hidKey(7,96,120,true,0,false,A);
        s.touches(java.util.Collections.singletonMap(12,A));
        s.frame();
        s.touches(java.util.Collections.singletonMap(12,A));
        s.touches(java.util.Collections.emptyMap());
        s.disconnect(7);
        require(s.frame()==0,"unchanged pointer frame cannot invent a new tap");
        s.hidKey(7,96,130,true,0,false,A);s.frame();s.touch(12,A);s.cancelTouch();s.disconnect(7);
        require(s.frame()==0,"explicit touch cancellation revokes its overlapping pulse");
    }
}
