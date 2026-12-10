package com.gitsnup.mgbaandroid;

import java.io.DataOutputStream;
import java.io.DataInputStream;
import java.io.IOException;

/** ABI4 remains exactly sixteen raw bytes; exact signed ABI7 uses bounded length framing. */
final class CoopChatFraming {
    private CoopChatFraming(){}
    static boolean consent(boolean supported,boolean offered,DataInputStream in,DataOutputStream out)throws IOException{
        if(!supported)return false; // No extra bytes for legacy peers.
        out.writeByte(offered?1:0);out.flush();
        int remote=in.readUnsignedByte();
        if(remote>1)throw new IOException("Invalid chat consent");
        return offered&&remote==1;
    }
    static boolean valid(boolean chat,byte[] bytes){
        if(bytes==null)return false;
        if(bytes.length==16)return true;
        return chat&&bytes.length>=23&&bytes.length<=102&&bytes[0]==0x47&&
            bytes[1]==0x42&&bytes[2]==0x43&&bytes[3]==1;
    }
    static byte[] start(boolean chat,int first)throws IOException{
        if(!chat){byte[] frame=new byte[16];frame[0]=(byte)first;return frame;}
        if(first!=16&&(first<23||first>102))throw new IOException("co-op frame length");
        return new byte[first];
    }
    static void write(boolean chat,DataOutputStream out,byte[] frame)throws IOException{
        if(!valid(chat,frame))throw new IOException("co-op frame shape");
        if(chat)out.writeByte(frame.length);
        out.write(frame);
    }
}
