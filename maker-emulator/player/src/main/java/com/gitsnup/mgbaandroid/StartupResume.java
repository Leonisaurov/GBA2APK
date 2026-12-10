package com.gitsnup.mgbaandroid;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.util.function.BooleanSupplier;
import java.util.function.IntPredicate;

/** Cold-start state ordering. The core, not file metadata, decides validity. */
final class StartupResume {
    static final int QUICK=-1,AUTO=0,NONE=1;
    private StartupResume(){}

    static int restore(File cart,boolean enabled,BooleanSupplier locked,IntPredicate load){
        if(!enabled||locked.getAsBoolean())return NONE;
        FileTime quick=written(new File(cart.getPath()+".quick.state"));
        FileTime auto=written(new File(cart.getPath()+".auto.state"));
        // Equal filesystem timestamps cannot establish recency; prefer the explicit save.
        if(quick!=null&&(auto==null||quick.compareTo(auto)>=0)){
            if(!locked.getAsBoolean()&&load.test(QUICK))return QUICK;
            if(auto!=null&&!locked.getAsBoolean()&&load.test(AUTO))return AUTO;
        }else if(auto!=null){
            if(!locked.getAsBoolean()&&load.test(AUTO))return AUTO;
            if(quick!=null&&!locked.getAsBoolean()&&load.test(QUICK))return QUICK;
        }
        return NONE;
    }

    private static FileTime written(File candidate){
        try{
            BasicFileAttributes a=Files.readAttributes(candidate.toPath(),BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
            return a.isRegularFile()?a.lastModifiedTime():null;
        }catch(IOException|SecurityException ignored){return null;}
    }
}
