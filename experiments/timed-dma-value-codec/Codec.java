package com.gba2apk.game;

import java.io.*;
import java.lang.reflect.*;

// Experiment only: reflection avoids edits to the scheduler and checkpoint schema.
final class Codec {
    private static final int MAGIC=0x444d4101, MAX=230;
    private static final long NEVER=TimedDma.NEVER;
    private static final Class<?> CURSOR=type("TimedDma$Cursor");
    private static Class<?> type(String name){
        try{return Class.forName("com.gba2apk.game."+name);}
        catch(ReflectiveOperationException e){throw new AssertionError(e);}
    }
    private static Field field(Object o,String name)throws ReflectiveOperationException{
        Field f=o.getClass().getDeclaredField(name);f.setAccessible(true);return f;
    }
    private static int i(Object o,String k)throws ReflectiveOperationException{return field(o,k).getInt(o);}
    private static long l(Object o,String k)throws ReflectiveOperationException{return field(o,k).getLong(o);}
    private static boolean b(Object o,String k)throws ReflectiveOperationException{return field(o,k).getBoolean(o);}

    private static final class Slot {
        int src,dst,width,count,ss,ds,cursorS,cursorD,remaining;
        long ready;
        boolean reload,started;
    }
    private static final class State {
        long now,deadline;
        int selected,phase,data,previous;
        boolean seq;
        final Slot[] channels=new Slot[4];
    }

