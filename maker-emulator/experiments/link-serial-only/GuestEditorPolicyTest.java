package app.gbamaker.linklabui;

import java.nio.charset.StandardCharsets;

public final class GuestEditorPolicyTest {
    private static void check(boolean v){if(!v)throw new AssertionError("Link guest helper policy");}
    private static String decode(String input){
        byte[] raw=input.getBytes(StandardCharsets.US_ASCII);
        return GuestEditorPolicy.invite(raw,raw.length);
    }
    public static void main(String[] args){
        String pin="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        String secret="BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
        String invite="gbalink1:10.0.2.17:4567:"+pin+":"+secret;
        check(invite.equals(decode(invite)));
        for(String bad:new String[]{invite+"\n",invite+";cmd",invite.replace("10.0.2.17","10.0.2.2"),
            invite.replace(":4567:",":65536:"),invite.replace(pin,pin.substring(1)+"B"),"",invite+invite}){
            check(decode(bad)==null);
        }
        check(GuestEditorPolicy.isGuestPackage("app.gbamaker.game.g1234567890abcdef"));
        check(!GuestEditorPolicy.isGuestPackage("app.gbamaker.linklabui"));
        check(!GuestEditorPolicy.isGuestPackage("app.gbamaker.game.g1234567890abcdef.other"));
        check(GuestEditorPolicy.mayFill("",invite));
        check(GuestEditorPolicy.mayFill("gbalink1:…",invite));
        check(GuestEditorPolicy.mayFill(invite.substring(0,10),invite));
        check(!GuestEditorPolicy.mayFill("private other text",invite));
        check(GuestEditorPolicy.exactForm(true,1,1,1,true));
        check(!GuestEditorPolicy.exactForm(false,1,1,1,true));
        check(!GuestEditorPolicy.exactForm(true,1,1,2,true));
        check(!GuestEditorPolicy.exactForm(true,1,1,1,false));
        System.out.println("PASS Link editor helper policy controls");
    }
}
