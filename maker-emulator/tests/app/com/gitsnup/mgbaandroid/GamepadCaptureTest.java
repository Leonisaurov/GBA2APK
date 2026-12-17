package com.gitsnup.mgbaandroid;

public final class GamepadCaptureTest {
    private static int checks;
    private static void check(boolean b,String why){checks++;if(!b)throw new AssertionError(why);}
    private static final class Old {
        int pressed;
        void down(int code){pressed=code;}
        boolean up(int code,boolean canceled){return pressed==code&&!canceled;}
    }
    public static void main(String[] args){
        Old legacy=new Old();
        legacy.down(96);
        check(!legacy.up(96,true)&&legacy.up(96,false),"confirm old listener wrongly accepts orphan UP after cancellation");
        GamepadCapture s=new GamepadCapture();
        s.down(96,100,0,false);
        check(!s.up(96,100,true),"canceled UP accepted");
        check(!s.up(96,100,false),"late duplicate after cancel authorized");
        s.down(96,102,1,false);
        check(!s.up(96,102,false),"repeat with no original DOWN authorized");
        s.down(96,103,0,true);
        check(!s.up(96,103,false),"canceled DOWN authorized");
        s.down(96,104,0,false);
        check(!s.up(96,106,false),"orphan UP from different press authorized");
        check(!s.up(96,104,false),"abandoned DOWN revived");
        s.down(96,107,0,false);
        s.clear(); // Android dialog temporarily loses focus.
        check(!s.up(96,107,false),"press crossed window focus loss");
        s.down(96,109,0,false);
        check(!s.up(97,109,false),"different button completed press");
        s.down(96,109,1,false);
        check(s.up(96,109,false),"legitimate press with auto-repeat failed");
        s.down(96,110,0,false);
        check(!s.up(96,110,false),"dismissed chooser could commit twice");
        GamepadCapture reattached=new GamepadCapture();
        reattached.down(96,200,0,false);
        reattached.clear(); // The previous capture was invalidated by a focus/lifecycle cut.
        reattached.down(96,210,0,false);
        check(!reattached.up(96,200,false),"old release cannot authorize a new gesture");
        check(reattached.up(96,210,false),"old release discarded the fresh down");
        GamepadCapture canceledOld=new GamepadCapture();
        canceledOld.down(96,220,0,false);
        check(!canceledOld.up(96,219,true),"old canceled release cannot authorize a new gesture");
        check(canceledOld.up(96,220,false),"old canceled release discarded a current press");
        GamepadCapture crossed=new GamepadCapture();
        crossed.down(96,300,0,false);
        crossed.down(97,301,0,true);
        check(!crossed.up(97,301,false),"canceled second button cannot authorize");
        check(crossed.up(96,300,false),"canceled second button erased the eligible press");
        GamepadCapture sameKey=new GamepadCapture();
        sameKey.down(96,310,0,false);
        sameKey.down(96,309,0,true);
        sameKey.down(96,308,0,false);
        check(!sameKey.up(96,308,false),"delayed initial DOWN replaced a newer press");
        check(sameKey.up(96,310,false),"delayed DOWN erased newer press");
        GamepadCapture exactCancel=new GamepadCapture();
        exactCancel.down(96,320,0,false);
        exactCancel.down(96,320,1,true);
        check(!exactCancel.up(96,320,false),"exact canceled repeated DOWN did not retire press");
        analogCapture();
        dialogEpoch();
        overlappingDigital();
        digitalGestureReplay();
        independentTriggerChronology();
        triggerCancelChronology();
        mixedTransportChords();
        analogHysteresisChords();
        rejectedAnalogChordCannotCaptureDigitalAlias();
        canceledDigitalAliasCannotCaptureAnalogRelease();
        orphanCanceledDigitalUpCannotCaptureBatchedAnalog();
        bufferedAxisFromCanceledKeyCannotCapture();
        canceledMotionCannotCaptureDigitalAlias();
        lostChordReleaseDoesNotLockChooser();
        sparseMotionCancellation();
        delayedDigitalCancellationKeepsLaterAnalogGesture();
        System.out.println("PASS remap cancellation, orphan release, exact downTime, focus reset and one-shot; checks="+checks);
    }
    private static void delayedDigitalCancellationKeepsLaterAnalogGesture(){
        int L2=104,R2=105;
        for(boolean left:new boolean[]{true,false}){
            int key=left?L2:R2;
            for(boolean cancelDown:new boolean[]{true,false}){
                GamepadCapture.Mixed m=new GamepadCapture.Mixed(2500,L2,R2);
                m.sample(2501,0,0);
                m.down(key,2502,0,false);
                // A new physical press starts after an earlier canceled
                // digital gesture, but its axis report is delivered first.
                m.sample(2506,left?1:0,left?0:1);
                if(cancelDown)m.down(key,2502,2504,1,true);
                else check(m.up(key,2502,2504,true)<0,"canceled digital UP cannot bind");
                check(m.sample(2507,0,0)==key,
                    "a late digital cancellation must not drain a later analog press");

                m=new GamepadCapture.Mixed(2600,L2,R2);
                m.sample(2601,0,0);
                m.down(key,2602,0,false);
                m.sample(2603,left?1:0,left?0:1);
                m.sample(2606,left?.46f:0,left?0:.46f); // still the original physical press
                if(cancelDown)m.down(key,2602,2604,1,true);
                else check(m.up(key,2602,2604,true)<0,"exact canceled alias cannot bind");
                check(m.sample(2607,0,0)<0,
                    "newer samples during the old press do not rescue its canceled alias");
            }
        }
    }