    static byte[] encode(TimedDma d)throws Exception{
        State s=new State();
        s.now=l(d,"clock");s.deadline=l(d,"busDeadline");s.selected=i(d,"selected");
        s.phase=i(d,"phase");s.data=s.phase==2?i(d,"data"):0;s.previous=i(d,"previousBeat");
        s.seq=s.phase!=0&&b(d,"sequential");
        Object[] slots=(Object[])field(d,"channels").get(d);
        for(int k=0;k<4;k++)if(slots[k]!=null){
            Object c=slots[k];TimedDma.Transfer p=(TimedDma.Transfer)field(c,"spec").get(c);
            Slot t=new Slot();s.channels[k]=t;
            t.src=p.source;t.dst=p.destination;t.width=p.width;t.count=p.count;
            t.ss=p.sourceStep;t.ds=p.destinationStep;t.reload=p.reloadDestination;
            t.cursorS=i(c,"source");t.cursorD=i(c,"destination");t.remaining=i(c,"remaining");
            t.ready=l(c,"readyAt");t.started=b(c,"started");
        }
        validate(s);
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(bytes)){
            out.writeInt(MAGIC);out.writeLong(s.now);out.writeLong(s.deadline);
            out.writeByte(s.selected);out.writeByte(s.phase);out.writeInt(s.data);
            out.writeByte(s.previous);out.writeBoolean(s.seq);
            for(Slot t:s.channels){
                out.writeBoolean(t!=null);
                if(t==null)continue;
                out.writeInt(t.src);out.writeInt(t.dst);out.writeByte(t.width);out.writeInt(t.count);
                out.writeByte(t.ss);out.writeByte(t.ds);out.writeBoolean(t.reload);
                out.writeInt(t.cursorS);out.writeInt(t.cursorD);out.writeInt(t.remaining);
                out.writeLong(t.ready);out.writeBoolean(t.started);
            }
        }
        return bytes.toByteArray();
    }

    static TimedDma decode(byte[] bytes)throws Exception{
        if(bytes.length>MAX)throw new IOException("oversized scheduler");
        State s=new State();
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(bytes))){
            if(in.readInt()!=MAGIC)throw new IOException("unsupported scheduler version");
            s.now=in.readLong();s.deadline=in.readLong();s.selected=in.readByte();s.phase=in.readUnsignedByte();
            s.data=in.readInt();s.previous=in.readByte();s.seq=bool(in);
            for(int k=0;k<4;k++)if(bool(in)){
                Slot t=new Slot();s.channels[k]=t;
                t.src=in.readInt();t.dst=in.readInt();t.width=in.readUnsignedByte();t.count=in.readInt();
                t.ss=in.readByte();t.ds=in.readByte();t.reload=bool(in);
                t.cursorS=in.readInt();t.cursorD=in.readInt();t.remaining=in.readInt();
                t.ready=in.readLong();t.started=bool(in);
            }
            if(in.read()!=-1)throw new IOException("extra scheduler data");
        }
        validate(s); // no scheduler or callback is constructed before validation
        TimedDma d=new TimedDma();
        field(d,"clock").setLong(d,s.now);field(d,"busDeadline").setLong(d,s.deadline);
        field(d,"selected").setInt(d,s.selected);field(d,"phase").setInt(d,s.phase);
        field(d,"data").setInt(d,s.data);field(d,"previousBeat").setInt(d,s.previous);field(d,"sequential").setBoolean(d,s.seq);
        Object[] slots=(Object[])field(d,"channels").get(d);
        Constructor<?> ctor=CURSOR.getDeclaredConstructor(TimedDma.Transfer.class,long.class);
        ctor.setAccessible(true);
        for(int k=0;k<4;k++)if(s.channels[k]!=null){
            Slot t=s.channels[k];
            Object c=ctor.newInstance(new TimedDma.Transfer(t.src,t.dst,t.width,t.count,t.ss,t.ds,t.reload),t.ready);
            field(c,"source").setInt(c,t.cursorS);field(c,"destination").setInt(c,t.cursorD);
            field(c,"remaining").setInt(c,t.remaining);field(c,"started").setBoolean(c,t.started);
            slots[k]=c;
        }
        return d;
    }
    private static boolean bool(DataInputStream r)throws IOException{
        int n=r.readUnsignedByte();if(n>1)throw new IOException("invalid boolean");return n==1;
    }
    private static void require(boolean yes)throws IOException{if(!yes)throw new IOException("invalid scheduler state");}
    private static boolean step(int s,int w){return s==0||s==w||s==-w;}
    private static boolean range(int p,int step,int count,int width){
        long last=p+(long)(count-1)*step,lo=Math.min(p,last),hi=Math.max(p,last)+width;
        return (lo>=0x02000000&&hi<=0x02040000)||(lo>=0x03000000&&hi<=0x03008000);
    }
    private static void validate(State s)throws IOException{
        require(s.now>=0&&s.now<NEVER&&s.phase>=0&&s.phase<=3&&s.previous>=-1&&s.previous<4);
        require(s.phase==0?s.selected==-1&&s.deadline==NEVER&&!s.seq:
            s.selected>=0&&s.selected<4&&s.channels[s.selected]!=null&&s.deadline>=s.now&&
            s.deadline<NEVER&&s.deadline-s.now<=1025);
        require(s.phase==2||s.data==0);
        require(s.phase!=3||s.previous==s.selected);
        require(!s.seq||s.previous==s.selected);
        for(int k=0;k<4;k++){
            Slot t=s.channels[k];if(t==null)continue;
            boolean selected=k==s.selected, finish=selected&&s.phase==3;
            require((t.width==2||t.width==4)&&t.count>=1&&t.count<=(k==3?65536:16384));
            require((t.src&(t.width-1))==0&&(t.dst&(t.width-1))==0&&step(t.ss,t.width)&&step(t.ds,t.width)&&
                (!t.reload||t.ds==t.width)&&range(t.src,t.ss,t.count,t.width)&&range(t.dst,t.ds,t.count,t.width));
            require(t.remaining<=t.count&&(finish?t.remaining==0:t.remaining>0));
            int done=t.count-t.remaining;
            require(t.cursorS==t.src+(long)done*t.ss&&t.cursorD==t.dst+(long)done*t.ds);
            require(t.ready==-1?s.selected>=0:
                !selected&&!t.started&&t.ready>=s.now&&t.ready<NEVER&&t.ready-s.now<=TimedDma.ACTIVATE_CYCLES);
            require(t.started||done==0);
            require(!t.started||t.ready==-1);
            require(!selected||t.started&&(s.phase!=2||t.width!=2||(s.data&~0xffff)==0));
        }
    }
}
