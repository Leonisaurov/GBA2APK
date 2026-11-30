package com.gba2apk.game;
import java.nio.file.*;
import java.io.*;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.Locale;

public final class Headless {
    static void check(boolean pass,String test){if(!pass)throw new AssertionError(test);System.out.println("PASS "+test);}
    static void frame(Game g,TouchKeys buttons) {g.keys(buttons.mask());g.stepFrame(700000);}
    static int pixel(Game g,int x,int y){return g.pixels()[y*Game.W+x]&0xffffff;}
    static void ppm(Game g,String file)throws Exception{
        try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(Paths.get(file)))){
            out.write("P6\n240 160\n255\n".getBytes("US-ASCII"));
            for(int p:g.pixels()){out.write(p>>>16);out.write(p>>>8);out.write(p);}
        }
    }
    // JVM test snapshots only. Resume a retranslated build at a frame boundary;
    // we never serialize Java code or accept checkpoints in either Android app.
    private static Field[] snapshotFields(){
        return java.util.Arrays.stream(Game.class.getDeclaredFields())
            .filter(f->!Modifier.isStatic(f.getModifiers())&&!f.getName().equals("rom")
                &&!f.getName().equals("romCoverage"))
            .sorted(java.util.Comparator.comparing(Field::getName)).toArray(Field[]::new);
    }
    private static void checkpoint(Game g,Path path,boolean write)throws Exception{
        try(DataOutputStream out=write?new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(path))):null;
            DataInputStream in=write?null:new DataInputStream(new BufferedInputStream(Files.newInputStream(path)))){
            if(write){out.writeUTF("GBA2APK test snapshot 1");out.writeUTF(Program.ROM_SHA256);}
            else if(!in.readUTF().equals("GBA2APK test snapshot 1")||!in.readUTF().equals(Program.ROM_SHA256))
                throw new IOException("Snapshot incompatible");
            for(Field f:snapshotFields()){
                f.setAccessible(true);
                if(write)out.writeUTF(f.getName());
                else if(!in.readUTF().equals(f.getName()))throw new IOException("Cambió el estado de Game");
                Class<?> t=f.getType();
                if(t==int.class){if(write)out.writeInt(f.getInt(g));else f.setInt(g,in.readInt());}
                else if(t==boolean.class){if(write)out.writeBoolean(f.getBoolean(g));else f.setBoolean(g,in.readBoolean());}
                else if(t==byte[].class){byte[] a=(byte[])f.get(g);if(write)out.write(a);else in.readFully(a);}
                else if(t==int[].class)checkpointInt((int[])f.get(g),out,in);
                else if(t==int[][].class)for(int[] a:(int[][])f.get(g))checkpointInt(a,out,in);
                else if(t==boolean[].class){
                    boolean[] a=(boolean[])f.get(g);
                    for(int i=0;i<a.length;i++)if(write)out.writeBoolean(a[i]);else a[i]=in.readBoolean();
                }else throw new IllegalStateException("Tipo de snapshot desconocido: "+t);
            }
            if(!write&&in.read()!=-1)throw new IOException("Sobraron datos en el snapshot");
        }
    }
    private static void checkpointInt(int[] a,DataOutputStream out,DataInputStream in)throws IOException{
        for(int i=0;i<a.length;i++)if(out!=null)out.writeInt(a[i]);else a[i]=in.readInt();
    }
    public static void main(String[] args)throws Exception{
        byte[] bytes=Files.readAllBytes(Paths.get(args[0]));Game g=new Game(bytes);
        if(args.length>1&&args[1].equals("--raw")){
            int permittedFrames=Integer.parseInt(args[2]);
            if(permittedFrames<1||permittedFrames>12000)throw new IllegalArgumentException("Cuadros: 1-12000");
            java.util.Map<Integer,Integer> script=new java.util.HashMap<>();
            String input=System.getenv("GBA2APK_KEYS");
            if(input!=null&&!input.isEmpty()) for(String row:input.split(",")){
                String[] v=row.split(":");
                if(v.length!=2)throw new IllegalArgumentException("Entrada: cuadro:máscara hex");
                int t=Integer.parseInt(v[0]), mask=Integer.parseInt(v[1],16);
                if(t<0||t>=permittedFrames||mask<0||mask>1023||script.put(t,mask)!=null)
                    throw new IllegalArgumentException("Entrada fuera de rango o cuadro duplicado");
            }
            String coverage=System.getenv("GBA2APK_COVERAGE_FILE");
            if(coverage!=null)g.romCoverage=new java.util.BitSet();
            String capture=System.getenv("GBA2APK_CAPTURE_DIR");
            if(capture!=null)Files.createDirectories(Paths.get(capture));
            int captureInterval=Integer.parseInt(System.getenv().getOrDefault("GBA2APK_CAPTURE_INTERVAL","30"));
            if(captureInterval<=0)throw new IllegalArgumentException("Intervalo de captura inválido");
            String resume=System.getenv("GBA2APK_RESUME");
            if(resume!=null)checkpoint(g,Paths.get(resume),false);
            String readSave=System.getenv("GBA2APK_LOAD_SAVE"),writeSave=System.getenv("GBA2APK_WRITE_SAVE");
            if(readSave!=null){
                if(resume!=null)throw new IllegalArgumentException("Elige SRAM o snapshot, no ambos");
                g.loadSave(Files.readAllBytes(Paths.get(readSave)));
            }
            boolean audio=System.getenv("GBA2APK_VERIFY_AUDIO")!=null;
            short[] pcm=audio?new short[2048]:null;
            int nonZero=0;
            String snapshotDir=System.getenv("GBA2APK_SNAPSHOT_DIR");
            if(snapshotDir!=null)Files.createDirectories(Paths.get(snapshotDir));
            int snapshotInterval=Integer.parseInt(System.getenv().getOrDefault("GBA2APK_SNAPSHOT_INTERVAL","300"));
            if(snapshotInterval<=0)throw new IllegalArgumentException("Intervalo de snapshot inválido");
            TouchKeys replayKeys=new TouchKeys();
            try {
                for(int i=g.frames();i<permittedFrames;i++){
                    Integer state=script.get(i);
                    if(state!=null){
                        for(int j=0;j<TouchKeys.MASK.length;j++){
                            int[] zone=TouchKeys.ZONES[j];
                            replayKeys.touch(j,zone[0],zone[1],1000,500,(state&TouchKeys.MASK[j])!=0);
                        }
                        g.keys(replayKeys.mask());
                    }
                    g.stepFrame(700000);System.out.printf(Locale.ROOT,
                        "FRAME %d PC=%08x CPSR=%08x R7=%d R12=%d bloques=%d%n",g.frames(),g.pc(),g.CPSR,g.reg(7),g.reg(12),g.blocks());
                    if(audio){
                        int n=g.drainAudio(pcm);
                        for(int j=0;j<n;j++)if(pcm[j]!=0)nonZero++;
                    }
                    if(capture!=null && (i==0||(i+1)%captureInterval==0||i+1==permittedFrames))
                        ppm(g,Paths.get(capture,String.format(Locale.ROOT,"frame-%04d.ppm",i+1)).toString());
                    if(snapshotDir!=null&&(i+1)%snapshotInterval==0){
                        Path checkpoint=Paths.get(snapshotDir,"frame-"+(i+1)+".state");
                        Path tmp=Paths.get(snapshotDir,"pending.state");
                        checkpoint(g,tmp,true);
                        Files.move(tmp,checkpoint,StandardCopyOption.REPLACE_EXISTING);
                    }
                }
            } catch(RuntimeException failure){
                if(args.length>3 && g.frames()>0)
                    try { ppm(g,args[3]); } catch(IOException io) { failure.addSuppressed(io); }
                throw failure;
            }
            finally{
                if(coverage!=null)try(java.io.BufferedWriter writer=Files.newBufferedWriter(Paths.get(coverage))){
                    for(int k=g.romCoverage.nextSetBit(0);k>=0;k=g.romCoverage.nextSetBit(k+1)){
                        writer.write(String.format(Locale.ROOT,"0x%08x%n",0x08000000+k));
                    }
                }
            }
            if(writeSave!=null)Files.write(Paths.get(writeSave),g.save());
            if(audio)check(nonZero>0,"PCM no silenciado: "+nonZero+" muestras");
            if(args.length>3)ppm(g,args[3]);
            return;
        }
        TouchKeys buttons=new TouchKeys();
        frame(g,buttons);
        check(g.reg(0)>=0&&g.reg(8)==120&&g.reg(9)==80,"ROM → ARM/Thumb → código Java → cuadro");
        check(pixel(g,0,10)==0xff0000&&pixel(g,0,70)==0x00ff00&&pixel(g,0,130)==0x0000ff,
            "bitmap escrito por código recompilado, no dibujado por el harness");
        check(pixel(g,122,82)==0xffffff,"marcador inicial");
        buttons.touch(11,175,296,1000,500,true);
        buttons.touch(12,935,262,1000,500,true);
        frame(g,buttons);
        check(g.keysRegister()==(1023^(TouchKeys.RIGHT|TouchKeys.A)),"dos dedos presionan DERECHA + A");
        check(g.reg(8)==124&&pixel(g,125,82)==0xffff00&&pixel(g,121,82)==0x00ff00,
            "la ROM mueve el marcador, borra su posición anterior y A cambia su color");
        buttons.touch(11,0,0,1000,500,false);
        frame(g,buttons);
        check(g.reg(8)==124&&g.keysRegister()==1022,"soltar DIRECCIÓN conserva A");
        buttons.clear();frame(g,buttons);
        check(g.keysRegister()==1023&&pixel(g,125,82)==0xffffff,"cancelar toques libera todos los botones");
        buttons.touch(13,125,245,1000,500,true);frame(g,buttons);
        check(g.reg(9)==76,"ARRIBA modifica Y");
        buttons.clear();buttons.touch(14,565,457,1000,500,true);frame(g,buttons);
        check(g.reg(8)==120&&g.reg(9)==80,"START restaura la posición de la ROM");
        byte[] wrong=bytes.clone();wrong[wrong.length-1]^=1;
        try{new Game(wrong);throw new AssertionError("hash");}
        catch(IllegalArgumentException ok){System.out.println("PASS la ROM debe coincidir con el código generado");}
        g.wb(0x0e000005,0x5a);Game cloned=new Game(bytes);cloned.loadSave(g.save());
        check(cloned.rb(0x0e000005)==0x5a,"SRAM se restaura entre instancias");
        g.ww(0x02000000,0x12345678);g.ww(0x040000d4,0x02000000);
        g.ww(0x040000d8,0x03000000);g.ww(0x040000dc,0xc4000001);
        check(g.rw(0x03000000)==0x12345678&&(g.rh(0x04000202)&0x800)!=0,"DMA3 copia e indica IRQ");
        g.wh(0x04000082,0x0300);g.ww(0x040000a0,0xff);g.ww(0x04000100,0x0080fffe);
        frame(g,buttons);short[] samples=new short[1];
        check(g.drainAudio(samples)==1&&samples[0]==-128,"Direct Sound: PCM producido en Java");
        Game gdma=new Game(bytes);
        gdma.ww(0x02000200,0x000000fe);
        gdma.ww(0x040000c8,0x02000200);gdma.ww(0x040000cc,0x040000a4);
        gdma.ww(0x040000d0,0xb6400000);
        gdma.wh(0x04000082,0x7000);gdma.ww(0x04000104,0x0080fffe);
        gdma.stepFrame(700000);
        check(gdma.drainAudio(samples)==1&&samples[0]==-256,"DMA2 alimenta FIFO B con timer 1");
        g.ww(0x02001000,0x00000910);
        g.wb(0x02001004,0x10);g.wb(0x02001005,'A');g.wb(0x02001006,'B');g.wb(0x02001007,'C');
        g.wb(0x02001008,0x30);g.wb(0x02001009,2);
        g.R[0]=0x02001000;g.R[1]=0x06010000;g.swi(0x120000,0);
        check(g.rh(0x06010000)==0x4241&&g.rh(0x06010006)==0x4241&&g.rb(0x06010008)=='C',
            "BIOS LZ77 admite copia solapada y escribe VRAM por medias palabras");
        int source=0x02002000,out=0x02002100;
        g.ww(source,0x00800100);g.wh(source+4,0x40ff);
        g.ww(source+8,0x01000100);g.wh(source+12,0x8000);
        for(int i=0;i<64;i+=2)g.wh(out+i,0xdead);
        g.R[0]=source;g.R[1]=out;g.R[2]=2;g.R[3]=8;g.swi(0x0f0000,0);
        check(g.rh(out)==0&&g.rh(out+8)==0xff00&&g.rh(out+16)==128&&g.rh(out+24)==0
            &&g.rh(out+2)==0xdead&&g.rh(out+32)==0xff00&&g.rh(out+56)==0xff00,
            "BIOS ObjAffineSet: ángulo alto, rotación no uniforme, zancada OAM y elementos múltiples");
        g.ww(source,0x00006400);g.ww(source+4,0x00003200);
        g.ww(source+8,0x0014000a);g.ww(source+12,0x00800100);g.wh(source+16,0x4000);
        g.R[0]=source;g.R[1]=out;g.R[2]=1;g.swi(0x0e0000,0);
        check(g.rw(out)==0xff000000&&g.rw(out+4)==128&&g.rw(out+8)==0x7800&&g.rw(out+12)==0x2d00,
            "BIOS BgAffineSet: rotación y origen relativo al centro en píxeles");
        Game video=new Game(bytes);
        video.wh(0x05000000,0x7c00);video.wh(0x05000202,0x001f);
        for(int i=0;i<32;i+=2)video.wh(0x06010000+i,0x1111);
        for(int i=0;i<128;i++)video.wh(0x07000000+i*8,0x0200);
        video.wh(0x07000000,0x0710);video.wh(0x07000002,16);
        video.wh(0x07000006,256);video.wh(0x0700001e,256);
        video.wh(0x04000000,0x3000);
        video.wh(0x04000040,0x1418);video.wh(0x04000044,0x141c);video.wh(0x04000048,0x30);
        video.wh(0x04000050,0x2000);video.wh(0x04000052,0x0808);
        video.render();
        check(pixel(video,20,20)==0x7b007b&&pixel(video,19,20)==0x0000ff&&pixel(video,24,20)==0x0000ff,
            "PPU: OBJ afín de doble tamaño, ventana y alpha contra el fondo");
        Game halted=new Game(bytes);halted.wh(0x04000200,1);halted.wh(0x04000004,8);halted.CPSR|=128;
        halted.swi(0x020000,0);
        halted.stepFrame(700000);
        check(halted.blocks()>0&&(halted.rh(0x04000202)&1)!=0,"Halt reanuda al llegar VBlank");
        halted.stepFrame(700000);
        check(halted.reg(8)==120 && halted.reg(9)==80,"Halt avanza el reloj y despierta por VBlank");
        if(args.length>=2)ppm(g,args[1]);
    }
}
