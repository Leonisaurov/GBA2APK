package com.gba2apk.game;
import java.nio.file.*;
import java.io.*;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.Array;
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
    // JVM-only test checkpoints. Firmware-independent ROM hash + runtime
    // schema allow resuming after recompilation of the same input, not after
    // changing the runtime format. Never package these with either Android app.
    private static final int TRACE_LIMIT=32*1024*1024, ARRAY_LIMIT=1024*1024;
    private static final String LEGACY_TRACE_VERSION="GBA2APK test snapshot 3";
    private static final String PRE_DAD_TRACE_VERSION="GBA2APK test snapshot 4";
    private static final String TRACE_VERSION="GBA2APK test snapshot 5";
    private static Field[] snapshotFields(Game g,boolean legacy,boolean lacksDad){
        return java.util.Arrays.stream(Game.class.getDeclaredFields())
            .filter(f->!Modifier.isStatic(f.getModifiers())&&!Modifier.isTransient(f.getModifiers())&&!java.util.Arrays.asList("rom","romCoverage",
                "audioResources","pcmCache","blockObserver","wordObserver","iwramReadObserver").contains(f.getName()))
            .filter(f->!legacy||!f.getName().startsWith("dmaReadLatch"))
            .filter(f->!lacksDad||!f.getName().equals("dmaProgrammedDst"))
            // Keep the DMA latch independent of EEPROM-specific layout.
            .filter(f->g.hasEeprom()||!f.getName().startsWith("eeprom")&&!f.getName().equals("serialEeprom"))
            .sorted(java.util.Comparator.comparing(Field::getName)).toArray(Field[]::new);
    }
    /**
     * Opt-in diagnostic guard for callers that do not permit losing
     * transient visible rows. Call only on the Game owner, never in parallel
     * with a mutable Game; the legacy diagnostic path is unchanged.
     */
    static void checkpointOutsideRaster(Game g,Path path,boolean write)throws Exception{
        Field raster=Game.class.getDeclaredField("activeRaster");
        raster.setAccessible(true);
        if(raster.get(g)!=null)throw new IOException("Punto de control durante raster activo no admitido");
        checkpoint(g,path,write);
    }
    /** Opt-in JVM-only guard; the legacy checkpoint and schema are unchanged. */
    static void checkpointWithoutTimedDma(Game g,Path path,boolean write)throws Exception{
        // The scheduler and its Bus are not serializable, even when idle.
        // Refuse both directions before reading a file or touching Game.
        for(String name:new String[]{"timedRamDma","timedRamBus","timedRamControl","timedVideoArmCount"}){
            Field field=Game.class.getDeclaredField(name);
            field.setAccessible(true);
            if(field.get(g)!=null)throw new IOException("Punto de control con DMA temporizado experimental no admitido");
        }
        checkpointOutsideRaster(g,path,write);
    }
    /** Diagnostic capture only; never handles loading or modifies Game. */
    static final class QuietCapture {
        private final java.util.SortedSet<Integer> pending=new java.util.TreeSet<>();
        private final int defer;
        QuietCapture(java.util.Collection<Integer> targets,int defer){
            if(defer<0||defer>120||targets==null||targets.isEmpty()||targets.size()>128)
                throw new IllegalArgumentException("Captura quiet debe pedir cuadros y 0-120 de espera");
            for(int n:targets)if(n<1||n>12000||!pending.add(n))throw new IllegalArgumentException("Cuadro quiet inválido");
            this.defer=defer;
        }
        boolean needsStatus(int frame){return !pending.isEmpty()&&pending.first()<=frame;}
        interface Writer { void write(int actual)throws Exception; }
        void accept(int actual,CheckpointDmaGate.Status status,Writer writer,java.util.function.Consumer<String> report)throws Exception{
            if(!needsStatus(actual))return;
            if(status==null||status==CheckpointDmaGate.Status.INVALID_STATE)
                throw new IOException("No se puede comprobar la cola DMA al cuadro "+actual);
            boolean captured=false;
            for(java.util.Iterator<Integer> it=pending.iterator();it.hasNext();){
                int wanted=it.next();
                if(wanted>actual)break;
                if(actual-wanted<=defer&&status==CheckpointDmaGate.Status.QUIET){
                    if(!captured){writer.write(actual);captured=true;}
                    report.accept("CHECKPOINT "+(wanted==actual?"EXACT":"DEFERRED")+" requested="+wanted+" actual="+actual);
                }else if(actual-wanted>=defer){
                    report.accept("CHECKPOINT EXPIRED requested="+wanted+" last="+actual+" reason="+status);
                }else continue;
                it.remove();
            }
        }
        void finish(int actual,java.util.function.Consumer<String> report){
            for(int wanted:pending)report.accept("CHECKPOINT EXPIRED requested="+wanted+" last="+actual+" reason=RUN_ENDED");
            pending.clear();
        }
    }
    private static final class QuietGame {
        private final int[] counts;
        private final Field missing=field("missingIwram"), executable=field("preparedIwram"),
            pendingCode=field("pendingIwram"), typed=field("typedDmaSrc"), appending=field("queuedTileAppending");
        private final Field[] transientActivity=java.util.Arrays.stream(new String[]{
            "activeRaster","timedRamDma","timedRamBus","timedRamControl","timedVideoArmCount","typedSkinPixels",
            "queuedTileActive","queuedTilePixels","checkpointProgram","sioMultiplayer","sioSession"
        }).map(QuietGame::field).toArray(Field[]::new);
        private static Field field(String name){
            try{Field f=Game.class.getDeclaredField(name);f.setAccessible(true);return f;}
            catch(ReflectiveOperationException e){throw new IllegalStateException("Estado no reconocido: "+name,e);}
        }
        QuietGame()throws Exception{
            if(!Program.NO_CARTRIDGE)throw new IOException("Captura quiet requiere un Program sin cartucho");
            Field f;
            try{f=Program.class.getDeclaredField("HEADLESS_QUEUE_COUNTS");}
            catch(NoSuchFieldException e){throw new IOException("Falta metadato compilado --headless-quiet-checkpoints",e);}
            f.setAccessible(true);
            counts=((int[])f.get(null)).clone();
        }
        CheckpointDmaGate.Status inspect(Game g)throws Exception{
            boolean active=typed.getInt(g)!=-1||appending.getBoolean(g)||pendingCode.getInt(g)!=-1;
            for(Field f:transientActivity)active|=f.get(g)!=null;
            return CheckpointDmaGate.inspect(counts,g.ewram,g.iwram,(java.util.BitSet)missing.get(g),
                (java.util.BitSet)executable.get(g),g.dmaRunning,active);
        }
    }
    static void checkpoint(Game g,Path path,boolean write)throws Exception{
        if(write){
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            try(DataOutputStream out=new DataOutputStream(bytes)){
                out.writeUTF(TRACE_VERSION);out.writeUTF(Program.ROM_SHA256);
                out.writeBoolean(Program.NO_CARTRIDGE);out.writeInt(g.frames());
                for(Field f:snapshotFields(g,false,false)){
                    f.setAccessible(true);out.writeUTF(f.getName());out.writeUTF(f.getType().getName());
                    writeValue(out,f.getType(),f.get(g));
                }
            }
            byte[] payload=bytes.toByteArray();
            if(payload.length>TRACE_LIMIT)throw new IOException("Punto de control demasiado grande");
            Path parent=path.toAbsolutePath().getParent(),pending=Files.createTempFile(parent,"gba2apk-", ".pending");
            try{
                try(OutputStream f=new BufferedOutputStream(Files.newOutputStream(pending))){
                    f.write(payload);f.write(checksum(payload));
                }
                Files.move(pending,path,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);
            }finally{Files.deleteIfExists(pending);}
            return;
        }
        long size=Files.size(path);
        if(size<32||size>TRACE_LIMIT+32)throw new IOException("Punto de control fuera de límites");
        byte[] payload=new byte[(int)size-32],sig=new byte[32];
        try(DataInputStream f=new DataInputStream(new BufferedInputStream(Files.newInputStream(path)))){
            f.readFully(payload);f.readFully(sig);
            if(f.read()!=-1||!java.security.MessageDigest.isEqual(sig,checksum(payload)))
                throw new IOException("Punto de control dañado");
        }
        Field[] fields;
        Object[] values;
        boolean legacy;
        int[] reconstructedDad=null;
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(payload))){
            String version=in.readUTF();
            legacy=version.equals(LEGACY_TRACE_VERSION);
            boolean lacksDad=legacy||version.equals(PRE_DAD_TRACE_VERSION);
            if((!lacksDad&&!version.equals(TRACE_VERSION))||!in.readUTF().equals(Program.ROM_SHA256)||
                in.readBoolean()!=Program.NO_CARTRIDGE)throw new IOException("Punto de control incompatible");
            fields=snapshotFields(g,legacy,lacksDad);
            values=new Object[fields.length];
            int frame=in.readInt();
            for(int i=0;i<fields.length;i++){
                Field f=fields[i];f.setAccessible(true);
                if(!in.readUTF().equals(f.getName())||!in.readUTF().equals(f.getType().getName()))
                    throw new IOException("Cambió el estado de Game");
                values[i]=readValue(in,f.getType());
                if(lacksDad&&f.getName().equals("io")){
                    byte[] oldIo=(byte[])values[i];
                    if(oldIo==null||oldIo.length!=g.io.length)throw new IOException("Cambió la geometría de IO");
                    reconstructedDad=new int[3];
                    for(int channel=0;channel<3;channel++){
                        int off=0xb4+channel*12;
                        int addr=(oldIo[off]&254)|((oldIo[off+1]&255)<<8)|
                            ((oldIo[off+2]&255)<<16)|((oldIo[off+3]&15)<<24);
                        // A legacy snapshot kept only the CPU-side shadow,
                        // not a previously admitted target for a bad cart DAD.
                        if(addr>=0x08000000)throw new IOException("Destino DMA antiguo ambiguo");
                        reconstructedDad[channel]=addr;
                    }
                }
                if(f.getName().equals("serial")&&(!values[i].equals(frame)||frame<0))
                    throw new IOException("Cuadro incompatible");
                if(Modifier.isFinal(f.getModifiers())&&!sameShape(f.get(g),values[i]))
                    throw new IOException("Cambió la geometría del estado: "+f.getName());
            }
            if(lacksDad&&reconstructedDad==null)throw new IOException("Falta el destino DMA antiguo");
            if(in.read()!=-1)throw new IOException("Sobraron datos en el punto de control");
        }
        // Restored guest bytes do not carry a host-owned DMA publication.
        g.revokeQueuedTileReceipts();
        if(legacy)g.invalidateDmaReadLatches();
        if(reconstructedDad!=null)System.arraycopy(reconstructedDad,0,g.dmaProgrammedDst,0,3);
        for(int i=0;i<fields.length;i++){
            Field f=fields[i];Object v=values[i];
            if(!Modifier.isFinal(f.getModifiers()))f.set(g,v);
            else if(f.getType().isArray())System.arraycopy(v,0,f.get(g),0,Array.getLength(v));
        }
    }
    private static byte[] checksum(byte[] p)throws Exception{
        return java.security.MessageDigest.getInstance("SHA-256").digest(p);
    }
    private static boolean sameShape(Object previous,Object fresh){
        if(previous==null||fresh==null)return previous==fresh;
        if(!previous.getClass().isArray())return previous.equals(fresh);
        if(Array.getLength(previous)!=Array.getLength(fresh))return false;
        if(previous.getClass().getComponentType().isArray())
            for(int i=0;i<Array.getLength(previous);i++)
                if(!sameShape(Array.get(previous,i),Array.get(fresh,i)))return false;
        return true;
    }
    private static boolean isClip(Class<?> t){return t.getName().equals("com.gba2apk.game.Game$PcmClip");}
    private static void writeValue(DataOutputStream out,Class<?> t,Object v)throws Exception{
        if(t==int.class){out.writeInt((Integer)v);return;}
        if(t==boolean.class){out.writeBoolean((Boolean)v);return;}
        if(t==byte.class){out.writeByte((Byte)v);return;}
        if(t==long.class){out.writeLong((Long)v);return;}
        out.writeBoolean(v!=null);
        if(v==null)return;
        if(t==String.class){out.writeUTF((String)v);return;}
        if(t==java.util.BitSet.class){writeValue(out,long[].class,((java.util.BitSet)v).toLongArray());return;}
        if(t.isArray()){
            int n=Array.getLength(v);if(n>ARRAY_LIMIT)throw new IOException("Vector demasiado grande");
            out.writeInt(n);
            if(t==byte[].class)out.write((byte[])v);
            else for(int i=0;i<n;i++)writeValue(out,t.getComponentType(),Array.get(v,i));
            return;
        }
        if(isClip(t)){
            Field base=t.getDeclaredField("base"),samples=t.getDeclaredField("samples");
            base.setAccessible(true);samples.setAccessible(true);
            out.writeInt(base.getInt(v));writeValue(out,byte[].class,samples.get(v));return;
        }
        throw new IOException("Tipo no serializable: "+t);
    }
    private static Object readValue(DataInputStream in,Class<?> t)throws Exception{
        if(t==int.class)return in.readInt();
        if(t==boolean.class)return in.readBoolean();
        if(t==byte.class)return in.readByte();
        if(t==long.class)return in.readLong();
        if(!in.readBoolean())return null;
        if(t==String.class)return in.readUTF();
        if(t==java.util.BitSet.class){
            long[] a=(long[])readValue(in,long[].class);
            if(a==null)throw new IOException("Mapa de bits inválido");
            return java.util.BitSet.valueOf(a);
        }
        if(t.isArray()){
            int n=in.readInt();
            if(n<0||n>ARRAY_LIMIT||n>in.available())throw new IOException("Vector fuera de límites");
            Object a=Array.newInstance(t.getComponentType(),n);
            if(t==byte[].class)in.readFully((byte[])a);
            else for(int i=0;i<n;i++)Array.set(a,i,readValue(in,t.getComponentType()));
            return a;
        }
        if(isClip(t)){
            int base=in.readInt();byte[] samples=(byte[])readValue(in,byte[].class);
            if(samples==null)throw new IOException("Faltan muestras PCM");
            java.lang.reflect.Constructor<?> c=t.getDeclaredConstructor(int.class,byte[].class);
            c.setAccessible(true);return c.newInstance(base,samples);
        }
        throw new IOException("Tipo no serializable: "+t);
    }
    public static void main(String[] args)throws Exception{
        boolean requireDetached="1".equals(System.getenv("GBA2APK_REQUIRE_DETACHED"));
        byte[] bytes=Files.readAllBytes(Paths.get(args[0]));
        if(requireDetached){
            if(!Program.NO_CARTRIDGE||bytes.length!=0)
                throw new IllegalArgumentException("Prueba desligada exige clases sin cartucho y entrada de cero bytes");
            if(args.length<3||!args[1].equals("--raw")||System.getenv("GBA2APK_RESUME")!=null)
                throw new IllegalArgumentException("Prueba desligada exige ejecución --raw en frío");
        }
        Game g=new Game(bytes);
        g.privateIwramDiagnostics="1".equals(System.getenv("GBA2APK_PRIVATE_IWRAM_DIAGNOSTICS"));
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
            int captureInterval=Integer.parseInt(System.getenv().getOrDefault("GBA2APK_CAPTURE_INTERVAL","30"));
            if(captureInterval<=0)throw new IllegalArgumentException("Intervalo de captura inválido");
            String captureStart=System.getenv("GBA2APK_CAPTURE_FROM");
            int captureFrom=captureStart==null?1:Integer.parseInt(captureStart);
            if(captureStart!=null&&(capture==null||captureFrom<1||captureFrom>permittedFrames))
                throw new IllegalArgumentException("Inicio de captura fuera de rango");
            if(capture!=null)Files.createDirectories(Paths.get(capture));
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
            java.util.Set<Integer> snapshotFrames=new java.util.HashSet<>();
            String exactFrames=System.getenv("GBA2APK_SNAPSHOT_FRAMES");
            if(exactFrames!=null)for(String part:exactFrames.split(",",-1)){
                int f=Integer.parseInt(part);
                if(snapshotDir==null||f<=g.frames()||f>permittedFrames||!snapshotFrames.add(f)||snapshotFrames.size()>128)
                    throw new IllegalArgumentException("Cuadro de snapshot inválido");
            }
            String quietDefer=System.getenv("GBA2APK_SNAPSHOT_QUIET_MAX_DEFER");
            if(quietDefer!=null&&(snapshotDir==null||exactFrames==null||resume!=null))
                throw new IllegalArgumentException("Captura quiet exige directorio, cuadros exactos y ejecución sin restaurar snapshot");
            final QuietCapture quiet=quietDefer==null?null:new QuietCapture(snapshotFrames,Integer.parseInt(quietDefer));
            final QuietGame quietGame=quiet==null?null:new QuietGame();
            TouchKeys replayKeys=new TouchKeys();
            if(requireDetached)System.out.println("GBA2APK_DETACHED_READY");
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
                    if(capture!=null && i+1>=captureFrom &&
                        (i==0||i+1==captureFrom||(i+1)%captureInterval==0||i+1==permittedFrames))
                        ppm(g,Paths.get(capture,String.format(Locale.ROOT,"frame-%04d.ppm",i+1)).toString());
                    if(quiet!=null){
                        int actual=g.frames();
                        if(quiet.needsStatus(actual))quiet.accept(actual,quietGame.inspect(g),f->{
                            Path p=Paths.get(snapshotDir,"frame-"+f+".state");
                            if(Files.exists(p))throw new IOException("Ya existe "+p.getFileName());
                            checkpoint(g,p,true);
                        },System.out::println);
                    }else if(snapshotDir!=null&&(exactFrames==null?(i+1)%snapshotInterval==0:snapshotFrames.contains(i+1))){
                        Path checkpoint=Paths.get(snapshotDir,"frame-"+(i+1)+".state");
                        checkpoint(g,checkpoint,true);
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
            if(quiet!=null)quiet.finish(g.frames(),System.out::println);
            if(writeSave!=null)Files.write(Paths.get(writeSave),g.save());
            if(audio)check(nonZero>0,"PCM no silenciado: "+nonZero+" muestras");
            if(args.length>3)ppm(g,args[3]);
            if(requireDetached){
                if(g.frames()!=permittedFrames)throw new IllegalStateException("Prueba desligada no completó los cuadros");
                System.out.println("GBA2APK_DETACHED_COMPLETE frames="+g.frames());
            }
            return;
        }
        TouchKeys buttons=new TouchKeys();
        frame(g,buttons);
        check(g.reg(0)>=0&&g.reg(8)==120&&g.reg(9)==80,"ROM → ARM/Thumb → código Java → cuadro");
        check(pixel(g,0,10)==0xff0000&&pixel(g,0,70)==0x00ff00&&pixel(g,0,130)==0x0000ff,
            "bitmap escrito por código recompilado, no dibujado por el harness");
        // The guest paints the marker during VBlank. The already visible
        // raster must not show those writes until the next frame.
        check(pixel(g,122,82)==0x00ff00,"VBlank no altera el cuadro visible");
        frame(g,buttons);
        check(pixel(g,122,82)==0xffffff,"marcador inicial en el siguiente cuadro");
        buttons.touch(11,175,296,1000,500,true);
        buttons.touch(12,935,262,1000,500,true);
        frame(g,buttons);
        check(g.keysRegister()==(1023^(TouchKeys.RIGHT|TouchKeys.A)),"dos dedos presionan DERECHA + A");
        check(g.reg(8)==124&&pixel(g,121,82)==0xffffff,
            "la ROM acepta movimiento en VBlank sin alterar el cuadro previo");
        buttons.touch(11,0,0,1000,500,false);
        frame(g,buttons);
        check(g.reg(8)==124&&g.keysRegister()==1022,"soltar DIRECCIÓN conserva A");
        check(pixel(g,125,82)==0xffff00&&pixel(g,121,82)==0x00ff00,
            "el siguiente cuadro muestra movimiento, borrado y color con A");
        buttons.clear();frame(g,buttons);
        check(g.keysRegister()==1023&&pixel(g,125,82)==0xffff00,
            "cancelar toques libera todos los botones sin alterar el cuadro previo");
        buttons.touch(13,125,245,1000,500,true);frame(g,buttons);
        check(g.reg(9)==76&&pixel(g,125,82)==0xffffff,
            "ARRIBA modifica Y y se muestra el color neutro del cuadro previo");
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
        check(g.drainAudio(samples)==1&&samples[0]==-64,"Direct Sound: FIFO A al 50% produce PCM en Java");
        Game gdma=new Game(bytes);
        gdma.ww(0x02000200,0x817f01fe);
        gdma.ww(0x040000c8,0x02000200);gdma.ww(0x040000cc,0x040000a4);
        gdma.ww(0x040000d0,0xb6400000);
        // At a 512-cycle period the frame does not fill the PCM ring.
        gdma.wh(0x04000082,0x7000);gdma.ww(0x04000104,0x0081fff8);
        gdma.stepFrame(700000);
        short[] dmaSamples=new short[5];
        // Empty FIFO samples silence first; its refill supplies the next
        // four signed bytes, least-significant first, at half gain.
        check(gdma.drainAudio(dmaSamples)==dmaSamples.length&&java.util.Arrays.equals(dmaSamples,
            new short[]{0,-128,64,8128,-8128}),
            "DMA2 alimenta FIFO B al 50% a partir del segundo pulso del timer 1");
        g.ww(0x02001000,0x00000910);
        g.wb(0x02001004,0x10);g.wb(0x02001005,'A');g.wb(0x02001006,'B');g.wb(0x02001007,'C');
        g.wb(0x02001008,0x30);g.wb(0x02001009,2);
        g.wh(0x06010008,0xa56e); // The ninth byte has no complete VRAM pair.
        g.R[0]=0x02001000;g.R[1]=0x06010000;g.swi(0x120000,0);
        check(g.rh(0x06010000)==0x4241&&g.rh(0x06010002)==0x4143
            &&g.rh(0x06010004)==0x4342&&g.rh(0x06010006)==0x4241
            &&g.rh(0x06010008)==0xa56e&&g.R[0]==0x0200100a&&g.R[1]==0x06010009,
            "BIOS LZ77: copia solapada, pares completos en VRAM y avance por la cola impar");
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
