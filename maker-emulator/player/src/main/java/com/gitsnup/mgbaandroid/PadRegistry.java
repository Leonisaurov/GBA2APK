package com.gitsnup.mgbaandroid;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** UI-owner registry for Android HID handles. Object identity expires on replacement. */
final class PadRegistry {
    static final class Pad {
        final int id;
        final String descriptor,name;
        Pad(int id,String descriptor,String name){this.id=id;this.descriptor=descriptor;this.name=label(name);}
        boolean matchesCurrent(String descriptor,String reportedName){
            return this.descriptor.equals(descriptor)&&name.equals(label(reportedName));
        }
        boolean ownsEvent(int eventId,String descriptor,String reportedName){
            return id==eventId&&matchesCurrent(descriptor,reportedName);
        }
        boolean same(Pad p){return p!=null&&id==p.id&&descriptor.equals(p.descriptor)&&name.equals(p.name);}
        private static String label(String name){
            String value=name==null?"":name.replaceAll("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]"," ").trim();
            int n=value.codePointCount(0,value.length());
            if(n>48)value=value.substring(0,value.offsetByCodePoints(0,48)).trim();
            return value.isEmpty()?"Mando":value;
        }
    }
    private final Map<Integer,Pad> connected=new TreeMap<>();
    private Pad used;
    boolean refresh(List<Pad> observed,int changedId){
        Map<Integer,Pad> next=new TreeMap<>();
        boolean changed=false;
        for(Pad now:observed){
            Pad old=connected.get(now.id);
            Pad stable=now.id!=changedId&&now.same(old)?old:now;
            next.put(now.id,stable);
            if(stable!=old)changed=true;
        }
        if(next.size()!=connected.size())changed=true;
        connected.clear();connected.putAll(next);
        if(!owns(used))used=null;
        return changed;
    }
    List<Pad> snapshot(){return new ArrayList<>(connected.values());}
    boolean owns(Pad p){return p!=null&&connected.get(p.id)==p;}
    boolean editable(Pad p){
        if(!owns(p))return false;
        for(Pad other:connected.values()){
            if(other!=p&&p.descriptor.equals(other.descriptor))return false;
        }
        return true;
    }
    boolean used(Pad p){return p!=null&&p==used;}
    boolean note(int id,String descriptor,String name,Runnable reconcile){
        Pad current=connected.get(id);
        if(current==null||!current.matchesCurrent(descriptor,name))reconcile.run();
        return note(id,descriptor,name);
    }
    boolean note(int id,String descriptor,String name){
        Pad p=connected.get(id);
        if(p==null||!p.matchesCurrent(descriptor,name)||p==used)return false;
        used=p;return true;
    }
}
