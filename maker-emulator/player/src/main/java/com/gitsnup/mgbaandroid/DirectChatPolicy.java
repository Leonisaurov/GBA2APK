package com.gitsnup.mgbaandroid;

import java.util.function.BooleanSupplier;

final class DirectChatPolicy {
    static final long TTL=4000;
    private long generation,seen,deadline;
    private boolean active;
    private String line;
    private BooleanSupplier permitted;
    static boolean valid(String s){
        if(s==null||s.isEmpty()||s.length()>160)return false;
        int chars=0;boolean visible=false;
        for(int i=0;i<s.length();){
            int c=s.codePointAt(i);i+=Character.charCount(c);
            if(++chars>80||Character.isISOControl(c))return false;
            int kind=Character.getType(c);
            if(kind==Character.FORMAT||kind==Character.LINE_SEPARATOR||kind==Character.PARAGRAPH_SEPARATOR||kind==Character.SURROGATE)return false;
            if(!Character.isWhitespace(c)&&!Character.isSpaceChar(c))visible=true;
        }
        return visible;
    }
    boolean open(long token){
        if(token<=generation)return false;
        generation=token;seen=0;active=true;clearLine();return true;
    }
    private void clearLine(){line=null;deadline=0;permitted=null;}
    void close(){active=false;clearLine();}
    boolean put(long token,long deliveryId,String text,long receivedAt,long now){
        return put(token,deliveryId,text,receivedAt,now,()->true);
    }
    boolean put(long token,long deliveryId,String text,long receivedAt,long now,BooleanSupplier scope){
        if(!active||token!=generation||deliveryId<=seen||receivedAt<0||now<receivedAt
                ||receivedAt>Long.MAX_VALUE-TTL||now-receivedAt>=TTL||!valid(text)||scope==null||!scope.getAsBoolean())return false;
        seen=deliveryId;line=text;deadline=receivedAt+TTL;permitted=scope;return true;
    }
    String read(long now){
        if(!active||now<deadline-TTL||now>=deadline||permitted==null||!permitted.getAsBoolean())clearLine();
        return line;
    }
    static int maxWidth(int safeWidth,float density){
        if(safeWidth<=0||!Float.isFinite(density)||density<=0)return 0;
        int inset=(int)Math.ceil(24*density);
        return Math.max(0,Math.min(safeWidth-inset,(int)(560*density)));
    }
}
