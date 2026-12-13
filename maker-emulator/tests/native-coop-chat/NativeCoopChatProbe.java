package com.gitsnup.mgbaandroid;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

final class NativeCoopChatProbe {
    private static final int SIZE=0x1000000;
    private static final long MAGIC4=0x34422046, MAGIC7=0x37422046, EPOCH=0x789abcde, TICKET=0xf1234567L;
    private static native long create();
    private static native void close(long core);
    private static native void set(long core,int offset,long value,int width);
    private static native long getWord(long core,int offset);
    private static native void linkLock(long core,boolean lock);
    private static void check(boolean b,String why){if(!b)throw new AssertionError(why);}
    private static void word(long core,int off,long value){set(core,off,value,4);}
    private static void lane(long core,int off,int value){set(core,off,value,1);}
    private static void header(long c,boolean chat){
        word(c,32,1);set(c,46,1,2);
        if(chat){word(c,52,MAGIC7);word(c,92,~MAGIC7);}
    }
    private static void publishTwice(long c,long magic){
        check(DirectCoopNative.chatContact(c)==null,"no access before consent");
        DirectCoopNative.menuPoll(c);word(c,32,2);DirectCoopNative.menuPoll(c);
        int ticket=DirectCoopNative.nextTicket(c);
        check(ticket>0&&DirectCoopNative.menuWrite(c,1,ticket,20),"local menu request");
        set(c,248,ticket,2);lane(c,250,1);
        check(DirectCoopNative.profile(c,ticket,1,new byte[]{65,0,0,0,0,0,0,0},0),"local consent");
        check(DirectCoopNative.confirmedText(c)==null,"outbox before synchronization");
        check(DirectCoopNative.publish(c,EPOCH,7,1,0,1,0,0,0),"first host publication");
        check(getWord(c,0)==magic,"variant-specific host magic");
        word(c,32,3);word(c,36,EPOCH);word(c,48,1);set(c,46,9,2);
        DirectCoopNative.sample(c);
        check(DirectCoopNative.publish(c,EPOCH,7,2,1,1,0,0,0),"second host publication");
        word(c,32,4);word(c,48,2);DirectCoopNative.sample(c);
    }
    private static void input(long c,String message){
        for(int i=0;i<16;i++)lane(c,216+i,i<message.length()?message.charAt(i):255);
    }
    private static void denied(long c,String why){
        check(DirectCoopNative.confirmedText(c)==null,why);
        check(!DirectCoopNative.ackText(c,EPOCH,TICKET),"cannot acknowledge "+why);
        check(getWord(c,232)==0&&getWord(c,236)==0,"no acknowledgment write "+why);
    }
    private static void releaseBeforeGuestPulse(byte[] proof) {
        for(boolean chat:new boolean[]{false,true})for(int observed=0;observed<2;observed++){
            long c=create();
            try{
                header(c,chat);
                set(c,248,17,2);lane(c,250,1); // Historical reply, not authority.
                check(arm(c,chat,proof),"arm before any owner writes");
                if(observed!=0)DirectCoopNative.menuPoll(c);
                DirectCoopNative.disarm(c,true);
                check(arm(c,chat,proof),"explicit clean stop permanently retired the untouched native core");
                check((getWord(c,248)&0xffffff)==0x010011&&getWord(c,0)==0
                        &&getWord(c,105)==0,"the fresh session retains only the unchanged guest reply");
                DirectCoopNative.menuPoll(c);
                check(DirectCoopNative.nextTicket(c)==0,"restart still needs a second heartbeat");
                word(c,32,2); DirectCoopNative.menuPoll(c);
                check(DirectCoopNative.nextTicket(c)==18,"restart cannot reuse the historical ticket");
            }finally{close(c);}
        }
        for(int dirty:new int[]{0,36,105,232}) {
            long c=create();
            try{
                header(c,true);
                check(arm(c,true,proof),"arm before dirty control");
                lane(c,dirty,1);
                DirectCoopNative.disarm(c,true);
                check((getWord(c,dirty)&255)==1,"uncertain stop cannot clear dirty memory");
                lane(c,dirty,0);
                check(!arm(c,true,proof),"dirty stop must remain retired after memory looks clean");
            }finally{close(c);}
        }
        long c=create();
        try{
            header(c,true);
            check(arm(c,true,proof),"arm before fail-closed control");
            DirectCoopNative.disarm(c,false);
            check(!arm(c,true,proof),"non-explicit release stays fail-closed");
        }finally{close(c);}
        System.out.println("PASS native fresh reconnect after explicit clean early release, no guest writes");
    }

    private static boolean arm(long c,boolean chat,byte[] proof){
        return chat?DirectCoopNative.armChat(c,proof,SIZE):DirectCoopNative.arm(c,proof,SIZE);
    }

