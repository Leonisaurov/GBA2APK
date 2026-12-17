package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.InputState.*;

public final class GamepadMotionBatchTest {
    private static int checks;
    private static void check(boolean ok,String reason){checks++;if(!ok)throw new AssertionError(reason);}
    private static boolean batch(InputState s,int id,float[]... raw){
        return s.motionBatch(id,raw.length,(sample,channel)->GamepadProfile.axis(raw[sample][channel],-100,100,12));
    }
    private static boolean shoulders(InputState s,int id,float[]... raw){
        return s.motionBatch(id,raw.length,null,(sample,channel)->channel<4?raw[sample][channel]
            :GamepadProfile.trigger(raw[sample][channel],10,110,5),true);
    }
    public static void main(String[] args){
        analogShoulders();
        quantizedTriggerRelease();
        overlappingAnalogButton();
        remappedShoulders();
        heldTriggerMapping();
        sparseReports();
        crossSourceHistory();
        malformedHistory();
        retiredIdMotion();
        replayAtMotionRetirementBoundary();
        duplicateCancel();
        delayedFirstCancel();
        resumedWindowRejectsOldGestures();
        sequentialReversal();
        activityRequiresNewPhysicalEdge();
        sequentialRemappedTriggers();
        InputState s=new InputState();
        float[] center={0,0,0,0},right={100,0,0,0},upRight={100,-100,0,0},hatLeft={0,0,-100,0};
        // Previous dispatch sent only the final centered sample. It lost the pulse.
        s.motion(7,0,0,0,0);
        check(s.held()==0&&s.frame()==0,"latest-only baseline should lose fast stick tap");
        check(batch(s,7,center,right,center),"historic nonzero input was not marked");
        check(s.held()==0&&s.frame()==RIGHT&&s.frame()==0,"batched fast stick tap should latch exactly one frame");
        check(batch(s,7,center,upRight),"diagonal was not detected");
        check(s.held()==(UP|RIGHT)&&s.frame()==(UP|RIGHT),"actual current sample remains held");
        batch(s,7,new float[]{40,-40,0,0},center);
        check(s.frame()==0,"release clears stick held state");
        check(!batch(s,7,new float[]{9,-8,0,0},center)&&s.frame()==0,"flat normalization suppressed small deflection");
        batch(s,7,hatLeft,center);
        check(s.held()==0&&s.frame()==LEFT&&s.frame()==0,"batched hat pulse should latch");
        s.key(8,96,A);s.touch(42,B);
        batch(s,7,right,center);
        s.disconnect(7);
        check(s.held()==(A|B)&&s.frame()==(A|B),"disconnect retires only departed analog pulse");
        s.clear();
        s.key(8,99,LEFT);
        batch(s,7,right,center);
        check(s.held()==LEFT&&s.frame()==LEFT,"opposed direction never leaks through historical sample");
        s.clear();
        batch(s,7,right);
        batch(s,7,new float[]{40,0,0,0});
        check(s.held()==RIGHT,"batched release hysteresis preserved");
        batch(s,7,center);
        check(s.held()==0,"final centered event releases held state");
        s.clear();
        batch(s,7,new float[]{150,Float.NaN,0,-160});
        check(s.held()==(RIGHT|UP)&&s.frame()==(RIGHT|UP),
            "out-of-range finite axes clamp while malformed axis stays neutral");
        s.clear();
        batch(s,7,new float[]{100,0,-100,100},center);
        check(s.frame()==DOWN&&s.held()==0,"opposing stick and hat in history cancel only the contested axis");
        batch(s,7,new float[]{Float.POSITIVE_INFINITY,0,0,0},center);
        check(s.frame()==0,"infinite axis does not latch");
        s.clear();
        s.key(7,96,A); s.key(7,96,0);
        s.touch(42,B);
        batch(s,8,new float[]{0,-100,0,0});
        batch(s,7,right,center,hatLeft);
        s.cancelMotion(7);
        check(s.held()==(UP|B)&&s.frame()==(UP|B|A)&&s.frame()==(UP|B),
            "joystick cancel retires both analog edges but keeps same-device button tap and other sources");
        batch(s,7,right);
        check(s.frame()==(UP|RIGHT|B),"fresh motion after cancel works");
        s.cancelMotion(7);
        check(s.frame()==(UP|B),"cancel retires held motion even after frame consumed its edge");
        s.clear();
        batch(s,7,new float[]{0,0,0,100},center);
        s.cancelMotion(7);
        check(s.frame()==0,"cancel retires released but still pending hat edge without disconnect");
        s.clear();
        s.key(7,96,A);s.touch(42,B);
        s.cancelMotion(7,100L);
        float[][] delayed={right,hatLeft,center};
        long[] timestamps={99,100,101};
        check(!s.motionBatch(7,3,i->timestamps[i],(i,j)->delayed[i][j]/100),
            "queued samples at or before cancel must not resurrect motion");
        check(s.frame()==(A|B),"pre-cancel pulses leave same-device button and touch alone");
        check(s.motionBatch(8,1,i->99,(i,j)->right[j]/100)&&s.frame()==(A|B|RIGHT),
            "cancel fence belongs to one device");
        s.disconnect(8);
        float[][] mixed={hatLeft,right,center};
        check(s.motionBatch(7,3,i->timestamps[i]+1,(i,j)->mixed[i][j]/100)&&s.frame()==(A|B|RIGHT),
            "new samples in a mixed batch still pass and latch once");
        check(s.frame()==(A|B),"fresh pulse was consumed only once");
        s.disconnect(7);
        check(s.motionBatch(7,1,i->100,(i,j)->right[j]/100)&&s.frame()==(B|RIGHT),
            "recycled device ID never retains an old timestamp admission fence");
        System.out.println("PASS joystick batch historical nonzero, final state, normalization, conflict and disconnect checks="+checks);
    }
    private static void resumedWindowRejectsOldGestures(){
        InputState s=new InputState();
        s.motionBatch(3,1,i->98,(i,c)->1,1,L,R);
        check(s.hidKey(3,96,99,true,0,false,A),"button before focus change");
        s.clearAt(100);
        s.clearAt(200); // focus regained after dialog
        check(s.held()==0&&s.frame()==0,"old held input and edges were retired");
        check(!s.hidKey(3,96,99,true,0,false,A)&&!s.hidKey(3,96,199,true,0,false,A)
            &&!s.hidKey(3,96,200,true,0,false,A),"old gamepad button must not reach resumed game");
        check(!s.motionBatch(3,4,i->new long[]{99,199,200,201}[i],
            (i,c)->i<3?1:0,1,L,R)&&s.frame()==0,"old history must not latch left by a neutral fresh sample");
        check(s.hidKey(3,96,201,true,0,false,A)&&s.frame()==A,"new gesture reaches resumed game");
        check(!s.hidKey(3,96,99,false,0,false,A)&&s.held()==A,"old release cannot cancel fresh press");
        s.motionBatch(3,2,i->202+i,(i,ch)->i==0?1:0,16,B,R);
        s.cancelMotion(3,199);
        check(s.frame()==(A|B)&&s.frame()==A,"fresh trigger tap stays single-frame and old cancel cannot erase it");
    }

