package com.gba2apk.game;
import java.io.BufferedOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class PsgSquareProbe {
    private static final int IO=0x04000000;
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere Java sin ROM");
        Game g=new Game(new byte[0]);
        final int active=0x80|Integer.parseInt(args[1]);
        short[] buf=new short[1024];
        try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(Paths.get(args[0])))){
            for(int i=0;i<14;i++){
                g.stepFrame(700000);
                if(g.audioRate()!=32768||(g.rh(IO+0x84)&active)!=active)
                    throw new AssertionError("sin audio PSG activo");
                int n=g.drainAudio(buf);
                if(n<545||n>550)throw new AssertionError("frecuencia de muestreo "+n);
                for(int j=0;j<n;j++){out.write(buf[j]);out.write(buf[j]>>>8);}
            }
        }
        g.wh(IO+0x68,0xf0bf); // longitud 1, duty 50%, DAC activo
        g.wh(IO+0x6c,0xc000|1750);
        if((g.rh(IO+0x84)&2)==0)throw new AssertionError("disparo con longitud");
        g.stepFrame(700000);
        if((g.rh(IO+0x84)&2)!=0)throw new AssertionError("no expiró longitud");
        g.wh(IO+0x68,0);g.wh(IO+0x6c,0x8000|1750);
        if((g.rh(IO+0x84)&2)!=0)throw new AssertionError("DAC apagado reactivó canal");
        g.wh(IO+0x84,0);g.wh(IO+0x68,0xf080);g.wh(IO+0x6c,0x8000|1750);
        if(g.rh(IO+0x84)!=0)throw new AssertionError("audio activo con alimentación apagada");
        g.drainAudio(buf);g.stepFrame(700000);int n=g.drainAudio(buf);
        if(n==0)throw new AssertionError("reloj de mezcla cambió al apagar");
        for(int i=0;i<n;i++)if(buf[i]!=0)throw new AssertionError("sonido con alimentación apagada");
        checkDirectAndMix();
        Game wave=new Game(new byte[0]);
        wave.ww(IO+0x90,0xdeadbeef); // powered off: bank 1
        wave.wh(IO+0x84,0x80);wave.wh(IO+0x70,0x40);
        wave.ww(IO+0x90,0x01234567); // bank 0
        wave.wb(IO+0x93,0xab);
        if(wave.rw(IO+0x90)!=0xab234567)throw new AssertionError("byte lane de Wave RAM");
        wave.wh(IO+0x70,0x80);
        if(wave.rw(IO+0x90)!=0xdeadbeef)throw new AssertionError("bancos Wave RAM no aislados");
        wave.wh(IO+0x72,0x2000);wave.wh(IO+0x74,0x8000|1920);
        java.lang.reflect.Method shift=Game.class.getDeclaredMethod("advance",int.class);
        shift.setAccessible(true);shift.invoke(wave,1024);
        wave.wh(IO+0x70,0xe0);
        if(wave.rb(IO+0x90)!=0x74)throw new AssertionError("rotación de Wave RAM no conservada");
        wave.wh(IO+0x70,0x60);
        if((wave.rh(IO+0x84)&4)!=0)throw new AssertionError("DAC Wave apagado no detuvo el canal");
        Game noise=new Game(new byte[0]);
        noise.wh(IO+0x84,0x80);noise.wh(IO+0x78,0xf03f);noise.wh(IO+0x7c,0xc024);
        if((noise.rh(IO+0x84)&8)==0)throw new AssertionError("ruido no arrancó");
        java.lang.reflect.Method run=Game.class.getDeclaredMethod("advance",int.class);
        run.setAccessible(true);run.invoke(noise,1<<16);
        if((noise.rh(IO+0x84)&8)!=0)throw new AssertionError("el ruido no expiró por longitud");
        noise.wh(IO+0x78,0);noise.wh(IO+0x7c,0x802c);
        if((noise.rh(IO+0x84)&8)!=0)throw new AssertionError("ruido con DAC apagado");
        Game sweep=new Game(new byte[0]);
        sweep.wh(IO+0x84,0x80);sweep.wh(IO+0x62,0xf080);sweep.wh(IO+0x60,0x11);
        sweep.wh(IO+0x64,0x8000|1700);
        if((sweep.rh(IO+0x84)&1)!=0)throw new AssertionError("el barrido desbordado quedó activo");
        sweep.wh(IO+0x60,0x19);sweep.wh(IO+0x64,0x8000|1700);
        if((sweep.rh(IO+0x84)&1)==0)throw new AssertionError("barrido negativo inactivo");
        sweep.wh(IO+0x60,0x11);
        if((sweep.rh(IO+0x84)&1)!=0)throw new AssertionError("cambio de signo del barrido no apagó el canal");
    }
    private static Game pcm(boolean square,boolean fifo,boolean full){
        Game g=new Game(new byte[0]);
        if(square){
            g.wh(IO+0x84,0x80);g.wh(IO+0x80,0x2277);g.wh(IO+0x68,0xf080);
            g.wh(IO+0x6c,0x8000|1750);
        }
        g.wh(IO+0x82,(fifo?0x300:0)|(full?4:0)|2);
        g.wh(IO+0x100,0xfe00);g.wh(IO+0x102,0x80);
        if(fifo)g.ww(IO+0xa0,0x04030201);
        return g;
    }
    private static void checkDirectAndMix()throws Exception{
        java.lang.reflect.Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        for(int full=0;full<=1;full++){
            Game legacy=pcm(false,true,full!=0),mixed=pcm(true,true,full!=0),tone=pcm(true,false,full!=0);
            short[] raw=new short[4],both=new short[4],only=new short[4];
            for(int i=0;i<4;i++){
                advance.invoke(legacy,512);advance.invoke(mixed,512);advance.invoke(tone,512);
            }
            if(legacy.audioRate()!=32768||legacy.drainAudio(raw)!=4||mixed.drainAudio(both)!=4||tone.drainAudio(only)!=4)
                throw new AssertionError("cadencia Direct Sound / PSG");
            for(int i=0;i<4;i++)if(raw[i]!=(64<<full)*(i+1)||both[i]-only[i]!=raw[i])
                throw new AssertionError("muestra Direct Sound alterada "+i+" ganancia="+full);
        }
    }
}
