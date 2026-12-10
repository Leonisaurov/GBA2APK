package com.gba2apk.game;

import java.io.Closeable;
import java.io.IOException;
import java.util.Objects;

/** Transfers connector ownership across UI and I/O workers without closing under its lock. */
final class LinkAttempt {
    private Closeable pending;
    private boolean cancelled;

    <T extends Closeable> T own(T resource) throws IOException {
        Objects.requireNonNull(resource);
        synchronized(this){
            if(!cancelled){
                if(pending==null){pending=resource;return resource;}
            }
        }
        return rejected(resource);
    }
    /** The opener has closed the preceding listener or the result owns the same socket. */
    LinkConnection completed(LinkConnection resource)throws IOException{
        Objects.requireNonNull(resource);
        synchronized(this){if(!cancelled){pending=resource;return resource;}}
        return rejected(resource);
    }
    synchronized boolean take(LinkConnection expected){
        if(cancelled||pending!=expected)return false;
        pending=null;cancelled=true;return true;
    }
    synchronized boolean isCancelled(){return cancelled;}
    synchronized Closeable cancel(){
        cancelled=true;Closeable result=pending;pending=null;return result;
    }
    private static <T extends Closeable> T rejected(T resource)throws IOException{
        IOException aborted=new IOException("Conexión cancelada");
        try{resource.close();}catch(IOException failure){aborted.addSuppressed(failure);}
        throw aborted;
    }
}