    private static void analogShoulders(){
        InputState input=new InputState();
        float[] released={0,0,0,0,10,10},left={0,0,0,0,110,10},both={0,0,0,0,110,110};
        check(!shoulders(input,7,released)&&input.frame()==0,"trigger range minimum is released");
        check(shoulders(input,7,released,left,released)&&input.frame()==L&&input.frame()==0,
            "trigger-only historical press must produce one GBA shoulder frame");
        check(shoulders(input,7,both)&&input.frame()==(L|R),"both analog shoulders can be held");
        shoulders(input,7,new float[]{1,0,0,0,50,15});
        check(input.held()==(RIGHT|L)&&input.frame()==(RIGHT|L),"independent shoulder hysteresis and normal stick");
        input.key(7,96,R);input.key(8,97,L);
        input.cancelMotion(7);
        check(input.held()==(L|R)&&input.frame()==(L|R),"motion cancellation preserves both digital sources");
        input.disconnect(7);
        check(input.frame()==L,"disconnect preserves other controller");
        input.clear();
        input.hidKey(7,104,120,true,0,false,L);
        shoulders(input,7,left);
        check(input.frame()==L,"same-pad analog and digital duplicate collapse to one shoulder");
        input.hidKey(7,104,120,false,0,false,L);
        check(input.frame()==L,"digital release does not suppress held analog trigger");
        input.hidKey(7,104,122,true,0,false,L);
        shoulders(input,7,released);
        check(input.frame()==L,"analog release does not suppress native digital trigger");
        input.disconnect(7);
        check(input.frame()==0,"disconnect retires both forms of same-pad trigger");
        check(GamepadProfile.trigger(255,0,255,4)==1&&GamepadProfile.trigger(4,0,255,4)==0,
            "unsigned raw trigger range has a dead zone at minimum");
        check(GamepadProfile.trigger(0,-1,1,0)==.5f&&GamepadProfile.trigger(Float.NaN,0,1,0)==0,
            "signed trigger range and malformed samples are bounded");
    }
    private static void overlappingAnalogButton(){
        for(boolean right:new boolean[]{false,true}){
            final int target=right?A:B,axis=right?32:16;
            InputState held=new InputState();
            held.hidKey(1,96,90,true,0,false,target);
            held.touch(10,SELECT);
            check(held.frame()==(target|SELECT),"first pad already holds the remapped button");
            check(held.motionBatch(2,2,n->100+n,(n,c)->n==0?1:0,axis,B,A),
                "another pad sends a completed analog trigger history");
            held.disconnect(1,103);
            check(held.held()==SELECT&&held.frame()==(target|SELECT)&&held.frame()==SELECT,
                "button pulse from a surviving analog pad must not disappear with its overlapping pad");

            InputState canceled=new InputState();
            canceled.hidKey(1,96,200,true,0,false,target);
            canceled.frame();
            canceled.motionBatch(2,2,n->201+n,(n,c)->n==0?1:0,axis,B,A);
            canceled.cancelMotion(2,204);
            canceled.disconnect(1,205);
            check(canceled.frame()==0,"canceled analog overlap must not become a ghost button");
            canceled.hidKey(1,96,206,true,0,false,target);
            canceled.frame();
            canceled.motionBatch(2,2,n->207+n,(n,c)->n==0?1:0,axis,B,A);
            canceled.disconnect(2,209);
            canceled.disconnect(1,210);
            check(canceled.frame()==0,"unplugging the analog owner drops its pending overlapping pulse");
        }
        InputState held=new InputState();
        held.hidKey(1,96,10,true,0,false,A);
        held.motionBatch(2,1,n->11,(n,c)->1,16,A,R);
        check(held.frame()==A,"initial overlap is consumed with the held state");
        held.motionBatch(2,2,n->12+n,(n,c)->n==0?.7f:0,16,A,R);
        held.disconnect(1,15);
        check(held.frame()==0,"repeated held analog sample cannot invent another pulse");
        held.hidKey(1,97,20,true,0,false,LEFT);
        held.frame();
        held.motionBatch(2,2,n->21+n,(n,c)->n==0?1:0,16,LEFT,R);
        held.disconnect(1,24);
        check(held.frame()==0,"matching directions still use aggregate arbitration");
    }

