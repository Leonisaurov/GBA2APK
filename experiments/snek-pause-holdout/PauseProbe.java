import java.lang.reflect.Field;
import java.lang.reflect.Method;

class PauseProbe {
    public static void main(String[] args) throws Exception {
        if(args.length!=1||!args[0].matches("running|held|resume"))throw new AssertionError("unknown route");
        Class<?> program=Class.forName("com.gba2apk.game.Program"),game=Class.forName("com.gba2apk.game.Game");
        Field detached=program.getDeclaredField("NO_CARTRIDGE"),sha=program.getDeclaredField("ROM_SHA256");
        detached.setAccessible(true);sha.setAccessible(true);
        if(!detached.getBoolean(null)||!"953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140".equals(sha.get(null)))
            throw new AssertionError("expected pinned detached Snek");
        Object g=game.getConstructor(byte[].class).newInstance((Object)new byte[0]);
        Method read=game.getDeclaredMethod("rh",int.class),step=game.getDeclaredMethod("stepLogicFrame",int.class),keys=game.getMethod("keys",int.class);
        read.setAccessible(true);step.setAccessible(true);
        int prior=-1;
        for(int i=0;i<320;i++){
            boolean press=i>=120&&i<130||!args[0].equals("running")&&i>=248&&i<254||
                args[0].equals("resume")&&i>=284&&i<290;
            keys.invoke(g,press?8:0);
            step.invoke(g,700000);
            int len=(int)read.invoke(g,0x02000000);
            if(len!=4){
                if(prior!=-1)throw new AssertionError("unexpected reset after entering board");
                continue;
            }
            int head=(int)read.invoke(g,0x02000026);
            if(head!=prior){System.out.printf("%d %d %d%n",i+1,head&255,head>>>8);prior=head;}
        }
    }
}
