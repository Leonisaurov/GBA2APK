package com.gitsnup.mgbaandroid;

final class DirectChatPolicy {
    static final long TTL=4000;
    private long generation,seen,deadline;
    private boolean active;
    private String line;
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
        generation=token;seen=0;active=true;line=null;deadline=0;return true;
    }
    void close(){active=false;line=null;deadline=0;}
    boolean put(long token,long deliveryId,String text,long dequeuedAt,long now){
        if(!active||token!=generation||deliveryId<=seen||dequeuedAt<0||now<dequeuedAt
                ||dequeuedAt>Long.MAX_VALUE-TTL||now-dequeuedAt>=TTL||!valid(text))return false;
        seen=deliveryId;line=text;deadline=dequeuedAt+TTL;return true;
    }
    String read(long now){
        if(!active||now<deadline-TTL||now>=deadline){line=null;deadline=0;}
        return line;
    }
    static int maxWidth(int safeWidth,float density){
        if(safeWidth<=0||!Float.isFinite(density)||density<=0)return 0;
        int inset=(int)Math.ceil(24*density);
        return Math.max(0,Math.min(safeWidth-inset,(int)(560*density)));
    }
}