    private static void activityRequiresNewPhysicalEdge(){
        InputState s=new InputState();
        PadRegistry registry=new PadRegistry();
        PadRegistry.Pad analog=new PadRegistry.Pad(7,"stick","Stick");
        PadRegistry.Pad digital=new PadRegistry.Pad(8,"buttons","Buttons");
        registry.refresh(java.util.Arrays.asList(analog,digital),-1);

        check(s.motionBatch(7,1,i->20,(i,ch)->1,17,L,R)&&registry.note(7,"stick","Stick"),
            "first stick and trigger activation marks the pad used");
        check(s.frame()==(RIGHT|L)&&registry.used(analog),"active pad initially owns last used");
        check(s.hidKey(8,96,21,true,0,false,A)&&registry.note(8,"buttons","Buttons"),
            "the other controller actually performs a newer gesture");
        boolean active=s.motionBatch(7,2,i->22+i,(i,ch)->i==0?.94f:.88f,17,L,R);
        if(active)registry.note(7,"stick","Stick");
        check(!active&&registry.used(digital)&&s.frame()==(RIGHT|L|A),
            "held analog samples do not steal last-used or stop delivering held controls");

        check(s.motionBatch(7,1,i->24,(i,ch)->-1,1,L,R)&&registry.note(7,"stick","Stick"),
            "real stick reversal counts even with another stream held");
        check(s.frame()==(LEFT|L|A),"reversal changes the next guest frame");
        check(registry.note(8,"buttons","Buttons"),"return to the separate digital owner");
        check(!s.motionBatch(7,1,i->25,(i,ch)->0,17,L,R)&&registry.used(digital)&&s.frame()==A,
            "release is not a new usage and clears the old held directions");
        check(s.motionBatch(7,2,i->26+i,(i,ch)->i==0?1:0,16,L,R)&&registry.note(7,"stick","Stick")
            &&s.frame()==(A|L)&&s.frame()==A,
            "a new historical trigger tap still recognizes the pad and lives for one frame");

        check(registry.note(8,"buttons","Buttons"),"digital owner can be chosen again");
        s.disconnect(7,29);
        check(!s.motionBatch(7,1,i->28,(i,ch)->1,16,L,R)&&registry.used(digital),
            "a stale report does not recognize the retired controller");
        check(s.motionBatch(7,1,i->30,(i,ch)->1,16,L,R)&&registry.note(7,"stick","Stick"),
            "fresh initial motion is recognized after its previous streams were retired");
    }

