package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayDeque;
import java.util.Arrays;
public final class InventoryProbe {
    private static final int INV=0x02000000,COUNT=INV+4,ERROR=INV+8,DIRTY=INV+16,
        SIO=0x04000128,MODE=MultiplayerSerial.MODE|MultiplayerSerial.IRQ;
    private static final class Lane implements MultiplayerSession.Mailbox {
        final ArrayDeque<byte[]> q=new ArrayDeque<>();
        Lane peer;
        boolean open=true;
        public boolean isOpen(){return open;}
        public boolean offer(byte[] bytes){return open&&peer.open&&peer.q.offer(bytes);}
        public byte[] poll(){return q.poll();}
    }
    private static void expect(boolean b,String why){if(!b)throw new AssertionError(why);}
    private static Game boot(int value,boolean child,Lane lane){
        Game g=new Game(new byte[0]);g.R[0]=value;g.R[2]=MODE;
        if(lane!=null)g.attachMultiplayer(child,lane);
        return g;
    }
    private static void frame(Game g){g.stepLogicFrame(350000);}
    private static void pulse(Game g,int mask){g.keys(mask);frame(g);g.keys(0);}
    private static void idle(Game a,Game b,int n){for(int i=0;i<n;i++){frame(b);frame(a);}}
    private static void state(Game g,int count,int inv){
        expect(g.rw(INV)==inv&&g.rw(COUNT)==count,"exact guest inventory and round count");
    }
    private static void battery(Game g,byte[] reference){
        expect(Arrays.equals(g.save(),reference),"full battery remained exact");
    }
    private static byte[] formatted(byte[] blank,int inventory,int count){
        byte[] bytes=blank.clone();bytes[0]=(byte)inventory;bytes[1]=(byte)count;bytes[2]=0x5a;return bytes;
    }
    public static void main(String[] args)throws Exception{
        expect(Program.NO_CARTRIDGE&&Program.SAVE_KIND==0,"no-cartridge SRAM output");
        Lane p=new Lane(),c=new Lane();p.peer=c;c.peer=p;
        Game host=boot(49,false,p),child=boot(34,true,c);
        int[] counts=new int[2];
        host.linkBatteryWriteWitness=address->counts[0]++;
        child.linkBatteryWriteWitness=address->counts[1]++;
        byte[] blank=host.save();
        expect(blank.length==65536,"SRAM length");
        for(byte b:blank)expect(b==(byte)255,"blank SRAM");
        idle(host,child,3);
        pulse(host,2);pulse(child,2);battery(host,blank);battery(child,blank);
        pulse(host,1);pulse(host,2);pulse(child,2);
        expect((host.rh(SIO)&128)!=0&&(child.rh(SIO)&128)!=0,"B pressed on real pending round");
        state(host,0,100);state(child,0,100);battery(host,blank);battery(child,blank);
        idle(host,child,4);
        state(host,1,134);state(child,1,149);
        battery(host,blank);battery(child,blank); // confirmation is not auto-save
        expect(counts[0]==0&&counts[1]==0,"no writes even of identical bytes before or at confirmation");
        pulse(host,2);
        byte[] hostSave=formatted(blank,134,1);
        battery(host,hostSave);battery(child,blank);
        expect(counts[0]==3&&counts[1]==0,"host alone wrote each byte once");
        pulse(child,2);
        byte[] childSave=formatted(blank,149,1);
        battery(host,hostSave);battery(child,childSave);
        expect(counts[0]==3&&counts[1]==3,"child alone wrote each byte once");
        expect(host.rw(DIRTY)==1&&child.rw(DIRTY)==1,"guest chose exactly the first committed generation");

        pulse(host,1);idle(host,child,4);
        state(host,2,175);state(child,2,211);battery(host,hostSave);battery(child,childSave);
        pulse(host,1);frame(child);
        expect((host.rh(SIO)&128)!=0&&(child.rh(SIO)&128)!=0,"cut third round while pending");
        pulse(child,2);p.open=c.open=false;
        pulse(host,2);pulse(child,2);idle(host,child,2);
        expect(host.rw(ERROR)==0x2a&&child.rw(ERROR)==0x2a,"guest saw cut");
        state(host,2,175);state(child,2,211);battery(host,hostSave);battery(child,childSave);
        expect(counts[0]==3&&counts[1]==3,"no actual write after cut or unsaved second round");

        Path dir=Paths.get(args[0]),one=dir.resolve("one.sav"),two=dir.resolve("two.sav");
        Files.write(one,host.save());Files.write(two,child.save());
        Game newHost=boot(0,false,null),newChild=boot(0,true,null);
        newHost.linkBatteryWriteWitness=address->counts[0]++;newChild.linkBatteryWriteWitness=address->counts[1]++;
        newHost.loadSave(Files.readAllBytes(one));newChild.loadSave(Files.readAllBytes(two));
        idle(newHost,newChild,2);
        state(newHost,1,134);state(newChild,1,149);
        battery(newHost,hostSave);battery(newChild,childSave);
        expect(counts[0]==3&&counts[1]==3,"cold reopen reads only");
        System.out.println("PASS guest SRAM: no write before receipt/at confirmation/after cut; explicit own B saves 134 vs 149, detached cold read restores only saved generation");
    }
}