    private static void sparseMotionCancellation(){
        int L2=104,R2=105;
        float absent=Float.NaN;
        for(boolean left:new boolean[]{true,false}){
            int first=left?GamepadCapture.Trigger.LEFT:GamepadCapture.Trigger.RIGHT;
            int other=left?GamepadCapture.Trigger.RIGHT:GamepadCapture.Trigger.LEFT;
            int key=left?L2:R2;
            GamepadCapture.Mixed m=new GamepadCapture.Mixed(2300,L2,R2);
            m.sample(2301,0,0);
            m.sample(2302,left?1:absent,left?absent:1);
            m.cancelMotion(2303,0);
            m.cancelMotion(2304,other);
            check(m.sample(2302,left?0:absent,left?absent:0)==key,
                "stick-only/other-trigger source cancellation must not retire the live trigger");

            m=new GamepadCapture.Mixed(2400,L2,R2);
            m.sample(2401,0,0);
            m.down(key,2402,0,false);
            m.sample(2403,left?1:absent,left?absent:1);
            m.sample(2405,left?absent:0,left?0:absent);
            // The other trigger has a newer delivery but this cancellation
            // only originates from the source with the pressed trigger.
            m.cancelMotion(2404,first);
            check(m.up(key,2402,2406,false)<0,
                "a newer neutral on the other trigger cannot protect the canceled alias");
            check(m.sample(2404,left?0:absent,left?absent:0)<0,
                "exact cancellation-time history is not a new neutral");
            check(m.sample(2407,left?1:absent,left?absent:1)<0
                &&m.sample(2408,left?0:absent,left?absent:0)<0,
                "a trigger held since cancellation must not rearm until neutral");
            m.sample(2409,left?1:absent,left?absent:1);
            check(m.sample(2410,left?0:absent,left?absent:0)==key,
                "fresh isolated trigger gestures still work");
        }
    }
    private static void lostChordReleaseDoesNotLockChooser(){
        int A=96,B=97,X=99,L2=104,R2=105;
        GamepadCapture.Mixed m=new GamepadCapture.Mixed(1500,L2,R2);
        m.down(A,1501,0,false);
        m.down(B,1502,0,false);
        check(m.up(A,1500,true)<0,"older release cannot end A's chord participation");
        check(m.up(B,1502,false)<0,"exact release of B cannot choose either chord member");
        m.down(X,1503,0,false);
        check(m.up(X,1503,false)<0,"still-held A prevents a fresh remap");
        // The first A release and next A DOWN were lost. Seeing the
        // newer A release proves that the older press is no longer held.
        check(m.up(A,1504,false)<0,"newer orphan A release cannot select a mapping");
        m.down(X,1505,0,false);
        check(m.up(X,1505,false)==X,"later orphan release drains the chord and unlocks the chooser");

        GamepadCapture c=new GamepadCapture();
        check(!c.up(A,1601,true),"first-seen canceled release cannot assign");
        c.down(A,1601,0,false);
        check(!c.up(A,1601,false),"orphan cancellation fences the identical later DOWN");
        c.down(A,1602,0,false);
        check(c.up(A,1602,false),"fresh gesture after orphan can assign");
    }
    private static void bufferedAxisFromCanceledKeyCannotCapture(){
        final int L2=104,R2=105;
        float absent=Float.NaN;
        GamepadCapture.Mixed m=new GamepadCapture.Mixed(100,L2,R2);
        m.sample(102,0,0);
        m.down(L2,105,0,false);
        check(m.up(L2,105,111,true)<0,"canceled key is not assigned");
        check(m.sample(109,1,absent)<0,"history after downTime but before cancellation cannot assign yet");
        check(m.sample(112,0,absent)<0,"late buffered alias of canceled digital gesture must not assign");
        check(m.sample(115,1,absent)<0&&m.sample(117,0,absent)==L2,
              "fresh same-trigger press still works after release");
        GamepadCapture.Mixed independent=new GamepadCapture.Mixed(200,L2,R2);
        independent.sample(202,0,0);
        independent.down(L2,205,0,false);
        independent.down(L2,205,211,1,true);
        check(independent.sample(209,1,1)<0&&independent.sample(212,absent,0)==R2,
              "canceled repeated DOWN fences its alias only, not the independent trigger");
    }

