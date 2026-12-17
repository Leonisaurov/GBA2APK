package com.gba2apk.game;

import java.util.Arrays;
import java.security.MessageDigest;

/** Runtime GBA escrito en Java. Solo Program (generado) decide qué bloque ejecutar. */
public final class Game {
    public static final int W=240,H=160;
    static final int CPSR_T=32, N=0x80000000,Z=0x40000000,C=0x20000000,V=0x10000000;
    static final int LINE=1232,FRAME=228*LINE,IRQ_RETURN=0x00000138;
    private static final int IRQ_MASK=0x3fff;
    private static final int RECTANGULAR_WINDOW=0x80,OBJ_ALPHA=1<<16,OBJ_OPAQUE=1<<17,OBJ_MOSAIC=1<<18;
    private static final int RASTER_FIELDS=18,GREEN_MAP_SAMPLE=4,AFFINE_SAMPLE=5,WINDOW_SAMPLE=11,BLEND_SAMPLE=12,MOSAIC_CHAR_SAMPLE=14,DISPLAY_SAMPLE=15,VERTICAL_WINDOW_SAMPLE=16,BG_ENABLE_SAMPLE=17,BITMAP_PAGE_BIT=1<<26,AFFINE_WRAP_BIT=1<<27,AFFINE_CURSOR=H*RASTER_FIELDS;
    // A work buffer of stepFrame only; checkpoints are between calls.
    private static final int VISIBLE_COMPLETE=AFFINE_CURSOR+4;
    private static final int OBJ_WINDOW_SAMPLE=1<<31;
    private static final int OBJ_MAPPING_SAMPLE=1<<29,OBJ_ENABLE_SAMPLE=1<<30,OBJ_BITMAP_FLOOR=1<<31;
    private static final int BG_ACTIVE=4, STOCK_OBJ_HBLANK_FREE=1<<7;
    private transient int[] activeRaster;
    // Renderer-only latch lives for the visible portion of a frame.
    private final byte[] bgEnablePhase=new byte[4];
    private transient byte[][] historicalLayerPalettes,historicalOam;
    private static final int VIDEO_PAGE_SHIFT=10,VIDEO_PAGE_SIZE=1<<VIDEO_PAGE_SHIFT;
    private transient byte[][][] historicalVideo;
    private transient int[] videoRowsPreserved;
    private transient int paletteRowsSampled,paletteRowsPreserved,oamRowsPreserved;
    private transient int[] completedVisible, drawPixels;
    final int[] R = new int[16], rgb = new int[W*H], priority = new int[W*H];
    private final int[] bottomPri=new int[W*H], bottomColor=new int[W*H],
        objPri=new int[W*H], objColor=new int[W*H];
    private final byte[] windows=new byte[W*H];
    private boolean windowed, effects;
    private static final int EXT_WRAM_CONTROL=0x800;
    private int extWramControlHigh=0x0d; // Stock boot-skipped high byte.
    private static final int SIO_DATA0=0x120,SIO_CONTROL=0x128,SIO_SEND=0x12a,SIO_RCNT=0x134,SIO_IRQ=7;
    private static final int JOYCNT=0x140, JOY_RECV_LO=0x150, JOY_RECV_HI=0x152;
    private static final int JOY_TRANS_LO=0x154, JOY_TRANS_HI=0x156, JOYSTAT=0x158;
    private static final int SIO_RCNT_MASK=0xc1ff; // Selector bits 9–13 are hardwired zero.
    // Transport and protocol state belong to this live connection, not a cartridge checkpoint.
    private transient MultiplayerSerial sioMultiplayer;
    private transient MultiplayerSession sioSession;
    final byte[] rom, ewram=new byte[0x40000], iwram=new byte[0x8000], io=new byte[0x400],
        palette=new byte[1024], vram=new byte[0x18000], oam=new byte[1024], save;
    private final boolean flash,serialEeprom,sram32;
    private static final int EEPROM_SETTLE_CYCLES=115000; // stock mGBA program window
    private int eepromBytes,eepromReadPage=-1,eepromPreferredBytes=512,eepromBusyCycles;
    private int flashBank, flashUnlock, flashNext;
    private boolean flashId, flashErase;
    final int[] sp=new int[32], lr=new int[32], spsr=new int[32], fiq=new int[5], nonFiq=new int[5];
    final int[] timers=new int[4], timerTicks=new int[4], dmaSrc=new int[4], dmaDst=new int[4];
    final boolean[] dmaRunning=new boolean[4];
    // DMA0–2 cannot program a cartridge destination. Keep their admitted
    // target distinct from the MMIO lanes used to assemble subword writes.
    final int[] dmaProgrammedDst=new int[3];
    private final int[] dmaReadLatch=new int[4];
    private int dmaReadLatchKnown=15; // fresh Game has deterministic zero latches
    // A legacy checkpoint omitted this bus state. Do not fabricate it.
    void invalidateDmaReadLatches(){dmaReadLatchKnown=0;Arrays.fill(dmaReadLatch,0);}
    final int[] keysTrace=new int[64];
    int CPSR=0x1f, pendingShift, cycle, serial, traceCount, key, blocks;
    private final int[] audio=new int[8192], afHead=new int[2], afTail=new int[2];
    private final int[][] soundFifo=new int[2][8];
    // Queued words and the promoted 4-byte shifter are separate state.
    private final int[] fifoShift=new int[2], fifoRemaining=new int[2];
    private static final int PSG_RATE=32768;
    private static final int[] SQUARE_DUTY={0x01,0x81,0x87,0x7e},WAVE_VOLUME={0,4,2,1};
    private final int[] heldPcm=new int[2];
    private volatile boolean psgStream;
    private final boolean[] squareOn=new boolean[2];
    private final int[] squareLength=new int[2],squareVolume=new int[2],squareEnvelope=new int[2],
        squarePhase=new int[2],squareTicks=new int[2];
    private int psgSampleTicks,psgSamplesToSequencer,psgSequencer,sweepShadow,sweepTimer;
    private boolean sweepEnabled,sweepDecreased,noiseOn;
    private int noiseLength,noiseVolume,noiseEnvelope,noiseTicks,noiseState,noiseLevel;
    private final byte[] waveNibbles=new byte[64];
    private final int[] waveHeads=new int[2];
    private boolean waveOn;
    private int waveLength,waveTicks,waveLevel,waveHeadAll;
    private static final int[] SQUARE_PARAMS={0x62,0x68},SQUARE_FREQ={0x64,0x6c};
    private final PcmClip[] selectedPcm=new PcmClip[2], dmaPcm=new PcmClip[4];
    private final java.util.Map<String,PcmClip> pcmCache=new java.util.HashMap<>();
    private int pcmHead,pcmTail;
    private int waitKind,waitMask;
    java.util.BitSet romCoverage;
    // Instrumentación del banco JVM; el APK no instala un observador.
    java.util.function.IntConsumer blockObserver;
    interface WordObserver { void access(boolean read,int address,int value); }
    WordObserver wordObserver;
    java.util.function.IntConsumer iwramReadObserver;
    private java.util.BitSet missingIwram, preparedIwram;
    private FragmentedThumbCode fragmentedThumbCode;
    void installExperimentalFragmentedThumbCode(FragmentedThumbCode code){
        if(!Program.NO_CARTRIDGE||code==null||fragmentedThumbCode!=null||privateLeafFrame||!code.claimGame())
            throw new IllegalArgumentException("instalación experimental de código Thumb");
        fragmentedThumbCode=code;
    }
    // Generated code may use this only in Program.run's exact prologue;
    // unlike the test hook it executes inside the live first dispatch.
    private transient boolean generatedFragmentedEntry;
    void initializeFragmentedThumbCodeAtEntry(int entry,
            java.util.function.Supplier<FragmentedThumbCode> registration){
        if(!generatedFragmentedEntry||!Program.NO_CARTRIDGE||entry!=Program.ENTRY||
                entry!=key||R[15]!=entry||CPSR!=0x1f||fragmentedThumbCode!=null)return;
        // Consume the window before evaluating the generated supplier, so
        // an exception or a nested call never leaves the gate armed.
        generatedFragmentedEntry=false;
        FragmentedThumbCode code=java.util.Objects.requireNonNull(registration).get();
        if(code==null||!code.claimGame())
            throw new IllegalArgumentException("instalación generada de código Thumb");
        fragmentedThumbCode=code;
    }
    void requireFragmentedThumbCode(String imageId,int pc,int bytes){
        if(!privateLeafFrame||key!=(pc|1)||fragmentedThumbCode==null||
                !fragmentedThumbCode.check(imageId,pc,bytes))
            unsupported("imagen Thumb fragmentada todavía no preparada");
    }
    private int pendingIwram=-1;
    private int[] paletteCopy;
    private int paletteCopyBase,paletteCopyReturn,paletteCopyMode;
    private String[] tilesCopy;
    private int tilesCopyCount;
    private String printableText;
    private int printableBase,printableReturn,printableMode;
    private final byte[] flashLoopMarks=new byte[0x8000/2];
    private static final int[] FLASH_COPY_CODE={0,34}, FLASH_VERIFY_CODE={0,46};
    private final boolean[] detachedFlashReaders=new boolean[0x8000/4];
    private static final int[] FLASH_READER_CODE={0,4}, NO_BANK_FIELDS={};
    private int typedDmaSrc=-1,typedDmaDst,typedDmaControl;
    private static final int[] NO_DMA_FIELDS=new int[0];
    private int[] typedDmaSpans=NO_DMA_FIELDS,typedDmaOffsets=NO_DMA_FIELDS,typedDmaValues=NO_DMA_FIELDS;
    private int bootIrqSrc=-1,bootIrqDst,bootIrqBytes;
    private int[] bootIrqOffsets,bootIrqValues;
    private java.util.BitSet virtualCrtCode,lockedCrtBank,crtForwarderStarts;
    public interface AudioResources { java.io.InputStream open(String name)throws java.io.IOException; }
    private final AudioResources audioResources;
    private final boolean stockWholeObjBudget;
    public Game(byte[] input) {
        this(input,new AudioResources(){
            public java.io.InputStream open(String name){return Game.class.getResourceAsStream("/"+name);}
        });
    }
    public Game(byte[] input,AudioResources audioResources) {
        this(input,audioResources,false);
    }
    // Pinned stock-renderer comparison, not an option on the ordinary game path.
    static Game stockObjBudgetProbe() {
        if(!Program.NO_CARTRIDGE)throw new IllegalStateException("Detached stock-renderer probes only");
        return new Game(new byte[0],name->Game.class.getResourceAsStream("/"+name),true);
    }
    private Game(byte[] input,AudioResources audioResources,boolean stockWholeObjBudget) {
        this.stockWholeObjBudget=stockWholeObjBudget;
        if(Program.NO_CARTRIDGE&&input.length!=0)
            throw new IllegalArgumentException("Esta compilación no admite datos de cartucho en ejecución");
        if (!Program.NO_CARTRIDGE&&!digest(input).equals(Program.ROM_SHA256))
            throw new IllegalArgumentException("La ROM no coincide con el código Java generado");
        rom=input.clone();
        this.audioResources=java.util.Objects.requireNonNull(audioResources);
        boolean large=Program.NO_CARTRIDGE?Program.SAVE_KIND==2:hasMarker(rom,"FLASH1M_V");
        flash=Program.NO_CARTRIDGE?Program.SAVE_KIND==1||Program.SAVE_KIND==2:
            large||hasMarker(rom,"FLASH512_V")||hasMarker(rom,"FLASH_V");
        serialEeprom=Program.NO_CARTRIDGE?Program.SAVE_KIND==3:!flash&&hasMarker(rom,"EEPROM_V");
        sram32=Program.NO_CARTRIDGE&&Program.SAVE_KIND==4;
        save=new byte[serialEeprom?8192:sram32?0x8000:large?0x20000:0x10000];
        Arrays.fill(save,(byte)255);
        sp[0x13]=0x03007fe0; sp[0x12]=0x03007fa0;
        R[13]=0x03007f00; R[15]=Program.ENTRY;
        resetVideoRegs();
        put16(io,0x88,0x200);
        keys(0);
    }
    private static boolean hasMarker(byte[] rom,String marker) {
        for(int p=0;p+marker.length()<=rom.length;p++) if(rom[p]==marker.charAt(0)){
            int i=1;
            while(i<marker.length()&&rom[p+i]==marker.charAt(i))i++;
            if(i==marker.length())return true;
        }
        return false;
    }
    static String digest(byte[] data) {
        try {
            byte[] out=MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder s=new StringBuilder();
            for(byte v:out) {s.append(Character.forDigit((v>>4)&15,16));s.append(Character.forDigit(v&15,16));}
            return s.toString();
        } catch(java.security.NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
    public int pc(){return R[15];}
    public int reg(int i){return R[i];}
    public int frames(){return serial;}
    public int blocks(){return blocks;}
    public int[] pixels(){return rgb.clone();}
    public byte[] save(){return serialEeprom?Arrays.copyOf(save,eepromBytes==0?eepromPreferredBytes:eepromBytes):save.clone();}
    boolean hasEeprom(){return serialEeprom;}
    boolean hasSram32(){return sram32;}
    /**
     * Explicit import of a raw 32 KiB SRAM from another emulator before
     * play. Battery recovery still uses the original strict loadSave API.
     */
    public void importSram32(byte[] bytes) {
        if(!Program.NO_CARTRIDGE||flash||serialEeprom||bytes==null||bytes.length!=0x8000)
            throw new IllegalArgumentException("Importación: se requiere SRAM de 32 KiB para un juego sin cartucho");
        if(frames()!=0||blocks()!=0)throw new IllegalStateException("Importa SRAM antes de iniciar la partida");
        for(byte existing:save)if(existing!=(byte)255)
            throw new IllegalStateException("La memoria de guardado ya contiene datos");
        if(sram32){loadSave(bytes);return;}
        byte[] padded=new byte[0x10000];
        Arrays.fill(padded,(byte)255);
        System.arraycopy(bytes,0,padded,0,bytes.length);
        loadSave(padded);
    }
    public void loadSave(byte[] bytes) {
        if(serialEeprom){
            if(bytes.length!=512&&bytes.length!=8192)throw new IllegalArgumentException("Guardado EEPROM: tamaño incorrecto");
            revokeQueuedTileReceipts();
            Arrays.fill(save,(byte)255);
            System.arraycopy(bytes,0,save,0,bytes.length);
            eepromPreferredBytes=bytes.length;eepromBytes=0;
            for(byte b:bytes)if(b!=(byte)255){eepromBytes=bytes.length;break;}
            eepromReadPage=-1;eepromBusyCycles=0;
            return;
        }
        if(sram32&&bytes.length==0x10000){
            // Only compact legacy saves with no independent upper payload.
            boolean upperErased=true,upperMirrored=true;
            for(int i=0;i<0x8000;i++){
                upperErased&=bytes[i+0x8000]==(byte)255;
                upperMirrored&=bytes[i+0x8000]==bytes[i];
            }
            if(!upperErased&&!upperMirrored)
                throw new IllegalArgumentException("Guardado SRAM de 64 KiB con dos mitades distintas");
        }else if(bytes.length!=save.length)throw new IllegalArgumentException("Guardado: tamaño incorrecto");
        revokeQueuedTileReceipts();
        System.arraycopy(bytes,0,save,0,save.length);
    }
    private int keyIrqLast=0x400; // outside the ten-bit host key mask
    public void keys(int mask) {
        int before=(~raw16(io,0x130))&1023,pressed=mask&1023,control=raw16(io,0x132);
        put16(io,0x130,(~pressed)&1023);
        if(waitKind==3){
            // Keep the separate asynchronous Stop wake contract.
            if(pressed!=before&&(control&0x4000)!=0&&(control&1023)!=0&&
                    keyIrqMatches(control,pressed)&&(raw16(io,0x200)&0x1000)!=0)waitKind=0;
        }else testKeypadIrq(control,pressed);
    }
    private static boolean keyIrqMatches(int control,int pressed){
        int mask=control&1023, match=pressed&mask;
        return (control&0x8000)!=0?match==mask:match!=0;
    }
    private void testKeypadIrq(int control,int pressed){
        if((control&0x4000)==0)return;
        if(!keyIrqMatches(control,pressed)){keyIrqLast=0x400;return;}
        // OR is level-sensitive at a poll; AND compares the full last
        // accepted input, not the previous register value or raw host key.
        if((control&0x8000)==0||keyIrqLast!=pressed)flag(12);
        keyIrqLast=pressed;
    }
    public int keysRegister(){return rh(0x04000130);}
    /** Game-thread attachment. The caller owns and closes the transport off this thread. */
    void attachMultiplayer(boolean child,MultiplayerSession.Mailbox mailbox){
        java.util.Objects.requireNonNull(mailbox);
        detachMultiplayer();
        sioMultiplayer=new MultiplayerSerial(child);
        sioMultiplayer.writeRcnt(raw16(io,SIO_RCNT)&SIO_RCNT_MASK);
        sioMultiplayer.writeControl(raw16(io,SIO_CONTROL));
        sioMultiplayer.writeSend(raw16(io,SIO_SEND));
        sioSession=new MultiplayerSession(sioMultiplayer,child,mailbox);
    }
    boolean multiplayerSessionLive(){return sioSession!=null&&sioSession.isLive();}
    void detachMultiplayer(){
        if(sioSession==null)return;
        sioSession.disconnect();
        if(sioMultiplayer.takeInterrupt())flag(SIO_IRQ);
        sioSession=null;sioMultiplayer=null;
    }
    private void pollMultiplayer(){
        if(sioSession==null)return;
        sioSession.pump();
        if(sioMultiplayer.takeInterrupt())flag(SIO_IRQ);
    }

    public void stepFrame(int budget) { stepFrame(budget,true); }
    // En diagnósticos sin comparación visual puede omitirse la composición
    // de píxeles; el reloj, las interrupciones y registros no cambian.
    void stepLogicFrame(int budget) { stepFrame(budget,false); }
    private void stepFrame(int budget,boolean renderOutput) {
        if (budget<1) throw new IllegalArgumentException("Presupuesto inválido");
        revokePrivateLeaf();
        int[] raster=renderOutput?new int[VISIBLE_COMPLETE+1]:null;
        if(raster!=null){
            seedBackgroundEnable();
            for(int bg=0;bg<2;bg++)for(int axis=0;axis<2;axis++)
                raster[AFFINE_CURSOR+bg*2+axis]=affineReference(0x28+bg*16+axis*4);
        }
        activeRaster=raster;
        privateLeafFrame=true;
        try{runFrame(budget,raster);}finally{
            revokePrivateLeaf();
            // Grants are never serialized with save states. Neither a
            // restored frame nor a prior live frame can reuse a DMA grant.
            if(fragmentedThumbCode!=null)fragmentedThumbCode.clear();
            privateLeafFrame=false;
            activeRaster=null;historicalLayerPalettes=historicalOam=null;
            historicalVideo=null;videoRowsPreserved=null;
            paletteRowsSampled=paletteRowsPreserved=oamRowsPreserved=0;
        }
    }
    // Opt-in emitted leaf callbacks only. A grant cannot cross the boundary
    // of an owner-thread stepFrame call, where snapshot capture/restore is
    // allowed. These fields never enter the diagnostic snapshot schema.
    private transient boolean privateLeafFrame;
    private transient PrivateLeaf privateLeaf;
    private static final class PrivateLeaf {
        final int next,target,row,size,slot,link,frame,block;
        final boolean fifoDeadline;
        PrivateFrame stack;
        boolean writer;
        int readyCycle=-1, expiresCycle=-1;
        PrivateLeaf(int next,int target,int row,int size,int slot,int link,int frame,int block,boolean fifoDeadline){
            this.next=next;this.target=target;this.row=row;this.size=size;this.slot=slot;this.link=link;
            this.frame=frame;this.block=block;this.fifoDeadline=fifoDeadline;
        }
    }
    void revokePrivateLeaf(){privateLeaf=null;}
    private boolean privateLeafQuiet(boolean fifoDeadline){
        if(!privateLeafFrame||!Program.NO_CARTRIDGE||(CPSR&63)!=0x3f||irqInFlight()||waitKind!=0||
                checkpointProgram!=null||timedRamDma!=null||sioMultiplayer!=null||sioSession!=null||
                blockObserver!=null||wordObserver!=null||iwramReadObserver!=null||romCoverage!=null||
                (!fifoDeadline&&raw16(io,0x208)!=0)||(raw16(io,0x200)&raw16(io,0x202)&IRQ_MASK)!=0)return false;
        // With no armed legacy channel and no experimental DMA instance,
        // PPU, timer, and audio device advancement cannot write the receiver.
        for(int i=0;i<4;i++){
            int c=raw16(io,0xba+12*i);
            if(dmaRunning[i])return false;
            if((c&0x8000)==0)continue;
            if(!fifoDeadline||(i!=1&&i!=2)||c!=0xb640||
                (dmaDst[i]!=0x040000a0&&dmaDst[i]!=0x040000a4))return false;
        }
        return true;
    }
    private boolean privateLeafState(int next,int target,int row,int size,int slot,int link,boolean fifoDeadline){
        return privateLeafQuiet(fifoDeadline)&&size>=4&&size<=256&&row>=0x02000000&&row<=0x02040000-size&&
            (row&3)==0&&slot>=0&&slot<=size-4&&(slot&3)==0&&(target&1)!=0&&(link&1)!=0&&
            R[0]==row&&(next!=target||R[1]==target)&&R[14]==link&&R[15]==(next&~1)&&rw(row+slot)==target;
    }
    // Called by the opted-in, exact normal emitted BL and the following
    // proved LDR/BX. Each real dispatch consumes a separate grant; a
    // fabricated LR at the public scheduler cannot mint leaf authority.
    void mintPrivateLeaf(int source,int next,int target,int row,int size,int slot,int link){
        mintPrivateLeaf(source,next,target,row,size,slot,link,false);
    }
    void mintPrivateLeaf(int source,int next,int target,int row,int size,int slot,int link,boolean fifoDeadline){
        if(privateLeaf==null&&key==source&&privateLeafState(next,target,row,size,slot,link,fifoDeadline))
            privateLeaf=new PrivateLeaf(next,target,row,size,slot,link,serial,blocks+1,fifoDeadline);
    }
    // The opt-in proof does not predict FIFO service or approximate bus
    // arbitration. It denies the whole edge if ANY timer can overflow.
    private void sealPrivateLeafTiming(int spent){
        PrivateLeaf a=privateLeaf;
        if(a==null||!a.fifoDeadline)return;
        int left=FRAME-cycle;
        for(int i=0;i<4;i++){
            int ctl=io[0x102+4*i]&255;
            if((ctl&128)==0)continue;
            int div=timerDivider(ctl);
            if((i>0&&(ctl&4)!=0)||timerTicks[i]<0||timerTicks[i]>=div||
                    timers[i]<0||timers[i]>65535){
                revokePrivateLeaf();
                return;
            }
            left=Math.min(left,(65536-timers[i])*div-timerTicks[i]);
        }
        if(spent<=0||spent>=left){
            revokePrivateLeaf();
            return;
        }
        a.readyCycle=cycle+spent;
        a.expiresCycle=cycle+left;
    }
    boolean takePrivateLeaf(int next,int target,int row,int size,int slot,int link){
        PrivateLeaf a=privateLeaf;
        revokePrivateLeaf(); // even a failed attempt consumes it
        return a!=null&&!a.writer&&a.frame==serial&&a.block==blocks&&key==next&&
            a.next==next&&a.target==target&&a.row==row&&a.size==size&&a.slot==slot&&a.link==link&&
            (!a.fifoDeadline||(cycle==a.readyCycle&&cycle<a.expiresCycle))&&
            privateLeafState(next,target,row,size,slot,a.stack==null?link:a.stack.liveLink,a.fifoDeadline);
    }
    private boolean privateWriterState(int next,int target,int row,int size,int slot,boolean fifoDeadline){
        return privateLeafQuiet(fifoDeadline)&&size>=4&&size<=256&&row>=0x02000000&&row<=0x02040000-size&&
            (row&3)==0&&slot>=0&&slot<=size-4&&(slot&3)==0&&(target&1)!=0&&
            R[0]==row&&R[1]==target&&R[15]==(next&~1)&&rw(row+slot)==target;
    }
    void mintPrivateWriter(int source,int next,int target,int row,int size,int slot,int link,boolean fifoDeadline){
        if(privateLeaf==null&&key==source&&privateWriterState(next,target,row,size,slot,fifoDeadline)){
            privateLeaf=new PrivateLeaf(next,target,row,size,slot,link,serial,blocks+1,fifoDeadline);
            privateLeaf.writer=true;
        }
    }
    boolean takePrivateWriter(int next,int target,int row,int size,int slot,int link){
        PrivateLeaf a=privateLeaf;
        revokePrivateLeaf();
        return a!=null&&a.writer&&a.frame==serial&&a.block==blocks&&key==next&&
            a.next==next&&a.target==target&&a.row==row&&a.size==size&&a.slot==slot&&a.link==link&&
            (!a.fifoDeadline||(cycle==a.readyCycle&&cycle<a.expiresCycle))&&
            privateWriterState(next,target,row,size,slot,a.fifoDeadline);
    }
    // Frame-only proof object. It exists in at most one next-block grant
    // or as a Java local while the exact admitted block is executing.
    static final class PrivateFrame {
        final int sp,r4,r5,liveLink;
        private PrivateFrame(int sp,int r4,int r5,int liveLink){
            this.sp=sp;this.r4=r4;this.r5=r5;this.liveLink=liveLink;
        }
    }
    PrivateFrame enterPrivateFrame(int k,int entry,int row,int size,int slot,int link){
        PrivateLeaf a=privateLeaf;
        if(a==null)return null;
        PrivateFrame prior=a.stack;
        if(!takePrivateLeaf(k,entry,row,size,slot,link))return null;
        if(k==entry){
            int sp=R[13],bottom=sp-12;
            if(prior!=null||(sp&3)!=0||!residentRamDmaRange(bottom,4,4,3)||
               !workRamSourceIsMaterialized(bottom,4,4,3)||(bottom<row+size&&row<sp))
                return null;
            return new PrivateFrame(sp,R[4],R[5],link);
        }
        return privateStackIntact(prior,link)?prior:null;
    }
    private boolean privateStackIntact(PrivateFrame stack,int link){
        return stack!=null&&R[13]==stack.sp-12&&
            workRamSourceIsMaterialized(R[13],4,4,3)&&
            copyStackWord(0)==stack.r4&&copyStackWord(4)==stack.r5&&copyStackWord(8)==link;
    }
    void advancePrivateFrame(PrivateFrame stack,int k,int entry,int row,int size,int slot,int link,
                             boolean fifoDeadline,boolean ends,int[] allowed){
        advancePrivateFrame(stack,k,entry,row,size,slot,link,fifoDeadline,ends,allowed,0,0,false);
    }
    void advancePrivateFrame(PrivateFrame stack,int k,int entry,int row,int size,int slot,int link,
                             boolean fifoDeadline,boolean ends,int[] allowed,int innerLink,int innerTarget,boolean returning){
        if(ends){
            if(R[13]!=stack.sp||R[4]!=stack.r4||R[5]!=stack.r5||R[0]!=link||R[14]!=stack.liveLink||
                R[15]!=(link&~1)||(CPSR&63)!=0x3f||rw(row+slot)!=entry)
                unsupported("retorno de marco privado no comprobado");
            return;
        }
        int next=R[15]|1;
        if(!privateStackIntact(stack,link)||returning&&next!=stack.liveLink)return;
        if(innerLink!=0&&next==innerTarget)stack=new PrivateFrame(stack.sp,stack.r4,stack.r5,innerLink);
        for(int candidate:allowed)if(next==candidate){
            if(privateLeaf==null&&key==k&&privateLeafState(next,entry,row,size,slot,stack.liveLink,fifoDeadline)){
                privateLeaf=new PrivateLeaf(next,entry,row,size,slot,link,serial,blocks+1,fifoDeadline);
                privateLeaf.stack=stack;
            }
            return;
        }
    }
    interface CheckpointProgram {
        CpuCheckpoint.Result run(Game game,CpuCheckpoint cpu,CpuCheckpoint.Window window);
    }
    private CheckpointProgram checkpointProgram;
    private CpuCheckpoint checkpointCpu;
    // Test harness opts in by passing the generated method, without requiring
    // ordinary generated Program classes or Android callers to implement it.
    void enableExperimentalCpuCheckpoints(CheckpointProgram program){
        if(!Program.NO_CARTRIDGE||checkpointProgram!=null||program==null)
            throw new IllegalStateException("invalid experimental CPU attachment");
        revokePrivateLeaf();
        checkpointCpu=new CpuCheckpoint(CpuCheckpoint.Cursor.dispatch(R[15],(CPSR&CPSR_T)!=0));
        checkpointProgram=program;
    }
    // Validate all destination bytes before the emitted ARM pipeline PC or
    // either halfword can be touched. Legacy ww is not transactional.
    void requireCheckpointWord(int address){
        final int a=address&~3;
        if(a>=0x02000000&&a<=0x0203fffc)return;
        if(a>=0x03000000&&a<=0x03007ffc){
            int locked=lockedCrtBank==null?-1:lockedCrtBank.nextSetBit(a&0x7fff);
            if(locked<0||locked>=(a&0x7fff)+4)return;
        }
        // These aligned words have two known nonthrowing writes: reload and
        // control. The next scheduling window is recomputed after retirement.
        if(a>=0x04000100&&a<=0x0400010c)return;
        unsupported("destino de palabra no atómico en checkpoint experimental");
    }
    // Canonical even halfwords only. Both model reads are pure: DISPSTAT
    // presents flags/LCD phase, and TM0CNT_L presents the current counter.
    // Do not generalize to mirrors, cartridge, reads of byte/signed lanes
    // or MMIO that can poll multiplayer or trigger other host effects.
    void requireCheckpointReadHalf(int address){
        if(address==0x04000004||address==0x04000100)return;
        unsupported("lectura de media palabra fuera del checkpoint experimental");
    }
    private void requireCheckpointMode(){
        if(waitKind!=0||irqInFlight()||(CPSR&31)==0x12||raw16(io,0x208)!=0)
            unsupported("IRQ/BIOS no disponible en CPU experimental");
    }
    private void runCheckpointWindow(int[] raster){
        requireCheckpointMode();
        final int deadline=nextDeviceWindow(FRAME-cycle);
        final boolean[] retired={false};
        CpuCheckpoint.Result result=checkpointProgram.run(this,checkpointCpu,new CpuCheckpoint.Window(){
            public boolean admit(int pc,int modelCycles){
                if(modelCycles>deadline)return false;
                key=pc;
                keysTrace[traceCount++&63]=key;
                if(blockObserver!=null)blockObserver.accept(key);
                return true;
            }
            public boolean retired(CpuCheckpoint.Cursor next,int modelCycles){
                advance(modelCycles,raster);
                retired[0]=true;
                requireCheckpointMode();
                // Recompute the window at every retirement; a store may have
                // changed the device configuration or enqueued bus activity.
                return true;
            }
        });
        if(result==CpuCheckpoint.Result.MISSING){
            key=checkpointCpu.next().key();
            unsupported("bloque sin checkpoints experimentales");
        }
        if(retired[0])blocks++; // in this mode, one retired checkpoint per dispatch
        else if(result==CpuCheckpoint.Result.YIELDED){
            // Admission refused to cross a device edge: move the devices to
            // the edge first, with the unexecuted instruction still pending.
            advance(deadline,raster);
        }else unsupported("checkpoint experimental sin progreso");
    }
    private void runFrame(int budget,int[] raster){
        if(waitKind==3)return; // host can poll inputs again; the GBA clock stays frozen
        int t=serial,keysControl=raw16(io,0x132);
        // A held OR selection is rechecked once each frame. In AND
        // mode the input update or selector write makes the request.
        if((keysControl&0x8000)==0)testKeypadIrq(keysControl,(~raw16(io,0x130))&1023);
        for(int i=0;i<budget;i++){
            while(timedRamDma!=null&&timedRamDma.busBusy()){
                long delta=timedRamDma.nextDeadline()-timedRamDma.now();
                advance((int)Math.min(delta,FRAME-cycle),raster);
                if(serial!=t){publishVisible(raster);return;}
            }

            // Only this owner thread updates SIO state and IF, between CPU blocks.
            pollMultiplayer();
            if(checkpointProgram!=null){
                runCheckpointWindow(raster);
                if(serial!=t){publishVisible(raster);return;}
                continue;
            }
            if(waitKind!=0&&!irqInFlight()&&(CPSR&31)!=0x12){
                // HALT wakes on enabled hardware requests; BIOS IntrWait
                // only completes on the separate flags published by a handler.
                boolean wake=waitKind==1 ? (raw16(io,0x202)&raw16(io,0x200)&IRQ_MASK)!=0 :
                    consumeBiosWaitFlags();
                if(!wake){
                    // IntrWait still permits unrelated timer/sound IRQ handlers.
                    irq();
                    if(!irqInFlight()&&(CPSR&31)!=0x12){
                        advance(Math.min(32,FRAME-cycle),raster);
                        if(serial!=t){publishVisible(raster); return;}
                        continue;
                    }
                } else waitKind=0;
            }
            irq();
            key=(R[15]&~1)|((CPSR&CPSR_T)!=0?1:0);
            if(key==paletteCopyReturn){paletteCopy=null;tilesCopy=null;}
            if(key==printableReturn)printableText=null;
            keysTrace[traceCount++&63]=key;
            if(blockObserver!=null)blockObserver.accept(key);
            int spent;
            if (key==IRQ_RETURN) {
                System.arraycopy(irqScratch,0,R,0,4);R[12]=irqScratch[4];
                irqResume&=~N;
                exception_return(irqResume); spent=3;
            }
            else if(Program.NO_CARTRIDGE&&fragmentedThumbCode==null&&serial==0&&cycle==0&&
                    blocks==0&&traceCount==1&&key==Program.ENTRY&&R[15]==key&&CPSR==0x1f){
                generatedFragmentedEntry=true;
                try{spent=Program.run(this,key);}finally{generatedFragmentedEntry=false;}
            }
            else spent=Program.run(this,key);
            if(spent==0)spent=flashReadThunk(key);
            if(spent==0)spent=fireRedFlashCopy(key);
            if(spent==0) unsupported("bloque sin traducir");
            // Count a completed dispatch, not its failing attempt. Report
            // attempted addresses separately via the observer/error trace.
            if(romCoverage!=null&&key>=0x08000000&&key<0x08000000+Program.ROM_LENGTH)
                romCoverage.set(key-0x08000000);
            sealPrivateLeafTiming(spent);
            blocks++; advance(spent,raster);
            if(serial!=t){publishVisible(raster); return;}
            if(waitKind==3)return;
        }
        unsupported("límite de bloques por cuadro");
    }
    // SDK Flash routines may copy a two-instruction read to the stack.
    // Use one precompiled implementation, only for this exact byte sequence.
    private int flashReadThunk(int dispatch){
        int addr=dispatch&~1;
        if((dispatch&1)==0||addr<0x03000000||addr>0x03007ffc||!cartSave(R[0]))return 0;
        int off=addr&0x7fff;
        if(Program.NO_CARTRIDGE){
            if((off&3)!=0||!detachedFlashReaders[off>>>2])return 0;
            requireStartupCode(addr,4);
        }else if(raw16(iwram,off)!=0x7800||raw16(iwram,off+2)!=0x4770)return 0;
        R[0]=rb(R[0]);
        int link=R[14];
        CPSR=(CPSR&~CPSR_T)|((link&1)!=0?CPSR_T:0);
        R[15]=link&((link&1)!=0?~1:~3);
        return 4;
    }
    // The SDK's position-independent Flash copy/verify loops move to
    // different stack addresses. Enter a translated original only if
    // every opcode through its return matches the exact FireRed revision.
    private int fireRedFlashCopy(int dispatch){
        int addr=dispatch&~1;
        if(Program.NO_CARTRIDGE||(dispatch&1)==0||addr<0x03000000||addr>=0x03008000
                ||!cartSave(R[0])&&!cartSave(R[1])||!Program.ROM_SHA256.equals(
                  "729041b940afe031302d630fdbe57c0c145f3f7b6d9b8eca5e98678d0ca4d059"))return 0;
        int off=addr&0x7fff;
        if(cartSave(R[0])&&copiedFlashThunk(off,0x1deae4,34))return Program.run(this,0x081deae5);
        if(copiedFlashThunk(off,0x1deba4,46))return Program.run(this,0x081deba5);
        return 0;
    }
    private boolean copiedFlashThunk(int off,int source,int len){
        if(off+len>iwram.length)return false;
        for(int i=0;i<len;i++)if(iwram[off+i]!=rom[source+i])return false;
        return true;
    }
    private static final int[] CART_FIRST_WAIT={4,3,2,8},CART_NEXT_WAIT={2,4,8};
    private int fetchCycles,fetchNext=-1,fetchWidth;
    void startFetchBlock(){fetchCycles=0;}
    int endFetchBlock(){return Math.max(1,fetchCycles);}
    static int unbufferedCartCycles(int address,int width,boolean sequential,int wait){
        int bank=((address>>>24)-8)>>>1;
        if(bank>2||bank<0||(width!=2&&width!=4))throw new IllegalArgumentException("espera de cartucho inválida");
        int shift=2+3*bank;
        int first=CART_FIRST_WAIT[(wait>>>shift)&3]+1;
        int next=((wait&(1<<(shift+2)))==0?CART_NEXT_WAIT[bank]:1)+1;
        // The first halfword of each 128 KiB region is nonsequential.
        return (sequential&&(address&0x1ffff)!=0?next:first)+(width==4?next:0);
    }
    void fetchTick(int address,int width){
        int region=(address>>>24)&255;
        if(region>=8&&region<=13)
            fetchCycles+=unbufferedCartCycles(address,width,address==fetchNext&&width==fetchWidth,raw16(io,0x204));
        else if(region==2)fetchCycles+=width==4?6:3;
        else fetchCycles++;
        fetchNext=address+width;fetchWidth=width;
    }
    // Only generated --workram-beat-accounting sites call these wrappers.
    // No host/device edge may be synthesized for a skipped or failed access.
    private int workramBeat(int a,int width){
        if(!quietBusBeat(a,width))return 0;
        return workramCycles(a,width);
    }
    private boolean quietBusBeat(int a,int width){
        int wait=raw16(io,0x204);
        if(!Program.NO_CARTRIDGE||(wait&0x4000)!=0||
            ((wait&0x000c)!=0&&(wait&0x000c)!=4)||
            fetchNext<=0x08000000||fetchNext>=0x0a000000||wordObserver!=null||
            iwramReadObserver!=null||timedRamDma!=null||irqInFlight()||raw16(io,0x208)!=0||
            (a&(width-1))!=0)return false;
        for(int i=0;i<4;i++)if(dmaRunning[i]||(raw16(io,0xba+12*i)&0x8000)!=0)return false;
        return true;
    }
    private static int workramCycles(int a,int width){
        if(a>=0x02000000&&a<=0x02040000-width)return width==4?6:3;
        if(a>=0x03000000&&a<=0x03007e00-width)return 1;
        return 0;
    }
    private void finishWorkramBeat(int beats,boolean load){
        if(beats!=0){
            fetchCycles+=beats+(load?1:0);
            fetchNext=-1; // WRAM transfer broke Game Pak sequential fetching.
        }
    }
    void beat_wb(int a,int v){int n=workramBeat(a,1);wb(a,v);finishWorkramBeat(n,false);}
    int beat_rb(int a){int n=workramBeat(a,1),v=rb(a);finishWorkramBeat(n,true);return v;}
    void beat_wh(int a,int v){int n=workramBeat(a,2);wh(a,v);finishWorkramBeat(n,false);}
    void beat_ww(int a,int v){int n=workramBeat(a,4);ww(a,v);finishWorkramBeat(n,false);}
    int beat_ldrh(int a){int n=workramBeat(a,2),v=ldrh(a);finishWorkramBeat(n,true);return v;}
    int beat_rw(int a){int n=workramBeat(a,4),v=rw(a);finishWorkramBeat(n,true);return v;}
    // Isolated experiment: only emitted immediate halfword operations in
    // approved ROM0 slices can call these. A rejected timing context still
    // executes the original access without any synthetic cycle charge.
    private boolean observedHalfwordBus(int a){
        int wait=raw16(io,0x204)&0x401c;
        return (wait==0||wait==4||wait==16)&&quietBusBeat(a,2);
    }
    int observed_bus_ldrh(int a){
        int n=observedHalfwordBus(a)?(a==0x04000100?1:workramCycles(a,2)):0;
        int v=ldrh(a);
        finishWorkramBeat(n,true);
        return v;
    }
    void observed_bus_wh(int a,int v){
        int n=observedHalfwordBus(a)?workramCycles(a,2):0;
        wh(a,v);
        finishWorkramBeat(n,false);
    }
    // Only admitted direct B in the quiet ROM0 experiment. Charge
    // both target slots now, then do not charge the next first fetch twice.
    void observedThumbBranch(int source,int target){observedBranch(source,target,2);}
    void observedArmBranch(int source,int target){observedBranch(source,target,4);}
    boolean probeBranchFetchBoundary; // Headless Timer0 experiment only.
    private void observedBranch(int source,int target,int width){
        boolean straddles=((target^(target+width))&~0x1ffff)!=0;
        if(((CPSR&CPSR_T)!=0)!=(width==2)||fetchWidth!=width||fetchNext!=source+width||
            (target&(width-1))!=0||target<0x08000000||target+width>=0x0a000000||
            (!probeBranchFetchBoundary&&((target&0x1ffff)==0||((source^target)&~0x1ffff)!=0||straddles))||
            !observedHalfwordBus(target))return;
        int wait=raw16(io,0x204);
        int first=unbufferedCartCycles(target,width,false,wait),
            next=unbufferedCartCycles(straddles?target:target+width,width,true,wait);
        fetchCycles+=first+next;
        // Stock groups the refill with the first slot. Generic fetch still charges
        // a premium when either of the observed landing slots enters a new page.
        if(probeBranchFetchBoundary&&((target&0x1ffff)==0||straddles))fetchCycles-=first-next;
        fetchNext=target;
    }
    boolean endBlock(){return true;}
    boolean privateIwramDiagnostics; // Headless inspection only; app leaves it off.
    void unsupported(String reason) {
        StringBuilder e=new StringBuilder(reason+" PC="+Integer.toHexString(key&~1)
            +" modo="+((key&1)!=0?"Thumb":"ARM")+" CPSR="+Integer.toHexString(CPSR)+" historial=");
        for(int i=Math.max(0,traceCount-12);i<traceCount;i++)e.append(Integer.toHexString(keysTrace[i&63])).append(' ');
        final int addr=key&~1;
        if(privateIwramDiagnostics&&reason.equals("bloque sin traducir")&&addr>=0x03000000&&addr<0x03008000){
            int start=addr&0x7fff;
            e.append("bytesIWRAM=");
            for(int i=start;i<Math.min(start+512,iwram.length);i++){
                int b=iwram[i]&255;e.append(Character.forDigit(b>>>4,16)).append(Character.forDigit(b&15,16));
            }
        }
        throw new IllegalStateException(e.toString());
    }

    boolean cond(int op) {
        boolean n=(CPSR&N)!=0,z=(CPSR&Z)!=0,c=(CPSR&C)!=0,v=(CPSR&V)!=0;
        switch(op) {
            case 0:return z;case 1:return !z;case 2:return c;case 3:return !c;
            case 4:return n;case 5:return !n;case 6:return v;case 7:return !v;
            case 8:return c&&!z;case 9:return !c||z;case 10:return n==v;
            case 11:return n!=v;case 12:return !z&&n==v;case 13:return z||n!=v;
            default:return op==14;
        }
    }
    int clz(int n){return Integer.numberOfLeadingZeros(n);}
    void set_nz(int v){CPSR=(CPSR&~(N|Z))|(v&N)|(v==0?Z:0);}
    void set_nz64(int hi,int lo){CPSR=(CPSR&~(N|Z))|(hi&N)|((hi|lo)==0?Z:0);}
    int imm(int v,int rot) {
        pendingShift=(CPSR>>>29)&1;
        if(rot==0)return v;
        int r=Integer.rotateRight(v,rot);pendingShift=r>>>31;return r;
    }
    int shift(int rm,int kind,int amount,boolean register){
        int v=R[rm]+(register&&rm==15?4:0);
        return shiftValue(v,kind,amount,register);
    }
    int shift_off(int v,int kind,int amount){return shiftValue(v,kind,amount,false);}
    private int shiftValue(int v,int kind,int a,boolean reg) {
        pendingShift=(CPSR>>>29)&1;
        if(reg&&a==0)return v;
        switch(kind) {
            case 0: if(a==0)return v;
                pendingShift=a<=32 ? (v>>>(32-a))&1:0;return a<32?v<<a:0;
            case 1: if(a==0)a=32;
                pendingShift=a<=32?(v>>>(a-1))&1:0;return a<32?v>>>a:0;
            case 2: if(a==0)a=32;
                pendingShift=(v>>>(Math.min(32,a)-1))&1;return v>>(Math.min(31,a));
            default: if(a==0){int c=pendingShift;pendingShift=v&1;return (c<<31)|(v>>>1);}
                int r=Integer.rotateRight(v,a);pendingShift=r>>>31;return r;
        }
    }
    private int add(int a,int b,int cin,boolean flags) {
        long wide=Integer.toUnsignedLong(a)+Integer.toUnsignedLong(b)+cin;
        long signed=(long)a+b+cin; int r=(int)wide;
        if(flags){
            set_nz(r);CPSR=(CPSR&~(C|V))|((wide>>>32)!=0?C:0)|
                (signed>Integer.MAX_VALUE||signed<Integer.MIN_VALUE?V:0);
        }
        return r;
    }
    void cmpv(int a,int b){add(a,~b,1,true);}
    void alu(int op,int rn,int rd,int b,boolean flags,boolean exception,boolean regShift) {
        int a=R[rn]+(rn==15&&regShift?4:0), carry=(CPSR>>>29)&1, v; boolean arith=true;
        switch(op){
            case 2:case 10:v=add(a,~b,1,flags);break;
            case 3:v=add(b,~a,1,flags);break;
            case 4:case 11:v=add(a,b,0,flags);break;
            case 5:v=add(a,b,carry,flags);break;
            case 6:v=add(a,~b,carry,flags);break;
            case 7:v=add(b,~a,carry,flags);break;
            default:arith=false;switch(op){
                case 0:case 8:v=a&b;break;case 1:case 9:v=a^b;break;
                case 12:v=a|b;break;case 13:v=b;break;case 14:v=a&~b;break;default:v=~b;
            }
        }
        if(!arith&&flags) {set_nz(v);CPSR=(CPSR&~C)|(pendingShift!=0?C:0);}
        if(op<8||op>11) {
            if(rd!=15)R[rd]=v;
            else if(exception)exception_return(v);
            else R[15]=v&((CPSR&CPSR_T)!=0?~1:~3);
        } else if(rd==15&&flags&&(CPSR&31)!=0x10&&(CPSR&31)!=0x1f) {
            // ARM7TDMI also restores SPSR for the reserved test-op Rd=pc encoding.
            psr(spsr[CPSR&31]);
        }
    }
    static int bank(int mode){return mode==0x10||mode==0x1f ? 0x1f : mode;}
    void psr(int x){
        int old=bank(CPSR&31), next=bank(x&31);
        if(old!=next){
            if(old==0x11||next==0x11){
                int[] oldRegs=old==0x11?fiq:nonFiq,newRegs=next==0x11?fiq:nonFiq;
                System.arraycopy(R,8,oldRegs,0,5);System.arraycopy(newRegs,0,R,8,5);
            }
            sp[old]=R[13];lr[old]=R[14];R[13]=sp[next];R[14]=lr[next];
        }
        CPSR=x;
    }
    private static boolean hasSavedStatus(int mode){
        return mode==0x11||mode==0x12||mode==0x13||mode==0x17||mode==0x1b;
    }
    int mrs(int source){
        if(source==0)return CPSR;
        int mode=CPSR&31;
        if(!hasSavedStatus(mode))unsupported("lectura SPSR sin registro de estado guardado");
        return spsr[mode];
    }
    void msr(int value,int fields,int source){
        // ARMv4T exposes NZCV in the flags byte. The extension/status
        // bytes are unallocated. The live T bit is not changed by MSR.
        int mode=CPSR&31,mask=(fields&8)!=0?0xf0000000:0;
        if(source!=0){
            if(!hasSavedStatus(mode))unsupported("escritura SPSR sin registro de estado guardado");
            if((fields&1)!=0)mask|=255;
            spsr[mode]=(spsr[mode]&~mask)|(value&mask);
            return;
        }
        if((fields&1)!=0&&mode!=0x10){
            int next=value&31;
            if(next!=0x10&&next!=0x1f&&!hasSavedStatus(next))unsupported("modo ARM no válido en MSR");
            mask|=0xdf;
        }
        psr((CPSR&~mask)|(value&mask));
    }
    void exception_return(int pc){
        int mode=CPSR&31;
        if(mode!=0x1f&&mode!=0x10)psr(spsr[mode]);
        R[15]=pc&((CPSR&CPSR_T)!=0?~1:~3);
    }
    private int userReg(int r){
        int m=bank(CPSR&31);
        if(r<8||r==15)return R[r];
        if(r<13)return m==0x11?nonFiq[r-8]:R[r];
        return m==0x1f?R[r]:r==13?sp[0x1f]:lr[0x1f];
    }
    private void userReg(int r,int value){
        int m=bank(CPSR&31);
        if(r<8||r==15||r<13&&m!=0x11||m==0x1f){R[r]=value;return;}
        if(r<13)nonFiq[r-8]=value;
        else if(r==13)sp[0x1f]=value;
        else lr[0x1f]=value;
    }
    void jblock(int ctl,int rn,int mask){jblock(ctl,rn,mask,false,0);}
    void strictCpuBlock(int key,int ctl,int rn,int mask){jblock(ctl,rn,mask,true,key);}
    private void jblock(int ctl,int rn,int mask,boolean strict,int key){
        boolean pre=(ctl&16)!=0,up=(ctl&8)!=0,s=(ctl&4)!=0,w=(ctl&2)!=0,load=(ctl&1)!=0;
        boolean empty=mask==0;
        int n=empty?16:Integer.bitCount(mask),base=R[rn];
        if(empty)mask=0x8000;
        int next=base+(up?n:-n)*4, address=up?base+(pre?4:0):base-4*n+(pre?0:4);
        // Ordinary block transfers align. The byte-wide save bus instead
        // selects the original byte address, including for word-shaped loads.
        // An ascending empty store adjusts the base by 64 but writes
        // only the PC word. An ascending empty load likewise reads a
        // single PC word, so SRAM must retain its raw byte address.
        // The descending empty addressing model is unchanged here.
        if((empty&&!up)||address<0x0e000000||
                address>0x0fffffff-(empty?0:4*(n-1)))address&=~3;
        // In an audit, a later unsupported word must not leave an earlier
        // destination register, banked register, writeback or CPSR updated.
        if(strict&&load)for(int i=0;i<(empty?1:n);i++)requireMappedCpuRead(key,address+4*i,4);
        boolean pc=(mask&0x8000)!=0,user=s&&(!load||!pc);
        int pcValue=0,index=0;
        for(int r=0;r<16;r++)if((mask&(1<<r))!=0){
            if(load){
                int v=rw(address);
                if(r==15)pcValue=v;else if(user)userReg(r,v);else R[r]=v;
            }else{
                int v=r==15?R[15]+4:r==rn&&w&&index>0?next:user?userReg(r):R[r];
                ww(address,v);
            }
            address+=4;index++;
        }
        if(w&&(!load||(mask&(1<<rn))==0))R[rn]=next;
        if(load&&pc){if(s)exception_return(pcValue);else R[15]=pcValue&~3;}
    }
    // Executable GBA bus addresses do not use bit 31. Keep the in-flight
    // bit with the return address so the debugger checkpoint layout is stable.
    private int irqResume;
    private static final int BIOS_IRQ_FLAGS=0x03007ff8;
    private boolean consumeBiosWaitFlags(){
        int flags=rh(BIOS_IRQ_FLAGS),matched=flags&waitMask;
        if(matched==0)return false;
        wh(BIOS_IRQ_FLAGS,flags&~matched);
        return true;
    }

    private boolean irqInFlight(){return irqResume<0;}
    private final int[] irqScratch=new int[5];
    private void irq() {
        int pending=raw16(io,0x200)&raw16(io,0x202)&IRQ_MASK;
        // The current BIOS trampoline has one scratch frame. Keep
        // additional interrupts pending until the active handler returns.
        if(pending==0||(CPSR&0x80)!=0||(io[0x208]&1)==0||irqInFlight())return;
        int handler=rw(0x03007ffc);
        if(handler==0)unsupported("IRQ sin rutina instalada");
        revokePrivateLeaf();
        irqResume=R[15]|N; spsr[0x12]=CPSR;
        System.arraycopy(R,0,irqScratch,0,4);irqScratch[4]=R[12];
        psr((CPSR&~63)|0x92);
        R[14]=IRQ_RETURN; R[15]=handler&~3;
    }
    private void writePaletteHalf(int offset,int value){
        if(offset>=2&&raw16(palette,offset)!=(value&65535))preserveLayerPalette();
        put16(palette,offset,value);
    }
    // Clone the pre-write palette only for finished rows not yet preserved.
    // Unchanged frames and repeated writes during one HBlank allocate nothing.
    // Index zero for the backdrop is recorded independently in DISPLAY_SAMPLE.
    private void preserveLayerPalette(){
        // Some diagnostics inject a read-only sample vector (without the
        // frame-completion slot). It does not own mutable layer history.
        if(activeRaster==null||paletteRowsSampled==paletteRowsPreserved||
            activeRaster.length<=VISIBLE_COMPLETE||activeRaster[VISIBLE_COMPLETE]!=0)return;
        if(historicalLayerPalettes==null)historicalLayerPalettes=new byte[H][];
        Arrays.fill(historicalLayerPalettes,paletteRowsPreserved,paletteRowsSampled,palette.clone());
        paletteRowsPreserved=paletteRowsSampled;
    }
    private byte[] layerPalette(int[] raster,int row){
        if(raster!=null&&raster==activeRaster&&historicalLayerPalettes!=null&&
            historicalLayerPalettes[row]!=null&&(raster[row*RASTER_FIELDS+DISPLAY_SAMPLE]&3)!=0)
            return historicalLayerPalettes[row];
        return palette;
    }
    // Preserve finished rows before accepted OAM writes. Consecutive writes
    // between two drawing cutoffs share one 1 KiB immutable generation.
    private void preserveOam(){
        if(activeRaster==null||paletteRowsSampled==oamRowsPreserved||
            activeRaster.length<=VISIBLE_COMPLETE||activeRaster[VISIBLE_COMPLETE]!=0)return;
        if(historicalOam==null)historicalOam=new byte[H][];
        Arrays.fill(historicalOam,oamRowsPreserved,paletteRowsSampled,oam.clone());
        oamRowsPreserved=paletteRowsSampled;
    }
    // Commit an immutable page generation only when that page is next
    // modified after one or more rows finished. Untouched pages keep using
    // live VRAM; same-value and repeated same-HBlank stores do not clone.
    private void preserveVideoPage(int offset){
        if(activeRaster==null||paletteRowsSampled==0||
            activeRaster.length<=VISIBLE_COMPLETE||activeRaster[VISIBLE_COMPLETE]!=0)return;
        int page=offset>>>VIDEO_PAGE_SHIFT;
        if(videoRowsPreserved==null){
            historicalVideo=new byte[H][][];
            videoRowsPreserved=new int[vram.length>>>VIDEO_PAGE_SHIFT];
        }
        int first=videoRowsPreserved[page];
        if(first==paletteRowsSampled)return;
        int base=page<<VIDEO_PAGE_SHIFT;
        byte[] generation=Arrays.copyOfRange(vram,base,base+VIDEO_PAGE_SIZE);
        for(int y=first;y<paletteRowsSampled;y++){
            if(historicalVideo[y]==null)historicalVideo[y]=new byte[videoRowsPreserved.length][];
            historicalVideo[y][page]=generation;
        }
        videoRowsPreserved[page]=paletteRowsSampled;
    }
    private byte[][] layerVideo(int[] raster,int y){
        return raster!=null&&raster==activeRaster&&historicalVideo!=null?
            historicalVideo[y]:null;
    }
    private int videoByte(byte[][] pages,int offset){
        byte[] generation=pages==null?null:pages[offset>>>VIDEO_PAGE_SHIFT];
        return (generation==null?vram[offset]:generation[offset&(VIDEO_PAGE_SIZE-1)])&255;
    }
    private int videoHalf(byte[][] pages,int offset){
        // The renderer's tile descriptors and direct pixels are aligned.
        byte[] generation=pages==null?null:pages[offset>>>VIDEO_PAGE_SHIFT];
        return generation==null?raw16(vram,offset):raw16(generation,offset&(VIDEO_PAGE_SIZE-1));
    }
    private void fillVideoZero(){
        if(activeRaster!=null&&paletteRowsSampled!=0)
            for(int base=0;base<vram.length;base+=VIDEO_PAGE_SIZE)preserveVideoPage(base);
        Arrays.fill(vram,(byte)0);
    }
    void installRgbPalette(int dest,int[] colors){
        if(dest<0||(dest&1)!=0||dest+2*colors.length>palette.length)
            throw new IllegalArgumentException("Paleta generada fuera de rango");
        for(int i=0;i<colors.length;i++){
            int c=colors[i];
            writePaletteHalf(dest+2*i,((c>>>19)&31)|(((c>>>11)&31)<<5)|(((c>>>3)&31)<<10));
        }
    }

    void swi(int imm,int address) {
        int no=(CPSR&CPSR_T)!=0?imm&255:(imm>>>16)&255;
        switch(no){
            case 0:{
                revokePrivateLeaf();
                revokeQueuedTileReceipts();
                boolean multiboot=iwram[0x7ffa]!=0;
                if(fragmentedThumbCode!=null)fragmentedThumbCode.invalidate(0x03007e00,iwram.length-0x7e00);
                Arrays.fill(iwram,0x7e00,iwram.length,(byte)0);
                clearTypedCrtCode(0x7e00,iwram.length);
                Arrays.fill(R,0);
                Arrays.fill(sp,0);Arrays.fill(lr,0);Arrays.fill(spsr,0);
                Arrays.fill(fiq,0);Arrays.fill(nonFiq,0);
                sp[0x13]=0x03007fe0;sp[0x12]=0x03007fa0;
                R[13]=0x03007f00;R[15]=multiboot?0x02000000:Program.ENTRY;
                CPSR=0xdf;waitKind=waitMask=irqResume=0;
                return;
            }
            case 1:
                revokePrivateLeaf();
                revokeQueuedTileReceipts();
                if((R[0]&1)!=0){
                    if(fragmentedThumbCode!=null)fragmentedThumbCode.invalidate(0x02000000,ewram.length);
                    Arrays.fill(ewram,(byte)0);
                    if(preparedIwram!=null)preparedIwram.clear(0x8000,0x48000);
                    if(missingIwram!=null)missingIwram.clear(0x8000,0x48000);
                }
                if((R[0]&2)!=0){
                    if(fragmentedThumbCode!=null)fragmentedThumbCode.invalidate(0x03000000,0x7e00);
                    Arrays.fill(iwram,0,0x7e00,(byte)0);
                    clearTypedCrtCode(0,0x7e00);
                }
                if((R[0]&4)!=0){preserveLayerPalette();Arrays.fill(palette,(byte)0);}
                if((R[0]&8)!=0)fillVideoZero();
                if((R[0]&16)!=0){preserveOam();Arrays.fill(oam,(byte)0);}
                if((R[0]&32)!=0)resetSerialRegisters();
                if((R[0]&64)!=0)resetSoundRegisters();
                if((R[0]&128)!=0)resetGeneralRegisters();
                else put16(io,0,0x80);
                return;
            case 2:waitKind=1;return;
            case 3:waitKind=3;return;
            case 4:case 5:
                waitMask=no==5?1:R[1]&0x3fff;
                if(waitMask==0)unsupported("IntrWait sin máscara");
                if(no==5||R[0]!=0)consumeBiosWaitFlags();
                put16(io,0x208,1);waitKind=2;return;
            case 6:case 7: {
                int a=R[no==6?0:1], b=R[no==6?1:0];
                // Stock mGBA completes the three small zero-divisor
                // inputs. Larger magnitudes can hang on the original BIOS;
                // do not manufacture a successful quotient for them.
                if(b==0&&(a< -1||a>1))unsupported("división BIOS por cero no modelada");
                int q=b!=0?a/b:(a<0?-1:1);R[0]=q;R[1]=b!=0?a%b:a;R[3]=Math.abs(q);return;
            }
            case 8:R[0]=(int)Math.sqrt(Integer.toUnsignedLong(R[0]));return;
            case 9:biosArcTan(R[0]);return;
            case 0x0a:biosArcTan2();return;
            case 0x0b:case 0x0c: {
                // Match the signed source-region gate in mGBA 0.10.5
                // src/gba/bios.c (CpuSet/FastSet). Negative sources leave
                // the destination untouched before an ARM BIOS call.
                // Not a generic open-bus rule or a physical BIOS claim.
                if((R[0]>>24)<2)return;
                boolean word=no==0x0c||(R[2]&0x04000000)!=0, fill=(R[2]&0x01000000)!=0;
                int count=R[2]&0x1fffff;
                if(no==0x0c)count=(count+7)&~7;
                if(count>0x40000)unsupported("BIOS bloque supera el límite");
                // A high source is not a mirror selected by its low
                // region nibble. The BIOS open-bus value is unsupported
                // until modeled; stop before modifying the destination.
                if(count!=0&&(R[0]>>>24)>=0x10)
                    unsupported("BIOS SWI "+Integer.toHexString(no)+" origen alto no modelado: 0x"+Integer.toHexString(R[0]));
                int step=word?4:2,s=R[0]&~(step-1),d=R[1]&~(step-1);
                requireUnlockedBiosOutput(d,count*step);
                if(Program.NO_CARTRIDGE&&count!=0)
                    requireReadableDisjointBiosSource(s,fill?step:count*step,d,count*step);
                // For admitted copies retain bus order, including forward
                // overlap only visible through a physical RAM mirror.
                for(int i=0;i<count;i++,d+=step){
                    int v=word?rw(s):rh(s);
                    if(word)ww(d,v);else wh(d,v);
                    if(!fill)s+=step;
                }
                return;
            }
            case 0x0d:
                // Fixed stock-GBA identity of this detached BIOS profile.
                // Match mGBA HLE register outputs, not DS firmware, a
                // physical BIOS memory read, or its interrupt/timing cost.
                R[0]=0xbaae187f;R[1]=1;R[3]=0x4000;return;
            case 0x0e:case 0x0f: affineSet(no==0x0f);return;
            case 0x10: unpackBits();return;
            case 0x11:case 0x12: unpack(false,no==0x12);return;
            case 0x13: unpackHuffman();return;
            case 0x14:case 0x15: unpack(true,no==0x15);return;
            case 0x16:case 0x17:case 0x18: unpackDelta(no);return;
            case 0x19:
                // Final BIOS output bias; the analogue ramp and PWM
                // resampling are outside this host PCM model.
                put16(io,0x88,(raw16(io,0x88)&0xc000)|(R[0]==0?0:0x200));
                return;
            case 0x1f:biosMidiKey2Freq();return;
            default:unsupported("BIOS SWI "+Integer.toHexString(no)+" en "+Integer.toHexString(address));
        }
    }

    private strictfp void biosMidiKey2Freq(){
        int wave=R[0],key=R[1],fine=R[2];
        // A detached WAV index cannot stand for unproved ROM data. Keep this
        // profile to aligned canonical WRAM, outside the BIOS reservation.
        if((wave&3)!=0||!((wave>=0x02000000&&wave<=0x0203fff8)||
                (wave>=0x03000000&&wave<=0x03007df8))||key<0||key>127||fine<0||fine>255)
            unsupported("BIOS MidiKey2Freq: cabecera WRAM o tono fuera de rango");
        final float exponent=(180f-key-fine/256f)/12f;
        float scale=(float)StrictMath.pow(2.0,exponent);
        // The pinned Linux mGBA HLE calls glibc exp2f. Across the complete
        // MIDI byte domain there are 25 inputs where that implementation
        // rounds one float upward relative to strict double pow cast to float.
        // Capture the reference's arithmetic deterministically, not the host
        // JVM's libm; this is not a physical BIOS or universal libm claim.
        if((fine==234&&key<=80&&key%12==8)||(fine==248&&key%12==10)
          ||(fine==73&&key>=87&&key%12==3)||(fine==197&&key>=89&&key%12==5))
            scale=Float.intBitsToFloat(Float.floatToRawIntBits(scale)+1);
        R[0]=(int)((float)Integer.toUnsignedLong(rw(wave+4))/scale);
    }

    private static final int[] ARC_COEFFICIENTS={0xa9,0x390,0x91c,0xfb6,0x16aa,0x2081,0x3651,0xa2f9};
    private int biosArcTan(int slope){
        // Q14 polynomial with signed 32-bit multiply/shift at every step.
        // BIOS 0x0474: https://github.com/camthesaxman/gba_bios/blob/master/asm/bios.s#L443-L476
        int a=-(slope*slope>>14),p=0;
        for(int k:ARC_COEFFICIENTS)p=k+(p*a>>14);
        R[1]=a;
        R[3]=p;
        return R[0]=slope*p>>16;
    }
    private void biosArcTan2(){
        int x=R[0],y=R[1];
        if(y==0)R[0]=x<0?0x8000:0;
        else if(x==0)R[0]=y<0?0xc000:0x4000;
        else{
            int ax=Math.abs(x),ay=Math.abs(y);
            // At the southwest diagonal the BIOS takes the y-denominator path.
            boolean xDenominator=ax>ay||ax==ay&&(x>=0||y>=0);
            int den=xDenominator?x:y,num=(xDenominator?y:x)<<14;
            int a=biosArcTan(num/den);
            R[0]=xDenominator?(x<0?0x8000:y<0?0x10000:0)+a:(y<0?0xc000:0x4000)-a;
        }
        R[3]=0x170; // return address loaded by the Thumb BIOS epilogue
    }

    private void resetVideoRegs(){
        io[0]= (byte)0x80;io[1]=0;
        Arrays.fill(io,8,0x56,(byte)0);
        for(int i=0x20;i<=0x36;i+=0x10){put16(io,i,0x100);put16(io,i+6,0x100);}
        if(activeRaster!=null)Arrays.fill(activeRaster,AFFINE_CURSOR,AFFINE_CURSOR+4,0);
    }
    private void resetSerialRegisters(){
        // Leave multiplayer through MMIO so an outstanding round cannot
        // complete after reset. Match the stock HLE order: select GPIO
        // before clearing JoyBus control and both data registers.
        setIo(SIO_CONTROL,0);
        setIo(SIO_RCNT,0x8000);
        setIo(SIO_SEND,0);
        setIo(JOYCNT,0);
        setIo(JOY_RECV_LO,0);
        setIo(JOY_RECV_HI,0);
        // The transmit write still marks pending, but the reset neither
        // synthesizes a transfer nor clears the unrelated status flags.
        setIo(JOY_TRANS_LO,0);
        setIo(JOY_TRANS_HI,0);
    }
    private void resetSoundRegisters(){
        // RegisterRamReset bit 6 resets sound control state and both physical
        // wave banks. SOUNDCNT_H=0 does not pulse either FIFO-reset bit.
        setIo(0x80,0);
        setIo(0x82,0);
        setIo(0x84,0);
        setIo(0x88,0x0200);
        Arrays.fill(waveNibbles,(byte)0);
    }
    private void resetGeneralRegisters(){
        // RegisterRamReset flag 7: LCD, DMA, timers and interrupt control,
        // not the separate serial and sound flag groups.
        resetVideoRegs();
        put16(io,4,raw16(io,4)&7); // compare/IRQ selectors, not live status
        Arrays.fill(io,0xb0,0xe0,(byte)0);
        if(timedRamDma!=null)timedRamDma=new TimedDma();
        if(timedVideoArmCount!=null)Arrays.fill(timedVideoArmCount,-1);
        Arrays.fill(dmaSrc,0);Arrays.fill(dmaDst,0);Arrays.fill(dmaProgrammedDst,0);Arrays.fill(dmaRunning,false);
        Arrays.fill(dmaPcm,null);
        // Clear timer reload/control via the reset, but retain the
        // stopped counters until a new enable edge loads the zero latch.
        Arrays.fill(io,0x100,0x110,(byte)0);
        Arrays.fill(timerTicks,0);
        put16(io,0x200,0);put16(io,0x202,0);
        put16(io,0x204,0);put16(io,0x208,0);
    }
    private static final int[] BIOS_SIN=makeBiosSin();
    private static int[] makeBiosSin(){
        int[] sin=new int[256];
        for(int i=0;i<256;i++)sin[i]=(int)(StrictMath.sin(i*StrictMath.PI/128)*16384);
        return sin;
    }
    private void affineSet(boolean object){
        int from=R[0],to=R[1],count=R[2],stride=object?R[3]:2;
        if(count<0||count>65536)unsupported("cantidad afín BIOS fuera de rango");
        if(lockedCrtBank!=null&&count!=0)requireUnlockedAffineOutput(object,to,count,stride);
        if(Program.NO_CARTRIDGE&&count!=0&&(missingIwram!=null||virtualCrtCode!=null))
            requireReadableAffineSource(object,from,to,count,stride);
        for(int i=0;i<count;i++){
            int params=from+(object?0:12);
            int sx=(short)rh(params),sy=(short)rh(params+2),theta=rh(params+4)>>>8;
            int sin=BIOS_SIN[theta],cos=BIOS_SIN[(theta+64)&255];
            int a=sx*cos>>14,b=-(sx*sin>>14),c=sy*sin>>14,d=sy*cos>>14;
            if(object){
                wh(to,a);wh(to+stride,b);wh(to+2*stride,c);wh(to+3*stride,d);
                from+=8;to+=4*stride;
            }else{
                // Finish reading this record before its coefficient writes
                // can overwrite its center/origin through a RAM alias.
                // Do not buffer later records: they see earlier output.
                int cx=(short)rh(from+8),cy=(short)rh(from+10);
                int x=rw(from),y=rw(from+4);
                wh(to,a);wh(to+2,b);wh(to+4,c);wh(to+6,d);
                ww(to+8,x-a*cx-b*cy);
                ww(to+12,y-c*cx-d*cy);
                from+=20;to+=16;
            }
        }
    }

    private void requireReadableAffineSource(boolean object,int from,int to,int count,int stride){
        int sr=(from>>>24)&15;
        if((from&3)!=0||(sr!=2&&sr!=3))return;
        int sourceMask=sr==2?0x3ffff:0x7fff;
        int record=object?8:20,span=record*count-2,off=from&sourceMask;
        if(span>sourceMask+1-off)return;
        // In this domain no output can materialize a later input. Keep
        // ordinary bus order for every unresolved case, especially mirrors
        // of the same RAM bank and steps which cross a region boundary.
        long first=Integer.toUnsignedLong(to);
        long last=object?first+(4L*count-1)*stride:first+16L*(count-1);
        if(last<0||last>0xffffffffL)return;
        long lo=Math.min(first,last)&~1L;
        long end=object?(Math.max(first,last)&~1L)+2:(last&~3L)+16;
        int dr=(int)((lo>>>24)&15);
        if((dr!=2&&dr!=3)||dr==sr||(lo>>>24)!=((end-1)>>>24))return;
        int destMask=dr==2?0x3ffff:0x7fff;
        if(end-lo>destMask+1-(lo&destMask))return;
        boolean internal=sr==3;
        int index=off+(internal?0:0x8000);
        if(!intersectsDmaRange(missingIwram,index,index+span)&&
            (!internal||!intersectsDmaRange(virtualCrtCode,index,index+span)))return;
        for(int n=0;n<count;n++,from+=record,index+=record){
            if(object)requireReadableBiosLanes(from,index,6,internal);
            else{
                // Coefficients first, then the screen centers, then words.
                // The last two padding bytes in either record are not read.
                requireReadableBiosLanes(from+12,index+12,6,internal);
                requireReadableBiosLanes(from+8,index+8,4,internal);
                requireReadableBiosLanes(from,index,8,internal);
            }
        }
    }

    private void requireUnlockedAffineOutput(boolean object,int to,int count,int stride){
        if(!object){
            // The coefficient stores align to a halfword, while the
            // two reference stores align to a word. A halfword-offset
            // base still has no gap, but loses the final two lanes.
            requireUnlockedBiosOutput(to&~1,count*16-(to&2));
        }else if(stride==2){
            requireUnlockedBiosOutput(to&~1,count*8);
        }else{
            // ObjAffineSet scatters coefficients (normally into OAM).
            // A bounding interval would incorrectly protect the holes
            // and miss the meaning of negative/mirrored output strides.
            for(int i=0;i<count;i++,to+=4*stride)
                for(int j=0;j<4;j++)requireUnlockedBiosOutput((to+j*stride)&~1,2);
        }
    }

    // Do not lower writes into the reserved BIOS stack/vector page.
    private static boolean biosWorkRam(int start,int end){
        return end>start&&(start>=0x02000000&&end<=0x02040000||start>=0x03000000&&end<=0x03007f00);
    }

    void installBiosDecoded(int source,int dest,int info,int sourceEnd,int destEnd,int zeroFrom,
                            boolean rle,boolean halfword,boolean clearR3,String[] data){
        boolean fits=halfword?dest>=0x06000000&&destEnd<=0x06018000&&destEnd>dest&&(dest&1)==0:
            biosWorkRam(dest,destEnd);
        if(!Program.NO_CARTRIDGE||R[0]!=source||R[1]!=dest||(info!=0&&R[2]!=info)||!fits)
            unsupported("transferencia BIOS no pertenece al recurso traducido");
        writeBiosDecoded(dest,destEnd,zeroFrom,rle,halfword,data);
        R[0]=sourceEnd;R[1]=destEnd;
        if(clearR3)R[3]=0;
    }

    // Separate from the VRAM-only halfword writer contract. Restrict this
    // generated exception to the canonical WRAM range used by Diff16.
    void installBiosDiff16Wram(int source,int dest,int sourceEnd,int destEnd,String[] data){
        int bytes=destEnd-dest;
        if(!Program.NO_CARTRIDGE||R[0]!=source||R[1]!=dest||(dest&1)!=0||
                !biosWorkRam(dest,destEnd)||destEnd>0x03007e00||(bytes&1)!=0)
            unsupported("filtro BIOS Diff16 fuera del recurso WRAM traducido");
        int encoded=0,expected=bytes*2;
        for(String group:data){
            if((group.length()&1)!=0||group.length()>expected-encoded)
                unsupported("longitud Diff16 WRAM inválida");
            encoded+=group.length();
        }
        if(encoded!=expected)unsupported("longitud Diff16 WRAM inválida");
        writeBiosDecoded(dest,destEnd,destEnd,false,true,data);
        R[0]=sourceEnd;R[1]=destEnd;
    }

    void installBiosLz77VramMirror(int source,int dest,int sourceEnd,int destEnd,String[] data){
        int local=dest&0x1ffff;
        int room=(local<0x18000?0x18000:0x20000)-local;
        if(!Program.NO_CARTRIDGE||R[0]!=source||R[1]!=dest||dest<0x06018000||dest>=0x07000000||
                (dest&1)!=0||destEnd<=dest||destEnd>0x07000000||destEnd-dest>room)
            unsupported("espejo VRAM LZ77 no pertenece al recurso traducido");
        int encoded=0, expected=((destEnd-dest)&~1)*2;
        for(String group:data){
            if(group.length()>expected-encoded)unsupported("longitud LZ77 VRAM inválida");
            encoded+=group.length();
        }
        if(encoded!=expected||expected==0)unsupported("longitud LZ77 VRAM inválida");
        // Halfword-only stores discard an unmatched final byte. Even so,
        // BIOS leaves the original mirrored (non-canonical) logical end in R1.
        writeBiosDecoded(dest,destEnd,destEnd,false,true,data);
        R[0]=sourceEnd;R[1]=destEnd;R[3]=0;
    }

    private void writeBiosDecoded(int dest,int destEnd,int zeroFrom,
                                  boolean rle,boolean halfword,String[] data){
        if((dest>>>24)==3&&lockedCrtBank!=null){
            // The translated helper may retain a logical end different
            // from the physical stores. Check the payload and any actual
            // RLE padding before publishing either span.
            int payload=0;
            for(String group:data)payload+=group.length()/2;
            requireUnlockedBiosOutput(dest,halfword?payload&~1:payload);
            if(rle&&zeroFrom<destEnd)
                requireUnlockedBiosOutput(zeroFrom,halfword?(destEnd-zeroFrom+1)&~1:destEnd-zeroFrom);
        }
        int at=dest,pending=0;
        for(String group:data)for(int p=0;p<group.length();p+=2){
            int next=Character.digit(group.charAt(p),16)*16+Character.digit(group.charAt(p+1),16);
            if(!halfword)wb(at,next);
            else if((at&1)==0)pending=next;
            else wh(at-1,pending|(next<<8));
            at++;
        }
        if(rle){
            if(halfword)for(int p=zeroFrom;p<destEnd;p+=2)wh(p,0);
            else for(int p=zeroFrom;p<destEnd;p++)wb(p,0);
        }
    }

    void installFastFill(int source,int dest,int control,int value){
        int words=control&0xfffff,end=dest+words*4;
        if(!Program.NO_CARTRIDGE||R[0]!=source||R[1]!=dest||R[2]!=control||
                (control&0xfff00000)!=0x01000000||words==0||(words&7)!=0||words>0x6000||
                ((source|dest)&3)!=0||
                !(biosWorkRam(dest,end)||dest>=0x06000000&&end>dest&&end<=0x06018000))
            unsupported("relleno BIOS no pertenece al recurso traducido");
        requireUnlockedBiosOutput(dest,words*4);
        for(int addr=dest;addr<end;addr+=4)ww(addr,value);
        R[1]=end;R[3]=value;
    }

    private int packedByte(int src,int limit){
        if(limit!=0&&src>=limit)unsupported("flujo de compresión BIOS fuera de búfer");
        return rb(src);
    }
    private int packedInputByte(int address,int limit,byte[] output,int dest,int produced,boolean feedback){
        if(feedback){
            int previous=resourcePhysicalWram(address)-resourcePhysicalWram(dest);
            if(previous>=0&&previous<produced){
                if(limit!=0&&address>=limit)unsupported("flujo de compresión BIOS fuera de búfer");
                return output[previous]&255;
            }
        }
        return packedByte(address,limit);
    }
    private static int packedWorkRamEnd(int address){
        if(address>=0x02000000&&address<0x02040000)return 0x02040000;
        // A guest may build a packet in its system stack, but the
        // BIOS/IRQ area above this boundary is not a resource buffer.
        if(address>=0x03000000&&address<0x03007f00)return 0x03007f00;
        return 0;
    }
    private int packedBufferEnd(int address,boolean read){
        int end=packedWorkRamEnd(address);
        return end!=0?end:biosBufferEnd(address,read);
    }

    private void unpack(boolean rle,boolean halfword){
        int src=R[0],dst=R[1],sourceEnd=0;
        int sourcePhysical=resourcePhysicalWram(src),destPhysical=resourcePhysicalWram(dst);
        int sourcePhysicalEnd=packedWorkRamEnd(sourcePhysical),destPhysicalEnd=packedWorkRamEnd(destPhysical);
        // SWI 11/14 only: bounded WRAM mirrors for both operands. The live
        // BIOS pointers stay virtual; the feedback buffer follows physical
        // ownership. Do not admit a window wrap or widen VRAM writers.
        boolean mirroredByteRam=Program.NO_CARTRIDGE&&!halfword&&sourcePhysicalEnd!=0&&destPhysicalEnd!=0;
        int vramEnd=0x06018000;
        // SWI 12/15: only the read span may be a WRAM mirror. A full
        // VRAM store must still fit the canonical output window.
        boolean mirroredVramSource=Program.NO_CARTRIDGE&&halfword&&sourcePhysicalEnd!=0&&
                dst>=0x06000000&&dst<vramEnd;
        boolean mirroredSource=mirroredByteRam||mirroredVramSource;
        int packedEnd=mirroredSource?src+(sourcePhysicalEnd-sourcePhysical):packedWorkRamEnd(src);
        int byteDestEnd=mirroredByteRam?dst+(destPhysicalEnd-destPhysical):packedWorkRamEnd(dst);
        if(Program.NO_CARTRIDGE){
            sourceEnd=mirroredSource?packedEnd:packedBufferEnd(src,true);
            if((src&3)!=0||sourceEnd-src<4)unsupported("cabecera de compresión BIOS fuera de búfer");
        }
        int header=rw(src);
        int size=header>>>8;
        if((header&255)!=(rle?0x30:0x10)||size>0x40000)
            unsupported("cabecera o tamaño de compresión BIOS fuera de rango");
        // SWI 12 with a disjoint, aligned WRAM source writes only
        // complete VRAM pairs. A final unpaired byte consumes input and
        // advances R1, even just beyond the canonical destination window.
        // For SWI 12 neither a physical mirror write nor a mirror entry is allowed.
        int pairedBytes=size&~1;
        boolean pairedRamLz=halfword&&!rle&&size>0&&(src&3)==0&&(dst&1)==0&&
                packedEnd!=0&&packedEnd-src>=4&&
                dst>=0x06000000&&dst<vramEnd&&pairedBytes<=vramEnd-dst;
        if(Program.NO_CARTRIDGE&&size!=0){
            int destEnd=mirroredByteRam?byteDestEnd:packedBufferEnd(dst,false);
            int stored=pairedRamLz?pairedBytes:halfword?(size+1)&~1:size;
            if((halfword&&(dst&1)!=0)||stored>destEnd-dst)
                unsupported("destino de compresión BIOS fuera de búfer");
        }
        boolean byteRam=!halfword&&size>0&&(src&3)==0&&packedEnd!=0&&
                packedEnd-src>=4&&byteDestEnd!=0;
        boolean byteRamLz=byteRam&&!rle&&size<=byteDestEnd-dst;
        // A later input read can see a prior output byte in the same
        // physical RAM bank. Overlay only committed logical output in
        // the scratch buffer; malformed streams never mutate guest RAM.
        // SWI 14 pads to a multiple of four bytes of output, not an
        // absolute aligned address. Padding runs within the validated
        // WRAM window after the last token is consumed.
        boolean paddedRamRle=byteRam&&rle;
        boolean feedback=(byteRamLz||paddedRamRle)&&sourcePhysicalEnd==destPhysicalEnd;
        boolean pairedRamRle=halfword&&rle&&size>0&&(src&3)==0&&packedEnd!=0&&
                packedEnd-src>=4&&(dst&1)==0&&dst>=0x06000000&&dst<vramEnd;
        int paddedBytes=(size+3)&~3;
        if((paddedRamRle&&paddedBytes>byteDestEnd-dst)||
                (pairedRamRle&&paddedBytes>vramEnd-dst))
            unsupported("destino de compresión BIOS fuera de búfer");
        if((pairedRamLz||byteRamLz||paddedRamRle||pairedRamRle)&&sourceEnd==0)sourceEnd=packedEnd;
        byte[] out=new byte[size];
        src+=4;int p=0;
        while(p<size) {
            int flags=packedInputByte(src++,sourceEnd,out,dst,p,feedback);
            if(rle){
                int n=(flags&127)+((flags&128)!=0?3:1);
                if((flags&128)!=0){
                    byte value=(byte)packedInputByte(src++,sourceEnd,out,dst,p,feedback);
                    while(n-->0&&p<size)out[p++]=value;
                }else while(n-->0&&p<size){
                    out[p]=(byte)packedInputByte(src++,sourceEnd,out,dst,p,feedback);p++;
                }
            }else for(int bit=128;bit>0&&p<size;bit>>>=1){
                if((flags&bit)==0){
                    out[p]=(byte)packedInputByte(src++,sourceEnd,out,dst,p,feedback);p++;
                }else{
                    if(sourceEnd!=0&&sourceEnd-src<2)unsupported("flujo de compresión BIOS fuera de búfer");
                    int a=packedInputByte(src++,sourceEnd,out,dst,p,feedback);
                    int b=packedInputByte(src++,sourceEnd,out,dst,p,feedback), n=(a>>>4)+3, dist=((a&15)<<8)+b+1;
                    if(dist>p)unsupported("referencia LZ77 inválida");
                    while(n-->0&&p<size){
                        // SWI 12's paired VRAM view cannot read back the
                        // pending low byte until its halfword is stored.
                        // Read that one lane from existing VRAM; completed
                        // pairs already have their live values in out[].
                        out[p]=pairedRamLz&&dist==1&&(p&1)!=0?
                                (byte)rh(dst+p-1):out[p-dist];
                        p++;
                    }
                }
            }
        }
        // Test the bytes this writer actually stores, including WRAM RLE
        // padding and the halfword fallback's final lane.
        if(Program.NO_CARTRIDGE)
            requireUnlockedBiosOutput(dst,pairedRamLz?pairedBytes:pairedRamRle?paddedBytes:
                    halfword?((size+1)&~1):paddedRamRle?paddedBytes:size);
        if(pairedRamLz||pairedRamRle){
            // Parsing completed before any writes. An unpaired byte never
            // latches. RLE writes its complete padding pairs after that gap.
            for(int j=0;j+1<size;j+=2)wh(dst+j,(out[j]&255)|((out[j+1]&255)<<8));
            if(pairedRamRle)for(int j=(size+1)&~1;j<paddedBytes;j+=2)wh(dst+j,0);
            R[0]=src;R[1]=dst+(pairedRamRle?paddedBytes:size);
        }else if(halfword){
            for(int j=0;j<size;j+=2)wh(dst+j,(out[j]&255)|(j+1<size?(out[j+1]&255)<<8:0));
        }else{
            for(int j=0;j<size;j++)wb(dst+j,out[j]);
            if(paddedRamRle){
                for(int j=size;j<paddedBytes;j++)wb(dst+j,0);
                R[0]=src;R[1]=dst+paddedBytes;
            }else if(byteRamLz){
                R[0]=src;R[1]=dst+size;
            }
        }
    }
    // RAM-generated resources have no compile-time backing. Decode them
    // with the same bounded format used by the static resource contracts.
    // This path never opens an untranslated cartridge range.
    private int biosBufferEnd(int p,boolean read){
        if(p>=0x02000000&&p<0x02040000)return 0x02040000;
        if(p>=0x03000000&&p<0x03007e00)return 0x03007e00;
        if(p>=0x06000000&&p<0x06018000)return 0x06018000;
        if(read&&p>=0x08000000&&p<0x0a000000){
            if(Program.NO_CARTRIDGE){rb(p);return p;}
            if(p-0x08000000<rom.length)return 0x08000000+rom.length;
        }
        unsupported("búfer BIOS fuera de memoria de recursos");return p;
    }

    private void unpackDelta(int service){
        int from=R[0],to=R[1],sourceEnd=mirroredResourceBufferEnd(from,true),
            destEnd=mirroredResourceBufferEnd(to,false);
        boolean word=service==0x18,half=service!=0x16;
        if((from&3)!=0||sourceEnd-from<4||(half&&(to&1)!=0)||
                (service==0x17&&to<0x06000000)||(service==0x16&&to>=0x06000000))
            unsupported("alineación o destino del filtro BIOS");
        int header=rw(from),bytes=header>>>8;
        if((header&255)!=(word?0x82:0x81)||bytes==0||bytes>sourceEnd-from-4||bytes>destEnd-to||
                (half&&(bytes&1)!=0))
            unsupported("cabecera o tamaño de filtro BIOS");
        int start=from+4,end=start+bytes;
        int physicalStart=resourcePhysicalWram(start),physicalTo=resourcePhysicalWram(to);
        // Different bus addresses can refer to the same lanes. Reject
        // physical overlap, not merely overlap of the virtual arguments.
        // The header was latched above; only the still-unread payload conflicts.
        if(physicalStart<physicalTo+bytes&&physicalTo<physicalStart+bytes)
            unsupported("búferes BIOS superpuestos");
        // The mirror window is bounded above. Inspect the original
        // physical ownership bits but keep the live virtual read diagnostic.
        int region=start>>>24;
        if(region==2||region==3){
            int index=region==2?0x8000+(physicalStart&0x3ffff):physicalStart&0x7fff;
            requireReadableBiosLanes(start,index,bytes,region==3);
        }
        requireUnlockedBiosOutput(to,bytes);
        int sum=0;
        if(word){
            for(int n=0;n<bytes;n+=2){sum=(sum+rh(start+n))&65535;wh(to+n,sum);}
        }else if(half){
            for(int n=0;n<bytes;n+=2){
                int lo=(sum+rb(start+n))&255;
                sum=(lo+rb(start+n+1))&255;wh(to+n,lo|(sum<<8));
            }
        }else{
            for(int n=0;n<bytes;n++){sum=(sum+rb(start+n))&255;wb(to+n,sum);}
        }
        R[0]=end;R[1]=to+bytes;
    }

    private void unpackBits(){
        int from=R[0],to=R[1],info=R[2],sourceEnd=mirroredResourceBufferEnd(from,true),
            destEnd=mirroredResourceBufferEnd(to,false);
        if(((to|info)&3)!=0||mirroredResourceBufferEnd(info,true)-info<8)
            unsupported("alineación o cabecera BitUnPack BIOS");
        int count=rh(info),srcWidth=rb(info+2),dstWidth=rb(info+3),encodedBias=rw(info+4);
        if(srcWidth<1||srcWidth>8||(srcWidth&(srcWidth-1))!=0||dstWidth<srcWidth||dstWidth>32||
                (dstWidth&(dstWidth-1))!=0)
            unsupported("ancho BitUnPack BIOS fuera de rango");
        int expandedBytes=count*dstWidth/srcWidth,bytes=expandedBytes&~3;
        int physicalFrom=resourcePhysicalWram(from),physicalTo=resourcePhysicalWram(to),
            physicalInfo=resourcePhysicalWram(info),ramEnd=packedWorkRamEnd(physicalFrom);
        // Mirrors of the same checked WRAM window expose earlier complete
        // output words, never the uncommitted tail or writes on other buses.
        boolean feedback=ramEnd!=0&&ramEnd==packedWorkRamEnd(physicalTo);
        if(count==0||count>sourceEnd-from||expandedBytes>0x40000||bytes>destEnd-to||
                (!feedback&&bytes!=expandedBytes&&bytes!=0&&
                 ((physicalFrom<physicalTo+bytes&&physicalTo<physicalFrom+count)||
                  (physicalInfo<physicalTo+bytes&&physicalTo<physicalInfo+8))))
            unsupported("tamaño BitUnPack BIOS fuera de rango");
        // The BIOS consumes the source byte count but only stores complete
        // 32-bit words. Keep the partial tail away from the destination.
        int[] decoded=new int[bytes/4];
        int at=0,bit=0,mask=(1<<srcWidth)-1,word=0;
        long bias=encodedBias&0x7fffffffL,limit=1L<<dstWidth;
        for(int i=0;i<count;i++){
            int offset=physicalFrom+i-physicalTo;
            // Read once per source byte, not once per field. The current
            // partial word is not yet visible, and the descriptor is latched
            // before the first source byte. Commit only after validation.
            int v=feedback&&offset>=0&&(offset>>>2)<at?
                    decoded[offset>>>2]>>>((offset&3)*8)&255:rb(from+i);
            for(int k=0;k<8;k+=srcWidth){
                int index=(v>>>k)&mask;
                long value=index+((index!=0||encodedBias<0)?bias:0);
                if(value>=limit)unsupported("valor BitUnPack BIOS fuera de ancho");
                word|=(int)value<<bit;
                if((bit+=dstWidth)==32){decoded[at++]=word;bit=0;word=0;}
            }
        }
        requireUnlockedBiosOutput(to,bytes);
        for(int i=0;i<decoded.length;i++)ww(to+4*i,decoded[i]);
        R[0]=from+count;R[1]=to+bytes;
    }

    private static int resourcePhysicalWram(int a){
        if(a>>>24==2)return 0x02000000|(a&0x3ffff);
        if(a>>>24==3)return 0x03000000|(a&0x7fff);
        return a;
    }
    private int mirroredResourceBufferEnd(int a,boolean read){
        int physical=resourcePhysicalWram(a);
        // Limit each span to one mirrored window; do not admit wraps or
        // the BIOS-reserved top of IWRAM via a different virtual address.
        return a+(biosBufferEnd(physical,read)-physical);
    }
    private void unpackHuffman(){
        int from=R[0],to=R[1],sourceEnd=mirroredResourceBufferEnd(from,true),destEnd=mirroredResourceBufferEnd(to,false);
        if(((from|to)&3)!=0||sourceEnd-from<8)
            unsupported("alineación o cabecera Huffman BIOS");
        int header=rw(from),bits=header&15,bytes=header>>>8;
        if((header&240)!=0x20||(bits!=4&&bits!=8)||bytes==0||(bytes&3)!=0||
                bytes>0x40000||bytes>destEnd-to)
            unsupported("cabecera o tamaño Huffman BIOS");
        int root=from+5,stream=root+2*rb(from+4)+1;
        if(stream<=root+2||(stream&3)!=0||stream>sourceEnd-4)
            unsupported("árbol Huffman BIOS fuera de búfer");
        // Only the same physical WRAM bank has proven read-after-write
        // feedback for this decoder. Keep the tree immutable: native Huffman
        // can latch a node across a write, which is a separate contract.
        int bank=from>>>24;
        boolean feedback=(bank==2||bank==3)&&to>>>24==bank;
        int physicalTo=resourcePhysicalWram(to),
            physicalRoot=resourcePhysicalWram(root),physicalStream=resourcePhysicalWram(stream);
        if(feedback&&physicalTo<physicalStream&&physicalTo+bytes>physicalRoot)
            unsupported("árbol Huffman solapado con destino");
        // Stage the output so malformed input still leaves memory/regs
        // untouched. Fully completed words shadow subsequent stream reads
        // in guest order; a bit word already latched never changes.
        byte[] data=new byte[bytes];
        int treeEnd=stream,current=root,remain=0,bitword=0,dst=0,low=0;
        boolean odd=false;
        while(dst<bytes){
            if(remain==0){
                if(stream>sourceEnd-4)unsupported("flujo Huffman BIOS incompleto");
                int prior=resourcePhysicalWram(stream)-physicalTo;
                if(feedback&&prior>=0&&prior<=dst-4)
                    bitword=(data[prior]&255)|((data[prior+1]&255)<<8)|
                            ((data[prior+2]&255)<<16)|(data[prior+3]<<24);
                else bitword=rw(stream);
                stream+=4;remain=32;
            }
            int branch=bitword>>>31,controls=rb(current);
            int next=(current&~1)+2+2*(controls&63)+branch;
            if(next<=current||next>=treeEnd)
                unsupported("nodo Huffman BIOS fuera de árbol");
            bitword<<=1;remain--;
            if((controls&(128>>>branch))==0){current=next;continue;}
            int symbol=rb(next);
            if(symbol>=(1<<bits))unsupported("símbolo Huffman BIOS fuera de rango");
            if(bits==8)data[dst++]=(byte)symbol;
            else{
                if(odd)data[dst++]=(byte)(low|(symbol<<4));
                else low=symbol;
                odd=!odd;
            }
            current=root;
        }
        requireUnlockedBiosOutput(to,bytes);
        for(int i=0;i<bytes;i+=4)ww(to+i,(data[i]&255)|((data[i+1]&255)<<8)|((data[i+2]&255)<<16)|(data[i+3]<<24));
        R[0]=stream;R[1]=to+bytes;
    }
    private void requireReadableDisjointBiosSource(int source,int sourceBytes,int dest,int destBytes){
        if(missingIwram==null&&virtualCrtCode==null)return;
        int sr=(source>>>24)&15,dr=(dest>>>24)&15;
        if(sr!=2&&sr!=3)return;
        int sm=sr==2?0x3ffff:0x7fff,s=source&sm;
        if(sourceBytes>sm+1-s)return;
        if(dr==2||dr==3){
            int dm=dr==2?0x3ffff:0x7fff,d=dest&dm;
            if(destBytes>dm+1-d||(sr==dr&&s<d+destBytes&&d<s+sourceBytes))return;
        }else{
            // Palette, VRAM and OAM do not materialize missing WRAM,
            // even through their mirrors. Avoid crossing into another bus.
            if(dr<5||dr>7||destBytes>0x01000000-(dest&0xffffff))return;
        }
        // Preflight only proven physically disjoint destinations. With
        // WRAM overlap, preserve the bus order and the ordinary read guard.
        requireReadableBiosLanes(source,s+(sr==2?0x8000:0),sourceBytes,sr==3);
    }
    private void requireReadableBiosLanes(int address,int index,int bytes,boolean internal){
        int first=missingIwram==null?-1:missingIwram.nextSetBit(index);
        if(internal&&virtualCrtCode!=null){
            int op=virtualCrtCode.nextSetBit(index);
            if(op>=0&&(first<0||op<first))first=op;
        }
        if(first>=index&&first-index<bytes)rb(address+first-index);
    }
    // Inspect the physical lanes that store() would reach, without ever
    // staging the data or changing the read/write ordering of a legal copy.
    // CPUSet can cross region and 32 KiB IWRAM mirror boundaries; resource
    // writers already constrain their spans to a single canonical window.
    void requireUnlockedBiosOutput(int to,int bytes){
        if(lockedCrtBank==null)return;
        while(bytes>0){
            int chunk=Math.min(bytes,0x01000000-(to&0xffffff));
            if(((to>>>24)&15)==3){
                int pos=to&0x7fff,first=Math.min(chunk,0x8000-pos);
                int locked=lockedCrtBank.nextSetBit(pos);
                if(locked>=0&&locked-pos<first)unsupported("reescritura de puente CRT traducido");
                if(chunk>first){
                    locked=lockedCrtBank.nextSetBit(0);
                    if(locked>=0&&locked<chunk-first)unsupported("reescritura de puente CRT traducido");
                }
            }
            to+=chunk;bytes-=chunk;
        }
    }
    private int saveRead(int a){
        if(serialEeprom)return 255;
        int off=a&(sram32?0x7fff:0xffff);
        if(flash&&flashId&&off<2)return off==0 ? 0xc2 : save.length>65536 ? 0x09 : 0x1c;
        return save[flashBank*65536+off]&255;
    }
    private void saveWrite(int a,int val){
        if(serialEeprom)return;
        int x=a&(sram32?0x7fff:0xffff);val&=255;
        if(!flash){save[x]=(byte)val;return;}
        if(flashNext==0xa0){save[flashBank*65536+x]&=(byte)val;flashNext=0;return;}
        if(flashNext==0xb0){
            // The payload is a whole bank number, not an address bit.
            // Even an invalid payload consumes the pending command.
            if(x==0&&save.length>65536&&val<2)flashBank=val;
            flashNext=0;return;
        }
        if(val==0xf0){flashId=false;flashErase=false;flashUnlock=0;return;}
        if(flashUnlock==0){if(x==0x5555&&val==0xaa)flashUnlock=1;return;}
        if(flashUnlock==1){flashUnlock=(x==0x2aaa&&val==0x55)?2:0;return;}
        flashUnlock=0;
        if(flashErase){
            if(val==0x10&&x==0x5555)Arrays.fill(save,(byte)255);
            else if(val==0x30){int start=flashBank*65536+(x&0xf000);Arrays.fill(save,start,start+4096,(byte)255);}
            flashErase=false;return;
        }
        if(x!=0x5555)return;
        switch(val){case 0x90:flashId=true;break;case 0x80:flashErase=true;break;
            case 0xa0:case 0xb0:flashNext=val;break;}
    }

    private static int raw16(byte[] b,int a){return (b[a]&255)|((b[a+1]&255)<<8);}
    private static void put16(byte[] b,int a,int v){b[a]=(byte)v;b[a+1]=(byte)(v>>>8);}
    // In bitmap modes the would-be mirror of BG VRAM is not selected.
    // The upper OBJ mirror and every 128 KiB period remain intact.
    private boolean bitmapVramHole(int a){return (io[0]&7)>=3&&(a&0x1c000)==0x18000;}
    private static int videoAddr(int a){int off=a&0x1ffff;return off>=0x18000?off-0x8000:off;}
    private static final int NO_CART_OVERLAY=Integer.MIN_VALUE;
    private int transientCartByte(int a){
        if(paletteCopy!=null&&(CPSR&31)==paletteCopyMode){
            int p=a-paletteCopyBase;
            if(p>=0&&p<paletteCopy.length*2){
                int color=paletteCopy[p>>>1];
                int packed=((color>>>19)&31)|((color>>>11)&31)<<5|((color>>>3)&31)<<10;
                return (packed>>>((p&1)*8))&255;
            }
        }
        if(tilesCopy!=null&&(CPSR&31)==paletteCopyMode){
            int p=a-paletteCopyBase;
            if(p>=0&&p<tilesCopyCount){
                String tileRows=tilesCopy[p>>>10];
                int n=(p&1023)*2;
                return Character.digit(tileRows.charAt(n),16)|
                    Character.digit(tileRows.charAt(n+1),16)<<4;
            }
        }
        if(printableText!=null&&(CPSR&31)==printableMode){
            int p=a-printableBase,n=printableText.length();
            if(p>=0&&p<(n+4&~3))return p<n?printableText.charAt(p):0;
        }
        return NO_CART_OVERLAY;
    }
    int rb(int a){
        int off;
        switch((a>>>24)&15){
            case 2:
                if(missingIwram!=null&&missingIwram.get(0x8000+(a&0x3ffff)))
                    unsupported("dato EWRAM no convertido: 0x"+Integer.toHexString(a));
                return ewram[a&0x3ffff]&255;
            case 3:
                if(virtualCrtCode!=null&&virtualCrtCode.get(a&0x7fff))
                    unsupported("lectura de opcode CRT traducido");
                if(missingIwram!=null&&missingIwram.get(a&0x7fff))
                    unsupported("dato IWRAM no convertido: 0x"+Integer.toHexString(a));
                if(iwramReadObserver!=null)iwramReadObserver.accept(0x03000000|(a&0x7fff));
                return iwram[a&0x7fff]&255;
            case 4:
                off=a&0xffffff;
                if(off>=EXT_WRAM_CONTROL&&off<=EXT_WRAM_CONTROL+3)
                    return off==EXT_WRAM_CONTROL?0x20:off==EXT_WRAM_CONTROL+3?extWramControlHigh:0;
                if(off==0)return io[0]&0xf7; // The GBA guest cannot set CGB mode.
                if(off==4)return stat()&255;if(off==6)return row();if(off==7)return 0;
                if(off>=0x90&&off<0xa0)return waveByte(off-0x90);
                if(off>=JOY_RECV_LO&&off<=JOY_RECV_HI+1){
                    // Any receive-data lane acknowledges only RX pending.
                    // No peer, serial interrupt or new payload is synthesized.
                    io[JOYSTAT]&=~2;
                    return io[off]&255;
                }
                if(off>=0x100&&off<=0x10d&&(off&2)==0){
                    // Writes change the reload latch, reads see the counter
                    // even after the channel stops.
                    int t=(off-0x100)>>2;return (timers[t]>>>((off&1)*8))&255;
                }
                if(off>=0x102&&off<=0x10f&&(off&2)!=0)
                    return (off&1)==0?io[off]&0xc7:0;
                if(sioMultiplayer!=null&&sioMultiplayer.enabled()&&off>=SIO_DATA0&&off<SIO_SEND+2){
                    int v=readMultiplayerHalf(off&~1);
                    return (v>>>((off&1)*8))&255;
                }
                if(off>=0xb8&&off<=0xdf){
                    int lane=(off-0xb8)%12;
                    // CNT_L is write-only with fixed zero readback. CNT_H
                    // exposes only defined bits; DREQ exists only on DMA3.
                    // Neither read view changes the backing DMA registers.
                    if(lane<2)return 0;
                    if(lane==2)return io[off]&0xe0;
                    if(lane==3)return io[off]&(off==0xdf?0xff:0xf7);
                }
                if(off>=0x66&&off<=0x8b&&unusedPsgHalf(off&~1))return 0;
                if(unusedSerialHalf(off&~1))return 0;
                // Length inputs are write-only. Square duty and the wave
                // volume/noise envelope are readable independently of them.
                if(off==0x62||off==0x68)return io[off]&0xc0;
                if(off==0x72||off==0x78)return 0;
                // Square/wave frequencies and trigger are write-only.
                // The oscillators still consume their unmasked raw latches.
                if(off==0x64||off==0x6c||off==0x74)return 0;
                if(off==0x65||off==0x6d||off==0x75)return io[off]&0x40;
                // Sound mixer reset strobes and reserved bits never read back,
                // even if a checkpoint predates the backing-register mask.
                if(off==0x80||off==0x81)
                    return (io[0x84]&0x80)==0?0:io[off]&(off==0x80?0x77:0xff);
                if(off==0x82)return io[off]&0x0f;
                if(off==0x83)return io[off]&0x77;
                // SOUNDBIAS only exposes bias/resolution bits, including on checkpoint replays.
                if(off==0x88)return io[off]&0xfe;
                if(off==0x89)return io[off]&0xc3;
                // Keep legacy save states from exposing the reserved selector bits.
                if(off==SIO_RCNT+1)return io[off]&(SIO_RCNT_MASK>>>8);
                if(off==0x201||off==0x203)return io[off]&0x3f;
                // The unused half adjacent to WAITCNT does not echo writes.
                // This also hides bytes left by older checkpoints.
                if(off==0x206||off==0x207)return 0;
                if(off==0x208)return io[off]&1;
                if(off>=0x209&&off<=0x20b)return 0; // IME high byte and silent IRQ-library port.
                // This runtime enters the cartridge after skipping BIOS. No
                // translated guest runs as BIOS, so the boot-completed byte
                // stays set; do not expose stale bytes from old checkpoints.
                if(off>=0x300&&off<=0x303)return off==0x300?1:0;
                if(off>=8&&off<=0x53)
                    return io[off]&255&(displayControlMask(off&~1)>>>((off&1)*8));
                return off<io.length ? io[off]&255 : 0;
            case 5:return palette[a&1023]&255;
            case 6:return bitmapVramHole(a)?0:vram[videoAddr(a)]&255;
            case 7:return oam[a&1023]&255;
            case 8:case 9:case 10:case 11:case 12:case 13:
                int overlay=transientCartByte(a);
                if(overlay!=NO_CART_OVERLAY)return overlay;
                off=a&0x1ffffff;
                // A missing ordinary Game Pak halfword exposes the low
                // 16 bits of its word address. Byte lanes compose the wider
                // reads without restoring any ROM bytes. Mapped data still
                // needs its own typed authority; EEPROM halfword reads stay separate.
                if(Program.NO_CARTRIDGE){
                    if(off>=Program.ROM_LENGTH)return (a>>>1>>>((a&1)*8))&255;
                    int textByte=Program.stringResourceByte(0x08000000+off);
                    if(textByte>=0)return textByte;
                    unsupported("lectura de cartucho no traducida: 0x"+Integer.toHexString(a));
                }
                return off<rom.length?rom[off]&255:0;
            case 14:case 15:return saveRead(a);
            default:return 0;
        }
    }
    private static boolean cartSave(int a){return ((a>>>24)&15)>=14;}
    int textSpeedIndex(int address,int base){
        int i=address-base;
        return i==0?8:i==1?4:i==2?1:rb(address);
    }
    int quantizedLuma(int address,int source){
        int i=address-source;
        return i<0||i>=32?rb(address):Math.min(31,(32*(i/5)+3)/6);
    }
    int objPivotByte(int address,int source,int axis){
        int index=address-source;
        if(index<0||index>=24||(index&1)!=axis)return rb(address);
        int shape=index>>>3,size=(index>>>1)&3;
        boolean wide=(shape==1&&axis==0)||(shape==2&&axis==1);
        int half=shape==0?4<<size:wide?8<<(size==0?0:size==3?2:1):4<<Math.max(0,size-1);
        return -half&255;
    }
    int objAllocationBytes(int base,int offset,int expectedBase){
        if(base!=expectedBase||offset<0||offset>=48||(offset&3)!=0)return rw(base+offset);
        int size=(offset>>>2)&3;
        return offset<16?32<<(2*size):64<<(size==3?4:size);
    }
    int objPixelDimension(int address,int table,int lane){
        int delta=address-table-lane*4;
        if((lane&~1)!=0||delta<0||delta>=96||(delta&7)!=0)return rw(address);
        int row=delta>>>3,shape=row>>>2,size=row&3;
        int extent=shape==0?8<<size:
            ((shape==1)==(lane==0))?(size==0?16:size==3?64:32):8<<Math.max(0,size-1);
        return readProvedCartWord(address,extent);
    }
    private static final int[] Q8_SINE_QUARTER = q8SineQuarter();
    private static int[] q8SineQuarter(){
        int[] out=new int[65];
        for(int i=1;i<64;i++)out[i]=(int)(256*StrictMath.sin(i*StrictMath.PI/128));
        out[64]=256;
        return out;
    }
    int q8SineHalf(int address,int source,boolean signed){
        int n=address-source;
        if(n<0||n>=640||(n&1)!=0)return signed?ldrsh(address):ldrh(address);
        int i=n>>>1,phase=i&127,quarter=phase<=64?phase:128-phase;
        int v=Q8_SINE_QUARTER[quarter];
        if((i&128)!=0)v=-v;
        return signed?v:v&65535;
    }
    // Integer truncation of 4096*sin(i*pi/256) on the first quadrant.
    // Lowering validates every entry of the ROM table before referencing it.
    private static final short[] Q12_SINE_QUARTER={
        0,50,100,150,200,251,301,351,401,451,501,551,601,650,700,749,
        799,848,897,946,995,1043,1092,1140,1189,1237,1284,1332,1379,1427,1474,1520,
        1567,1613,1659,1705,1751,1796,1841,1886,1930,1975,2018,2062,2105,2148,2191,2233,
        2275,2317,2358,2399,2439,2480,2519,2559,2598,2637,2675,2713,2750,2787,2824,2860,
        2896,2931,2966,3000,3034,3068,3101,3134,3166,3197,3229,3259,3289,3319,3348,3377,
        3405,3433,3460,3487,3513,3538,3563,3588,3612,3635,3658,3680,3702,3723,3744,3764,
        3784,3803,3821,3839,3856,3873,3889,3904,3919,3933,3947,3960,3973,3985,3996,4007,
        4017,4026,4035,4043,4051,4058,4065,4071,4076,4080,4084,4088,4091,4093,4094,4095,
        4096,
    };
    int q12SineHalf(int base,int offset,int expected){
        if(base!=expected||offset<0||offset>=1024||(offset&1)!=0)return ldrsh(base+offset);
        int i=offset>>>1, phase=i&255;
        int value=Q12_SINE_QUARTER[phase<=128?phase:256-phase];
        return i<256?value:-value;
    }
    // Used only by the opt-in audited Java CPU-read lowering. Do not
    // reinterpret an unproved high read as RAM, zero, or a DMA bus word.
    private void requireMappedCpuRead(int key,int address,int width){
        if((address>>>28)!=0)
            throw new IllegalStateException("lectura CPU alta sin procedencia de bus comprobada: "+
                ((key&1)!=0?"Thumb":"ARM")+" PC=0x"+Integer.toHexString(key&~1)+
                " dirección=0x"+Integer.toHexString(address)+" ancho="+width);
    }
    int strictCpuRead(int kind,int key,int address){
        requireMappedCpuRead(key,address,kind==0?1:kind==2?4:2);
        switch(kind){
            case 0:return rb(address);
            case 1:return rh(address);
            case 2:return rw(address);
            case 3:return ldrh(address);
            case 4:return ldrsh(address);
            default:throw new AssertionError("strict CPU read kind");
        }
    }
    int rh(int a){if(eepromPort(a))return eepromBusyCycles==0?1:0;if(cartSave(a))return saveRead(a)*0x101;a&=~1;return rb(a)|(rb(a+1)<<8);}
    int ldrh(int a){int v=rh(a);return (a&1)==0 ? v : Integer.rotateRight(v,8);}
    int ldrsh(int a){return (a&1)==0 ? (short)rh(a) : (byte)rb(a);}
    // A real guest word can be all ones; availability is independent
    // of copyStackWord's legacy sentinel.
    boolean copyStackWordAvailable(int offset){
        int p=R[13]+offset;
        return (p&3)==0&&((p>=0x02000000&&p<=0x0203fffc)||(p>=0x03000000&&p<=0x03007ffc))&&
            residentRamDmaRange(p,0,4,1)&&workRamSourceIsMaterialized(p,0,4,1);
    }
    int copyStackWord(int offset){
        int sp=R[13]+offset;
        if((sp&3)!=0||!residentRamDmaRange(sp,0,4,1)||!workRamSourceIsMaterialized(sp,0,4,1))return -1;
        byte[] ram;
        if(sp>=0x02000000&&sp<=0x0203fffc){ram=ewram;sp-=0x02000000;}
        else if(sp>=0x03000000&&sp<=0x03007ffc){ram=iwram;sp-=0x03000000;}
        else return -1;
        return (ram[sp]&255)|(ram[sp+1]&255)<<8|(ram[sp+2]&255)<<16|ram[sp+3]<<24;
    }
    int rw(int a){
        if(cartSave(a))return saveRead(a)*0x01010101;
        int v=Program.NO_CARTRIDGE&&(a>>>24==8||a>>>24==9)?Program.scopedStringWord(this,a):-1;
        int base=a&~3;
        if(v<0)v=Integer.rotateRight(rh(base)|(rh(base+2)<<16),(a&3)*8);
        return observedReadWord(a,v);
    }
    private int observedReadWord(int address,int value){
        if(wordObserver!=null)wordObserver.access(true,address,value);
        return value;
    }
    // The detached compiler has proved every lane at this exact, aligned
    // cartridge address. Only the unavailable backing bytes are replaced:
    // preserve the precedence and order of the ordinary word/byte overlays.
    private static boolean provedCartRange(int address,int width){
        return Program.NO_CARTRIDGE&&(address&(width-1))==0&&address>=0x08000000&&
            address<=0x0a000000-width&&address-0x08000000<=Program.ROM_LENGTH-width;
    }
    private int provedCartLane(int address,int backing){
        int lane=transientCartByte(address);
        if(lane!=NO_CART_OVERLAY)return lane;
        int resource=Program.stringResourceByte(address);
        return resource>=0?resource:backing;
    }
    int readProvedCartByte(int address,int backing){
        return provedCartRange(address,1)?provedCartLane(address,backing&255):rb(address);
    }
    int readProvedCartHalf(int address,int backing){
        if(!provedCartRange(address,2))return ldrh(address);
        return provedCartLane(address,backing&255)|(provedCartLane(address+1,backing>>>8&255)<<8);
    }
    int readProvedCartWord(int address,int backing){
        if(!provedCartRange(address,4))return rw(address);
        int scoped=Program.scopedStringWord(this,address);
        if(scoped>=0)return observedReadWord(address,scoped);
        int value=0;
        for(int i=0;i<4;i++){
            int shift=8*i;
            value|=provedCartLane(address+i,backing>>>shift&255)<<shift;
        }
        return observedReadWord(address,value);
    }
    // Explicit static alias lane claim, not a generic cartridge reader.
    // Keep region 0x0d out of this proof (save-chip/EEPROM selection).
    int readProvedCartMirror(int raw,int canonical,int width,int backing){
        if(width!=1&&width!=2&&width!=4)throw new IllegalArgumentException("invalid proved mirror width");
        if(!provedCartRange(canonical,width)||(raw&(width-1))!=0||
                raw<0x0a000000||raw>0x0d000000-width||
                canonical!=0x08000000+(raw&0x1ffffff))
            return width==1?rb(raw):width==2?ldrh(raw):rw(raw);
        int value=0;
        // Original mirrored loads see raw transient overlays first, then
        // canonical string-resource bytes. Only ordinary 8/9 words may
        // use scopedStringWord; retain the observed raw address here.
        for(int i=0;i<width;i++){
            int lane=transientCartByte(raw+i);
            if(lane==NO_CART_OVERLAY)lane=Program.stringResourceByte(canonical+i);
            value|=(lane<0?((backing>>>(8*i))&255):lane)<<(8*i);
        }
        return width==4?observedReadWord(raw,value):value;
    }

    // Never decode an address above the GBA bus window as a low-region
    // write. Open-bus reads and per-access timing are separate contracts.
    void wb(int a,int v) {
        if((a>>>28)!=0)return;
        int region=(a>>>24)&15;
        if(region==5){writePaletteHalf(a&1022,(v&255)*257);return;}
        if(region==6){
            int p=a&0x1fffe,value=(v&255)*257;
            if(p<((io[0]&7)>=3?0x14000:0x10000)){
                if(raw16(vram,p)!=value)preserveVideoPage(p);
                put16(vram,p,value);
            }
            return;
        }
        if(region==7)return;
        if(region==4) {
            int off=a&0xffffff;
            if(off<io.length){
                if(off==0x202||off==0x203){io[off]&=~v;return;}
                if(off==0x130||off==0x131||off==6||off==7)return;
                if(off>=0x90&&off<0xa0){putWaveByte(off-0x90,v);return;}
                int half=off&~1;
                // Never merge the BUSY/READY status bits into an unrelated guest write.
                int old=sioMultiplayer!=null&&sioMultiplayer.enabled()&&half>=SIO_DATA0&&half<SIO_CONTROL?
                    readMultiplayerHalf(half):raw16(io,half);
                setIo(half,(off&1)==0?(old&0xff00)|(v&255):(old&255)|((v&255)<<8),(off&1)==0);
            }
            return;
        }
        store(a,v);
    }
    private void store(int a,int v){store(a,v,null);}
    private void store(int a,int v,FragmentedThumbCode.Ticket receipt){
        if(fragmentedThumbCode!=null&&((a>>>24)&15)>=2&&((a>>>24)&15)<=3)
            fragmentedThumbCode.invalidate(a,1,receipt);
        switch((a>>>24)&15) {
            case 2:{
                int at=a&0x3ffff,key=0x8000+at;
                if(queuedTileQueue!=null)invalidateQueuedTileByte(0x02000000|at);
                ewram[at]=(byte)v;
                if(preparedIwram!=null)preparedIwram.clear(key);
                if(missingIwram!=null)missingIwram.clear(key);
                break;
            }
            case 3:
                if(lockedCrtBank!=null&&lockedCrtBank.get(a&0x7fff))
                    unsupported("reescritura de puente CRT traducido");
                clearStackFlashLoopAt((a&0x7fff)>>>1);
                detachedFlashReaders[(a&0x7fff)>>>2]=false;
                if(queuedTileQueue!=null)invalidateQueuedTileByte(0x03000000|(a&0x7fff));
                iwram[a&0x7fff]=(byte)v;
                if(missingIwram!=null)missingIwram.clear(a&0x7fff);
                if(preparedIwram!=null)preparedIwram.clear(a&0x7fff);
                break;
            case 5:{
                int offset=a&1023;
                if(offset>=2&&palette[offset]!=(byte)v)preserveLayerPalette();
                palette[offset]=(byte)v;break;
            }
            case 6:{
                if(!bitmapVramHole(a)){
                    int offset=videoAddr(a);
                    if(vram[offset]!=(byte)v)preserveVideoPage(offset);
                    vram[offset]=(byte)v;
                }
                break;
            }
            case 7:{
                int offset=a&1023;
                if(oam[offset]!=(byte)v)preserveOam();
                oam[offset]=(byte)v;break;
            }
            case 14:case 15:saveWrite(a,v);break;
        }
    }
    void wh(int a,int v){
        if((a>>>28)!=0)return;
        if(cartSave(a)){saveWrite(a,v>>>((a&1)*8));return;}
        a&=~1;
        if((a>>>24&15)==4){
            int off=a&0xffffff;
            // Stock mGBA exposes this halfword outside the ordinary MMIO
            // window. Byte stores above that window are ignored; word stores
            // already split here. This latch does not model EWRAM timing.
            if(off==EXT_WRAM_CONTROL+2)extWramControlHigh=(v>>>8)&255;
            else if(off<io.length)setIo(off,v);
            return;
        }
        store(a,v);store(a+1,v>>>8);
    }
    void ww(int a,int v){
        if((a>>>28)!=0)return;
        if(cartSave(a)){saveWrite(a,v>>>((a&3)*8));return;}
        a&=~3;
        int off=a&0xffffff;
        if((a>>>24&15)==4&&(off==0xa0||off==0xa4))fifoWord((off-0xa0)>>2,v);
        else if((a>>>24&15)==4&&off>=0xb4&&off<=0xcc&&(off-0xb4)%12==0)
            writeDmaInternalDest((off-0xb4)/12,v); // STR updates both lanes atomically.
        else {
            // Check the paired control half before the count half can change.
            // CNT_L has no callbacks or timing effects between these writes.
            if(timedRamDma!=null&&(a>>>24&15)==4&&dmaControlOffset(off+2))
                checkTimedDmaControlEdit(off+2,v>>>16,raw16(io,off+2));
            wh(a,v);wh(a+2,v>>>16);
        }
        if(wordObserver!=null)wordObserver.access(false,a,v);
    }
    void pendingStartupWord(int dest,boolean known){
        pendingIwram=(dest&~3)|1|(known?2:0);
    }
    void beginPaletteCopy(int source,int link,int[] colors){
        checkResourceCopy(source,link);
        paletteCopy=colors;paletteCopyBase=source;paletteCopyReturn=link;paletteCopyMode=CPSR&31;
    }
    private void checkResourceCopy(int source,int link){
        if(paletteCopy!=null||tilesCopy!=null)unsupported("copia de recurso anidada");
        paletteCopyBase=source;paletteCopyReturn=link;paletteCopyMode=CPSR&31;
    }
    void beginIndexedTileCopy(int source,int link,int count,String[] indices){
        checkResourceCopy(source,link);
        tilesCopyCount=count;tilesCopy=indices;
    }
    void beginPrint(int address,int link,String text){
        if(printableText!=null&&address==printableBase&&text.equals(printableText))return;
        if(printableText!=null)unsupported("impresión de recurso anidada");
        printableText=text;printableBase=address;printableReturn=link;printableMode=CPSR&31;
    }
    void writeStartupWord(int dest,int value){
        int slot=dest&~3, p=slot&0x7fff;
        if((pendingIwram&~3)!=slot){ww(dest,value);return;}
        if(preparedIwram==null)preparedIwram=new java.util.BitSet(0x8000);
        preparedIwram.set(p,p+4);
        if((pendingIwram&2)!=0)ww(dest,value);
        else{
            if(missingIwram==null)missingIwram=new java.util.BitSet(0x8000);
            missingIwram.set(p,p+4);
        }
        pendingIwram=-1;
    }
    boolean crtCopyQuiescent(){return (CPSR&0x80)!=0||(io[0x208]&1)==0;}
    void writeProvenRamCodeWord(int dest){
        // Remove previous writes/marks through the normal RAM path. The
        // replacement has a translated instruction but no readable opcode.
        for(int i=0;i<4;i++)store(dest+i,0);
        int p=(dest>>>24)==2?0x8000+(dest&0x3ffff):dest&0x7fff;
        if(preparedIwram==null)preparedIwram=new java.util.BitSet(0x8000);
        if(missingIwram==null)missingIwram=new java.util.BitSet(0x8000);
        preparedIwram.set(p,p+4);missingIwram.set(p,p+4);
    }
    void requireStartupCode(int addr,int bytes){
        boolean ext=(addr>>>24)==2;
        int p=ext?0x8000+(addr&0x3ffff):addr&0x7fff;
        if(preparedIwram==null||preparedIwram.nextClearBit(p)<p+bytes)
            unsupported((ext?"rutina EWRAM":"rutina IWRAM")+" todavía no preparada");
    }
    void armIrqCodeCopy(int src,int dst,int bytes,int codeBytes,int[] offsets,int[] values){
        if(!Program.NO_CARTRIDGE||bytes<4||bytes>0x2000||(bytes&3)!=0||
            dst<0x03000000||dst>0x03007ffc-bytes||(dst&3)!=0||
            codeBytes<4||codeBytes>bytes||(codeBytes&3)!=0||offsets.length!=values.length)
            unsupported("instalación IWRAM inválida");
        for(int off:offsets)if(off<codeBytes||off>bytes-4||(off&3)!=0)
            unsupported("literal de IRQ fuera de la instalación");
        bootIrqSrc=src;bootIrqDst=dst;
        // Keep the checkpoint field layout. A previously armed copy has no
        // proven bound in the high half, and is refused before materialization.
        bootIrqBytes=(codeBytes<<16)|bytes;
        bootIrqOffsets=offsets;bootIrqValues=values;
    }
    private void checkTypedCrtCopy(int source,int dest,int control,int bytes){
        long end=(long)dest+bytes;
        if(!Program.NO_CARTRIDGE||R[0]!=source||R[1]!=dest||R[2]!=control||(dest&3)!=0||
            (control&0x1fffff)*4!=bytes||bytes<0||
            !(dest>=0x02000000&&end<=0x02040000||dest>=0x03000000&&end<=0x03007ffc||
              dest>=0x06000000&&end<=0x06018000))
            unsupported("transferencia CRT fuera del recurso traducido");
    }
    void beginTypedCrtCopy(int source,int dest,int control,int bytes){
        checkTypedCrtCopy(source,dest,control,bytes);
        // Literal chunks follow this zero pass in the same native row.
        // Check the whole row before either phase writes any bytes.
        requireUnlockedBiosOutput(dest,bytes);
        for(int i=0;i<bytes;i+=4)ww(dest+i,0);
    }
    void beginPartialTypedCrtCopy(int source,int dest,int control,int bytes){
        checkTypedCrtCopy(source,dest,control,bytes);
        int region=dest>>>24;
        if((control&0xffe00000)!=0x84000000||(region!=2&&region!=3)||bytes<=0)
            unsupported("control CRT no corresponde a datos parciales");
        int p=region==2?0x8000+(dest&0x3ffff):dest&0x7fff;
        if(region==3)clearTypedCrtCode(p,p+bytes);
        else if(preparedIwram!=null)preparedIwram.clear(p,p+bytes);
        if(missingIwram==null)missingIwram=new java.util.BitSet(0x8000);
        missingIwram.set(p,p+bytes);
    }
    void fillTypedCrtWords(int source,int dest,int control,int bytes,int value){
        checkTypedCrtCopy(source,dest,control,bytes);
        if((control&0xffe00000)!=0x85000000)unsupported("control CRT no corresponde a un relleno");
        requireUnlockedBiosOutput(dest,bytes);
        for(int i=0;i<bytes;i+=4)ww(dest+i,value);
    }
    void installTypedCrtBank(int source,int dest,int control,int bytes,int[] code,int[] offsets,int[] values){
        checkTypedCrtCopy(source,dest,control,bytes);
        if((control&0xffe00000)!=0x84000000)unsupported("control CRT no corresponde a una copia de código");
        installTypedRamBank(dest,bytes,code,offsets,values);
    }
    boolean canInstallCpuSetHalfwords(){
        // The BIOS SWI saves a frame on both the system and supervisor
        // stacks. Reject relocated stacks rather than guessing their ranges.
        return (CPSR&0x1f)==0x1f&&R[13]==0x03007f00&&sp[0x13]==0x03007fe0;
    }
    void installCpuSetBank(int source,int dest,int control,int bytes,int[] code,int[] offsets,int[] values){
        int width=(control&0x04000000)!=0?4:2;
        if(!Program.NO_CARTRIDGE||R[0]!=source||R[1]!=dest||R[2]!=control||
                (source&3)!=0||source<0x080000c0||(control&0xfbf00000)!=0||
                (control&0xfffff)*width!=bytes||bytes<=0||bytes>0x2000||
                (width==2&&(!canInstallCpuSetHalfwords()||
                    (dest>=0x03000000&&(long)dest+bytes>0x03007e00))))
            unsupported("control CpuSet incompatible");
        installTypedRamBank(dest,bytes,code,offsets,values);
        // Stock mGBA's BIOS halfword copy uses private cursors, restores
        // the source/destination registers, and leaves this SWI result in R3.
        if(width==2)R[3]=0x170;
    }
    void installTypedIwramBank(int dest,int bytes,int[] code,int[] offsets,int[] values){
        if(dest<0x03000000||dest>=0x03007ffc)unsupported("banco trasladado IWRAM inválido");
        installTypedRamBank(dest,bytes,code,offsets,values);
    }
    void installTypedRamBank(int dest,int bytes,int[] code,int[] offsets,int[] values){
        final boolean ext=dest>=0x02000000&&dest<0x02040000;
        if(!Program.NO_CARTRIDGE||(!ext&&dest<0x03000000)||
                dest>(ext?0x02040000:0x03007ffc)-bytes||(dest&3)!=0||
                bytes<=0||bytes>0x8000||code.length==0||(code.length&1)!=0||offsets.length!=values.length)
            unsupported("banco trasladado RAM inválido");
        int end=0;
        for(int i=0;i<code.length;i+=2){
            if(code[i]<end||code[i+1]<=code[i]||code[i+1]>bytes)
                unsupported("tramos de código IWRAM inválidos");
            end=code[i+1];
        }
        for(int off:offsets){
            if(off<0||off>bytes-4||(off&3)!=0)unsupported("literal IWRAM inválido");
            for(int i=0;i<code.length;i+=2)
                if(off<code[i+1]&&off+4>code[i])unsupported("literal IWRAM solapado con código");
        }
        // An installation replaces ownership for the full bank, not
        // just the physical words used for literals. Reject before
        // changing provenance or writing any literal into a CRT veneer.
        requireUnlockedBiosOutput(dest,bytes);
        // A new bank replaces ownership even if it has no literal stores.
        if(fragmentedThumbCode!=null)fragmentedThumbCode.invalidate(dest,bytes);
        // The existing validity maps use separate cells for EWRAM and
        // IWRAM, preserving the JVM checkpoint schema for old runs.
        int p=ext?0x8000+(dest&0x3ffff):dest&0x7fff;
        if(preparedIwram==null)preparedIwram=new java.util.BitSet(0x8000);
        if(missingIwram==null)missingIwram=new java.util.BitSet(0x8000);
        if(!ext){
            Arrays.fill(detachedFlashReaders,p>>>2,(p+bytes+3)>>>2,false);
            for(int k=p>>>1;k<(p+bytes+1)>>>1;k++)clearStackFlashLoopAt(k);
        }
        preparedIwram.clear(p,p+bytes);missingIwram.set(p,p+bytes);
        for(int i=0;i<offsets.length;i++)ww(dest+offsets[i],values[i]);
        for(int i=0;i<code.length;i+=2)preparedIwram.set(p+code[i],p+code[i+1]);
    }
    private void clearStackFlashLoopAt(int half){
        int mark=flashLoopMarks[half]&255;
        if(mark==0)return;
        int begin=half-(mark&31),end=begin+((mark>>>5)==1?17:23);
        Arrays.fill(flashLoopMarks,begin,end,(byte)0);
    }
    boolean installStackFlashLoop(int dest,int kind){
        final int size=kind==1?36:kind==2?48:0;
        if(!Program.NO_CARTRIDGE||size==0||(dest&3)!=0||dest!=R[13]||
                dest<0x03000000||dest>0x03007ffc-size)return false;
        final int[] code=kind==1?FLASH_COPY_CODE:FLASH_VERIFY_CODE;
        installTypedIwramBank(dest,size,code,NO_BANK_FIELDS,NO_BANK_FIELDS);
        int half=(dest&0x7fff)>>>1;
        for(int i=0;i<code[1]/2;i++)flashLoopMarks[half+i]=(byte)(kind*32+i);
        return true;
    }
    int stackFlashMark(int key){
        final int addr=key&~1;
        if(!Program.NO_CARTRIDGE||(key&1)==0||addr<0x03000000||addr>=0x03007ffc)return 0;
        final int mark=flashLoopMarks[(addr&0x7fff)>>>1]&255;
        if(mark!=0)requireStartupCode(addr,2);
        return mark;
    }
    boolean installStackFlashReader(int dest,int descriptor){
        final int sp=R[13];
        if(!Program.NO_CARTRIDGE||dest<0x03000004||dest>0x03007ff8||(dest&3)!=0||
            sp<0x03000000||dest-sp<4||dest-sp>512||rw(descriptor)!=dest+1)return false;
        installTypedIwramBank(dest,4,FLASH_READER_CODE,NO_BANK_FIELDS,NO_BANK_FIELDS);
        detachedFlashReaders[(dest&0x7fff)>>>2]=true;
        return true;
    }
    private static final int QUEUED_TILE_ROWS=20,QUEUED_TILE_STRIDE=12;
    private static boolean queuedTileLength(int bytes){return bytes==1536||bytes==128||bytes==576;}
    private static int queuedTileControl(int bytes){return 0x80000000|(bytes>>>1);}
    private static final class QueuedTileReceipt {
        final int source,dest,bytes;
        QueuedTileReceipt(int source,int dest,int bytes){this.source=source;this.dest=dest;this.bytes=bytes;}
    }
    private static final class QueuedTileQueue {
        final int countAddress,base;
        final QueuedTileReceipt[] receipts=new QueuedTileReceipt[QUEUED_TILE_ROWS];
        QueuedTileQueue(int countAddress,int base){this.countAddress=countAddress;this.base=base;}
    }
    // Host-owned evidence, never part of a save state. Only emitted exact
    // producer/consumer sites may call the two scoped operations below.
    private transient QueuedTileQueue queuedTileQueue;
    private transient boolean queuedTileAppending;
    private transient QueuedTileReceipt queuedTileActive;
    private transient String queuedTilePixels;
    void revokeQueuedTileReceipts(){queuedTileQueue=null;}
    private void invalidateQueuedTileByte(int physical){
        QueuedTileQueue q=queuedTileQueue;
        if(physical==q.countAddress){
            if(!queuedTileAppending)revokeQueuedTileReceipts();
        }else{
            int delta=physical-q.base;
            if(delta>=0&&delta<QUEUED_TILE_ROWS*QUEUED_TILE_STRIDE)
                q.receipts[delta/QUEUED_TILE_STRIDE]=null;
        }
    }
    private boolean queuedTileContext(){
        return Program.NO_CARTRIDGE&&(CPSR&CPSR_T)!=0&&(CPSR&31)==0x1f&&
            timedRamDma==null&&checkpointProgram==null&&sioMultiplayer==null&&sioSession==null;
    }
    private static boolean queuedTileGeometry(int countAddr,int base){
        return (base&3)==0&&residentRamDmaRange(base,0,4,1)&&
            residentRamDmaRange(base+QUEUED_TILE_ROWS*QUEUED_TILE_STRIDE-4,0,4,1)&&
            residentRamDmaRange(countAddr,0,1,1)&&
            (countAddr<base||countAddr>=base+QUEUED_TILE_ROWS*QUEUED_TILE_STRIDE);
    }
    // These are verifier peeks into already validated canonical, materialized
    // RAM/MMIO lanes, not extra guest reads exposed to a bus observer.
    private int queuedTileRamByte(int a){
        return (a>>>24)==2?ewram[a-0x02000000]&255:iwram[a-0x03000000]&255;
    }
    private int queuedTileRamWord(int a){
        return queuedTileRamByte(a)|queuedTileRamByte(a+1)<<8|
            queuedTileRamByte(a+2)<<16|queuedTileRamByte(a+3)<<24;
    }
    private boolean queuedTileTuple(int row,int source,int dest,int bytes){
        return queuedTileLength(bytes)&&provedCartRange(source,4)&&source-0x08000000<=Program.ROM_LENGTH-bytes&&
            !eepromPort(source)&&!eepromPort(source+bytes-1)&&
            dest>=0x06000000&&(dest&31)==0&&dest<=0x06018000-bytes&&
            workRamSourceIsMaterialized(row,0,QUEUED_TILE_STRIDE,1)&&
            queuedTileRamWord(row)==source&&queuedTileRamWord(row+4)==dest&&
            (queuedTileRamByte(row+8)|queuedTileRamByte(row+9)<<8)==bytes;
    }
    boolean publishQueuedTileCount(int writtenAddress,int writtenValue,int countAddr,int rowBase,
            int rowIndex,int source,int dest,int bytes){
        if(!queuedTileContext()||queuedTileAppending||queuedTilePixels!=null||writtenAddress!=countAddr||
            rowIndex<0||rowIndex>=QUEUED_TILE_ROWS||(writtenValue&255)!=rowIndex+1||
            !queuedTileLength(bytes)||!queuedTileGeometry(countAddr,rowBase)||
            !workRamSourceIsMaterialized(countAddr,0,1,1)||queuedTileRamByte(countAddr)!=rowIndex||
            !queuedTileTuple(rowBase+rowIndex*QUEUED_TILE_STRIDE,source,dest,bytes))return false;
        QueuedTileQueue q=queuedTileQueue;
        if(q==null||q.countAddress!=countAddr||q.base!=rowBase){
            q=new QueuedTileQueue(countAddr,rowBase);
            queuedTileQueue=q;
        }
        queuedTileAppending=true;
        try{wb(writtenAddress,writtenValue);}
        finally{queuedTileAppending=false;}
        q.receipts[rowIndex]=new QueuedTileReceipt(source,dest,bytes);
        return true;
    }
    boolean writeQueuedTileDma(int register,int control,int countAddr,int rowBase,int index,int cursor,
            int source,int dest,String pixels){
        QueuedTileQueue q=queuedTileQueue;
        if(!queuedTileContext()||queuedTileAppending||queuedTilePixels!=null||q==null||
            register!=0x040000dc||q.countAddress!=countAddr||
            q.base!=rowBase||index<0||index>=QUEUED_TILE_ROWS||cursor!=rowBase+index*QUEUED_TILE_STRIDE||
            pixels==null||dmaRunning[3]||(raw16(io,0xde)&0x8000)!=0)return false;
        QueuedTileReceipt r=q.receipts[index];
        if(r==null||r.source!=source||r.dest!=dest||control!=queuedTileControl(r.bytes)||
            pixels.length()!=r.bytes*2||!workRamSourceIsMaterialized(countAddr,0,1,1))return false;
        int count=queuedTileRamByte(countAddr);
        if(count>QUEUED_TILE_ROWS||index>=count||!queuedTileTuple(cursor,source,dest,r.bytes)||
            (raw16(io,0xd4)|raw16(io,0xd6)<<16)!=source||(raw16(io,0xd8)|raw16(io,0xda)<<16)!=dest)return false;
        for(int p=0;p<pixels.length();p++)if(Character.digit(pixels.charAt(p),16)<0)return false;
        if(queuedTileQueue!=q||q.receipts[index]!=r)return false;
        q.receipts[index]=null; // one use, before original MMIO executes
        queuedTileActive=r;queuedTilePixels=pixels;
        try{ww(register,control);}finally{queuedTileActive=null;queuedTilePixels=null;}
        return true;
    }
    private int queuedTileHalf(String pixels,int address,int beat){
        int i=beat*4;
        int word=Character.digit(pixels.charAt(i),16)|
            Character.digit(pixels.charAt(i+1),16)<<4|
            Character.digit(pixels.charAt(i+2),16)<<8|
            Character.digit(pixels.charAt(i+3),16)<<12;
        return readProvedCartHalf(address,word);
    }
    private int typedSkinSource,typedSkinDest;
    private String typedSkinPixels;
    boolean writeTypedSkinDma(int source,int dest,int control,String pixels){
        int count=control&65535,n=count*2;
        if(!Program.NO_CARTRIDGE||typedSkinPixels!=null||dmaRunning[3]||(control>>>16)!=0x8000||
            dest<0x06000000||(dest&31)!=0||n<32||n>2048||dest>0x06018000-n||pixels.length()!=n*2||
            rw(0x040000d4)!=source||rw(0x040000d8)!=dest||(raw16(io,0xde)&0x8000)!=0)return false;
        typedSkinSource=source;typedSkinDest=dest;typedSkinPixels=pixels;
        try{ww(0x040000dc,control);}finally{typedSkinPixels=null;}
        return true;
    }
    boolean writeTypedDmaBank(int source,int dest,int control,int[] spans,int[] offsets,int[] values){
        if(R[1]!=0x040000d4||R[2]!=dest||(control>>>16)!=0x8000||
                dest<0x03000000||dest>=0x03007ffc)return false;
        return writeProvenDmaRamBank(R[1]+8,R[0],source,dest,control,spans,offsets,values);
    }
    boolean writeProvenDmaRamStm(int base,int srcReg,int dstReg,int ctlReg,boolean writeback,
            int source,int dest,int control,int[] spans,int[] offsets,int[] values){
        if(!Program.NO_CARTRIDGE||R[base]!=0x040000d4||R[srcReg]!=source||R[dstReg]!=dest||R[ctlReg]!=control||
                typedDmaSrc!=-1||dmaRunning[3]||(raw16(io,0xde)&0x8000)!=0)return false;
        ww(0x040000d4,source);
        ww(0x040000d8,dest);
        if(!writeProvenDmaRamBank(0x040000dc,control,source,dest,control,spans,offsets,values))
            unsupported("configuración DMA3 cambió durante STMIA");
        if(writeback)R[base]+=12;
        return true;
    }
    boolean writeProvenDmaRamBank(int register,int written,int source,int dest,int control,int[] spans,int[] offsets,int[] values){
        if(register!=0x040000dc||written!=control)return false;
        return commitProvenDmaRamBank(false,source,dest,control,spans,offsets,values);
    }
    boolean writeProvenDmaRamHalf(int register,int written,int source,int dest,int control,int[] spans,int[] offsets,int[] values){
        if(register!=0x040000de||(written&65535)!=(control>>>16)||dmaCountLatch(3)!=(control&65535))return false;
        return commitProvenDmaRamBank(true,source,dest,control,spans,offsets,values);
    }
    private static int dmaCodePhysicalDestination(int dest,int bytes){
        // Only a single contiguous, aligned WRAM interval; the vector slot
        // is never part of a typed DMA bank, even through an IWRAM mirror.
        int region=dest>>>24;
        if(region!=2&&region!=3)return -1;
        int offset=dest&(region==2?0x3ffff:0x7fff);
        int limit=region==2?0x40000:0x7ffc;
        return (dest&3)!=0||bytes<4||bytes>0x8000||(bytes&3)!=0||offset+bytes>limit?
            -1:(region<<24)|offset;
    }
    private boolean commitProvenDmaRamBank(boolean half,int source,int dest,int control,int[] spans,int[] offsets,int[] values){
        int mode=control>>>16;
        if(!Program.NO_CARTRIDGE||typedDmaSrc!=-1||dmaRunning[3]||
            mode!=0x8000&&mode!=0x8400||rw(0x040000d4)!=source||rw(0x040000d8)!=dest||
            dmaCodePhysicalDestination(dest,(control&65535)*(mode==0x8400?4:2))<0||
            (raw16(io,0xde)&0x8000)!=0)return false;
        typedDmaSrc=source;typedDmaDst=dest;typedDmaControl=control;
        typedDmaSpans=spans;typedDmaOffsets=offsets;typedDmaValues=values;
        try {
            if(half)wh(0x040000de,mode);else ww(0x040000dc,control);
        } finally {
            typedDmaSrc=-1;typedDmaDst=typedDmaControl=0;
            typedDmaSpans=typedDmaOffsets=typedDmaValues=NO_DMA_FIELDS;
        }
        return true;
    }
    void installTypedCrtForwarders(int source,int dest,int control,int[] targets){
        if(targets.length==0||targets.length>64||dest<0x03000000||dest>0x03007ffc-16*targets.length)
            unsupported("banco de puentes CRT fuera de límites");
        final int bytes=16*targets.length,p=dest-0x03000000;
        checkTypedCrtCopy(source,dest,control,bytes);
        for(int t:targets)if((t&1)==0||t<0x080000c1||t>=0x08000000+Program.ROM_LENGTH)
            unsupported("destino del puente CRT fuera de límites");
        if(crtForwarderStarts!=null){
            // Each row owns twelve instruction bytes plus its four-byte literal.
            for(int old=crtForwarderStarts.nextSetBit(Math.max(0,p-15));old>=0&&old<p+bytes;
                old=crtForwarderStarts.nextSetBit(old+1)){
                if(old<p || old+16>p+bytes || ((old-p)&15)!=0)
                    unsupported("solapamiento parcial de puentes CRT traducidos");
            }
        }else{
            virtualCrtCode=new java.util.BitSet(0x8000);
            lockedCrtBank=new java.util.BitSet(0x8000);
            crtForwarderStarts=new java.util.BitSet(0x8000);
        }
        if(queuedTileQueue!=null){
            QueuedTileQueue q=queuedTileQueue;
            if(dest<=q.countAddress&&q.countAddress<dest+bytes||
                dest<q.base+QUEUED_TILE_ROWS*QUEUED_TILE_STRIDE&&q.base<dest+bytes)
                revokeQueuedTileReceipts();
        }
        // Publish the new owner only after retiring earlier proofs on these bytes.
        if(fragmentedThumbCode!=null)fragmentedThumbCode.invalidate(dest,bytes);
        clearTypedCrtCode(p,p+bytes);
        Arrays.fill(iwram,p,p+bytes,(byte)0);
        lockedCrtBank.set(p,p+bytes);
        for(int i=0,at=p;i<targets.length;i++,at+=16){
            virtualCrtCode.set(at,at+12);
            crtForwarderStarts.set(at);
            put16(iwram,at+12,targets[i]);
            put16(iwram,at+14,targets[i]>>>16);
        }
    }
    private void clearTypedCrtCode(int from,int to){
        if(crtForwarderStarts!=null&&to>from)
            crtForwarderStarts.clear(Math.max(0,from-15),to);
        if(virtualCrtCode!=null){virtualCrtCode.clear(from,to);lockedCrtBank.clear(from,to);}
        if(preparedIwram!=null)preparedIwram.clear(from,to);
        if(missingIwram!=null)missingIwram.clear(from,to);
        Arrays.fill(detachedFlashReaders,from>>>2,(to+3)>>>2,false);
        for(int p=from>>>1;p<(to+1)>>>1;p++)clearStackFlashLoopAt(p);
    }
    void requireTypedCrtCode(int address,int bytes){
        int p=address-0x03000000;
        if(virtualCrtCode==null||p<0||p>0x7ffc-bytes||virtualCrtCode.nextClearBit(p)<p+bytes||
            (bytes==12&&(crtForwarderStarts==null||!crtForwarderStarts.get(p))))
            unsupported("puente CRT todavía no preparado");
    }
    void putTypedCrtWords(int dest,int[] offset,int[] values){
        for(int i=0;i<offset.length;i++)ww(dest+offset[i],values[i]);
    }
    private int readMultiplayerHalf(int off){
        if(off==SIO_CONTROL)return sioMultiplayer.readControl();
        if(off==SIO_SEND)return sioMultiplayer.readSend();
        return sioMultiplayer.readReceive((off-SIO_DATA0)>>>1);
    }
    private boolean writeMultiplayerHalf(int off,int val){
        if(sioMultiplayer==null)return false;
        if(off==SIO_RCNT){sioMultiplayer.writeRcnt(val);return false;}
        if(off==SIO_CONTROL){
            boolean start=sioMultiplayer.writeControl(val);
            if(!sioMultiplayer.enabled())return false;
            // Store guest configuration only; live status is rendered by the SIO model.
            put16(io,off,sioMultiplayer.controlConfiguration());
            if(start)sioSession.startRound();
            return true;
        }
        if(off==SIO_SEND){sioMultiplayer.writeSend(val);return false;}
        if(off>=SIO_DATA0&&off<SIO_CONTROL&&sioMultiplayer.enabled()){
            sioMultiplayer.writeReceive((off-SIO_DATA0)>>>1,val);
            return true;
        }
        return false;
    }
    private static boolean dmaControlOffset(int off){
        return off>=0xba&&off<=0xde&&(off-0xba)%12==0;
    }
    // Pure admission check: a pending disable is committed only by setIo.
    private int checkTimedDmaControlEdit(int off,int value,int old){
        if(timedRamDma==null||value==old||!dmaControlOffset(off))return -1;
        int channel=(off-0xba)/12;
        if(!timedRamDma.queued(channel))return -1;
        if((value&0x8000)!=0||!timedRamDma.canCancelBeforeStart(channel))
            unsupported("edición DMA durante transferencia temporizada experimental");
        return channel;
    }
    private static int displayControlMask(int half){
        switch(half){
            case 0x08:case 0x0a:return 0xdfff; // BG0/1: no affine overflow bit.
            case 0x48:case 0x4a:return 0x3f3f; // Window layer/effect enables.
            case 0x50:return 0x3fff;
            case 0x52:return 0x1f1f; // Keep full readable coefficients, clamp only for rendering.
            default:return 0xffff;
        }
    }
    private static boolean unusedPsgHalf(int off){
        switch(off){
            // These unused halfwords have fixed-zero reads in the GBA
            // reference. Do not extend this to arbitrary MMIO open bus.
            case 0x66:case 0x6a:case 0x6e:case 0x76:case 0x7a:case 0x7e:case 0x86:case 0x8a:return true;
            default:return false;
        }
    }
    private static boolean unusedSerialHalf(int off){
        // Explicit fixed-zero lanes adjacent to RCNT, JOYCNT and JOYSTAT.
        // Do not treat all unimplemented serial addresses as fixed zero.
        return off==0x136||off==0x142||off==0x15a;
    }
    private void writeDmaInternalDest(int channel,int value){
        int addr=value&0x0ffffffe;
        if(addr<0x08000000)dmaProgrammedDst[channel]=addr;
        int off=0xb4+channel*12,latch=dmaProgrammedDst[channel];
        put16(io,off,latch);put16(io,off+2,latch>>>16);
    }
    private int dmaProgrammedDestination(int channel){
        if(channel<3)return dmaProgrammedDst[channel];
        // Leave DMA3 admission and its raw typed tuple unchanged.
        return (raw16(io,0xd8)|(raw16(io,0xda)<<16))&0x0fffffff;
    }
    private void setIo(int off,int val){setIo(off,val,true);}
    private void setIo(int off,int val,boolean lowLaneWritten) {
        if(unusedSerialHalf(off))return;
        if(off>=0x66&&off<=0x8a&&unusedPsgHalf(off))return;
        if(off==0)val&=0xfff7; // Preserve the other DISPCNT fields for every write width.
        if(off>=8&&off<=0x52)val&=displayControlMask(off);
        if(off==SIO_RCNT){
            val&=SIO_RCNT_MASK;
            int previous=raw16(io,SIO_RCNT);
            // Without a serial driver, writes configure RCNT but never
            // replace the latched pin inputs, even across selector modes.
            // An attached link still receives the original write.
            if(sioMultiplayer==null)
                val=(val&~15)|(previous&15);
        }
        if((off>=SIO_DATA0&&off<=SIO_SEND||off==SIO_RCNT)&&writeMultiplayerHalf(off,val))return;
        if(off==SIO_CONTROL&&sioMultiplayer==null&&(raw16(io,SIO_RCNT)&0x8000)==0&&(val&0x3000)==0x2000){
            // mGBA's disconnected multiplayer register fallback. These
            // pin/status bits are not evidence of a ready peer or completed
            // transfer. No exchange or serial interrupt is synthesized.
            put16(io,off,(val&0xff83)|0x000c);
            return;
        }
        if(off==SIO_CONTROL&&sioMultiplayer==null&&(raw16(io,SIO_RCNT)&0x8000)==0&&(val&0x2000)==0){
            // Normal 8-/32-bit SIO without an attached peer. Match the
            // stock mGBA fallback, not cable timing or a received packet.
            val|=4; // The disconnected serial input reads high.
            if((val&0x81)==0x81){ // START with internal clock only.
                val&=~0x80;
                if((val&0x4000)!=0)flag(SIO_IRQ);
            }
            put16(io,off,val);
            return;
        }
        if((off==JOYCNT||off==JOYSTAT)&&(raw16(io,SIO_RCNT)&0xc000)==0xc000){
            int old=raw16(io,off);
            // Driverless JoyBus: control bits 0–2 acknowledge existing
            // events; only bit 6 is ordinary configuration. Status bits
            // 4–5 are guest flags; preserve anything owned by the device.
            put16(io,off,off==JOYCNT?(old&~(0x40|(val&7)))|(val&0x40):
                (old&~0x30)|(val&0x30));
            return;
        }
        if(off==JOY_TRANS_LO||off==JOY_TRANS_HI){
            // A guest write queues data; it does not simulate a peer reading it.
            put16(io,JOYSTAT,raw16(io,JOYSTAT)|8);
        }
        if(off==0x130||off==6)return;
        if(off==4){
            int old=raw16(io,off),line=row();
            put16(io,off,val);
            // Retargeting onto this line can create the compare edge without
            // any time elapsing. Enabling the IRQ during a match is not an edge.
            if((val&0x20)!=0&&line==((val>>>8)&255)&&line!=(old>>>8))flag(2);
            return;
        }
        if(off==0x132){
            int before=raw16(io,off),pressed=(~raw16(io,0x130))&1023;
            val&=0xc3ff;
            put16(io,off,val);
            if(keyIrqLast<0x400)keyIrqLast&=(before|~val);
            testKeypadIrq(val,pressed);
            return;
        }
        if(off==0x200){put16(io,off,val&IRQ_MASK);return;}
        if(off==0x202){put16(io,off,raw16(io,off)&IRQ_MASK&~val);return;}
        if(off==0x204){put16(io,off,val&0x5fff);return;}
        if(off==0x206)return;
        if(off==0x208){put16(io,off,val&1);return;}
        if(off==0x20a)return;
        if(off>=0xb4&&off<=0xce&&(off-0xb4)%12<4){
            int base=off&~3,shift=(off&2)*8;
            int combined=raw16(io,base)|(raw16(io,base+2)<<16);
            writeDmaInternalDest((base-0xb4)/12,
                (combined&~(0xffff<<shift))|((val&0xffff)<<shift));
            // The subword write retains its original bus lane for future
            // mergers even if the internal programmed address was rejected.
            put16(io,off,val);
            return;
        }
        // POSTFLG/HALTCNT are firmware-owned in the stock boot-skip
        // profile. Cartridge writes don't sleep or latch into readback.
        // 0x302 is the adjacent explicitly unused halfword.
        if(off==0x300||off==0x302)return;
        if(off>=0x102&&off<=0x10e&&(off&3)==2){
            int i=(off-0x102)/4,old=raw16(io,off);
            // The count-up selector reads back on all channels in the
            // reference core. Timer0 has no predecessor; timing ignores bit 2.
            val&=0xc7;
            if((old&128)==0&&(val&128)!=0){timers[i]=raw16(io,off-2);timerTicks[i]=0;}
            // An independent timer's divided-clock remainder did not
            // increment the counter. Selecting /1 must not turn it into
            // past ticks. Divided-to-divided phase and cascade transitions
            // are separate; Timer0 has no count-up input.
            else if((old&128)!=0&&(old&3)!=0&&(val&131)==128
                    &&(i==0||((old|val)&4)==0))timerTicks[i]=0;
            put16(io,off,val);return;
        }

        if(off==0x80){
            // PSG volume/routing is writable only while sound is enabled.
            // Direct Sound control at 0x82 is independent.
            if((io[0x84]&0x80)!=0)put16(io,off,val&0xff77);
            return;
        }
        if(off==0x84){
            int before=raw16(io,0x84)&0x80;
            // Disabled PSG routing latches cannot revive on power-up,
            // including in a state saved by the old permissive writer.
            if(before==0||(val&0x80)==0)put16(io,0x80,0);
            if((val&0x80)==0){
                // Every disabled master write clears the PSG/PCM gains.
                // Direct Sound routing, clocks and queued samples survive;
                // later SOUNDCNT_H writes may still change gains while off.
                io[0x82]=0;
                Arrays.fill(squareOn,false);Arrays.fill(squareLength,0);Arrays.fill(squareVolume,0);
                Arrays.fill(squareEnvelope,0);Arrays.fill(squareTicks,0);Arrays.fill(squarePhase,0);
                sweepShadow=sweepTimer=0;sweepEnabled=sweepDecreased=false;
                noiseOn=false;noiseLength=noiseVolume=noiseEnvelope=noiseTicks=noiseState=noiseLevel=0;
                materializeWaveRam();
                waveOn=false;waveLength=waveTicks=waveLevel=0;
                for(int offPsg:new int[]{0x60,0x62,0x64,0x68,0x6c,0x70,0x72,0x74,0x78,0x7c})put16(io,offPsg,0);
                psgSamplesToSequencer=psgSequencer=0;
            }
            put16(io,0x84,(val&0x80)|(squareOn[0]?1:0)|(squareOn[1]?2:0)|(waveOn?4:0)|(noiseOn?8:0));
            return;
        }
        if(off==0x60){
            if((io[0x84]&0x80)!=0){
                if(sweepDecreased&&(raw16(io,off)&8)!=0&&(val&8)==0){
                    squareOn[0]=false;
                    updatePsgStatus();
                }
                // Pinned mGBA GBA sweep semantics: a parameter write retires
                // the previous calculation without restarting the timer or
                // changing the shadow frequency.
                sweepDecreased=false;
                put16(io,off,val&127);
            }
            return;
        }
        if(off==0x88){put16(io,off,val&0xc3fe);return;}
        if(off>=0x90&&off<0xa0){
            putWaveByte(off-0x90,val);putWaveByte(off-0x8f,val>>>8);return;
        }
        if(off==0x70||off==0x72||off==0x74){waveWrite(off,val,lowLaneWritten);return;}
        if(off==0x78||off==0x7c){
            noiseWrite(off,val,lowLaneWritten);
            return;
        }
        if(off==0x62||off==0x64||off==0x68||off==0x6c){
            squareWrite(off<0x68?0:1,off,val,lowLaneWritten);
            return;
        }
        if(off>=0xa0&&off<=0xa6){
            int other=raw16(io,off^2), ch=(off-0xa0)>>2;
            fifoWord(ch,(off&2)==0?(other<<16)|(val&0xffff):(val<<16)|other);
            return;
        }
        int old=raw16(io,off);
        int cancelChannel=checkTimedDmaControlEdit(off,val,old);
        if(cancelChannel>=0)timedRamDma.cancelBeforeStart(cancelChannel);
        put16(io,off,val);
        if(activeRaster!=null&&off==0)writeBackgroundEnable(val);
        if(activeRaster!=null&&(off>=0x28&&off<=0x2e||off>=0x38&&off<=0x3e)){
            int bg=(off>>>4)-2,axis=(off>>>2)&1;
            activeRaster[AFFINE_CURSOR+bg*2+axis]=affineReference(off&~3);
        }
        if(off==0x82){
            if((val&0x800)!=0){afHead[0]=afTail[0]=fifoShift[0]=fifoRemaining[0]=heldPcm[0]=0;}
            if((val&0x8000)!=0){afHead[1]=afTail[1]=fifoShift[1]=fifoRemaining[1]=heldPcm[1]=0;}
            put16(io,off,val&0x770f);
            if(!psgStream&&(val&0x300)!=0&&(val&0x3000)!=0&&
                    ((val>>>10)&1)!=((val>>>14)&1)){
                // Two independent timers update held PCM. Use the existing
                // common DAC stream, not one host sample per timer overflow.
                psgSampleTicks=(cycle+serial*FRAME)&511;
                synchronized(audio){
                    if(timerAudioRate(old)!=PSG_RATE)pcmHead=pcmTail=0;
                    psgStream=true;
                }
            }
        }
        if(off>=0xba&&off<=0xde&&(off-0xba)%12==0&&(val&0x8000)!=0&&(old&0x8000)==0){
            int i=(off-0xba)/12;
            if(timedVideoArmCount!=null)timedVideoArmCount[i]=dmaProgrammedCount(i);
            int srcOff=off-10,rawSource=raw16(io,srcOff)|(raw16(io,srcOff+2)<<16);
            // Reject unbacked low SAD on every channel and Game Pak SAD on
            // DMA0 before masking. An inhibited source remains zero and
            // supplies the previously latched bus value at every beat.
            boolean inhibited=Integer.compareUnsigned(rawSource,0x02000000)<0||
                i==0&&rawSource>=0x08000000&&rawSource<0x0e000000;
            dmaSrc[i]=inhibited?0:rawSource&(i==0?0x7ffffff:0xfffffff);
            dmaDst[i]=dmaProgrammedDestination(i);
            dmaPcm[i]=null;
            if((i==1||i==2)&&(val&0x3000)==0x3000){
                // A rising FIFO enable latches word width and fixed destination.
                val=(val&~0x60)|0x0440;
                put16(io,off,val);
            }
            if(Program.NO_CARTRIDGE&&(i==1||i==2)&&(val&0xffff)==0xb640){
                int fifo=dmaDst[i]-0x040000a0;
                if(fifo==0||fifo==4){
                    PcmClip clip=selectedPcm[fifo>>>2];
                    if(clip!=null&&clip.base==dmaSrc[i])dmaPcm[i]=clip;
                }
            }
            if((val&0x3000)==0)dma(i);
        }
    }
    private int row(){return cycle/LINE;}
    private int stat(){
        int y=row();int v=raw16(io,4)&0xff38;
        return v|(y>=160&&y<227?1:0)|(cycle%LINE>=1006?2:0)|(y==(v>>>8)?4:0);
    }
    private void flag(int bit){put16(io,0x202,raw16(io,0x202)|(1<<bit));}
    private boolean eepromPort(int addr){
        return serialEeprom&&addr>=0x0d000000&&addr<0x0e000000&&
            (Program.ROM_LENGTH<=0x1000000||addr>=0x0dffff00);
    }
    private static boolean eepromBuffer(int addr,int other){
        int low=Math.min(addr,other),high=Math.max(addr,other);
        return low>=0x02000000&&high<=0x02040000-2||low>=0x03000000&&high<=0x03007e00-2;
    }
    // DMA3 transfers one EEPROM protocol bit per aligned halfword. Sizes
    // are decided by the command framing, not by a per-ROM database.
    private void eepromDma(int s,int d,int srcStep,int dstStep,int count){
        boolean output=eepromPort(s),input=eepromPort(d);
        int sourceLast=s+(count-1)*srcStep,destLast=d+(count-1)*dstStep;
        if(output==input||output&&(!eepromPort(sourceLast)||!eepromBuffer(d,destLast))||
                input&&(!eepromPort(destLast)||!eepromBuffer(s,sourceLast)))
            unsupported("transferencia EEPROM fuera de puertos o memoria");
        if(output){
            if(count!=68||eepromReadPage<0)unsupported("lectura EEPROM sin comando completo");
            for(int bit=0;bit<68;bit++){
                int at=bit-4,v=at<0?0:(save[eepromReadPage+(at>>>3)]>>>(7-(at&7)))&1;
                wh(d+bit*dstStep,v);
            }
            eepromReadPage=-1;
            return;
        }
        int addrBits=count==9||count==73?6:count==17||count==81?14:0;
        boolean write=count>=73;
        if(addrBits==0||(rh(s)&1)==0||(rh(s+srcStep)&1)!=(write?0:1)||(rh(sourceLast)&1)!=0)
            unsupported("trama EEPROM inválida");
        int size=addrBits==6?512:8192,page=0;
        for(int bit=0;bit<addrBits;bit++)page=(page<<1)|(rh(s+(2+bit)*srcStep)&1);
        if(page>=size/8||eepromBytes!=0&&eepromBytes!=size)
            unsupported("dirección o geometría EEPROM inválida");
        if(write){
            for(int byteIndex=0;byteIndex<8;byteIndex++){
                int v=0;
                for(int bit=0;bit<8;bit++)
                    v=(v<<1)|(rh(s+(2+addrBits+8*byteIndex+bit)*srcStep)&1);
                save[page*8+byteIndex]=(byte)v;
            }
            eepromReadPage=-1;
            // The page is admitted atomically, but busy polls cannot
            // report ready until the program window has elapsed.
            eepromBusyCycles=EEPROM_SETTLE_CYCLES;
        }else eepromReadPage=page*8;
        eepromBytes=size;
    }
    private int dmaLatchWord(int channel,int value,int width){
        if(width==2){value&=0xffff;value|=value<<16;}
        dmaReadLatch[channel]=value;dmaReadLatchKnown|=1<<channel;
        return value;
    }
    private static int nextDmaSource(int source,int mode,int width,int programmedStep){
        if(source==0)return 0; // The disabled source latch cannot cross into a mapped region.
        // Ordinary Game Pak bus beats advance on both general DMA and
        // FIFO refill. Only the separate EEPROM path uses serial steps.
        return source+(mode<3&&source>=0x08000000&&source<0x0e000000?width:programmedStep);
    }
    private int dmaReadBeat(int channel,int source,int destination,int width){
        // DMA sources below EWRAM do not drive the DMA read latch. A
        // detached cart read is different: keep the ordinary bus checks.
        int word;
        if(source<0||source>=0x02000000)
            word=dmaLatchWord(channel,width==4?rw(source):rh(source),width);
        else {
            if((dmaReadLatchKnown&(1<<channel))==0)
                unsupported("valor previo DMA no disponible");
            word=dmaReadLatch[channel];
        }
        // The aligned write selects the destination half of the full latch.
        return width==4?word:(word>>>((destination&2)*8))&0xffff;
    }
    private void dma(int i){
        if(dmaRunning[i])return;
        dmaRunning[i]=true;
        FragmentedThumbCode.Ticket receipt=null;
        try{
            int ch=0xb0+12*i,c=raw16(io,ch+10),count=dmaProgrammedCount(i);
            int unit=(c&0x400)!=0?4:2,s=dmaSrc[i]&~(unit-1),d=dmaDst[i]&~(unit-1);
            int dm=(c>>>5)&3,sm=(c>>>7)&3,srcStep=sm==0?unit:sm==1?-unit:0;
            int dstStep=dm==1?-unit:dm==2?0:unit;
            if(eepromPort(s)||eepromPort(d)){
                if(i!=3||unit!=2||(c&0x3000)!=0)unsupported("EEPROM necesita DMA3 inmediato de 16 bits");
                eepromDma(s,d,srcStep,dstStep,count);
                // This path models the serial protocol, not the original bus beat.
                dmaReadLatchKnown&=~(1<<i);
                dmaSrc[i]=s+count*srcStep;if(dm!=3)dmaDst[i]=d+count*dstStep;
                if((c&0x4000)!=0)flag(8+i);
                put16(io,ch+10,c&0x7fff);
                return;
            }
            if(i==3&&c==0x8000&&typedSkinPixels!=null&&s==typedSkinSource&&d==typedSkinDest&&typedSkinPixels.length()==count*4){
                for(int j=0;j<count;j++){
                    int k=j*4,word=0;
                    for(int q=0;q<4;q++)word|=Character.digit(typedSkinPixels.charAt(k+q),16)<<(q*4);
                    wh(d+2*j,dmaLatchWord(i,word,2));
                }
                dmaSrc[i]=s+count*2;dmaDst[i]=d+count*2;
                put16(io,ch+10,c&0x7fff);
                return;
            }
            if(i==3&&typedDmaSrc!=-1&&c==(typedDmaControl>>>16)&&s==typedDmaSrc&&d==typedDmaDst&&count==(typedDmaControl&0xffff)){
                final int bytes=count*unit;
                installTypedRamBank(dmaCodePhysicalDestination(d,bytes),bytes,typedDmaSpans,typedDmaOffsets,typedDmaValues);
                // Sparse executable materialization has no complete final bus word.
                dmaReadLatchKnown&=~(1<<i);
                dmaSrc[i]=s+bytes;dmaDst[i]=d+bytes;
                put16(io,ch+10,c&0x7fff);
                return;
            }
            if(i==3&&c==0x8400&&s==bootIrqSrc&&d==bootIrqDst&&count*4==(bootIrqBytes&0xffff)){
                final int bytes=bootIrqBytes&0xffff,codeBytes=bootIrqBytes>>>16;
                if(codeBytes<4)unsupported("la copia de IRQ no tiene alcance traducido");
                installTypedIwramBank(d,bytes,new int[]{0,codeBytes},bootIrqOffsets,bootIrqValues);
                dmaReadLatchKnown&=~(1<<i);
                dmaSrc[i]=s+bytes;dmaDst[i]=d+bytes;
                bootIrqSrc=-1;bootIrqBytes=0;bootIrqOffsets=bootIrqValues=null;
                put16(io,ch+10,c&0x7fff);
                return;
            }
            if(i==3&&c==0x8000&&queuedTileActive!=null&&
                s==queuedTileActive.source&&d==queuedTileActive.dest&&count*2==queuedTileActive.bytes){
                // One activation even if a test observer reenters during ww.
                queuedTileActive=null;
                String pixels=queuedTilePixels;
                for(int n=0;n<count;n++,s+=srcStep,d+=dstStep)wh(d,dmaLatchWord(i,queuedTileHalf(pixels,s,n),2));
            }else{
                // Bind only the exact immediate ARM/WRAM path. Read the
                // unmangled MMIO tuple: ignored bits and alignment aliases
                // must not accidentally match an attested DMA signature.
                if(fragmentedThumbCode!=null&&privateLeafFrame&&i==3&&c==0x8000&&
                        (CPSR&CPSR_T)==0&&timedRamDma==null&&checkpointProgram==null&&
                        !dmaRunning[0]&&!dmaRunning[1]&&!dmaRunning[2]&&
                        (s>>>24==2||s>>>24==3)&&(d>>>24==2||d>>>24==3)){
                    int rawSource=raw16(io,ch)|(raw16(io,ch+2)<<16);
                    int rawDest=raw16(io,ch+4)|(raw16(io,ch+6)<<16);
                    receipt=fragmentedThumbCode.begin(R[15]-8,i,rawSource,rawDest,c,count,true);
                }
                for(int n=0;n<count;n++,d+=dstStep){
                    int value=dmaReadBeat(i,s,d,unit);
                    if(receipt!=null){
                        store(d,value,receipt);store(d+1,value>>>8,receipt);
                        fragmentedThumbCode.beat(receipt,s,d,value);
                    }else if(unit==4)ww(d,value);else wh(d,value);
                    s=nextDmaSource(s,sm,unit,srcStep);
                }
            }
            dmaSrc[i]=s;
            if(dm!=3)dmaDst[i]=d;
            else if((c&0x200)!=0&&((c&0x3000)==0x1000||(c&0x3000)==0x2000||
                    i==3&&(c&0x3800)==0x3000)){
                // A video repeat (including DMA3 Display Start, not Game Pak DRQ)
                // issues this burst from its already latched
                // address. Only on completion does increment/reload sample
                // DAD again, affecting the following trigger.
                dmaDst[i]=dmaProgrammedDestination(i);
            }
            if((c&0x4000)!=0)flag(8+i);
            if((c&0x200)==0||(c&0x3000)==0)put16(io,ch+10,c&0x7fff);
            if(receipt!=null){
                fragmentedThumbCode.finish(receipt,dmaSrc[i],dmaDst[i],raw16(io,ch+10),
                        dmaReadLatch[i],(dmaReadLatchKnown&(1<<i))!=0,true);
                receipt=null;
            }
        }finally{
            if(receipt!=null)fragmentedThumbCode.abort(receipt);
            dmaRunning[i]=false;
        }
    }
    // Opt-in prototype. DMA runs on the device clock, but CPU dispatch is
    // still atomic at a translated block boundary; no intra-block IRQ claim.
    // Immediate, FIFO, display, EEPROM and nonresident transfers are not
    // arbitrated against this prototype; do not enable it in production.
    private TimedDma timedRamDma;
    private int[] timedVideoArmCount;
    private int[] timedRamControl;
    private TimedDma.Bus timedRamBus;
    void enableExperimentalTimedRamDma(){
        if(timedRamDma!=null)return;
        revokePrivateLeaf();
        timedRamDma=new TimedDma();timedRamControl=new int[4];
        timedRamBus=new TimedDma.Bus(){
            public int readCycles(int id,int a,int w,boolean seq){return ramDmaCycles(a,w);}
            public int writeCycles(int id,int a,int w,boolean seq){return ramDmaCycles(a,w);}
            public int read(int id,int a,int w,long tick){
                // Experimental scheduler only admits resident RAM reads.
                return dmaLatchWord(id,w==4?rw(a):rh(a),w);
            }
            public void write(int id,int a,int w,int value,long tick){
                if(w==4)ww(a,value);else wh(a,value);
            }
            public void complete(int id,int s,int d,long tick){
                int c=timedRamControl[id];
                dmaSrc[id]=s;dmaDst[id]=d;
                if((c&0x4000)!=0)flag(8+id);
                if((c&0x200)==0)put16(io,0xba+12*id,c&0x7fff);
            }
        };
    }
    // Separate opt-in; normal rendering and previous RAM-only experiments
    // keep their existing paths unless a diagnostic explicitly asks for this.
    // The harness must not arm unrelated legacy DMA mid-transfer; this is
    // not a model of mixed bus ownership or scanout over the destination.
    void enableExperimentalTimedVideoDma(){
        if(!Program.NO_CARTRIDGE)throw new IllegalStateException("experimental video DMA needs detached runtime");
        enableExperimentalTimedRamDma();
        if(timedVideoArmCount==null){
            timedVideoArmCount=new int[4];Arrays.fill(timedVideoArmCount,-1);
        }
    }
    private static int ramDmaCycles(int address,int width){
        switch(address>>>24){
            case 2:return width==4?6:3; // EWRAM, 2 waits per 16-bit lane
            case 5:case 6:return width>>>1; // PRAM/VRAM, no PPU contention in admitted VBlank
            default:return 1; // IWRAM, full-width access
        }
    }
    private static boolean dmaPhysicalRange(int a,int step,int width,int count,int base,int end){
        long last=a+(long)step*(count-1);
        return Math.min(a,last)>=base&&Math.max(a,last)+width<=end;
    }
    private static boolean residentRamDmaRange(int a,int step,int width,int count){
        return dmaPhysicalRange(a,step,width,count,0x02000000,0x02040000)||
            dmaPhysicalRange(a,step,width,count,0x03000000,0x03008000);
    }
    private boolean workRamSourceIsMaterialized(int a,int step,int width,int count){
        int last=a+step*(count-1);
        int low=Math.min(a,last),end=Math.max(a,last)+width;
        boolean internal=(a>>>24)==3;
        int base=internal?0x03000000:0x02000000-0x8000;
        return !intersectsDmaRange(missingIwram,low-base,end-base)&&
            (!internal||!intersectsDmaRange(virtualCrtCode,low-base,end-base));
    }
    private static boolean intersectsDmaRange(java.util.BitSet spans,int low,int end){
        int found=spans==null?-1:spans.nextSetBit(low);
        return found>=0&&found<end;
    }
    private boolean uncontendedVBlankVideoDma(int i,int when,int s,int d,int ds,int unit,int count,int armedAtTrigger){
        if(when!=1||cycle!=H*LINE||armedAtTrigger!=(1<<i))return false;
        if(!dmaPhysicalRange(d,ds,unit,count,0x05000000,0x05000400)&&
           !dmaPhysicalRange(d,ds,unit,count,0x06000000,0x06018000))return false;
        // Without an arbitration contract for legacy DMA paths, even an
        // armed contender for a different trigger makes this plan ineligible.
        for(int other=0;other<4;other++)if(other!=i&&
            timedRamDma.queued(other))return false;
        long cost=TimedDma.ACTIVATE_CYCLES+TimedDma.ENTRY_CYCLES+TimedDma.EXIT_CYCLES+
            (long)count*(ramDmaCycles(s,unit)+ramDmaCycles(d,unit));
        // Leave the last line before visible rendering (VBlank flag clears at 227).
        return cost<(227-H)*LINE;
    }
    private boolean scheduleOrdinaryRamDma(int i,int when,int c,int armedAtTrigger){
        if(timedRamDma==null)return false;
        if(timedRamDma.queued(i))return true;
        int unit=(c&0x400)!=0?4:2,s=dmaSrc[i]&~(unit-1),d=dmaDst[i]&~(unit-1);
        int sm=(c>>>7)&3,dm=(c>>>5)&3;
        if(sm==3)return false;
        int ss=sm==0?unit:sm==1?-unit:0,ds=dm==1?-unit:dm==2?0:unit;
        int count=dmaProgrammedCount(i);
        if(!(residentRamDmaRange(s,ss,unit,count)&&residentRamDmaRange(d,ds,unit,count))){
            // This admission requires the count captured at the rising
            // enable, not live CNT_L (writes while armed do not relatch).
            // Repeat/reloaded destination and DREQ are separate policies.
            if(timedVideoArmCount==null||(c&0x0a00)!=0)return false;
            count=timedVideoArmCount[i];
            if(count<1||!residentRamDmaRange(s,ss,unit,count)||
                !workRamSourceIsMaterialized(s,ss,unit,count)||!uncontendedVBlankVideoDma(i,when,s,d,ds,unit,count,armedAtTrigger))return false;
        }
        timedRamControl[i]=c;
        return timedRamDma.request(i,timedRamDma.now(),new TimedDma.Transfer(s,d,unit,count,ss,ds,dm==3));
    }
    int dmaCountLatch(int channel){return raw16(io,0xb8+12*channel);}
    private int dmaProgrammedCount(int i){
        int count=dmaCountLatch(i)&(i==3?0xffff:0x3fff);
        return count!=0?count:i==3?65536:16384;
    }
    private void timedDma(int when){
        int armedAtTrigger=0;
        // Take this snapshot before any earlier-priority legacy path can
        // atomically complete and hide a real contender.
        if(timedVideoArmCount!=null&&when==1)for(int i=0;i<4;i++)
            if((raw16(io,0xba+12*i)&0x8000)!=0)armedAtTrigger|=1<<i;
        for(int i=0;i<4;i++){
            int c=raw16(io,0xba+12*i);
            if((c&0xb000)==(0x8000|when<<12)&&!scheduleOrdinaryRamDma(i,when,c,armedAtTrigger))dma(i);
        }
    }
    private void displayDma(int line){
        final int reg=0xde;
        int c=raw16(io,reg);
        // DMA3 custom timing is display sync unless a Game Pak request is selected.
        if((c&0xb800)!=0xb000||line<2||line>=H+2)return;
        dma(3);
        // This frame is finished at the last transfer, even with Repeat set.
        if(line==H+1){
            c=raw16(io,reg);
            if((c&0xb800)==0xb000)put16(io,reg,c&0x7fff);
        }
    }
    private void fifoWord(int ch,int word){
        if(afHead[ch]-afTail[ch]<8)soundFifo[ch][afHead[ch]++&7]=word;
        int latch=soundFifo[ch][afHead[ch]&7],off=0xa0+(ch<<2);
        put16(io,off,latch);put16(io,off+2,latch>>>16);
    }
    private int popFifoSample(int ch){
        if(fifoRemaining[ch]==0){
            if(afHead[ch]==afTail[ch])return 0;
            fifoShift[ch]=soundFifo[ch][afTail[ch]++&7];
            fifoRemaining[ch]=4;
        }
        int sample=(byte)fifoShift[ch];
        fifoShift[ch]>>>=8;
        fifoRemaining[ch]--;
        return sample;
    }
    private static final class PcmClip {
        final int base;
        final byte[] samples;
        PcmClip(int base,byte[] samples){this.base=base;this.samples=samples;}
        int sample(int address){
            int p=address-base;
            // El FIFO lee hasta 32 muestras por adelantado. Ese relleno no
            // sustituye datos desconocidos de un canal que siga reproduciendo.
            if(p<0||p>=samples.length+32)throw new IllegalStateException("DMA fuera del recurso PCM");
            return p<samples.length?samples[p]:0;
        }
    }
    void selectPcm(int channel,int base,int count,int rate,String resource){
        PcmClip clip=pcmCache.get(resource);
        if(clip==null) {
            try(java.io.InputStream stream=audioResources.open(resource.startsWith("/")?resource.substring(1):resource)){
                if(stream==null)throw new java.io.IOException("recurso ausente");
                java.io.DataInputStream in=new java.io.DataInputStream(new java.io.BufferedInputStream(stream));
                byte[] header=new byte[44];
                in.readFully(header);
                String riff=new String(header,0,4,java.nio.charset.StandardCharsets.US_ASCII);
                String wave=new String(header,8,8,java.nio.charset.StandardCharsets.US_ASCII);
                String data=new String(header,36,4,java.nio.charset.StandardCharsets.US_ASCII);
                java.nio.ByteBuffer h=java.nio.ByteBuffer.wrap(header).order(java.nio.ByteOrder.LITTLE_ENDIAN);
                if(!riff.equals("RIFF")||!wave.equals("WAVEfmt ")||!data.equals("data")||
                   h.getInt(4)!=36+count*2||h.getInt(16)!=16||h.getShort(20)!=1||h.getShort(22)!=1||
                   h.getInt(24)!=rate||h.getInt(28)!=rate*2||h.getShort(32)!=2||
                   h.getShort(34)!=16||h.getInt(40)!=count*2)
                    throw new java.io.IOException("encabezado WAV distinto al declarado");
                byte[] samples=new byte[count];
                for(int i=0;i<count;i++){
                    int sample=Short.reverseBytes(in.readShort());
                    if(sample%128!=0||sample<-16384||sample>16256)
                        throw new java.io.IOException("muestra PCM fuera del formato esperado");
                    samples[i]=(byte)(sample/128);
                }
                if(in.read()!=-1)throw new java.io.IOException("datos WAV sobrantes");
                clip=new PcmClip(base,samples);
                pcmCache.put(resource,clip);
            }catch(java.io.IOException e){throw new IllegalStateException("No se pudo cargar PCM "+resource,e);}
        }
        selectedPcm[channel]=clip;
    }
    private void fillAudioDma(int ch){
        for(int i=1;i<=2;i++){
            int off=0xba+12*i,c=raw16(io,off);
            if((c&0xb000)!=0xb000||dmaDst[i]!=(0x040000a0+ch*4))continue;
            int src=dmaSrc[i]&~3, mode=(c>>>7)&3, stride=mode==0?4:mode==1?-4:0;
            for(int n=0;n<4;n++,src=nextDmaSource(src,mode,4,stride)){
                PcmClip clip=dmaPcm[i];
                int word;
                if(clip!=null){
                    word=0;
                    for(int k=0;k<4;k++)word|=(clip.sample(src+k)&255)<<(8*k);
                    word=dmaLatchWord(i,word,4);
                }else word=dmaReadBeat(i,src,0x040000a0+ch*4,4);
                fifoWord(ch,word);
            }
            dmaSrc[i]=src;
            if((c&0x4000)!=0)flag(8+i);
            if((c&0x200)==0)put16(io,off,c&0x7fff);
            break;
        }
    }
    private void updatePsgStatus(){
        put16(io,0x84,(raw16(io,0x84)&0x80)|(squareOn[0]?1:0)|(squareOn[1]?2:0)|(waveOn?4:0)|(noiseOn?8:0));
    }
    private int nextSweep(int params){
        int delta=sweepShadow>>(params&7);
        if((params&8)!=0){sweepDecreased=true;return sweepShadow-delta;}
        return sweepShadow+delta;
    }
    private void resetSweep(int frequency){
        int params=raw16(io,0x60),pace=params>>>4&7;
        sweepShadow=frequency;sweepTimer=pace==0?8:pace;
        sweepEnabled=(params&0x77)!=0;sweepDecreased=false;
        if((params&7)!=0&&nextSweep(params)>2047)squareOn[0]=false;
    }
    private void clockSweep(){
        if(!sweepEnabled||!squareOn[0]||--sweepTimer>0)return;
        int params=raw16(io,0x60),pace=params>>>4&7;
        sweepTimer=pace==0?8:pace;
        if(pace==0)return;
        // A timed increasing sweep with zero shift only checks overflow.
        // The decreasing case still performs the subtraction, which sets
        // the frequency to zero and records the direction history.
        if((params&15)==0){
            if((sweepShadow<<1)>2047){
                squareOn[0]=false;updatePsgStatus();
            }
            return;
        }
        int next=nextSweep(params);
        if(next>2047){squareOn[0]=false;updatePsgStatus();return;}
        sweepShadow=next;
        put16(io,0x64,(raw16(io,0x64)&0x4000)|next);
        if(nextSweep(params)>2047){squareOn[0]=false;updatePsgStatus();}
    }
    private boolean psgExtraLengthWindow(){
        // The sequencer marks its next step. The odd successor of a
        // length clock is the extra-clock window.
        return psgStream&&(psgSequencer&1)!=0;
    }
    private boolean psgLengthEnableClock(int off,int value){
        return psgExtraLengthWindow()&&(value&0x4000)!=0&&(raw16(io,off)&0x4000)==0;
    }
    private int psgTriggeredLength(int full,int value){
        // A combined enable/trigger may have just consumed the last tick.
        // Reload a zero counter, subtracting one only in the extra window.
        return full-(psgExtraLengthWindow()&&(value&0x4000)!=0?1:0);
    }
    private void squareWrite(int ch,int off,int val,boolean lowLaneWritten){
        if((raw16(io,0x84)&0x80)==0)return;
        if(off==SQUARE_PARAMS[ch]){
            put16(io,off,val);
            // The independent envelope lane never reloads duration.
            if(lowLaneWritten)squareLength[ch]=64-(val&63);
            if((val&0xf800)==0){squareOn[ch]=false;updatePsgStatus();}
            return;
        }
        if(psgLengthEnableClock(off,val)&&squareLength[ch]>0&&--squareLength[ch]==0){
            squareOn[ch]=false;updatePsgStatus();
        }
        put16(io,off,val&0x47ff);
        if((val&0x8000)==0)return;
        int params=raw16(io,SQUARE_PARAMS[ch]);
        if(squareLength[ch]==0)squareLength[ch]=psgTriggeredLength(64,val);
        squareOn[ch]=(params&0xf800)!=0;
        squareVolume[ch]=(params>>>12)&15;
        squareEnvelope[ch]=(params>>>8)&7;
        squareTicks[ch]=squarePhase[ch]=0;
        if(ch==0)resetSweep(val&2047);
        if(squareOn[ch])startPsgStream();
        updatePsgStatus();
    }
    private void startPsgStream(){
        if(!psgStream){
            synchronized(audio){pcmHead=pcmTail=0;psgStream=true;}
            psgSampleTicks=psgSamplesToSequencer=psgSequencer=0;
        }
    }
    private void noiseWrite(int off,int val,boolean lowLaneWritten){
        if((io[0x84]&0x80)==0)return;
        if(off==0x78){
            put16(io,off,val&0xff3f);
            if(lowLaneWritten)noiseLength=64-(val&63);
            if((val&0xf800)==0){noiseOn=false;updatePsgStatus();}
            return;
        }
        if(psgLengthEnableClock(off,val)&&noiseLength>0&&--noiseLength==0){
            noiseOn=false;updatePsgStatus();
        }
        put16(io,off,val&0x40ff);
        if((val&0x8000)==0)return;
        int params=raw16(io,0x78);
        if(noiseLength==0)noiseLength=psgTriggeredLength(64,val);
        noiseOn=(params&0xf800)!=0;
        noiseVolume=params>>>12&15;noiseEnvelope=params>>>8&7;
        noiseState=(val&8)!=0?0x7f:0x7fff;
        noiseTicks=noiseLevel=0;
        if(noiseOn)startPsgStream();
        updatePsgStatus();
    }
    private void clockNoise(int elapsed){
        int ctrl=raw16(io,0x7c),ratio=ctrl&7;
        int period=(ratio==0?32:64*ratio)<<((ctrl>>>4)&15);
        final int feedback=(ctrl&8)!=0?0x60:0x6000;
        noiseTicks+=elapsed;
        while(noiseTicks>=period){
            noiseTicks-=period;
            noiseLevel=noiseState&1;
            noiseState=(noiseState>>>1)^(noiseLevel*feedback);
        }
    }
    private boolean waveWide(){return (io[0x70]&0x20)!=0;}
    private int waveBank(){return io[0x70]>>>6&1;}
    private int mappedWave(int bank,int nibble){
        return waveWide()?((bank<<5)+waveHeadAll+nibble)&63:
            (bank<<5)|((waveHeads[bank]+nibble)&31);
    }
    private void materializeWaveRam(){
        if((waveHeadAll|waveHeads[0]|waveHeads[1])==0)return;
        byte[] old=waveNibbles.clone();
        for(int n=0;n<64;n++)waveNibbles[n]=old[mappedWave(n>>>5,n&31)];
        waveHeadAll=waveHeads[0]=waveHeads[1]=0;
    }
    private int waveByte(int n){
        int bank=waveBank()^1;
        return (waveNibbles[mappedWave(bank,n*2)]<<4)|waveNibbles[mappedWave(bank,n*2+1)];
    }
    private void putWaveByte(int n,int v){
        int bank=waveBank()^1;
        waveNibbles[mappedWave(bank,n*2)]=(byte)(v>>>4&15);
        waveNibbles[mappedWave(bank,n*2+1)]=(byte)(v&15);
    }
    private void waveWrite(int off,int val,boolean lowLaneWritten){
        if((io[0x84]&0x80)==0)return;
        if(off==0x70){
            if(((val^io[0x70])&0x20)!=0)materializeWaveRam();
            put16(io,off,val&0xe0);
            if((val&0x80)==0){waveOn=false;updatePsgStatus();}
            return;
        }
        if(off==0x72){
            put16(io,off,val&0xe0ff);
            if(lowLaneWritten)waveLength=256-(val&255);
            return;
        }
        if(psgLengthEnableClock(off,val)&&waveLength>0&&--waveLength==0){
            waveOn=false;updatePsgStatus();
        }
        put16(io,off,val&0x47ff);
        if((val&0x8000)==0)return;
        if(waveLength==0)waveLength=psgTriggeredLength(256,val);
        waveOn=(io[0x70]&0x80)!=0;
        waveTicks=0;waveLevel=waveNibbles[mappedWave(waveBank(),0)];
        if(waveOn)startPsgStream();
        updatePsgStatus();
    }
    private void clockWave(int elapsed){
        final int period=8*(2048-(raw16(io,0x74)&2047)),bank=waveBank();
        waveTicks+=elapsed;
        int steps=waveTicks/period;
        if(steps==0)return;
        waveTicks%=period;
        waveLevel=waveNibbles[mappedWave(bank,steps-1)];
        if(waveWide())waveHeadAll=(waveHeadAll+steps)&63;
        else waveHeads[bank]=(waveHeads[bank]+steps)&31;
    }
    private void enqueueAudio(int mix){
        synchronized(audio){if(pcmHead-pcmTail<audio.length)
            audio[pcmHead++&(audio.length-1)]=Math.max(-32768,Math.min(32767,mix));}
    }
    private void clockSquareSequencer(){
        for(int ch=0;ch<2;ch++){
            if((psgSequencer&1)==0&&squareOn[ch]&&(raw16(io,SQUARE_FREQ[ch])&0x4000)!=0&&squareLength[ch]>0){
                if(--squareLength[ch]==0){squareOn[ch]=false;updatePsgStatus();}
            }
            if(psgSequencer==7&&squareOn[ch]&&squareEnvelope[ch]>0&&--squareEnvelope[ch]==0){
                int params=raw16(io,SQUARE_PARAMS[ch]),next=squareVolume[ch]+((params&0x800)!=0?1:-1);
                squareEnvelope[ch]=params>>>8&7;
                if(next>=0&&next<=15)squareVolume[ch]=next;
            }
        }
        if(waveOn&&(psgSequencer&1)==0&&(raw16(io,0x74)&0x4000)!=0&&waveLength>0&&--waveLength==0){
            waveOn=false;updatePsgStatus();
        }
        if(noiseOn){
            if((psgSequencer&1)==0&&(raw16(io,0x7c)&0x4000)!=0&&noiseLength>0&&--noiseLength==0){
                noiseOn=false;updatePsgStatus();
            }
            if(psgSequencer==7&&noiseEnvelope>0&&--noiseEnvelope==0){
                int params=raw16(io,0x78),next=noiseVolume+((params&0x800)!=0?1:-1);
                noiseEnvelope=params>>>8&7;
                if(next>=0&&next<=15)noiseVolume=next;
            }
        }
        if(psgSequencer==2||psgSequencer==6)clockSweep();
        psgSequencer=(psgSequencer+1)&7;
    }
    private void advanceSquare(int n){
        if(!psgStream)return; // keep simple timer-clocked Direct Sound unchanged
        while(n>0){
            int slice=Math.min(n,512-psgSampleTicks);
            n-=slice;psgSampleTicks+=slice;
            for(int ch=0;ch<2;ch++)if(squareOn[ch]){
                int ticks=16*(2048-(raw16(io,SQUARE_FREQ[ch])&2047));
                squareTicks[ch]+=slice;
                squarePhase[ch]=(squarePhase[ch]+squareTicks[ch]/ticks)&7;
                squareTicks[ch]%=ticks;
            }
            if(waveOn)clockWave(slice);
            if(noiseOn)clockNoise(slice);
            if(psgSampleTicks!=512)continue;
            psgSampleTicks=0;
            if(++psgSamplesToSequencer==64){psgSamplesToSequencer=0;clockSquareSequencer();}
            int lr=raw16(io,0x80),ctrl=raw16(io,0x82),left=0,right=0;
            int ratio=ctrl&3,psgGain=ratio==3?0:1<<ratio;
            for(int ch=0;ch<2;ch++){
                int sample=scaleDirectSound(heldPcm[ch],ctrl,ch);
                if((ctrl&(0x100<<(4*ch)))!=0)right+=sample;
                if((ctrl&(0x200<<(4*ch)))!=0)left+=sample;
                if(!squareOn[ch])continue;
                int duty=raw16(io,SQUARE_PARAMS[ch])>>>6&3;
                int amplitude=squareVolume[ch]*psgGain*16;
                if(((SQUARE_DUTY[duty]>>>squarePhase[ch])&1)==0)amplitude=-amplitude;
                if((lr&(0x100<<ch))!=0)right+=amplitude*((lr&7)+1);
                if((lr&(0x1000<<ch))!=0)left+=amplitude*(((lr>>>4)&7)+1);
            }
            if(waveOn){
                int v=raw16(io,0x72),scale=(v&0x8000)!=0?3:WAVE_VOLUME[v>>>13&3];
                int amplitude=(waveLevel*2-15)*scale*psgGain*4;
                if((lr&0x400)!=0)right+=amplitude*((lr&7)+1);
                if((lr&0x4000)!=0)left+=amplitude*(((lr>>>4)&7)+1);
            }
            if(noiseOn){
                int amplitude=(noiseLevel!=0?1:-1)*noiseVolume*psgGain*16;
                if((lr&0x800)!=0)right+=amplitude*((lr&7)+1);
                if((lr&0x8000)!=0)left+=amplitude*(((lr>>>4)&7)+1);
            }
            enqueueAudio(foldAudioBuses(left,right));
        }
    }
    private static int scaleDirectSound(int sample,int sound,int fifo){
        // SOUNDCNT_H bits 2/3 set full gain for FIFO A/B independently.
        return sample*((sound&(4<<fifo))!=0?128:64);
    }
    public int audioRate(){
        return psgStream?PSG_RATE:timerAudioRate(raw16(io,0x82));
    }
    private int timerAudioRate(int sound){
        int timer=(sound&0x300)!=0?(sound>>>10)&1:(sound>>>14)&1;
        int ctrl=io[0x102+timer*4]&255,count=65536-raw16(io,0x100+timer*4);
        if(timer==1&&(ctrl&4)!=0){
            // TM1 count-up uses TM0 overflows, independent of the low two
            // bits of TM1. Keep the complete period before rounding.
            long period=(long)count*(65536-raw16(io,0x100))*timerDivider(io[0x102]&255);
            return (int)(16_777_216L/period);
        }
        return 16_777_216/(count*timerDivider(ctrl));
    }
    public int drainAudio(short[] into){
        synchronized(audio){int n=0;while(n<into.length&&pcmHead!=pcmTail)
            into[n++]=(short)audio[pcmTail++&(audio.length-1)];return n;}
    }
    private void overflow(int t){
        timers[t]=raw16(io,0x100+t*4);
        if((io[0x102+t*4]&64)!=0)flag(3+t);
        // Power-off stops sampling and new FIFO DMA requests, not the
        // overflow itself, cascades, or the already queued/held samples.
        if(t<2&&(io[0x84]&0x80)!=0)sampleDirectFifos(t);
        if(t<3&&(io[0x106+t*4]&132)==132){if(++timers[t+1]==65536)overflow(t+1);}
    }
    private void sampleDirectFifos(int t){
        int sound=raw16(io,0x82),left=0,right=0;
        boolean sampled=false;
        for(int ch=0;ch<2;ch++){
            int shift=ch*4;
            if((sound&(0x300<<shift))==0||t!=((sound>>>(10+shift))&1))continue;
            // Observe low water before promoting a word. Newly supplied
            // DMA data is not available to the sample at this same overflow.
            boolean request=afHead[ch]-afTail[ch]<4;
            int v=popFifoSample(ch);
            heldPcm[ch]=v;
            if(request)fillAudioDma(ch);
            int scaled=scaleDirectSound(v,sound,ch);
            if((sound&(0x100<<shift))!=0)right+=scaled;
            if((sound&(0x200<<shift))!=0)left+=scaled;
            sampled=true;
        }
        if(sampled&&!psgStream)enqueueAudio(foldAudioBuses(left,right));
    }
    private int foldAudioBuses(int left,int right){
        return (clipDirectBus(left)+clipDirectBus(right))/2;
    }
    // Each physical output has its own DAC, before the host mono fold.
    private int clipDirectBus(int mix){
        // The Direct Sound DAC ignores bit zero of the bias register.
        int bias=raw16(io,0x88)&0x3fe;
        return Math.max(-bias*32,Math.min((0x3ff-bias)*32,mix));
    }
    // Keep the logic-only cycle entry point used by the audio oracle.
    private void advance(int n){advance(n,null);}
    private void advance(int n,int[] raster){
        final int initialFrame=serial;
        while(n>0){
            int slice=nextDeviceWindow(n);
            if(timedRamDma!=null){
                long start=timedRamDma.now();
                timedRamDma.before(start+slice,timedRamBus);
                advanceDevices(slice,raster,initialFrame);
                timedRamDma.through(start+slice,timedRamBus);
            }else advanceDevices(slice,raster,initialFrame);
            n-=slice;
        }
    }
    private int nextDeviceWindow(int n){
        int pos=cycle%LINE;
        int edge=pos<1006?1006-pos:LINE-pos;
        int slice=Math.min(n,edge);
        if(psgStream)slice=Math.min(slice,512-psgSampleTicks);
        for(int i=0;i<4;i++){
            int ctl=io[0x102+4*i]&255;
            if((ctl&128)==0||(i>0&&(ctl&4)!=0))continue;
            int untilOverflow=(65536-timers[i])*timerDivider(ctl)-timerTicks[i];
            slice=Math.min(slice,Math.max(1,untilOverflow));
        }
        if(timedRamDma!=null)slice=(int)Math.min(slice,timedRamDma.nextDeadline()-timedRamDma.now());
        return slice;
    }
    private static int timerDivider(int ctl){
        int rate=ctl&3;
        return rate==0?1:rate==1?64:rate==2?256:1024;
    }
    // Input span ends no later than the first timer, PSG or PPU event.
    // Same-cycle order retains timer (including cascades), PSG, then PPU.
    private void advanceDevices(int n,int[] raster,int initialFrame){
        int old=cycle,after=old+n;
        cycle=after%FRAME;
        if(eepromBusyCycles!=0)eepromBusyCycles=Math.max(0,eepromBusyCycles-n);
        for(int i=0;i<4;i++) {
            int ctl=io[0x102+4*i]&255;if((ctl&128)==0||(i>0&&(ctl&4)!=0))continue;
            int div=timerDivider(ctl);
            timerTicks[i]+=n;
            while(timerTicks[i]>=div){timerTicks[i]-=div;if(++timers[i]==65536)overflow(i);}
        }
        advanceSquare(n);
        while(old<after){
            int y=old/LINE,lineNo=y%228,split=y*LINE+1006,end=(y+1)*LINE;
            if(old<split&&after>=split){
                if(lineNo<H&&raster!=null&&serial==initialFrame){
                    int line=lineNo*RASTER_FIELDS;
                    for(int bg=0;bg<4;bg++){
                        int offset=16+4*bg;
                        raster[line+bg]=(raw16(io,offset)&511)|((raw16(io,offset+2)&511)<<9);
                    }
                    // Bits 0..1 are sample status, 2..17 the backdrop,
                    // 18..25 the BG priorities, 26 the bitmap page, 27..28 affine wrap,
                    // 29..30 rectangular windows, and 31 effective OBJ window.
                    int priorities=0,charBases=0,mapBases=0,bgSizes=0,bgColorDepth=0,bgMosaicEnable=0;
                    for(int bg=0;bg<4;bg++){
                        int config=io[8+bg*2]&255;
                        priorities|=(config&3)<<(bg*2);
                        charBases|=((config>>>2)&3)<<(bg*2);
                        bgColorDepth|=(config>>>7)<<bg;
                        bgMosaicEnable|=((config>>>6)&1)<<bg;
                        int configHigh=io[9+bg*2]&255;
                        mapBases|=(configHigh&31)<<(bg*5);
                        bgSizes|=(configHigh>>>6)<<(bg*2);
                    }
                    // Green Swap in bit 0, map bases in 1..20, BG sizes in
                    // 21..28, OBJ mapping in 29, enable in 30, bitmap tile floor in 31.
                    int objMapping=(io[0]&64)!=0?OBJ_MAPPING_SAMPLE:0;
                    int objEnable=(io[1]&0x10)!=0?OBJ_ENABLE_SAMPLE:0;
                    int objFloor=(io[0]&7)>=3?OBJ_BITMAP_FLOOR:0;
                    raster[line+GREEN_MAP_SAMPLE]=objFloor|objEnable|objMapping|(bgSizes<<21)|(mapBases<<1)|(io[2]&1);
                    int bitmapPage=(io[0]&16)!=0?BITMAP_PAGE_BIT:0;
                    int wrap=((io[0x0d]>>>5)&1)|(((io[0x0f]>>>5)&1)<<1);
                    int objWindow=(io[1]&0x90)==0x90?OBJ_WINDOW_SAMPLE:0;
                    raster[line+DISPLAY_SAMPLE]=objWindow|((io[1]&0x60)<<24)|bitmapPage|(wrap*AFFINE_WRAP_BIT)|(priorities<<18)|(raw16(palette,0)<<2)|(1+((io[0]>>>7)&1));
                    if(raster==activeRaster)paletteRowsSampled=lineNo+1;
                    raster[line+WINDOW_SAMPLE]=raw16(io,0x40)|(raw16(io,0x42)<<16);
                    raster[line+VERTICAL_WINDOW_SAMPLE]=raw16(io,0x44)|(raw16(io,0x46)<<16);
                    raster[line+BLEND_SAMPLE]=raw16(io,0x50)|(raw16(io,0x52)<<16);
                    // Low 5 bits remain BLDY. The four 6-bit compositing
                    // masks are independent of rectangle bounds.
                    raster[line+BLEND_SAMPLE+1]=(io[0x54]&31)|(currentWindowMasks()<<5);
                    // Bits 0..7: horizontal mosaic; 8..15: character bases;
                    // 16..19: text BG color depth; 20..23: BG vertical mosaic;
                    // 24..27: OBJ vertical mosaic; 28..31: BGCNT mosaic enables.
                    raster[line+MOSAIC_CHAR_SAMPLE]=(bgMosaicEnable<<28)|((io[0x4d]&0xf0)<<20)|((io[0x4c]&0xf0)<<16)|(bgColorDepth<<16)|(charBases<<8)|(io[0x4d]&15)|((io[0x4c]&15)<<4);
                    if(lineNo==0)seedBackgroundEnable();
                    int backgroundMask=0;
                    for(int bg=0;bg<4;bg++)if(bgEnablePhase[bg]==BG_ACTIVE)backgroundMask|=1<<bg;
                    // Bits 0..3: BG enable, 4..6: mode, 7: comparison budget.
                    raster[line+BG_ENABLE_SAMPLE]=backgroundMask|((io[0]&7)<<4)|
                        (stockWholeObjBudget&&(io[0]&32)!=0?STOCK_OBJ_HBLANK_FREE:0);
                    boolean drawing=(io[0]&128)==0;
                    for(int bg=0;bg<2;bg++){
                        int off=0x20+16*bg,p=line+AFFINE_SAMPLE+bg*3,at=AFFINE_CURSOR+bg*2;
                        raster[p]=raster[at];
                        raster[p+1]=raster[at+1];
                        raster[p+2]=raw16(io,off)|(raw16(io,off+4)<<16);
                        // Advance the internal reference *before* DMA.
                        // A HBlank reference write replaces the next origin.
                        // Mode 0 uses text BGs only; merely keeping the BG2/3
                        // enable bits set does not clock their affine references.
                        if(drawing&&(io[0]&7)!=0&&(backgroundMask&(4<<bg))!=0){
                            raster[at]=signedReference(raster[at]+(short)raw16(io,off+2));
                            raster[at+1]=signedReference(raster[at+1]+(short)raw16(io,off+6));
                        }
                    }
                    if(drawing)for(int bg=0;bg<4;bg++)
                        if(bgEnablePhase[bg]!=0&&bgEnablePhase[bg]<BG_ACTIVE)bgEnablePhase[bg]++;
                }
                if((io[4]&16)!=0)flag(1);
                if(lineNo<H)timedDma(2);
                displayDma(lineNo);
            }
            if(after>=end){
                int next=(lineNo+1)%228;
                if(next==H){
                    // Finish deferred composition before anything in VBlank
                    // can modify its backing display state. Publish at wrap.
                    if(raster!=null&&raster==activeRaster&&serial==initialFrame&&raster[VISIBLE_COMPLETE]==0){
                        if(completedVisible==null)completedVisible=new int[W*H];
                        renderInto(raster,completedVisible);
                        raster[VISIBLE_COMPLETE]=1;
                    }
                    if((io[4]&8)!=0)flag(0);
                    timedDma(1);
                }
                if(next==(io[5]&255)&&(io[4]&32)!=0)flag(2);
                if(next==0)serial++;
            }
            old=end;
        }
    }
    private static int argb(int c){
        int r=c&31,g=(c>>>5)&31,b=(c>>>10)&31;
        return 0xff000000|(((r<<3)|(r>>>2))<<16)|(((g<<3)|(g>>>2))<<8)|(b<<3)|(b>>>2);
    }
    private void pixel(int x,int y,int color,int p){
        if(x<0||x>=W||y<0||y>=H)return;int i=y*W+x;
        int layer=(p&15)-1;
        if(windowed&&(windows[i]&(1<<layer))==0)return;
        if(p<priority[i]){
            if(effects){bottomPri[i]=priority[i];bottomColor[i]=drawPixels[i];}
            priority[i]=p;drawPixels[i]=color;
        }else if(effects&&p<bottomPri[i]){
            bottomPri[i]=p;bottomColor[i]=color;
        }
    }
    private static boolean windowRange(int pos,int bounds){
        int first=bounds>>>8,last=bounds&255;
        return first<=last?pos>=first&&pos<last:pos>=first||pos<last;
    }
    private int currentWindowMasks(){
        return (io[0x48]&63)|((io[0x49]&63)<<6)|((io[0x4a]&63)<<12)|((io[0x4b]&63)<<18);
    }
    private static int lineWindowMasks(int[] raster,int line,int fallback){
        if(raster==null||(raster[line+DISPLAY_SAMPLE]&3)==0)return fallback;
        return raster[line+BLEND_SAMPLE+1]>>>5;
    }
    private static int rectangleEnable(int ctrl,int[] raster,int line){
        int sample=raster==null?0:raster[line+DISPLAY_SAMPLE];
        return (sample&3)==0?ctrl&0x6000:(sample>>>16)&0x6000;
    }
    private static boolean objectWindowEnable(int ctrl,int[] raster,int line){
        int sample=raster==null?0:raster[line+DISPLAY_SAMPLE];
        return (sample&3)==0?(ctrl&0x9000)==0x9000:(sample&OBJ_WINDOW_SAMPLE)!=0;
    }
    private static boolean objectPlaneEnable(int ctrl,int[] raster,int line){
        int sample=raster==null?0:raster[line+DISPLAY_SAMPLE];
        return (sample&3)==0?(ctrl&0x1000)!=0:(raster[line+GREEN_MAP_SAMPLE]&OBJ_ENABLE_SAMPLE)!=0;
    }
    private void defineWindows(int ctrl,int[] raster){
        int horizontal=raw16(io,0x40)|(raw16(io,0x42)<<16),
            vertical=raw16(io,0x44)|(raw16(io,0x46)<<16);
        int fixedMasks=currentWindowMasks();
        for(int y=0;y<H;y++){
            int line=y*RASTER_FIELDS,masks=lineWindowMasks(raster,line,fixedMasks);
            int enable=rectangleEnable(ctrl,raster,line);
            if(enable==0&&!objectWindowEnable(ctrl,raster,line)){
                // No window active: layers and effects are unrestricted.
                Arrays.fill(windows,y*W,(y+1)*W,(byte)63);
                continue;
            }
            int widths=raster==null||(raster[line+DISPLAY_SAMPLE]&3)==0?
                horizontal:raster[line+WINDOW_SAMPLE];
            int heights=raster==null||(raster[line+DISPLAY_SAMPLE]&3)==0?
                vertical:raster[line+VERTICAL_WINDOW_SAMPLE];
            int x0=widths&65535,x1=widths>>>16,y0=heights&65535,y1=heights>>>16;
            boolean v0=(enable&0x2000)!=0&&windowRange(y,y0),
                v1=(enable&0x4000)!=0&&windowRange(y,y1);
            for(int x=0;x<W;x++)
                windows[y*W+x]=(byte)(v0&&windowRange(x,x0)?(masks&63)|RECTANGULAR_WINDOW:
                    v1&&windowRange(x,x1)?((masks>>>6)&63)|RECTANGULAR_WINDOW:(masks>>>12)&63);
        }
    }
    private static int effect(int c,int d,int a,int b){
        int out=0;
        for(int shift=0;shift<=10;shift+=5)
            out|=Math.min(31,(((c>>shift&31)*a+(d>>shift&31)*b)>>4))<<shift;
        return out;
    }
    private static int brightness(int c,int v,boolean light){
        int out=0;
        for(int shift=0;shift<=10;shift+=5){
            int original=c>>shift&31;
            int component=light?original+(((31-original)*v)>>4):original-((original*v)>>4);
            out|=component<<shift;
        }
        return out;
    }
    private static int layerOf(int p){return p==99?5:(p&15)==0?4:(p&15)-1;}
    private static boolean usesColorEffects(int blend){return (blend&0x3f80)!=0;}
    private void seedBackgroundEnable(){
        for(int bg=0;bg<4;bg++)bgEnablePhase[bg]=(byte)((io[1]&(1<<bg))!=0?BG_ACTIVE:0);
    }
    private void writeBackgroundEnable(int ctrl){
        boolean beforeFirstRow=paletteRowsSampled==0;
        if(activeRaster.length>VISIBLE_COMPLETE&&activeRaster[VISIBLE_COMPLETE]!=0)return; // next frame seeds from DISPCNT
        for(int bg=0;bg<4;bg++){
            int phase=bgEnablePhase[bg];
            if((ctrl&(0x100<<bg))==0){
                if(beforeFirstRow||phase>0&&phase<BG_ACTIVE)bgEnablePhase[bg]=0;
                else if(phase==BG_ACTIVE)bgEnablePhase[bg]=-2;
            }else if(phase<=0){
                // Re-enabling during short drain resumes the active state.
                bgEnablePhase[bg]=(byte)(beforeFirstRow||phase<0?BG_ACTIVE:(ctrl&7)>2?2:1);
            }
        }
    }
    private static int backgroundMask(int ctrl,int[] raster,int line){
        return raster==null||(raster[line+DISPLAY_SAMPLE]&3)==0?
            (ctrl>>>8)&15:raster[line+BG_ENABLE_SAMPLE]&15;
    }
    private static int backgroundMode(int ctrl,int[] raster,int line){
        return raster==null||(raster[line+DISPLAY_SAMPLE]&3)==0?
            ctrl&7:(raster[line+BG_ENABLE_SAMPLE]>>>4)&7;
    }
    private static boolean forcedBlank(int ctrl,int[] raster,int y){
        int sample=raster==null?0:raster[y*RASTER_FIELDS+DISPLAY_SAMPLE]&3;
        return sample==0?(ctrl&128)!=0:sample==2;
    }
    private void publishVisible(int[] raster){
        if(raster==null)return;
        if(raster[VISIBLE_COMPLETE]!=0)System.arraycopy(completedVisible,0,rgb,0,rgb.length);
        else render(raster); // Diagnostic/resumed step began after entry to VBlank.
    }
    void render(){render(null);}
    private void render(int[] raster){renderInto(raster,rgb);}
    private void renderInto(int[] raster,int[] target){
        drawPixels=target;
        try{compose(raster);}finally{drawPixels=null;}
    }
    private void compose(int[] raster){
        int ctrl=raw16(io,0),mode=ctrl&7,back=raw16(palette,0);
        if((ctrl&128)!=0){
            int y=0;
            while(y<H&&forcedBlank(ctrl,raster,y))y++;
            if(y==H){Arrays.fill(drawPixels,-1);return;}
        }
        boolean objectWindow=raster==null&&objectWindowEnable(ctrl,null,0);
        boolean sprites=raster==null&&objectPlaneEnable(ctrl,null,0);
        windowed=raster==null&&(ctrl&0x6000)!=0;
        if(raster!=null)for(int y=0;y<H&&!(objectWindow&&windowed&&sprites);y++){
            int line=y*RASTER_FIELDS;
            objectWindow|=objectWindowEnable(ctrl,raster,line);
            sprites|=objectPlaneEnable(ctrl,raster,line);
            windowed|=rectangleEnable(ctrl,raster,line)!=0;
        }
        windowed|=objectWindow;
        if(windowed){
            defineWindows(ctrl,raster);
            if(objectWindow)objects(ctrl,mode,true,raster);
        }
        int fixedBlend=raw16(io,0x50)|(raw16(io,0x52)<<16),fixedY=io[0x54]&31;
        effects=raster==null&&usesColorEffects(fixedBlend);
        if(raster!=null)for(int y=0;y<H&&!effects;y++)effects=usesColorEffects(raster[y*RASTER_FIELDS+BLEND_SAMPLE]);
        Arrays.fill(drawPixels,back);Arrays.fill(priority,99);
        if(effects){Arrays.fill(bottomPri,99);Arrays.fill(bottomColor,back);}
        // Decode each row using its own sampled mode, not the mode at
        // the end of the frame. One BG can change renderer (e.g. BG2
        // text to bitmap) with its enable and priority bits unchanged.
        int text=0,tiledAffine=0,bitmapLayers=0;
        for(int y=0;y<H;y++){
            int line=y*RASTER_FIELDS,enabled=backgroundMask(ctrl,raster,line);
            int rowMode=backgroundMode(ctrl,raster,line);
            if(rowMode<=1)text|=enabled&(rowMode==0?15:3);
            if(rowMode==1||rowMode==2)tiledAffine|=enabled&(rowMode==1?4:12);
            if(rowMode>=3&&rowMode<=5)bitmapLayers|=enabled&4;
        }
        for(int bg=0;bg<4;bg++)if((text&(1<<bg))!=0)tiles(ctrl,bg,raster);
        if((tiledAffine&4)!=0)affine(ctrl,2,raster);
        if((tiledAffine&8)!=0)affine(ctrl,3,raster);
        if(bitmapLayers!=0)bitmap(ctrl,raster);
        if(sprites){Arrays.fill(objPri,99);Arrays.fill(objColor,0);objects(ctrl,mode,false,raster);}
        int fixedMosaic=io[0x4d]&15;
        for(int y=0;y<H;y++){
            int sample=y*RASTER_FIELDS+BLEND_SAMPLE,blend=raster==null?fixedBlend:raster[sample];
            int displaySample=raster==null?0:raster[y*RASTER_FIELDS+DISPLAY_SAMPLE];
            int rowBack=(displaySample&3)==0?back:(displaySample>>>2)&65535;
            int style=(blend>>>6)&3,fa=Math.min(16,(blend>>>16)&31),fb=Math.min(16,(blend>>>24)&31);
            int fy=Math.min(16,raster==null?fixedY:raster[sample+1]&31);
            boolean colorFx=usesColorEffects(blend);
            int held=0,heldPriority=99,objMosaicH=1+(raster==null?fixedMosaic:raster[y*RASTER_FIELDS+MOSAIC_CHAR_SAMPLE]&15);
            for(int i=y*W,x=0;x<W;i++,x++){
                int top=priority[i],c=drawPixels[i],other=effects?bottomPri[i]:99,d=effects?bottomColor[i]:back;
                boolean semi=false;
                if(sprites){
                    int current=objColor[i],currentPriority=objPri[i];
                    // Horizontal OBJ mosaic operates on the resolved layer.
                    // A window hides the output, not the contents of the latch.
                    if(((held&current)&OBJ_MOSAIC)==0||currentPriority<heldPriority||x%objMosaicH==0){
                        held=current;heldPriority=currentPriority;
                    }
                    if((held&OBJ_OPAQUE)!=0&&(!windowed||(windows[i]&16)!=0)){
                        if(heldPriority<top){other=top;d=c;top=heldPriority;c=held&32767;semi=(held&OBJ_ALPHA)!=0;}
                        else if(heldPriority<other){other=heldPriority;d=held&32767;}
                    }
                }
                // Resolve backdrop after layer selection for both the visible
                // color and the second blend target; this preserves transparency.
                if(top==99)c=rowBack;
                if(other==99)d=rowBack;
                if(colorFx&&(!windowed||(windows[i]&32)!=0)){
                    boolean first=(blend&(1<<layerOf(top)))!=0,second=(blend&(256<<layerOf(other)))!=0;
                    if((semi||style==1&&first)&&second)c=effect(c,d,fa,fb);
                    // A semi-transparent OBJ forces alpha only with an eligible
                    // second pixel. Otherwise it can still be a brightness target.
                    else if(first&&style>=2)c=brightness(c,fy,style==2);
                }
                drawPixels[i]=argb(c);
            }
        }
        // Post-composition operation. HBlank DMA changes the next line;
        // writes during drawing are still represented by one sample per line.
        for(int y=0;y<H;y++){
            // Forced blank is white output, not a layer or a blend input.
            // Use the scanline sample instead of the final blank state.
            if(forcedBlank(ctrl,raster,y)){Arrays.fill(drawPixels,y*W,(y+1)*W,-1);continue;}
            if(!(raster==null?(io[2]&1)!=0:(raster[y*RASTER_FIELDS+GREEN_MAP_SAMPLE]&1)!=0))continue;
            for(int i=y*W;i<(y+1)*W;i+=2){
                int swap=(drawPixels[i]^drawPixels[i+1])&0x0000ff00;
                drawPixels[i]^=swap;drawPixels[i+1]^=swap;
            }
        }
    }
    private int bgMosaicSize(int cfg,int bg,int[] raster,int y,boolean vertical){
        int line=y*RASTER_FIELDS;
        if(raster==null||(raster[line+DISPLAY_SAMPLE]&3)==0)
            return (cfg&64)==0?1:1+((io[0x4c]>>>(vertical?4:0))&15);
        int sample=raster[line+MOSAIC_CHAR_SAMPLE];
        return (sample&(1<<(28+bg)))==0?1:1+((sample>>>(vertical?20:4))&15);
    }
    private static int mosaicAnchor(int at,int size){return size==1?at:at-at%size;}
    private static int signedReference(int value){return (value<<4)>>4;}
    private int affineReference(int off){return signedReference(raw16(io,off)|(raw16(io,off+2)<<16));}
    private static int bgRenderPriority(int cfg,int bg,int[] raster,int y){
        int display=raster==null?0:raster[y*RASTER_FIELDS+DISPLAY_SAMPLE];
        int priority=(display&3)==0?cfg&3:(display>>>(18+2*bg))&3;
        return (priority<<4)+bg+1;
    }
    private void bitmap(int ctrl,int[] raster){
        int dx=raw16(io,0x20)|(raw16(io,0x24)<<16),pb=(short)raw16(io,0x22),pd=(short)raw16(io,0x26);
        int cfg=raw16(io,12),ox=affineReference(0x28),oy=affineReference(0x2c);
        for(int y=0;y<H;y++){
            int row=y*RASTER_FIELDS,rowMode=backgroundMode(ctrl,raster,row);
            if(rowMode<3||rowMode>5||(backgroundMask(ctrl,raster,row)&4)==0)continue;
            int mh=bgMosaicSize(cfg,2,raster,y,false),mv=bgMosaicSize(cfg,2,raster,y,true);
            int display=raster==null?0:raster[row+DISPLAY_SAMPLE];
            boolean secondPage=(display&3)==0?(ctrl&16)!=0:(display&BITMAP_PAGE_BIT)!=0;
            int width=rowMode==5?160:240,height=rowMode==5?128:160;
            int page=rowMode!=3&&secondPage?0xa000:0,p=bgRenderPriority(cfg,2,raster,y);
            int sy=mosaicAnchor(y,mv),line=sy*RASTER_FIELDS+AFFINE_SAMPLE;
            int ix=raster==null?ox+sy*pb:raster[line],iy=raster==null?oy+sy*pd:raster[line+1];
            int step=raster==null?dx:raster[y*RASTER_FIELDS+AFFINE_SAMPLE+2],pa=(short)step,pc=step>>16;
            byte[] colors=layerPalette(raster,y);
            byte[][] video=layerVideo(raster,y);
            for(int x=0;x<W;x++,ix+=pa,iy+=pc){
                int phase=mh==1?0:x%mh;
                int u=(ix-phase*pa)>>8,v=(iy-phase*pc)>>8;
                // Bitmap BG2 is transparent outside its dimensions, even
                // when the overflow flag would wrap a tiled affine BG.
                if(u<0||u>=width||v<0||v>=height)continue;
                int pos=v*width+u,c;
                if(rowMode==4){
                    int index=videoByte(video,page+pos);
                    if(index==0)continue;
                    c=raw16(colors,index*2);
                }else c=videoHalf(video,page+pos*2);
                pixel(x,y,c,p);
            }
        }
    }
    private static int bgSizeField(int cfg,int bg,int[] raster,int y){
        int line=y*RASTER_FIELDS;
        return raster!=null&&(raster[line+DISPLAY_SAMPLE]&3)!=0?
            (raster[line+GREEN_MAP_SAMPLE]>>>(21+2*bg))&3:cfg>>>14;
    }
    private static int bgMapOffset(int cfg,int bg,int[] raster,int y){
        int line=y*RASTER_FIELDS;
        int base=raster!=null&&(raster[line+DISPLAY_SAMPLE]&3)!=0?
            raster[line+GREEN_MAP_SAMPLE]>>>(1+5*bg)&31:cfg>>>8&31;
        return base*0x800;
    }
    private static int bgCharacterOffset(int cfg,int bg,int[] raster,int y){
        int line=y*RASTER_FIELDS;
        int selector=raster!=null&&(raster[line+DISPLAY_SAMPLE]&3)!=0?
            (raster[line+MOSAIC_CHAR_SAMPLE]>>>(8+2*bg))&3:(cfg>>>2)&3;
        return selector*0x4000;
    }
    private void tiles(int ctrl,int bg,int[] raster) {
        int cfg=raw16(io,8+2*bg);
        int h=raw16(io,16+4*bg)&511,v=raw16(io,18+4*bg)&511;
        for(int y=0;y<H;y++){
            int rowMode=backgroundMode(ctrl,raster,y*RASTER_FIELDS);
            if(rowMode!=0&&(rowMode!=1||bg>=2))continue;
            if((backgroundMask(ctrl,raster,y*RASTER_FIELDS)&(1<<bg))==0)continue;
            int mh=bgMosaicSize(cfg,bg,raster,y,false),mv=bgMosaicSize(cfg,bg,raster,y,true);
            int line=y*RASTER_FIELDS,size=bgSizeField(cfg,bg,raster,y);
            int cols=(size&1)!=0?512:256,rows=(size&2)!=0?512:256;
            boolean sampled=raster!=null&&(raster[line+DISPLAY_SAMPLE]&3)!=0;
            boolean deep=sampled?(raster[line+MOSAIC_CHAR_SAMPLE]&(1<<(16+bg)))!=0:(cfg&128)!=0;
            int chr=bgCharacterOffset(cfg,bg,raster,y),screen=bgMapOffset(cfg,bg,raster,y),p=bgRenderPriority(cfg,bg,raster,y);
            int scroll=raster==null?h|(v<<9):raster[line+bg];
            int yy=(mosaicAnchor(y,mv)+(scroll>>>9))&(rows-1),sx=scroll&511;
            byte[] colors=layerPalette(raster,y);
            byte[][] video=layerVideo(raster,y);
            for(int x=0;x<W;x++){
                int xx=(mosaicAnchor(x,mh)+sx)&(cols-1);
                int page=(xx>>>8)+(yy>>>8)*(cols>>>8), idx=((yy&255)>>>3)*32+((xx&255)>>>3);
                // Text screen-map pages are linear in physical VRAM, up
                // to 0x117fe. The character aperture below is separate.
                int tile=videoHalf(video,screen+page*0x800+idx*2);
                int tx=xx&7,ty=yy&7;if((tile&1024)!=0)tx=7-tx;if((tile&2048)!=0)ty=7-ty;
                int a=chr+(tile&1023)*(deep?64:32)+ty*(deep?8:4)+(deep?tx:tx/2);
                // A text character outside the BG aperture supplies no
                // pixels; it neither wraps to BG tile zero nor reads OBJ.
                if(a>=0x10000)continue;
                int value=videoByte(video,a); if(!deep)value=(value>>((tx&1)*4))&15;
                if(value!=0){int index=deep?value:(tile>>>12)*16+value;pixel(x,y,raw16(colors,index*2),p);}
            }
        }
    }
    private void affine(int ctrl,int bg,int[] raster){
        int off=0x20+(bg-2)*0x10,cfg=raw16(io,8+bg*2);
        int dx=raw16(io,off)|(raw16(io,off+4)<<16),pb=(short)raw16(io,off+2),pd=(short)raw16(io,off+6);
        int ox=affineReference(off+8),oy=affineReference(off+12),sample=AFFINE_SAMPLE+(bg-2)*3;
        for(int y=0;y<H;y++){
            int rowMode=backgroundMode(ctrl,raster,y*RASTER_FIELDS);
            if(rowMode!=2&&(rowMode!=1||bg!=2))continue;
            if((backgroundMask(ctrl,raster,y*RASTER_FIELDS)&(1<<bg))==0)continue;
            int display=raster==null?0:raster[y*RASTER_FIELDS+DISPLAY_SAMPLE];
            boolean wrap=(display&3)==0?(cfg&0x2000)!=0:(display&(AFFINE_WRAP_BIT<<(bg-2)))!=0;
            int size=128<<bgSizeField(cfg,bg,raster,y);
            int mh=bgMosaicSize(cfg,bg,raster,y,false),mv=bgMosaicSize(cfg,bg,raster,y,true),
                p=bgRenderPriority(cfg,bg,raster,y),map=bgMapOffset(cfg,bg,raster,y),chr=bgCharacterOffset(cfg,bg,raster,y);
            int sy=mosaicAnchor(y,mv),line=sy*RASTER_FIELDS+sample;
            int ix=raster==null?ox+sy*pb:raster[line],iy=raster==null?oy+sy*pd:raster[line+1];
            int step=raster==null?dx:raster[y*RASTER_FIELDS+sample+2],pa=(short)step,pc=step>>16;
            byte[] colors=layerPalette(raster,y);
            byte[][] video=layerVideo(raster,y);
            for(int x=0;x<W;x++,ix+=pa,iy+=pc){
                int phase=mh==1?0:x%mh;
                int u=(ix-phase*pa)>>8,v=(iy-phase*pc)>>8;
                if(wrap){u&=size-1;v&=size-1;}
                else if(u<0||u>=size||v<0||v>=size)continue;
                // Affine screen maps are linear through physical VRAM. The
                // largest legal map ends at 0x137ff, even at screenblock 31.
                int tile=videoByte(video,map+(v>>>3)*(size>>>3)+(u>>>3));
                int c=videoByte(video,(chr+tile*64+(v&7)*8+(u&7))&65535);
                if(c!=0)pixel(x,y,raw16(colors,c*2),p);
            }
        }
    }
    private static final int[][] SW={{8,16,32,64},{16,32,32,64},{8,8,16,32}};
    private static final int[][] SH={{8,16,32,64},{8,8,16,32},{16,32,32,64}};
    private void objects(int ctrl,int mode,boolean maskOnly,int[] raster){
        if(raster==null||raster!=activeRaster||historicalOam==null){
            objectsInRows(ctrl,mode,maskOnly,raster,oam,0,H);
            return;
        }
        int first=0;
        while(first<oamRowsPreserved){
            byte[] attributes=historicalOam[first];
            int last=first+1;
            while(last<oamRowsPreserved&&historicalOam[last]==attributes)last++;
            objectsInRows(ctrl,mode,maskOnly,raster,attributes,first,last);
            first=last;
        }
        if(first<H)objectsInRows(ctrl,mode,maskOnly,raster,oam,first,H);
    }
    // Compatible only with the measured stock whole-sprite result, including
    // its invisible horizontal equality edge. Unsupported rows stay on
    // the ordinary renderer instead of imposing a speculative budget.
    private int stockObjCutoff(int ctrl,int[] raster,byte[] attributes,int y){
        int line=y*RASTER_FIELDS;
        int sampled=raster==null?0:raster[line+DISPLAY_SAMPLE]&3;
        int mode=sampled==0?ctrl&7:(raster[line+BG_ENABLE_SAMPLE]>>>4)&7;
        if(mode!=0||rectangleEnable(ctrl,raster,line)!=0||objectWindowEnable(ctrl,raster,line)||
            !objectPlaneEnable(ctrl,raster,line))return 128;
        boolean free=sampled==0?(ctrl&32)!=0:
            (raster[line+BG_ENABLE_SAMPLE]&STOCK_OBJ_HBLANK_FREE)!=0;
        int remaining=free?954:1210,cutoff=128;
        for(int i=0;i<128;i++){
            int a0=raw16(attributes,i*8),a1=raw16(attributes,i*8+2);
            boolean affine=(a0&0x100)!=0;
            if(!affine&&(a0&0x200)!=0)continue;
            int shape=a0>>>14;
            if(shape>=3)return 128;
            int size=a1>>>14,scale=affine&&(a0&0x200)!=0?2:1;
            int bw=SW[shape][size]*scale,bh=SH[shape][size]*scale;
            int x=a1&511,dy=(y-(a0&255))&255;
            if(dy>=bh||(x>=W&&x+bw<512))continue;
            // Budget has not been proved for indexed 8-bit, OBJ-window,
            // semi-transparent, prohibited or mosaicked participants.
            if((a0&0x3c00)!=0)return 128;
            if(cutoff==128){
                remaining-=affine?10+2*bw:bw;
                if(remaining<=0)cutoff=i+1;
            }
        }
        return cutoff;
    }
    private void objectsInRows(int ctrl,int mode,boolean maskOnly,int[] raster,byte[] attributes,int first,int last){
        int[] cutoffs=null;
        if(stockWholeObjBudget&&!maskOnly){
            cutoffs=new int[last-first];
            for(int y=first;y<last;y++)cutoffs[y-first]=stockObjCutoff(ctrl,raster,attributes,y);
        }
        int fixedHeight=1+((io[0x4d]>>>4)&15);
        int fixedMasks=maskOnly?currentWindowMasks():0;
        for(int i=0;i<128;i++){
            int a0=raw16(attributes,i*8),a1=raw16(attributes,i*8+2),a2=raw16(attributes,i*8+4),shape=a0>>>14;
            boolean rot=(a0&0x100)!=0,doubled=rot&&(a0&0x200)!=0;
            int objMode=(a0>>>10)&3;
            if(shape>=3||!rot&&(a0&0x200)!=0||objMode==3||(maskOnly&&objMode!=2)||
                (!maskOnly&&objMode==2&&(ctrl&0x8000)==0))continue;
            int s=a1>>>14,w=SW[shape][s],h=SH[shape][s];
            int bw=doubled?w*2:w,bh=doubled?h*2:h,ox=a1&511,oy=a0&255;
            if(ox>=256)ox-=512;if(oy+bh>256)oy-=256;
            if(ox>=W||oy>=last||ox+bw<=0||oy+bh<=first)continue;
            int matrix=((a1>>>9)&31)*32+6;
            int a=(short)raw16(attributes,matrix),b=(short)raw16(attributes,matrix+8),
                cMat=(short)raw16(attributes,matrix+16),d=(short)raw16(attributes,matrix+24);
            int base=a2&1023,prio=((a2>>>10&3)<<4);boolean deep=(a0&8192)!=0;
            for(int y=Math.max(0,first-oy),ys=Math.min(bh,last-oy);y<ys;y++){
              if(cutoffs!=null&&i>=cutoffs[oy+y-first])continue;
              // Keep the true output bounds and Y. Sample a screen-aligned
              // line, clamped to this OBJ's top, before either transform.
              int line=(oy+y)*RASTER_FIELDS;
              if(maskOnly?!objectWindowEnable(ctrl,raster,line):
                  !objectPlaneEnable(ctrl,raster,line))continue;
              boolean sampled=raster!=null&&(raster[line+DISPLAY_SAMPLE]&3)!=0;
              int selectors=sampled?raster[line+GREEN_MAP_SAMPLE]:0;
              boolean bitmapFloor=sampled?(selectors&OBJ_BITMAP_FLOOR)!=0:mode>=3;
              // Only the bitmap-mode scanlines hide tiles that overlap BG
              // storage. Apply the same floor to color and stencil OBJ.
              if(bitmapFloor&&base<512)continue;
              boolean one=sampled?(selectors&OBJ_MAPPING_SAMPLE)!=0:(ctrl&64)!=0;
              // 8bpp aligns its base block only in 2D mode. A 1D OBJ
              // can intentionally start at either 32-byte half-block.
              int tileBase=deep&&!one?base&~1:base;
              int stride=one?(w/8)*(deep?2:1):32;
              int height=sampled?1+(raster[line+MOSAIC_CHAR_SAMPLE]>>>24&15):fixedHeight;
              int sampleY=(a0&0x1000)==0?y:Math.max(0,mosaicAnchor(oy+y,height)-oy);
              byte[] colors=maskOnly?null:layerPalette(raster,oy+y);
              byte[][] video=layerVideo(raster,oy+y);
              byte stencil=maskOnly?(byte)(lineWindowMasks(raster,(oy+y)*RASTER_FIELDS,fixedMasks)>>>18):0;
              for(int x=Math.max(0,-ox),xs=Math.min(bw,W-ox);x<xs;x++){
                int u,v;
                if(rot){
                    int dx=x-bw/2,dy=sampleY-bh/2;
                    u=((a*dx+b*dy)>>8)+w/2;v=((cMat*dx+d*dy)>>8)+h/2;
                    if(u<0||u>=w||v<0||v>=h)continue;
                }else{u=(a1&0x1000)!=0?w-1-x:x;v=(a1&0x2000)!=0?h-1-sampleY:sampleY;}
                int column=tileBase+(u>>>3)*(deep?2:1);
                // In a 2D tile sheet, crossing column 31 wraps in the
                // same row; only the vertical component advances rows.
                int t=(v>>>3)*stride+(one?column:(tileBase&~31)|(column&31));
                int address=0x10000+(((t&1023)*32+(v&7)*(deep?8:4)+(deep?(u&7):(u&7)/2))&0x7fff);
                int c=videoByte(video,address);if(!deep)c=(c>>((u&1)*4))&15;
                int dst=(oy+y)*W+ox+x;
                if(maskOnly){
                    if(c!=0&&(windows[dst]&RECTANGULAR_WINDOW)==0)windows[dst]=stencil;
                }else if((objMode!=2||c==0)&&(prio<objPri[dst]||(objColor[dst]&OBJ_OPAQUE)==0)){
                    int color=objColor[dst]&~OBJ_MOSAIC;
                    if(c!=0)color=OBJ_OPAQUE|raw16(colors,512+2*(deep?c:((a2>>>12)*16+c)))|
                        (objMode==1?OBJ_ALPHA:0);
                    objPri[dst]=prio;
                    objColor[dst]=color|((a0&0x1000)!=0?OBJ_MOSAIC:0);
                }
              }
            }
        }
    }
}