    public static void main(String[] args)throws Exception {
        System.load(args[0]);
        check(DirectCoopNative.built(),"expected JNI bridge");
        byte[] proof=MessageDigest.getInstance("SHA-256").digest(new byte[SIZE]);
        releaseBeforeGuestPulse(proof);
        long old=create(), c=create();
        check(old!=0&&c!=0,"fixture allocation");
        try{
            header(old,false);header(c,true);
            check(!DirectCoopNative.armChat(old,proof,SIZE),"ABI 4 cannot arm chat");
            check(!DirectCoopNative.arm(c,proof,SIZE),"ABI 7 cannot downgrade through ABI 4 entry");
            byte[] wrong=proof.clone();wrong[0]^=1;
            check(!DirectCoopNative.armChat(c,wrong,SIZE),"actual bytes must match");
            check(!DirectCoopNative.armChat(c,proof,SIZE-1),"exact length");
            word(c,92,0);check(!DirectCoopNative.armChat(c,proof,SIZE),"version complement");
            word(c,92,~MAGIC7);
            check(DirectCoopNative.arm(old,proof,SIZE)&&DirectCoopNative.armChat(c,proof,SIZE),"explicit matching ABI");
            check(!DirectCoopNative.armChat(c,proof,SIZE),"duplicate arm");
            publishTwice(old,MAGIC4);publishTwice(c,MAGIC7);
            lane(c,82,3);lane(c,83,1);word(c,84,TICKET);word(c,208,EPOCH);word(c,212,124);
            input(c,"Hello, GBA!");
            word(old,52,MAGIC7);word(old,92,~MAGIC7);
            check(DirectCoopNative.chatContact(old)==null&&DirectCoopNative.confirmedText(old)==null,
                "live ABI 7 signature cannot promote armed ABI 4 core");
            check(Arrays.equals(new long[]{3,TICKET},DirectCoopNative.chatContact(c)),"typed contact");
            byte[] bytes=DirectCoopNative.confirmedText(c);
            check(bytes!=null,"outbox after synchronized local approval");
            ByteBuffer packet=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
            check(Integer.toUnsignedLong(packet.getInt())==EPOCH&&Integer.toUnsignedLong(packet.getInt())==TICKET&&
                new String(bytes,8,bytes.length-8,StandardCharsets.US_ASCII).equals("Hello, GBA!"),"little-endian envelope");
            check(!DirectCoopNative.ackText(c,EPOCH+1,TICKET)&&
                !DirectCoopNative.ackText(c,EPOCH,TICKET+0x100000000L),"exact unsigned ack arguments");
            for(String bad:new String[]{"","   ","1234567890123","Bad:syntax","Bad\nChar"}){input(c,bad);denied(c,bad);}
            input(c,"Pad");lane(c,231,'X');denied(c,"non-EOS padding");input(c,"0123456789!?");
            check(DirectCoopNative.confirmedText(c).length==20,"12-character boundary");
            int[][] cases={{83,0,1},{82,4,3}};
            for(int[] row:cases){lane(c,row[0],row[1]);denied(c,"contact guard");lane(c,row[0],row[2]);}
            for(int due:new int[]{3,4,125}){word(c,212,due);denied(c,"invalid expiry");}
            word(c,212,5);
            word(c,208,EPOCH+1);denied(c,"wrong guest epoch");word(c,208,EPOCH);
            word(c,92,0);denied(c,"live signature changed");word(c,92,~MAGIC7);
            word(c,32,5);denied(c,"unobserved heartbeat");word(c,32,4);
            AtomicBoolean escaped=new AtomicBoolean();
            Thread wrongThread=new Thread(()->escaped.set(DirectCoopNative.confirmedText(c)!=null||
                DirectCoopNative.ackText(c,EPOCH,TICKET)));
            wrongThread.start();wrongThread.join();check(!escaped.get(),"owner thread only");
            linkLock(c,true);denied(c,"generic Link owns core");linkLock(c,false);
            check(DirectCoopNative.ackText(c,EPOCH,TICKET)&&getWord(c,232)==EPOCH&&getWord(c,236)==TICKET,
                "one exact ACK wrote only typed owner fields");
            check(DirectCoopNative.confirmedText(c)==null&&!DirectCoopNative.ackText(c,EPOCH,TICKET),"one-shot acknowledgment");
            DirectCoopNative.disarm(c,true);
            check(getWord(c,0)==0&&getWord(c,232)==0&&getWord(c,236)==0,"healthy release clears host-owned state");
            check(DirectCoopNative.chatContact(c)==null,"no chat after release");
        }finally{close(old);close(c);}
        System.out.println("PASS native JNI ABI4 isolation, ABI7 owner/contact/outbox/ACK and negative controls");
    }
}
