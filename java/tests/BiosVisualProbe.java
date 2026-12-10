package com.gba2apk.game;
import java.io.BufferedOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class BiosVisualProbe {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere Java sin ROM");
        int[] e=new int[args.length-1];
        for(int i=0;i<e.length;i++)e[i]=Integer.parseUnsignedInt(args[i+1],16);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        for(int i=0;i<3;i++)if(g.rw(0x02000000+4*i)!=e[i+1])throw new AssertionError("registros BIOS "+i);
        boolean bytes=e[7]!=0;
        int service=e[8],info=e[9];
        if(e[10]!=0&&(g.R[13]!=0x03007f00||g.rw(0x03007efc)!=e[10]))
            throw new AssertionError("el puente no conservó la pila y dirección de retorno");
        if(info!=0&&g.R[2]!=info)throw new AssertionError("descriptor R2 alterado");
        if(service==0x0c){
            verifyFill(g,e[0],e[2],e[3]);
            if(e[4]!=0)verifyFill(g,e[4],e[4]+e[2]-e[0],e[3]);
        }
        for(int i=13;i<e.length;i++)
            if(resource(g,e[0],i-13,bytes)!=e[i])throw new AssertionError("datos/cola BIOS "+(i-13));
        if(e[4]!=0){
            if(g.R[0]!=e[1]||g.R[1]!=e[4]+e[2]-e[0])
                throw new AssertionError("segundo llamador BIOS");
            if(((g.CPSR>>>5)&1)!=(e[6]&1))
                throw new AssertionError("el retorno no restauró el modo del llamador");
            for(int i=13;i<e.length;i++)
                if(resource(g,e[0],i-13,bytes)!=resource(g,e[4],i-13,bytes))
                    throw new AssertionError("datos del segundo llamador BIOS "+(i-13));
            // All these calls still have a cartridge source. A valid RAM
            // decoder fallback does not authorize reading that cartridge.
            String error="cartucho no traducida";
            rejectVeneer(e[5],e[0],info,0x08000100|(e[6]&1),e[11]!=0,error);
            rejectVeneer(e[5],e[0]+2,info,e[6],e[11]!=0,error);
            if(info!=0)rejectVeneer(e[5],e[0],info+4,e[6],e[11]!=0,error);
        }
        if(e[12]!=0){
            rejectDirect(e[5],e[0],info,e[12]^2,"cartucho no traducida");
            rejectDirect(e[5],e[0]+2,info,e[12],"cartucho no traducida");
            if(info!=0)rejectDirect(e[5],e[0],info^4,e[12],"cartucho no traducida");
            if(service==0x12){
                // A distinct arrival to the same SWI may use genuine
                // writable RAM input; the original BIOS still handles it.
                Game ram=new Game(new byte[0]);ram.CPSR|=0x20;
                ram.R[0]=0x02000200;ram.R[1]=0x06001000;ram.R[14]=e[12]^2;
                ram.ww(0x02000200,0x00000410);
                ram.ww(0x02000204,0x56341200);
                ram.wb(0x02000208,0x78);
                NativeBiosVisual.class.getDeclaredMethod("direct0",Game.class).invoke(null,ram);
                if(ram.rw(0x06001000)!=0x78563412)throw new AssertionError("perdió el SWI original para la otra entrada");
            }
        }
        Game bad=new Game(new byte[0]);
        try{
            NativeBiosVisual.apply0(bad);
            throw new AssertionError("se permitió origen/destino distinto");
        }catch(IllegalStateException ex){
            if(!ex.getMessage().contains("no pertenece"))throw ex;
        }
        if((e[0]>>>24)==3){
            final int boundary=0x03007f00,at=boundary-4;
            Game edge=new Game(new byte[0]);
            edge.R[0]=e[5];edge.R[1]=at;edge.R[2]=info;
            edge.ww(at,0x12345678);edge.ww(boundary,0x9876abcd);
            try{
                if(service==0x0c)edge.installFastFill(e[5],at,info,e[3]);
                else edge.installBiosDecoded(e[5],at,0,e[1],boundary+1,boundary+1,
                    false,false,false,new String[]{"0001020304"});
                throw new AssertionError("se permitió invadir la zona de pila/vectores");
            }catch(IllegalStateException ex){
                if(!ex.getMessage().contains("no pertenece"))throw ex;
            }
            if(edge.rw(at)!=0x12345678||edge.rw(boundary)!=0x9876abcd)
                throw new AssertionError("el rechazo produjo una escritura parcial");
        }
        try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(Paths.get(args[0])))){
            out.write("P6\n240 160\n255\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            for(int c:g.pixels()){out.write(c>>>16);out.write(c>>>8);out.write(c);}
        }
    }
    private static void verifyFill(Game g,int base,int end,int word){
        for(int at=base;at<end;at+=4)
            if(g.rw(at)!=word)throw new AssertionError("relleno BIOS incompleto");
        if(g.rw(end)!=0x12345678)throw new AssertionError("relleno BIOS sobrepasó el destino");
    }
    private static int resource(Game g,int base,int i,boolean bytes){
        return bytes?g.rb(base+i):g.rh(base+i*2);
    }
    private static void rejectDirect(int source,int dest,int info,int link,String error)throws Exception{
        Game g=new Game(new byte[0]);g.CPSR|=0x20;g.R[0]=source;g.R[1]=dest;g.R[2]=info;g.R[14]=link;
        try{
            NativeBiosVisual.class.getDeclaredMethod("direct0",Game.class).invoke(null,g);
            throw new AssertionError("SWI BIOS aceptó una entrada sin prueba");
        }catch(java.lang.reflect.InvocationTargetException ex){
            Throwable cause=ex.getCause();
            if(!(cause instanceof IllegalStateException)||!cause.getMessage().contains(error))throw ex;
        }
    }
    private static void rejectVeneer(int source,int dest,int info,int link,boolean thumb,String error)throws Exception{
        Game g=new Game(new byte[0]);g.R[0]=source;g.R[1]=dest;g.R[2]=info;g.R[14]=link;
        if(thumb)g.CPSR|=0x20;
        try{
            NativeBiosVisual.class.getDeclaredMethod("veneer0",Game.class).invoke(null,g);
            throw new AssertionError("puente BIOS aceptó una llamada sin prueba");
        }catch(java.lang.reflect.InvocationTargetException ex){
            Throwable cause=ex.getCause();
            if(!(cause instanceof IllegalStateException)||!cause.getMessage().contains(error))throw ex;
        }
    }
}