    private static void orphanCanceledDigitalUpCannotCaptureBatchedAnalog(){
        final int L2=104,R2=105;
        for(boolean left:new boolean[]{true,false}){
            int key=left?L2:R2;
            GamepadCapture.Mixed m=new GamepadCapture.Mixed(2000,L2,R2);
            m.sample(2001,0,0);
            // Android can lose the digital DOWN when capture begins, then
            // deliver a canceled UP before an older MotionEvent history.
            check(m.up(key,2002,2005,true)<0,"orphan canceled UP must never bind");
            check(m.sample(2004,left?1:0,left?0:1)<0,"buffered high is not a complete press");
            check(m.sample(2006,0,0)<0,"orphan canceled UP must fence later-delivered analog history");
            check(m.sample(2007,left?1:0,left?0:1)<0&&m.sample(2008,0,0)==key,
                "fresh unambiguous trigger can still bind");
        }
        GamepadCapture.Mixed m=new GamepadCapture.Mixed(2100,L2,R2);
        m.sample(2101,0,0);
        m.up(L2,2102,2105,true);
        check(m.sample(2104,1,1)<0&&m.sample(2106,0,0)==R2,
            "orphan canceled left alias must not suppress independent right trigger");
        m=new GamepadCapture.Mixed(2200,L2,R2);
        m.sample(2201,0,0);
        m.sample(2205,1,0);
        m.up(L2,2202,2204,true);
        check(m.sample(2206,0,0)==L2,"older orphan cancellation leaves newer live axis untouched");
    }

