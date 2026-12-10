package app.gbamaker.linklabui;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Test-only admission rules. Never normalizes or repairs the invitation. */
final class GuestEditorPolicy {
    private static final Pattern ROLE=Pattern.compile("app\\.gbamaker\\.game\\.g[0-9a-f]{16}");
    private static final Pattern INVITE=Pattern.compile(
        "gbalink1:10\\.0\\.2\\.([1-9][0-9]{0,2}):([1-9][0-9]{0,4}):([A-Za-z0-9_-]{43}):([A-Za-z0-9_-]{32})");
    private GuestEditorPolicy() {}

    static boolean isGuestPackage(String packageName) {
        return packageName!=null && ROLE.matcher(packageName).matches();
    }

    static String invite(byte[] raw,int size) {
        if(raw==null||size<1||size>120||size>raw.length)return null;
        String ascii=new String(raw,0,size,StandardCharsets.US_ASCII);
        Matcher m=INVITE.matcher(ascii);
        if(!m.matches())return null;
        int number=Integer.parseInt(m.group(1)), port=Integer.parseInt(m.group(2));
        if(number<16||number>254||port>65535)return null;
        for(int i=3;i<=4;i++){
            final byte[] decoded=Base64.getUrlDecoder().decode(m.group(i));
            try {
                if(!Base64.getUrlEncoder().withoutPadding().encodeToString(decoded).equals(m.group(i)))return null;
            } finally {
                java.util.Arrays.fill(decoded,(byte)0);
            }
        }
        return ascii;
    }

    static boolean mayFill(String previous,String invitation) {
        return invitation!=null&&(previous==null||previous.isEmpty()||previous.equals("gbalink1:…")||
               invitation.startsWith(previous));
    }

    static boolean exactForm(boolean rootOwned,int titles,int positives,int editors,boolean eligible) {
        return rootOwned&&titles==1&&positives==1&&editors==1&&eligible;
    }
}
