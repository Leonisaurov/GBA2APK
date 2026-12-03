package com.gba2apk.game;
import java.nio.file.*;

public final class Probe {
    static final int SRC=0x08000400,SRC2=0x08000a00,DEST=0x06003400,BYTES=1536;
    static final int CTRL=0x80000300,SAD=0x040000d4,DAD=0x040000d8,CNT=0x040000dc,IF=0x04000202;
    static final int[][] QUEUES={{0x03001007,0x02001400},{0x02003003,0x03001800}};
    static final String A=pixels(1),B=pixels(2);
    static void check(boolean good,String why){if(!good)throw new AssertionError(why);}
    static Game fresh(){
        Game g=new Game(new byte[0]);g.CPSR=0x3f;return g;
    }
    static int lane(int variant,int n){return (31*variant+19*n+(n>>>4))&255;}
    static String pixels(int v){
        StringBuilder s=new StringBuilder(2*BYTES);
        for(int n=0;n<BYTES;n++){int b=lane(v,n);s.append(Character.forDigit(b&15,16)).append(Character.forDigit(b>>>4,16));}
        return s.toString();
    }
    static int row(int[] q,int i){return q[1]+12*i;}
    static int mirror(int a){return a+((a>>>24)==2?0x40000:0x8000);}
    static void prepare(Game g,int[] q,int i,int source){
        int a=row(q,i);g.ww(a,source);g.ww(a+4,DEST);g.wh(a+8,BYTES);
    }
    static void publish(Game g,int[] q,int i,int source){
        prepare(g,q,i,source);
        check(g.publishQueuedTileCount(q[0],i+1,q[0],q[1],i,source,DEST,BYTES),"publish");
    }
    static void regs(Game g,int src){g.ww(SAD,src);g.ww(DAD,DEST);}
    static boolean transfer(Game g,int[] q,int i,int source,String data){
        return g.writeQueuedTileDma(CNT,CTRL,q[0],q[1],i,row(q,i),source,DEST,data);
    }
    static void refuseRead(Game g,int src){
        try{g.rh(src);throw new AssertionError("ordinary ROM read leaked");}
        catch(IllegalStateException e){check(e.getMessage().contains("lectura de cartucho no traducida"),"wrong ROM refusal");}
    }
    static void readableResult(Game g,int variant,boolean overlay){
        for(int n=0;n<BYTES;n++){
            int expected=lane(variant,n);
            if(overlay&&n==0)expected=0x51;
            if(overlay&&n==1)expected=0xa6;
            if(overlay&&n>=2&&n<=4)expected=0; // Existing text padding after NUL.
            check(g.rb(DEST+n)==expected,"wrong transfer lane "+n);
        }
        check(g.rh(DEST-2)==0xa55a&&g.rh(DEST+BYTES)==0x5aa5,"VRAM canaries");
    }
    static void positive(int[] q){
        Game g=fresh();g.wh(DEST-2,0xa55a);g.wh(DEST+BYTES,0x5aa5);
        publish(g,q,0,SRC);publish(g,q,1,SRC2);
        check(g.rb(q[0])==2&&g.rh(DEST)==0&&g.rw(CNT)==0,"no eager DMA");
        refuseRead(g,SRC+6);
        regs(g,SRC);
        // A generated test-only static byte and simultaneous transient
        // high lane. Existing real halfword precedence must survive.
        g.beginPrint(SRC+1,0x080000d1,"Y");
        g.beginIndexedTileCopy(SRC+1,0x080000d1,1,new String[]{"6a"});
        int[] bus={0,0};
        g.iwramReadObserver=address->bus[1]++;
        g.wordObserver=(read,address,word)->{
            int event=bus[0]++;
            check(event==0&&read&&address==SAD&&word==SRC||
                  event==1&&read&&address==DAD&&word==DEST||
                  event==2&&!read&&address==CNT&&word==CTRL,"unexpected original word-bus order");
            if(!read)check(!transfer(g,q,0,SRC,A),"observer cannot reenter lexical DMA proof");
        };
        check(transfer(g,q,0,SRC,A),"pending first row survives independently proved append");
        check(bus[0]==3&&bus[1]==0,"original DMA register reads and CNT write only; no guard reads");
        g.wordObserver=null;g.iwramReadObserver=null;
        readableResult(g,1,true);
        check(g.dmaSrc[3]==SRC+BYTES&&g.dmaDst[3]==DEST+BYTES&&
            g.rh(CNT)==768&&g.rh(CNT+2)==0&&g.rh(IF)==0&&g.rb(q[0])==2,"original immediate DMA controller completion");
        // Real ordinary read on this scope is refused outside its exact
        // cartridge bytes even though the bus completed.
        refuseRead(g,SRC+6);
        regs(g,SRC);
        check(!transfer(g,q,0,SRC,A),"single-use receipt");
        regs(g,SRC2);
        check(transfer(g,q,1,SRC2,B),"second row");
        readableResult(g,2,false);
    }
    static void reject(int[] q,int kind)throws Exception{
        Game g=fresh();publish(g,q,0,SRC);regs(g,SRC);
        switch(kind){
            case 0:g.ww(mirror(row(q,0)),SRC);break; // identical physical word
            case 1:g.wh(mirror(row(q,0)+8),BYTES);break;
            case 2:g.wb(mirror(q[0]),1);break;
            case 3:g.wb(q[0],0);g.wb(q[0],1);break;
            case 4:g.loadSave(g.save());break;
            case 5:g.swi(1,0);break; // any RegisterRamReset invalidates proof even with flags zero
            case 6:g.wb(row(q,0)+10,0);break; // protected whole row
            case 7:g.CPSR=0x32;break;
            default:throw new AssertionError();
        }
        check(!transfer(g,q,0,SRC,A)&&g.rh(DEST)==0&&g.rw(CNT)==0,"bad receipt accepted "+kind);
    }
    static void saveRestore(int[] q,Path path)throws Exception{
        Game g=fresh();publish(g,q,0,SRC);regs(g,SRC);
        Headless.checkpoint(g,path,true);
        // The guest bytes are identical when restoring onto the same instance.
        Headless.checkpoint(g,path,false);
        check(g.rb(q[0])==1&&g.rw(row(q,0))==SRC,"restored guest tuple");
        check(!transfer(g,q,0,SRC,A),"same-valued restore must revoke");
        Game other=fresh();Headless.checkpoint(other,path,false);
        check(!transfer(other,q,0,SRC,A),"new owner cannot inherit proof");
        Files.delete(path);
    }
    static void malformed(int[] q){
        Game g=fresh();prepare(g,q,0,SRC);g.wb(q[0],1);regs(g,SRC);
        check(!transfer(g,q,0,SRC,A),"ordinary tuple not authority");
        g=fresh();prepare(g,q,0,SRC);
        check(!g.publishQueuedTileCount(mirror(q[0]),1,q[0],q[1],0,SRC,DEST,BYTES),"publisher mirror");
        check(!g.publishQueuedTileCount(q[0],1,q[0],q[1],0,SRC2,DEST,BYTES),"publisher source");
        publish(g,q,0,SRC);regs(g,SRC);
        check(!g.writeQueuedTileDma(CNT,CTRL|0x04000000,q[0],q[1],0,row(q,0),SRC,DEST,A),"word DMA");
        check(!g.writeQueuedTileDma(CNT,CTRL-1,q[0],q[1],0,row(q,0),SRC,DEST,A),"wrong count");
        check(!g.writeQueuedTileDma(CNT,CTRL,q[0],q[1],0,mirror(row(q,0)),SRC,DEST,A),"cursor mirror");
        check(!transfer(g,q,0,SRC,A.substring(4)),"short payload");
        check(!transfer(g,q,0,SRC,"x"+A.substring(1)),"malformed packed payload");
        g.ww(DAD,DEST+32);
        check(!transfer(g,q,0,SRC,A),"live DAD differs");
        regs(g,SRC);
        check(transfer(g,q,0,SRC,A),"bad uses leave receipt untouched");
    }
    static void mixed(int[] q,boolean smallFirst){
        final int shortBytes=128,shortControl=0x80000040,shortDest=0x06004000;
        final String shortPixels=A.substring(0,shortBytes*2);
        int shortIndex=smallFirst?0:1,longIndex=1-shortIndex;
        Game g=fresh();g.wh(shortDest-2,0x3223);g.wh(shortDest+shortBytes,0xa55a);
        g.wh(DEST-2,0xa55a);g.wh(DEST+BYTES,0x5aa5);
        for(int i=0;i<2;i++){
            if(i==longIndex){publish(g,q,i,SRC2);continue;}
            int a=row(q,i);g.ww(a,SRC);g.ww(a+4,shortDest);
            for(int bad:new int[]{126,130,256}){
                g.wh(a+8,bad);
                check(!g.publishQueuedTileCount(q[0],i+1,q[0],q[1],i,SRC,shortDest,bad),"unsupported byte count "+bad);
                check(g.rb(q[0])==i,"rejected publication changed count");
            }
            g.wh(a+8,shortBytes);
            check(g.publishQueuedTileCount(q[0],i+1,q[0],q[1],i,SRC,shortDest,shortBytes),"short publish");
        }
        check(g.rb(q[0])==2&&g.rh(shortDest)==0&&g.rh(DEST)==0&&g.rw(CNT)==0,"mixed publications must not transfer eagerly");
        g.beginIndexedTileCopy(SRC+1,0x080000d1,1,new String[]{"6a"});
        for(int i=0;i<2;i++){
            if(i==longIndex){
                regs(g,SRC2);
                check(!g.writeQueuedTileDma(CNT,shortControl,q[0],q[1],i,row(q,i),SRC2,DEST,shortPixels),
                    "short count cannot use long receipt");
                check(transfer(g,q,i,SRC2,B),"mixed long transfer");
                readableResult(g,2,false);
                continue;
            }
            g.ww(SAD,SRC);g.ww(DAD,shortDest);
            for(int bad:new int[]{CTRL,shortControl-1,shortControl+1,0x84000040}){
                check(!g.writeQueuedTileDma(CNT,bad,q[0],q[1],i,row(q,i),SRC,shortDest,shortPixels),
                    "mismatched control "+Integer.toHexString(bad));
            }
            for(String bad:new String[]{shortPixels.substring(2),shortPixels+"12",A}){
                check(!g.writeQueuedTileDma(CNT,shortControl,q[0],q[1],i,row(q,i),SRC,shortDest,bad),
                    "mismatched payload length");
            }
            check(g.rh(shortDest)==0&&g.rh(CNT+2)==0,"bad trigger wrote VRAM or armed DMA");
            check(g.writeQueuedTileDma(CNT,shortControl,q[0],q[1],i,row(q,i),SRC,shortDest,shortPixels),
                "mixed short transfer");
            for(int n=0;n<shortBytes;n++){
                int expected=n==0?0x51:n==1?0xa6:lane(1,n);
                check(g.rb(shortDest+n)==expected,"wrong short overlay/data lane "+n);
            }
            check(g.rh(shortDest-2)==0x3223&&g.rh(shortDest+shortBytes)==0xa55a&&
                g.dmaSrc[3]==SRC+shortBytes&&g.dmaDst[3]==shortDest+shortBytes&&g.rh(CNT)==64&&
                g.rh(CNT+2)==0&&g.rh(IF)==0,"short physical span/control/canaries");
        }
    }
    public static void main(String[] a)throws Exception{
        check(Program.NO_CARTRIDGE,"detached");
        for(int[] q:QUEUES){
            positive(q);malformed(q);mixed(q,false);mixed(q,true);
            for(int i=0;i<8;i++)reject(q,i);
            saveRestore(q,Paths.get(a[0],"state"));
        }
        System.out.println("PASS real DMA3 deferred tile receipt: two WRAM layouts, 1536/128 bytes per row in both orders, overlay, revocation and snapshot");
    }
}
