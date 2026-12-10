package com.gitsnup.mgbaandroid;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class CheatInput {
    private static final Pattern CB=Pattern.compile("([0-9A-Fa-f]{8})[ \t]*([0-9A-Fa-f]{4})");
    private static final Pattern GS=Pattern.compile("([0-9A-Fa-f]{8})[ \t]*([0-9A-Fa-f]{8})");
    private static final Pattern VBA=Pattern.compile("([0-9A-Fa-f]{8})[ \t]*:[ \t]*([0-9A-Fa-f]{2}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{8})");
    private CheatInput(){}
    static String normalize(int format,String raw){
        if(format<0 || format>5 || raw==null || raw.length()>8192)return null;
        Pattern p=format==0?CB:format==5?VBA:GS;
        if(raw.startsWith("\uFEFF"))raw=raw.substring(1);
        StringBuilder result=new StringBuilder();
        int n=0;
        for(String line:raw.split("\r\n|\n|\r")){
            line=line.replaceAll("^[ \t]+|[ \t]+$","");
            if(line.isEmpty())continue;
            Matcher m=p.matcher(line);
            if(!m.matches() || ++n>64)return null;
            if(n>1)result.append('\n');
            result.append(m.group(1)).append(format==5?':':' ').append(m.group(2));
        }
        return n==0?null:result.toString().toUpperCase(java.util.Locale.ROOT);
    }
}