    private static void canceledDigitalAliasCannotCaptureAnalogRelease(){
        int L2=104,R2=105;
        for(boolean cancelDown:new boolean[]{false,true}){
            GamepadCapture.Mixed m=new GamepadCapture.Mixed(1400,L2,R2);
            m.sample(1401,0,0);
            m.down(L2,1402,0,false);
            check(m.sample(1403,1,0)<0,"held trigger cannot bind");
            if(cancelDown)m.down(L2,1402,1403,1,true);
            else check(m.up(L2,1402,1403,true)<0,"canceled digital alias cannot bind");
            check(m.sample(1404,0,0)<0,"analog release cannot revive canceled digital alias");
            check(m.sample(1405,1,0)<0&&m.sample(1406,0,0)==L2,
                "new trigger gesture can bind after cancellation drains both streams");
        }

        GamepadCapture.Mixed m=new GamepadCapture.Mixed(1450,L2,R2);
        m.sample(1451,0,0);
        m.down(R2,1452,0,false);
        m.sample(1453,0,1);
        check(m.up(R2,1451,true)<0,"older canceled release cannot bind");
        m.down(L2,1451,0,true);
        check(m.sample(1454,0,0)==R2,"stale or unrelated cancellation cannot suppress a valid alias");
    }
    private static void canceledMotionCannotCaptureDigitalAlias(){
        final int L2=104,R2=105,A=96;
        for(boolean left:new boolean[]{true,false}){
            final int key=left?L2:R2;
            final float l=left?1:0, r=left?0:1;
            GamepadCapture.Mixed m=new GamepadCapture.Mixed(1700,L2,R2);
            m.sample(1701,0,0);
            m.down(key,1702,0,false);
            m.sample(1703,l,r);
            m.cancelMotion(1704);
            check(m.up(key,1702,false)<0,"digital release revived canceled motion alias");
            m.cancelMotion(1704);
            check(m.sample(1705,0,0)<0,"complete neutral is not a new press");
            m.down(key,1706,0,false);
            check(m.up(key,1706,false)==key,"fresh digital trigger must remain capturable");

            m=new GamepadCapture.Mixed(1720,L2,R2);
            m.sample(1721,0,0);
            m.sample(1722,l,r);
            m.cancelMotion(1724);
            m.down(key,1722,1722,0,false);
            check(m.up(key,1722,1725,false)<0,
                "queued digital DOWN of canceled analog alias must not commit");
            m.down(key,1724,1724,0,false);
            check(m.up(key,1724,1726,false)<0,
                "same-millisecond alias is not a fresh press after cancellation");
            m.down(key,1727,1727,0,false);
            check(m.up(key,1727,1728,false)==key,
                "a later digital trigger remains capturable");

            m=new GamepadCapture.Mixed(1730,L2,R2);
            m.sample(1731,0,0);
            m.sample(1732,l,r);
            m.cancelMotion(1734);
            int opposite=left?R2:L2;
            m.down(opposite,1733,1733,0,false);
            check(m.up(opposite,1733,1735,false)==opposite,
                "motion cancel must not fence the other digital trigger");

            m=new GamepadCapture.Mixed(1750,L2,R2);
            m.sample(1751,0,0);
            m.down(key,1752,0,false);
            m.sample(1753,l,r);
            m.cancelMotion(1752);
            check(m.up(key,1752,false)==key,"stale motion cancel must preserve fresh trigger");

            m=new GamepadCapture.Mixed(1800,L2,R2);
            m.sample(1801,0,0);
            m.sample(1802,l,r);
            m.down(key,1804,0,false);
            m.cancelMotion(1803);
            check(m.up(key,1804,false)==key,"motion cancel precedes this later digital press");
        }

        GamepadCapture.Mixed m=new GamepadCapture.Mixed(1900,L2,R2);
        m.sample(1901,0,0);
        m.down(A,1902,0,false);
        m.cancelMotion(1903);
        check(m.up(A,1902,false)==A,"motion cancel without held trigger cannot eat a digital button");
    }
    private static void rejectedAnalogChordCannotCaptureDigitalAlias(){
        int L2=104,R2=105,A=96;
        GamepadCapture.Mixed m=new GamepadCapture.Mixed(1200,L2,R2);
        m.sample(1201,0,0);
        m.sample(1202,1,1);
        m.sample(1203,1,0); // Only the rejected chord's left trigger is still held.
        m.down(L2,1204,0,false);
        check(m.up(L2,1204,false)<0,
            "digital alias cannot capture a member of a rejected analog chord");
        check(m.sample(1205,0,0)<0,"last analog release retires the rejected chord without assigning");
        m.down(A,1206,0,false);
        check(m.up(A,1206,false)==A,"a fresh digital gesture works after the entire chord retires");

        GamepadCapture.Mixed next=new GamepadCapture.Mixed(1250,L2,R2);
        next.sample(1251,0,0);
        next.sample(1252,1,1);
        next.sample(1253,0,1);
        next.down(R2,1254,0,false);
        check(next.up(R2,1254,true)<0,"canceled alias cannot assign");
        check(next.sample(1255,0,0)<0,"analog neutral after cancel does not assign");
        check(next.sample(1256,0,1)<0&&next.sample(1257,0,0)==R2,
            "a new analog gesture after neutral can assign the same trigger");

        GamepadCapture.Mixed inverse=new GamepadCapture.Mixed(1300,L2,R2);
        inverse.sample(1301,0,0);
        inverse.down(L2,1302,0,false);
        inverse.down(A,1303,0,false);
        check(inverse.up(A,1303,false)<0,"first release cannot assign a rejected digital chord");
        inverse.sample(1304,1,0);
        check(inverse.sample(1305,0,0)<0,
            "analog alias cannot capture a member of a rejected digital chord");
        check(inverse.up(L2,1302,false)<0,"last key release retires the rejected chord without assigning");
        inverse.down(L2,1306,0,false);
        check(inverse.up(L2,1306,false)==L2,"a fresh alias is accepted after both streams are clear");
    }
    private static void analogHysteresisChords(){
        float missing=Float.NaN;
        GamepadCapture.Trigger t=new GamepadCapture.Trigger(900);
        t.sample(901,0,0);t.sample(902,1,missing);
        t.sample(903,.43f,missing);t.sample(904,missing,1);
        check(t.sample(905,0,missing)==0&&t.sample(906,missing,0)==0,
            "analog overlap across source batches must reject a still-held trigger in hysteresis");
        t.sample(907,1,missing);
        check(t.sample(908,0,missing)==GamepadCapture.Trigger.LEFT,
            "fresh analog gesture can follow complete neutral");

        t=new GamepadCapture.Trigger(920);
        t.sample(921,1,1); // Both are already held when this chooser opens.
        t.sample(922,.43f,.43f);
        t.sample(923,0,missing);t.sample(924,1,missing);
        check(t.sample(925,0,missing)==0,"an unarmed trigger can still be physically held during a chord");
        check(t.sample(926,missing,0)==0,"finishing the original chord cannot itself capture");
        t.sample(927,missing,1);
        check(t.sample(928,missing,0)==GamepadCapture.Trigger.RIGHT,
            "both neutral samples allow the next independent trigger");

        t=new GamepadCapture.Trigger(940);
        t.sample(941,0,1);t.sample(942,missing,.43f);
        t.sample(943,1,missing);
        check(t.sample(944,0,missing)==0,"reject a new chord with an unarmed trigger held at open");
    }
    private static void mixedTransportChords(){
        final int A=96,B=97,L2=104,R2=105;
        final float absent=Float.NaN;
        GamepadCapture.Mixed m=new GamepadCapture.Mixed(100,L2,R2);
        m.sample(101,0,absent);
        m.down(A,102,0,false);
        m.sample(103,1,absent);
        check(m.up(A,102,false)<0,"digital release during analog chord cannot assign");
        check(m.sample(104,0,absent)<0,"last analog release of canceled chord cannot assign");
        m.down(B,105,0,false);
        check(m.up(B,105,false)==B,"next isolated key is captured");
        check(m.sample(106,1,0)<0&&m.sample(107,0,0)<0,"one-shot across both streams");

        m=new GamepadCapture.Mixed(200,L2,R2);
        m.sample(201,absent,0);m.sample(202,absent,1);
        m.down(A,203,0,false);
        check(m.sample(204,absent,.43f)<0&&m.sample(205,absent,0)<0,
            "analog released first and the low hysteresis point cannot assign");
        check(m.up(A,203,false)<0,"remaining digital release of rejected chord cannot assign");
        m.sample(206,absent,1);
        check(m.sample(207,absent,0)==R2,"next isolated analog trigger is captured");

        m=new GamepadCapture.Mixed(300,L2,R2);
        m.sample(301,0,0);m.down(L2,302,0,false);m.sample(303,1,0);
        check(m.up(L2,302,false)==L2,"digital and analog aliases for the same physical trigger are not a chord");
        check(m.sample(304,0,0)<0,"alias cannot commit again");

        m=new GamepadCapture.Mixed(400,L2,R2);
        m.sample(401,0,0);m.down(R2,402,0,false);m.sample(403,1,0);
        check(m.up(R2,402,false)<0&&m.sample(404,0,0)<0,"opposite physical trigger is an ambiguous chord");
        m.sample(405,1,0);m.down(L2,406,0,false);
        check(m.sample(407,0,0)==L2&&m.up(L2,406,false)<0,"analog alias may also be released first");

        m=new GamepadCapture.Mixed(500,L2,R2);
        m.sample(501,0,0);m.sample(502,1,0);m.down(A,503,0,false);
        m.cancelMotion(504);
        check(m.up(A,503,false)<0,"canceling motion does not authorize last key in rejected chord");
        m.down(B,505,0,false);
        check(m.up(B,505,false)==B,"motion cancellation plus release retires the chord");

        m=new GamepadCapture.Mixed(600,L2,R2);
        m.sample(601,0,0);m.sample(602,1,0);m.down(A,603,0,false);m.reset(604);
        check(m.up(A,603,false)<0&&m.sample(605,0,0)<0,"focus reset disarms both lanes");
        m.down(B,606,0,false);
        check(m.up(B,606,false)==B,"fresh post-focus gesture is usable");

        m=new GamepadCapture.Mixed(700,L2,R2);
        m.sample(701,0,0);m.down(A,702,0,false);
        m.sample(703,1,1);m.sample(704,.43f,.43f);
        check(m.up(A,702,false)<0,"the analog chord is still held between its thresholds");
        m.down(B,705,0,false);
        check(m.up(B,705,false)<0,"cannot assign a different button before the analog chord is neutral");
        m.sample(706,0,0);m.down(B,707,0,false);
        check(m.up(B,707,false)==B,"neutral analog chord fully retires without discarding next press");
    }
    private static void analogCapture(){
        // Before the motion arm, a pad with no digital event could never commit.
        check(!new GamepadCapture().up(104,10,false),"no digital DOWN means no old capture");
        GamepadCapture.Trigger t=new GamepadCapture.Trigger(100);
        check(t.sample(99,0,Float.NaN)==0,"ignore pre-dialog neutral");
        check(t.sample(101,1,Float.NaN)==0&&t.sample(102,0,Float.NaN)==0,"held at dialog open cannot capture");
        check(t.sample(103,.7f,Float.NaN)==0&&t.sample(104,.40f,Float.NaN)==0,"wait for physical release");
        check(t.sample(105,.2f,Float.NaN)==GamepadCapture.Trigger.LEFT,"analog-only trigger gesture captured");
        check(t.sample(106,0,0)==0,"one-shot committed");
        t=new GamepadCapture.Trigger(120);
        t.sample(121,0,0);
        t.sample(122,0,1);
        t.reset(123);
        check(t.sample(124,0,0)==0,"canceled activation does not capture");
        t.sample(125,1,1);
        check(t.sample(126,1,0)==0&&t.sample(127,0,0)==0,"no gesture chooses a side from a chord");
        t.sample(128,0,1);
        check(t.sample(129,0,0)==GamepadCapture.Trigger.RIGHT,"valid trigger may follow a rejected chord");
        t=new GamepadCapture.Trigger(140);
        t.sample(141,0,Float.NaN); t.sample(142,Float.NaN,0);
        t.sample(143,1,Float.NaN); t.sample(144,Float.NaN,1);
        check(t.sample(145,0,Float.NaN)==0&&t.sample(146,Float.NaN,0)==0,
            "chord arriving via different source masks cannot choose a trigger");
        t.sample(147,1,Float.NaN);
        check(t.sample(148,0,Float.NaN)==GamepadCapture.Trigger.LEFT,"sparse neutral allows next isolated press");
    }
    private static void triggerCancelChronology(){
        float missing=Float.NaN;
        GamepadCapture.Trigger t=new GamepadCapture.Trigger(100);
        t.sample(101,0,missing);
        t.sample(103,1,missing);
        t.cancel(102);
        check(t.sample(104,0,missing)==GamepadCapture.Trigger.LEFT,
            "delayed cancellation lost a newer valid trigger capture");

        t=new GamepadCapture.Trigger(200);
        t.sample(201,0,missing);
        t.sample(202,1,missing);
        t.cancel(202);
        t.sample(202,0,missing); // An equally old batched neutral must not rearm.
        t.sample(203,1,missing);
        check(t.sample(204,0,missing)==0,"genuine cancellation and held input must not capture");
        t.sample(205,1,missing);
        t.cancel(202); // Duplicate cancel must not retire a new press.
        check(t.sample(206,0,missing)==GamepadCapture.Trigger.LEFT,"fresh trigger remains usable");

        t=new GamepadCapture.Trigger(300);
        t.sample(301,missing,0);
        t.sample(304,missing,1);
        t.sample(303,0,missing); // Other source delivered out of order.
        t.cancel(303);
        check(t.sample(305,missing,0)==GamepadCapture.Trigger.RIGHT,
            "cancellation must compare both physical trigger histories");

        t=new GamepadCapture.Trigger(400);
        t.sample(401,0,missing);t.sample(402,1,missing);
        t.reset(405); // Window focus remains a separate hard boundary.
        t.cancel(403);
        check(t.sample(404,0,missing)==0&&t.sample(406,0,missing)==0,
            "stale cancellation cannot put focus cutoff backward");
        t.sample(407,1,missing);
        check(t.sample(408,0,missing)==GamepadCapture.Trigger.LEFT,"fresh capture after focus reset");
    }
    private static void dialogEpoch(){
        GamepadCapture c=new GamepadCapture();
        c.reset(400);
        c.down(96,399,0,false);
        check(!c.up(96,399,false),"delayed complete gesture started before dialog must not remap");
        c.down(96,401,0,false);
        c.reset(405);
        c.down(96,401,0,false);
        check(!c.up(96,401,false),"delayed complete gesture started before focus reentry must not remap");
        c.down(96,405,0,false);
        c.down(96,402,0,true);
        check(!c.up(96,401,false),"delayed release does not retire fresh in-dialog press");
        check(c.up(96,405,false),"a press from current dialog epoch remaps normally");
    }
    private static void overlappingDigital(){
        GamepadCapture c=new GamepadCapture();
        c.down(96,500,0,false);
        c.down(97,501,0,false);
        check(!c.up(97,501,false),"second edge of ambiguous digital chord must not assign");
        c.down(98,502,0,false);
        check(!c.up(96,499,false)&&!c.up(96,500,false),"delayed and exact releases cannot assign from chord");
        c.down(98,502,1,true);
        check(!c.up(98,502,false),"canceled chord member cannot assign later");
        c.down(97,504,0,false);
        check(c.up(97,504,false),"next isolated digital gesture can assign");
        c=new GamepadCapture();
        c.down(96,505,0,false);c.down(97,506,0,false);c.reset(510);
        c.down(98,511,0,false);
        check(c.up(98,511,false),"focus reset clears held chord");
    }
    private static void digitalGestureReplay(){
        GamepadCapture c=new GamepadCapture();
        c.down(96,800,0,false);
        c.down(96,800,1,true);
        c.down(96,800,0,false);
        check(!c.up(96,800,false),"duplicate DOWN revived an explicitly canceled remap gesture");
        c.down(96,799,0,false);
        check(!c.up(96,799,false),"older DOWN revived a retired gesture");
        c.down(96,801,0,false);
        check(c.up(96,801,false),"fresh press after cancellation still remaps");

        c=new GamepadCapture();
        c.down(96,820,0,false);
        c.down(97,821,0,false);
        check(!c.up(96,820,false)&&!c.up(97,821,false),"overlap is ambiguous");
        c.down(97,821,0,false);
        check(!c.up(97,821,false),"duplicate replayed a completed chord member");
        c.down(98,822,0,false);
        check(c.up(98,822,false),"fresh unrelated button remains assignable");

        c=new GamepadCapture();
        c.down(96,840,0,false);
        c.down(97,841,0,false);
        c.up(96,840,false);
        c.down(96,840,0,false);
        c.up(97,841,false);
        c.down(98,842,0,false);
        check(c.up(98,842,false),"duplicate DOWN reblocked a released member of a chord");

        c=new GamepadCapture();
        c.down(96,860,0,false);
        c.reset(860);
        c.down(96,860,0,false);
        check(!c.up(96,860,false),"equal-millisecond focus change rearmed a delivered gesture");
        c.down(97,860,0,false);
        check(c.up(97,860,false),"fresh different button at current cutoff remains valid");
    }
    private static void independentTriggerChronology(){
        GamepadCapture.Trigger t=new GamepadCapture.Trigger(600);
        t.sample(640,0,Float.NaN);
        t.sample(630,Float.NaN,0);
        check(t.sample(645,Float.NaN,1)==0,"right position alone is incomplete");
        check(t.sample(644,Float.NaN,0)==0,"ignore stale right release");
        check(t.sample(646,Float.NaN,0)==GamepadCapture.Trigger.RIGHT,
            "another source's newer axis must not discard the first right neutral");
        t=new GamepadCapture.Trigger(700);
        t.sample(690,Float.NaN,0);
        t.sample(710,Float.NaN,1);
        check(t.sample(720,Float.NaN,0)==0,"an earlier epoch cannot arm either axis");
        t.sample(721,Float.NaN,1);
        check(t.sample(722,Float.NaN,0)==GamepadCapture.Trigger.RIGHT,"fresh gesture after arming");
    }
}
