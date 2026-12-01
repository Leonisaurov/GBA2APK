package com.gba2apk.game;

/** UI/game-thread policy; never runs a frame, storage, audio or socket operation under its lock. */
final class GamePlayback {
    private boolean foreground,userPaused,frame,link;
    GamePlayback(boolean userPaused){this.userPaused=userPaused;}
    synchronized void foreground(boolean value){foreground=value;}
    synchronized boolean userPaused(){return userPaused;}
    synchronized boolean pause(boolean value){
        if(!foreground||value&&link)return false;
        userPaused=value;
        return true;
    }
    /** The current frame may finish after pause, but another cannot be admitted. */
    synchronized boolean beginFrame(){
        if(!foreground||userPaused||frame)return false;
        frame=true;return true;
    }
    synchronized void endFrame(){frame=false;}
    synchronized boolean claimLink(){
        if(!foreground||userPaused||link)return false;
        link=true;return true;
    }
    synchronized void releaseLink(){link=false;}
}
