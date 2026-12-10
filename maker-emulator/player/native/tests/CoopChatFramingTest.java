package com.gitsnup.mgbaandroid;

import java.io.*;
import java.util.Arrays;

public final class CoopChatFramingTest {
    private static int count;
    private static void check(boolean value){if(!value)throw new AssertionError("case "+count);++count;}
    private static void consent(boolean supported,boolean offered,int remote,boolean expected)throws Exception{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(remote<0?new byte[0]:new byte[]{(byte)remote}));
        check(CoopChatFraming.consent(supported,offered,in,new DataOutputStream(out))==expected);
        check(Arrays.equals(out.toByteArray(),supported?new byte[]{(byte)(offered?1:0)}:new byte[0]));
    }
    private static void cycle(boolean chat,byte[] payload)throws Exception{
        ByteArrayOutputStream wire=new ByteArrayOutputStream();
        CoopChatFraming.write(chat,new DataOutputStream(wire),payload);
        check(wire.size()==payload.length+(chat?1:0));
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(wire.toByteArray()));
        int first=in.readUnsignedByte();
        byte[] received=CoopChatFraming.start(chat,first);
        in.readFully(received,chat?0:1,received.length-(chat?0:1));
        check(CoopChatFraming.valid(chat,received)&&Arrays.equals(received,payload)&&in.read()==-1);
    }
    public static void main(String[] args)throws Exception{
        consent(false,true,-1,false);
        for(int i=0;i<2;i++)for(int j=0;j<2;j++)consent(true,i==1,j,i==1&&j==1);
        for(int invalid:new int[]{-1,2,255}){
            try{consent(true,true,invalid,false);throw new AssertionError("invalid consent accepted");}
            catch(IOException expected){++count;}
        }
        byte[] a=new byte[16],b=new byte[16],c=new byte[16];a[0]=1;b[0]=2;c[0]=3;
        long epoch=CoopChatFraming.deriveEpoch(a,b);
        check(epoch>0&&epoch<=0xffffffffL&&epoch==CoopChatFraming.deriveEpoch(a,b));
        check(epoch!=CoopChatFraming.deriveEpoch(a,c)&&epoch!=CoopChatFraming.deriveEpoch(b,a));
        for(byte[] invalid:new byte[][]{new byte[16],a,new byte[15]}){
            try{CoopChatFraming.deriveEpoch(a,invalid);throw new AssertionError("invalid nonce accepted");}
            catch(IOException expected){++count;}
        }
        PipedInputStream hostIn=new PipedInputStream(),joinIn=new PipedInputStream();
        try(PipedOutputStream hostOut=new PipedOutputStream(joinIn);PipedOutputStream joinOut=new PipedOutputStream(hostIn)){
            java.util.concurrent.FutureTask<Long> host=new java.util.concurrent.FutureTask<>(()->
                CoopChatFraming.busyEpoch(true,new DataInputStream(hostIn),new DataOutputStream(hostOut)));
            Thread worker=new Thread(host);worker.setDaemon(true);worker.start();
            long join=CoopChatFraming.busyEpoch(false,new DataInputStream(joinIn),new DataOutputStream(joinOut));
            check(join==host.get(2,java.util.concurrent.TimeUnit.SECONDS));
        }
        byte[] presence=new byte[16];presence[0]=(byte)0xe8;
        cycle(false,presence);cycle(true,presence);
        for(int length:new int[]{23,41,102}){
            byte[] data=new byte[length];data[0]=0x47;data[1]=0x42;data[2]=0x43;data[3]=1;
            cycle(true,data);check(!CoopChatFraming.valid(false,data));
            data[0]^=1;check(!CoopChatFraming.valid(true,data));
        }
        for(int n:new int[]{0,15,17,22,103,255}){
            try{CoopChatFraming.start(true,n);throw new AssertionError("invalid length accepted");}
            catch(IOException expected){++count;}
        }
        System.out.println("PASS "+count+" exact co-op opt-in and framing controls");
    }
}
