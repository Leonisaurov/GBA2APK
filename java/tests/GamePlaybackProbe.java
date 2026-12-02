package com.gba2apk.game;

import java.util.concurrent.*;

public final class GamePlaybackProbe {
    private static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    private static void lifecycle(){
        GamePlayback gate=new GamePlayback(false);
        check(!gate.beginFrame()&&!gate.claimLink(),"must be foreground");
        gate.foreground(true);
        check(gate.beginFrame()&&!gate.beginFrame(),"only one frame at a time");gate.endFrame();
        check(gate.pause(true)&&gate.userPaused()&&!gate.beginFrame(),"pause");
        gate.foreground(false);check(!gate.pause(false),"no toggle while backgrounded");
        gate.foreground(true);check(gate.userPaused()&&!gate.beginFrame(),"pause preserved across return");
        check(gate.pause(false)&&gate.beginFrame(),"explicit resume");
        gate.endFrame();
        GamePlayback rotated=new GamePlayback(true);
        rotated.foreground(true);check(!rotated.beginFrame(),"saved UI pause restored");
    }
    private static void inFlight(ExecutorService worker)throws Exception{
        GamePlayback gate=new GamePlayback(false);gate.foreground(true);
        CountDownLatch admitted=new CountDownLatch(1),finish=new CountDownLatch(1);
        Future<?> frame=worker.submit(()->{
            check(gate.beginFrame(),"frame admitted");admitted.countDown();
            check(finish.await(2,TimeUnit.SECONDS),"finish signal");
            gate.endFrame();
            check(!gate.beginFrame(),"no frame after UI pause");
            return null;
        });
        try{
            check(admitted.await(1,TimeUnit.SECONDS),"worker started");
            check(gate.pause(true)&&!gate.claimLink(),"GUI can request pause while worker runs");
            check(!gate.beginFrame(),"new frame denied");
        }finally{finish.countDown();}
        frame.get(2,TimeUnit.SECONDS);
    }
    private static void link(ExecutorService worker)throws Exception{
        GamePlayback gate=new GamePlayback(false);gate.foreground(true);
        check(gate.claimLink()&&!gate.pause(true)&&gate.beginFrame(),"link refuses unilateral pause");
        gate.endFrame();gate.foreground(false);
        check(!gate.beginFrame(),"OS background freezes; caller detaches link");
        gate.foreground(true);check(!gate.pause(true),"detach still pending");
        worker.submit(gate::releaseLink).get(2,TimeUnit.SECONDS);
        check(gate.pause(true)&&!gate.claimLink(),"pause available after detach, link blocked during pause");
        for(int i=0;i<100;i++){
            GamePlayback trial=new GamePlayback(false);trial.foreground(true);
            CountDownLatch start=new CountDownLatch(1);
            Future<Boolean> p=worker.submit(()->{start.await();return trial.pause(true);});
            Future<Boolean> l=worker.submit(()->{start.await();return trial.claimLink();});
            start.countDown();check(p.get(2,TimeUnit.SECONDS)^l.get(2,TimeUnit.SECONDS),"pause/link mutual exclusion");
        }
    }
    private static void offlineState(ExecutorService worker)throws Exception{
        GamePlayback gate=new GamePlayback(false);
        check(!gate.beginOfflineState(true),"background denied");
        gate.foreground(true);
        check(gate.beginFrame()&&!gate.beginOfflineState(true),"do not cross running frame");
        gate.endFrame();
        check(gate.beginOfflineState(true)&&!gate.beginFrame()&&!gate.claimLink()&&
              !gate.beginOfflineState(true),"exclusive offline operation");
        long preLink=gate.rewindEpoch();
        gate.endOfflineState();
        check(gate.claimLink(),"opening lease acquired");
        check(!gate.beginOfflineState(true),"opening before Game attachment denied");
        check(!gate.beginOfflineState(false),"attached denied");
        check(!gate.beginOfflineState(false),"closing while detached signal pending denied");
        check(!gate.beginOfflineState(true),"closing after Game detach while ownership pending denied");
        gate.releaseLink();
        check(!gate.beginOfflineState(false),"released UI lease alone does not prove Game detached");
        check(!gate.beginRewind(preLink,true),"pre-Link rewind history invalidated");
        long postLink=gate.rewindEpoch();
        check(gate.pause(true)&&gate.beginRewind(postLink,true),"safe rewind can be run while paused");
        gate.endOfflineState();
        check(gate.pause(false)&&gate.claimLink(),"second opening (will cancel)");
        gate.releaseLink();
        check(!gate.beginRewind(postLink,true),"opening canceled also invalidates pre-attempt rewind");
        for(int i=0;i<100;i++){
            GamePlayback trial=new GamePlayback(false);trial.foreground(true);
            CountDownLatch start=new CountDownLatch(1);
            Future<Boolean> snap=worker.submit(()->{start.await();return trial.beginOfflineState(true);});
            Future<Boolean> link=worker.submit(()->{start.await();return trial.claimLink();});
            start.countDown();
            boolean saved=snap.get(2,TimeUnit.SECONDS),linked=link.get(2,TimeUnit.SECONDS);
            check(saved^linked,"snapshot/Link mutual exclusion");
            if(saved)trial.endOfflineState();
            if(linked)trial.releaseLink();
        }
    }
    public static void main(String[] args)throws Exception{
        lifecycle();
        ExecutorService workers=Executors.newFixedThreadPool(2);
        try{inFlight(workers);link(workers);offlineState(workers);}finally{workers.shutdownNow();}
        System.out.println("PASS user pause lifecycle, in-flight frame drain, 100 pause/link and 100 offline snapshot/link races");
    }
}
