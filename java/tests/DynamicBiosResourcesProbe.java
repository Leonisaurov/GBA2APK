package com.gba2apk.game;

public final class DynamicBiosResourcesProbe {
    private static final int SRC=0x02011200, DST=0x02012200;
    private static void call(Game g,int service,int src,int dst,boolean thumb){
        if(thumb)g.CPSR|=Game.CPSR_T;else g.CPSR&=~Game.CPSR_T;
        g.R[0]=src;g.R[1]=dst;g.R[3]=0x3456;
        g.swi(thumb?service:service<<16,0x08000420);
    }
    private static void equal(int a,int b){if(a!=b)throw new AssertionError(Integer.toHexString(a)+" != "+Integer.toHexString(b));}
    private static void reject(Runnable op,String message){
        try{op.run();}catch(IllegalStateException e){if(e.getMessage().contains(message))return;throw e;}
        throw new AssertionError("entrada no rechazada: "+message);
    }
    private static void packedBounds(Game g,boolean thumb){
        final int edge=0x02040000, base=edge-0x40000, sentinel=0x3a4b5c81;
        g.ww(base,sentinel);
        g.ww(edge-8,0x430);g.wh(edge-4,0x5c81);
        call(g,0x14,edge-8,DST,thumb);
        equal(g.rw(DST),0x5c5c5c5c);equal(g.rw(base),sentinel);
        g.ww(SRC,0x430);g.wh(SRC+4,0x5c82); // Preserve oversized-RLE clipping.
        call(g,0x14,SRC,edge-4,thumb);
        equal(g.rw(edge-4),0x5c5c5c5c);equal(g.rw(base),sentinel);
        reject(()->call(g,0x14,SRC,edge-2,thumb),"destino de compresión");
        equal(g.rw(base),sentinel);equal(g.rw(edge-4),0x5c5c5c5c);

        g.ww(edge-4,0x430);g.ww(DST,0xdeadbeef);
        reject(()->call(g,0x14,edge-4,DST,thumb),"flujo de compresión");
        equal(g.rw(DST),0xdeadbeef);equal(g.rw(base),sentinel);
        g.ww(edge-8,0x510);g.ww(edge-4,0x00107740); // One literal, match with distance one.
        call(g,0x11,edge-8,DST,thumb);
        equal(g.rw(DST),0x77777777);equal(g.rb(DST+4),0x77);
        g.ww(edge-4,0x00776220); // Two literals, match missing byte two.
        g.ww(DST,0xdeadbeef);g.wb(DST+4,0x88);
        reject(()->call(g,0x11,edge-8,DST,thumb),"flujo de compresión");
        equal(g.rw(DST),0xdeadbeef);equal(g.rb(DST+4),0x88);equal(g.rw(base),sentinel);
        g.ww(SRC,0x330);g.wh(SRC+4,0x5c80);
        g.ww(0x06017ffc,0x12345678);g.ww(0x06010000,0x01020304);
        call(g,0x15,SRC,0x06017ffc,thumb);
        equal(g.rw(0x06017ffc),0x12345c5c);equal(g.rw(0x06010000),0x01020304);
        reject(()->call(g,0x15,SRC,0x06017ffe,thumb),"destino de compresión");
        equal(g.rw(0x06017ffc),0x12345c5c);equal(g.rw(0x06010000),0x01020304);

        int stack=g.R[13],input=stack-16;
        g.ww(input,0x430);g.wh(input+4,0x5c81);g.ww(stack,0x23456789);
        call(g,0x14,input,stack-4,thumb);
        equal(g.rw(stack-4),0x5c5c5c5c);equal(g.rw(input),0x430);
        reject(()->call(g,0x14,input,stack-2,thumb),"destino de compresión");
        equal(g.rw(stack-4),0x5c5c5c5c);equal(g.rw(stack),0x23456789);
    }
    private static void packedSourceAlignment(Game g,boolean thumb){
        // Present an actual shifted stream, not a misaligned pointer into an
        // aligned header. This tests our detached contract, not hardware UB.
        int source=SRC+0x80,destination=DST+0x80;
        for(int service:new int[]{0x11,0x14})for(int shift=0;shift<5;shift++){
            int address=source+shift;
            byte[] stream=service==0x11?new byte[]{0x10,4,0,0,0,0x51,0x52,0x53,0x54}
                :new byte[]{0x30,4,0,0,3,0x51,0x52,0x53,0x54};
            for(int i=0;i<16;i++)g.wb(source+i,0xa9);
            for(int i=0;i<stream.length;i++)g.wb(address+i,stream[i]);
            g.ww(destination-4,0x23456789);g.ww(destination,0xf1a23345);g.ww(destination+4,0x98123456);
            if((shift&3)==0){
                call(g,service,address,destination,thumb);
                equal(g.rw(destination),0x54535251);
            }else{
                reject(()->call(g,service,address,destination,thumb),"cabecera de compresión");
                equal(g.rw(destination),0xf1a23345);
                equal(g.R[0],address);equal(g.R[1],destination);
            }
            equal(g.rw(destination-4),0x23456789);equal(g.rw(destination+4),0x98123456);
            for(int i=0;i<stream.length;i++)equal(g.rb(address+i),stream[i]&255);
        }
    }
    public static void main(String[] ignored){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("prueba requiere JVM sin ROM");
        for(boolean thumb:new boolean[]{false,true}){
            Game g=new Game(new byte[0]);
            for(int symbol:new int[]{4,8}){
                g.ww(SRC,(8<<8)|0x20|symbol);
                // Tree-size=1, root chooses two terminal leaves.
                g.ww(SRC+4,(11<<24)|(3<<16)|(0xc0<<8)|1);
                g.ww(SRC+8,0x96690000);
                g.ww(DST-4,0xdeadbeef);g.ww(DST+8,0xdecafbad);
                call(g,0x13,SRC,DST,thumb);
                if(symbol==4){equal(g.rw(DST),0x3bb3b33b);equal(g.rw(DST+4),0xb33b3bb3);}
                else{equal(g.rw(DST),0x0b03030b);equal(g.rw(DST+4),0x030b0b03);}
                equal(g.R[0],SRC+12);equal(g.R[1],DST+8);equal(g.R[3],0x3456);
                equal(g.rw(DST-4),0xdeadbeef);equal(g.rw(DST+8),0xdecafbad);
            }
            for(int svc:new int[]{0x16,0x17,0x18}){
                int dest=svc==0x17?0x06000800:DST+32;
                g.ww(SRC,(4<<8)|(svc==0x18?0x82:0x81));g.ww(SRC+4,0x80ff0201);
                call(g,svc,SRC,dest,thumb);
                equal(g.rw(dest),svc==0x18?0x83000201:0x82020301);
                equal(g.R[0],SRC+8);equal(g.R[1],dest+4);equal(g.R[3],0x3456);
            }
            g.ww(SRC,0x482);g.ww(SRC+4,0x80ff0201);
            call(g,0x18,SRC,0x06001000,thumb);equal(g.rw(0x06001000),0x83000201);
            int info=SRC+32;
            g.R[2]=info;
            g.wb(SRC,0xe4);g.ww(info,0x08020001);g.ww(info+4,0x80000002);
            call(g,0x10,SRC,DST,thumb);equal(g.rw(DST),0x05040302);
            equal(g.R[0],SRC+1);equal(g.R[1],DST+4);equal(g.R[3],0x3456);
            g.ww(info+4,2);
            call(g,0x10,SRC,DST,thumb);equal(g.rw(DST),0x05040300);
            g.ww(info,0x20080001);g.ww(info+4,0x7fffffff);
            call(g,0x10,SRC,DST,thumb);equal(g.rw(DST),0x800000e3);
            g.ww(info,0x08020001);g.ww(info+4,0x80000100);
            reject(()->call(g,0x10,SRC,DST,thumb),"fuera de ancho");
            equal(g.rw(DST),0x800000e3);
            // Five source bytes use exactly one complete output word at the
            // final WRAM word. Canonical WRAM reads earlier committed words
            // and latches the descriptor before any output.
            g.ww(SRC,0x44332211);g.wb(SRC+4,0x55);
            g.ww(info,0x08080005);g.ww(info+4,0);
            int bankEnd=0x0203fffc;
            g.ww(bankEnd-4,0x778899aa);
            call(g,0x10,SRC,bankEnd,thumb);
            equal(g.rw(bankEnd),0x44332211);equal(g.rw(bankEnd-4),0x778899aa);
            equal(g.R[0],SRC+5);equal(g.R[1],bankEnd+4);
            call(g,0x10,SRC,SRC,thumb);
            equal(g.rw(SRC),0x44332211);equal(g.rb(SRC+4),0x55);
            equal(g.rw(info),0x08080005);
            equal(g.R[0],SRC+5);equal(g.R[1],SRC+4);equal(g.R[2],info);
            call(g,0x10,SRC,info,thumb);
            equal(g.rw(info),0x44332211);equal(g.rw(info+4),0);
            equal(g.R[0],SRC+5);equal(g.R[1],info+4);equal(g.R[2],info);
            g.ww(info,0x08080005);
            reject(()->call(g,0x10,SRC,bankEnd+4,thumb),"fuera de memoria de recursos");
            equal(g.rw(bankEnd),0x44332211);equal(g.rw(SRC),0x44332211);
            g.ww(SRC,0x424);g.ww(SRC+4,0x0b03ff01);g.ww(DST,0xaabbccdd);
            reject(()->call(g,0x13,SRC,DST,thumb),"fuera de árbol");
            equal(g.rw(DST),0xaabbccdd);
            reject(()->call(g,0x13,0x08000400,DST,thumb),"cartucho no traducida");
            g.ww(SRC,0x481);
            reject(()->call(g,0x16,SRC,SRC+4,thumb),"superpuestos");
            reject(()->call(g,0x17,SRC,0x06017fff,thumb),"alineación");
            packedBounds(g,thumb);
            packedSourceAlignment(g,thumb);
        }
        System.out.println("PASS dynamic RAM resources: BitUnPack, Huffman 4/8-bit, delta, LZ77 and RLE bounds, ARM/Thumb");
    }
}
