package com.gba2apk.game;
final class SerializerPacketLengthsProbe {
    public static void main(String[] args){
        int event=Integer.parseInt(args[0]),clear=Integer.parseInt(args[1]),cursor=Integer.parseInt(args[2]),
            ret=Integer.parseInt(args[3]),state=Integer.parseInt(args[4]),seen=Integer.parseInt(args[5]),
            header=Integer.parseInt(args[6]),size=Integer.parseInt(args[7]);
        for(int mode=0;mode<2;mode++){
            Game g=new Game(new byte[0]);if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
            int record=0x02006800,at=mode==0?record:record-size;
            g.R[0]=event;g.R[1]=0x02006500;g.R[14]=ret|1;
            g.ww(cursor,record);g.ww(clear,-1);g.ww(state,mode<<8);g.wh(header,0xa55a);
            g.wb(at-1,0x99);g.wb(at+4,0x53);
            g.stepFrame(700000);
            int bytes=g.rb(seen),headerId=g.ldrh(at),field=g.ldrh(at+2),end=g.R[0];
            if(g.R[15]!=ret+2||g.R[7]!=0x77||g.rw(clear)!=0||bytes!=size-4*mode||
               headerId!=(event|(mode<<12))||field!=0xa55a||end!=record+4*(1-mode)||
               g.rb(at-1)!=0x99||g.rb(at+4)!=0x53)
                throw new AssertionError("packet length, mode subtract, or exact output guard");
            System.out.println("PASS exact serializer size and detached packet header in mode "+mode);
        }
    }
}
