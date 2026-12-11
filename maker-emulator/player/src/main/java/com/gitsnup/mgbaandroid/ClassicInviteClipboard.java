package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.content.*;
import android.os.PersistableBundle;
import java.security.SecureRandom;
import java.util.Arrays;

/** Explicit, sensitive clipboard lease. Never clear someone else's copy. */
final class ClassicInviteClipboard {
    private static final String SENSITIVE="android.content.extra.IS_SENSITIVE";
    private final Activity activity;
    private ClassicInvitationRetention lease;
    ClassicInviteClipboard(Activity activity){this.activity=activity;}
    private ClipboardManager manager(){return activity.getSystemService(ClipboardManager.class);}
    boolean copy(String code){
        if(!valid(code))return false;
        ClipboardManager manager=manager();
        if(manager==null)return false;
        byte[] nonce=new byte[16];
        new SecureRandom().nextBytes(nonce);
        String marker="Link Bluetooth "+java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(nonce);
        ClipData clip=ClipData.newPlainText(marker,code);
        PersistableBundle flags=new PersistableBundle();
        flags.putBoolean(SENSITIVE,true);
        clip.getDescription().setExtras(flags);
        try{manager.setPrimaryClip(clip);lease=new ClassicInvitationRetention(marker,code);return true;}
        catch(RuntimeException blocked){return false;}
    }
    String paste(){
        ClipboardManager manager=manager();
        if(manager==null)return null;
        try{
            ClipData clip=manager.getPrimaryClip();
            if(clip==null||clip.getItemCount()!=1||!clip.getDescription().hasMimeType("text/plain"))return null;
            CharSequence value=clip.getItemAt(0).getText();
            if(value==null||value.length()>128)return null;
            String code=value.toString().trim();
            return valid(code)?code:null;
        }catch(RuntimeException blocked){return null;}
    }
    /** False means clipboard access is inconclusive and the owner may retry. */
    boolean clearOwned(){
        if(lease==null)return true;
        ClipboardManager manager=manager();
        if(manager==null)return false;
        boolean resolved=lease.clearOwned(new ClassicInvitationRetention.Clipboard(){
            @Override public ClassicInvitationRetention.Snapshot read(){
                ClipData current=manager.getPrimaryClip();
                if(current==null)return null; // empty or not currently readable
                CharSequence text=current.getItemCount()==1&&current.getDescription().hasMimeType("text/plain")
                    ?current.getItemAt(0).getText():null;
                return new ClassicInvitationRetention.Snapshot(current.getDescription().getLabel(),text);
            }
            @Override public CharSequence currentLabel(){
                // Recheck at the last available Android API boundary.
                ClipDescription latest=manager.getPrimaryClipDescription();
                return latest==null?null:latest.getLabel();
            }
            @Override public void clear(){manager.clearPrimaryClip();}
        });
        if(resolved)lease=null;
        return resolved;
    }
    private static boolean valid(String code){
        try{byte[][] parts=ClassicPeerTls.decode(code);Arrays.fill(parts[1],(byte)0);return true;}
        catch(IllegalArgumentException bad){return false;}
    }
}
