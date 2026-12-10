package com.gba2apk.game;

import java.util.concurrent.atomic.AtomicReference;

/** UI/game-thread policy; never runs a frame, storage, audio or socket operation under its lock. */
final class GamePlayback {
    private boolean foreground,userPaused,frame,link,offlineState;
    private long rewindEpoch,foregroundGeneration;
    GamePlayback(boolean userPaused){this.userPaused=userPaused;}
    synchronized void foreground(boolean value){
        if(foreground!=value)foregroundGeneration++;
        foreground=value;
    }
    synchronized boolean userPaused(){return userPaused;}
    synchronized boolean pause(boolean value){
        if(!foreground||value&&link)return false;
        userPaused=value;
        return true;
    }
    /** The current frame may finish after pause, but another cannot be admitted. */
    synchronized boolean beginFrame(){
        if(!foreground||userPaused||frame||offlineState)return false;
        frame=true;return true;
    }
    synchronized void endFrame(){frame=false;}
    /** Acquire before opening and hold through closing, until effective Game detach. */
    synchronized boolean claimLink(){
        if(!foreground||userPaused||link||offlineState)return false;
        link=true;
        rewindEpoch++;return true;
    }
    synchronized void releaseLink(){link=false;}

    /**
     * Optional future slot/rewind capture or slot restore. Call on the Game
     * owner thread after inspecting actual attachment (not session.isLive()).
     * The lease keeps a new frame or Link attempt out until endOfflineState.
     * This class does not read/write a slot, or execute a rewind.
     */
    synchronized boolean beginOfflineState(boolean gameDetached){
        if(!foreground||!gameDetached||frame||link||offlineState)return false;
        offlineState=true;
        return true;
    }
    synchronized long offlineForegroundGeneration(){
        if(!offlineState)throw new IllegalStateException("No offline state operation");
        return foregroundGeneration;
    }
    /** Only publish a fully validated replacement. No decoder or I/O runs while locked. */
    synchronized <T> boolean publishOfflineState(long generation,AtomicReference<T> owner,T expected,T replacement){
        if(!foreground||generation!=foregroundGeneration||!offlineState||frame||link)return false;
        return owner.compareAndSet(expected,replacement);
    }
    /** Store this token with rewind entries while their offline lease is held. */
    synchronized long rewindEpoch(){return rewindEpoch;}
    /** Reject points from before any previous Link attempt, including a canceled opening. */
    synchronized boolean beginRewind(long epoch,boolean gameDetached){
        return epoch==rewindEpoch&&beginOfflineState(gameDetached);
    }
    synchronized void endOfflineState(){
        if(!offlineState)throw new IllegalStateException("No offline state operation");
        offlineState=false;
    }
}