    private static void sequentialReversal(){
        InputState input=new InputState();
        float[] stop={0,0,0,0},leftUp={-100,-100,0,0},right={100,0,0,0};
        batch(input,7,leftUp,stop,right,stop);
        check(input.held()==0&&input.frame()==(RIGHT|UP)&&input.frame()==0,
            "a sequential opposite pulse on the same stick must not erase both directions");
        batch(input,7,right,stop,leftUp,stop);
        check(input.frame()==(LEFT|UP),"latest pulse can win in either direction");
        batch(input,7,right,new float[]{100,0,-100,0},stop);
        check(input.frame()==0,"simultaneous opposed stick and hat must still cancel");
        batch(input,7,leftUp,stop);
        batch(input,8,right,stop);
        check(input.frame()==UP,"separate pads still arbitrate opposites without deleting perpendicular input");
    }
    private static void sequentialRemappedTriggers(){
        InputState s=new InputState();
        float[] bothReleased={0,0},left={1,0},right={0,1},both={1,1};
        float[][] pulses={left,bothReleased,right,bothReleased};
        s.motionBatch(7,pulses.length,i->100+i,(i,ch)->pulses[i][ch-4],48,LEFT,RIGHT);
        check(s.held()==0&&s.frame()==RIGHT&&s.frame()==0,
            "separate remapped trigger taps before a frame keep the newer direction");

        // Separate Android source masks; the second equivalent case ends with left.
        s.motionBatch(7,2,i->110+i,(i,ch)->i==0?1:0,32,LEFT,RIGHT);
        s.motionBatch(7,2,i->112+i,(i,ch)->i==0?1:0,16,LEFT,RIGHT);
        check(s.frame()==LEFT&&s.frame()==0,"sparse trigger reports share per-pad direction arbitration");

        s.motionBatch(7,2,i->120+i,(i,ch)->i==0?1:0,32,LEFT,RIGHT);
        s.motionBatch(7,2,i->122+i,(i,ch)->i==0?-1:0,1,LEFT,RIGHT);
        check(s.frame()==LEFT&&s.frame()==0,"a mapped trigger and stick use the same sequential rule");
        s.motionBatch(7,2,i->124+i,(i,ch)->i==0?-1:0,1,LEFT,RIGHT);
        s.motionBatch(7,2,i->126+i,(i,ch)->i==0?1:0,32,LEFT,RIGHT);
        check(s.frame()==RIGHT&&s.frame()==0,"newer mapped trigger supersedes earlier stick pulse");

        float[][] simultaneous={both,bothReleased};
        s.motionBatch(7,2,i->130+i,(i,ch)->simultaneous[i][ch-4],48,LEFT,RIGHT);
        check(s.frame()==0,"simultaneously opposed triggers still cancel");
        s.motionBatch(7,2,i->135+i,(i,ch)->i==0?1:0,16,LEFT,RIGHT);
        s.motionBatch(8,2,i->137+i,(i,ch)->i==0?1:0,32,LEFT,RIGHT);
        check(s.frame()==0,"a separate pad cannot replace another pad's pending direction");

        s.motionBatch(7,2,i->140+i,(i,ch)->i==0?1:0,16,UP,DOWN);
        s.motionBatch(7,2,i->142+i,(i,ch)->i==0?1:0,32,UP,DOWN);
        check(s.frame()==DOWN&&s.frame()==0,"vertical remaps use the same rule");
    }
    private static void quantizedTriggerRelease(){
        InputState s=new InputState();
        // Quantized adapters can stop at exactly 35%. The remap chooser
        // already treats this threshold as released; gameplay should too.
        final int both=48;
        java.util.function.BiConsumer<Float,Float> sample=(left,right)->
            s.motionBatch(7,1,null,(i,ch)->GamepadProfile.trigger(ch==4?left:right,0,100,0),both,B,UP);
        sample.accept(55f,56f);
        check(s.frame()==(B|UP),"exact 55% still engages a trigger");
        sample.accept(36f,36f);
        check(s.frame()==(B|UP),"36% preserves both held controls");
        sample.accept(35f,36f);
        check(s.held()==UP&&s.frame()==UP,
            "35% releases the mapped button without releasing the other trigger");
        sample.accept(36f,35f);
        check(s.held()==0&&s.frame()==0,
            "36% cannot re-arm the released button and 35% releases the mapped direction");
        sample.accept(54f,54f);
        check(s.frame()==0,"below press threshold cannot retrigger either input");
        sample.accept(55f,0f);
        check(s.frame()==B,"a deliberate subsequent press still reaches the game");
    }
    private static void remappedShoulders(){
        InputState s=new InputState();
        float[][] samples={{0,0},{1,.7f},{.4f,.4f}};
        check(s.motionBatch(7,3,null,(sample,channel)->channel<4?0:samples[sample][channel-4],true,B,UP),
            "remapped analog activity is recognized");
        check(s.held()==(B|UP)&&s.frame()==(B|UP),"remapped triggers keep separate physical hysteresis without L/R leakage");
        s.hidKey(7,105,5,true,0,false,UP);
        s.motionBatch(7,1,null,(sample,channel)->0,true,B,UP);
        check(s.frame()==UP,"matching digital remains held after analog release");
        s.hidKey(7,105,5,false,0,false,0);
        check(s.frame()==0,"no duplicate digital/analog pulse after release");
        s.motionBatch(7,1,null,(sample,channel)->channel==4?1:0,true,RIGHT,A);
        s.motion(8,-1,0,0,0);
        check(s.frame()==0,"mapped analog direction participates in contradiction policy");
        s.disconnect(7);
        check(s.frame()==LEFT,"disconnect drops remapped analog motion only from its own controller");
    }
    private static void heldTriggerMapping(){
        InputState s=new InputState();
        s.motionBatch(7,1,i->100,(sample,channel)->1,1<<4,B,R);
        check(s.frame()==B,"left trigger starts on the accepted mapping");
        s.motionBatch(7,1,i->101,(sample,channel)->1,1<<5,UP,A);
        check(s.frame()==(B|A),"right-only report does not remap already held left trigger");
        s.motionBatch(7,1,i->102,(sample,channel)->1,1<<4,UP,A);
        check(s.frame()==(B|A),"later left sample does not rebind ongoing gesture");
        s.motionBatch(7,1,i->103,(sample,channel)->0,1<<4,UP,A);
        check(s.frame()==A,"left release preserves right trigger");
        s.motionBatch(7,1,i->104,(sample,channel)->1,1<<4,UP,A);
        check(s.frame()==(UP|A),"new left press takes current mapping");
        s.disconnect(7,110);
        check(s.frame()==0,"disconnect clears both per-trigger assignments");
        s.motionBatch(7,1,i->111,(sample,channel)->1,1<<4,START,R);
        check(s.frame()==START,"recycled controller id does not inherit trigger assignment");
    }
    private static void sparseReports(){
        InputState s=new InputState();
        s.motionBatch(7,1,null,(sample,channel)->channel==0?-1:channel==4?1:0,63,L,R);
        check(s.frame()==(LEFT|L),"initial axes on dual-source pad");
        check(s.motionBatch(7,1,null,(sample,channel)->{
            if(channel!=3)throw new AssertionError("absent channels must not be sampled");
            return 1;
        },1<<3,L,R),"separate hat-only source is recognized");
        check(s.held()==(LEFT|L|DOWN)&&s.frame()==(LEFT|L|DOWN),
            "missing channels in a different report do not release held axes or triggers");
        s.motionBatch(7,1,null,(sample,channel)->0,1<<0,L,R);
        check(s.frame()==(L|DOWN),"an explicit neutral releases only that reported axis");
        check(!s.motionBatch(7,1,null,(sample,channel)->1,0,L,R)&&s.frame()==(L|DOWN),
            "source with no recognized axes does not modify a controller");
        s.motion(8,1,0,0,0);
        s.cancelMotion(7);
        check(s.held()==RIGHT&&s.frame()==RIGHT,"device cancel still clears all its channels only");
    }
    private static void crossSourceHistory(){
        InputState s=new InputState();
        s.motionBatch(7,1,i->200,(sample,channel)->1,1,L,R);
        check(s.frame()==RIGHT,"newer X source held right");
        s.motionBatch(7,1,i->195,(sample,channel)->channel==0?-1:1,3,L,R);
        check(s.held()==(RIGHT|DOWN)&&s.frame()==(RIGHT|DOWN),
            "older overlapping X must not reverse stick while its first Y is accepted");
        check(!s.motionBatch(7,1,i->194,(sample,channel)->-1,1,L,R)&&s.frame()==(RIGHT|DOWN),
            "entirely stale batch does not mark controller used");
        s.motionBatch(7,1,i->200,(sample,channel)->0,1,L,R);
        check(s.frame()==DOWN,"same-millisecond sample remains usable");
        s.motionBatch(8,1,i->100,(sample,channel)->-1,1,L,R);
        check(s.frame()==(DOWN|LEFT),"other pad has its own chronology");
        s.disconnect(7);
        s.motionBatch(7,1,i->80,(sample,channel)->-1,1<<3,L,R);
        check(s.frame()==(UP|LEFT),"disconnect allows a fresh chronology for the recycled id");
        s.clear();
        s.motionBatch(7,1,i->30,(sample,channel)->1,1<<3,L,R);
        check(s.frame()==DOWN,"global reset retires chronology too");
    }
    private static void malformedHistory(){
        InputState s=new InputState();
        s.motionBatch(7,1,i->10,(sample,channel)->1,17,L,R);
        check(s.frame()==(RIGHT|L),"baseline holds valid X and left trigger");
        check(s.motionBatch(7,1,i->30,(sample,channel)->
            channel==0?Float.NaN:channel==4?Float.NEGATIVE_INFINITY:-1,19,L,R),
            "valid Y deflection still counts in partially invalid report");
        check(s.held()==(RIGHT|UP|L)&&s.frame()==(RIGHT|UP|L),
            "nonfinite held X or trigger cannot fake a release");
        s.motionBatch(7,1,i->23,(sample,channel)->0,17,L,R);
        check(s.frame()==UP,"invalid report does not supersede valid overlapping neutral");
        check(!s.motionBatch(7,1,i->35,(sample,channel)->Float.POSITIVE_INFINITY,2,L,R)&&s.frame()==UP,
            "all-invalid motion neither releases active input nor reports usage");
        s.cancelMotion(7,40);
        check(s.frame()==0,"explicit cancel still clears malformed stream");
    }
    private static void retiredIdMotion(){
        InputState s=new InputState();
        s.motionBatch(7,1,i->100,(sample,channel)->1,1,L,R);
        check(s.frame()==RIGHT,"old pad can move normally");
        s.disconnect(7,120);
        check(!s.motionBatch(7,2,i->108+i,(sample,channel)->1,1,L,R)&&s.frame()==0,
            "retired pad history cannot move or mark the replacement used");
        check(s.motionBatch(7,3,i->119+i,(sample,channel)->sample==0?-1:sample==1?1:0,1,L,R)
            &&s.held()==0&&s.frame()==RIGHT&&s.frame()==0,
            "mixed old/fresh batch keeps only the new short pulse, including equal timestamp");
        s.motionBatch(7,1,i->124,(sample,channel)->-1,1,L,R);
        s.cancelMotion(7,111);
        check(s.held()==LEFT&&s.frame()==LEFT,"retired cancel cannot erase active replacement");
        s.motionBatch(8,1,i->88,(sample,channel)->-1,2,L,R);
        check(s.frame()==(LEFT|UP),"other pads unaffected by retirement cutoff");
        s.clear();
        check(!s.motionBatch(7,1,i->119,(sample,channel)->1,16,L,R)&&s.frame()==0,
            "UI focus clear cannot erase the motion retirement fence");
        s.motionBatch(7,1,i->130,(sample,channel)->1,16,L,R);
        s.cancelMotion(7,131);
        check(s.frame()==0,"fresh cancel still clears replacement's pending trigger");
    }
    private static void replayAtMotionRetirementBoundary(){
        InputState s=new InputState();
        s.motionBatch(7,1,i->120,(sample,channel)->1,1,L,R);
        check(s.frame()==RIGHT,"retiring controller used X");
        s.disconnect(7,120);
        s.disconnect(7,120); // Removal/change callbacks can share the same tick.
        s.clear();
        check(!s.motionBatch(7,1,i->120,(sample,channel)->1,1,L,R)
            &&s.held()==0&&s.frame()==0,
            "equal-time X replay must not reanimate a recycled controller handle");
        check(s.motionBatch(7,1,i->120,(sample,channel)->1,17,L,R)
            &&s.held()==L,"unseen trigger in the same batch is still usable without replaying X");
        s.cancelMotion(7,120);
        check(s.frame()==L,"an ambiguous boundary cancel cannot erase the replacement's trigger");
        check(s.motionBatch(7,1,i->121,(sample,channel)->channel==0?-1:0,17,L,R)
            &&s.frame()==LEFT,"next-tick motion and release must arrive normally");
    }
    private static void delayedFirstCancel(){
        InputState s=new InputState();
        s.key(8,96,A);s.touch(9,B);
        s.motionBatch(7,1,i->200,(sample,channel)->1,17,L,R);
        s.cancelMotion(7,150);
        check(s.held()==(A|B|RIGHT|L)&&s.frame()==(A|B|RIGHT|L),
            "first stale cancellation cannot remove newer stick or trigger");
        s.cancelMotion(7,200);
        check(s.held()==(A|B)&&s.frame()==(A|B),
            "same-timestamp cancellation clears only that pad's motion");
        s.motionBatch(7,1,i->201,(sample,channel)->1,16,L,R);
        s.cancelMotion(7,200);
        check(s.held()==(A|B|L)&&s.frame()==(A|B|L),
            "duplicate at the old cutoff cannot erase the fresh trigger");
    }
    private static void duplicateCancel(){
        InputState s=new InputState();
        s.motionBatch(7,1,i->100,(sample,channel)->1,1,L,R);
        s.cancelMotion(7,110);
        check(s.frame()==0,"genuine cancellation retires original stick pulse");
        s.motionBatch(7,1,i->120,(sample,channel)->1,16,L,R);
        s.hidKey(7,96,118,true,0,false,A);
        s.cancelMotion(7,110);
        s.cancelMotion(7,109);
        check(s.held()==(A|L)&&s.frame()==(A|L),
            "duplicate or older cancellation must not release motion started after it");
        s.motionBatch(8,1,i->121,(sample,channel)->1,1,L,R);
        s.cancelMotion(7,122);
        check(s.frame()==(A|RIGHT),"fresh cancellation is still local to that pad's motion");
    }
}
