import com.gitsnup.mgbaandroid.InputState;
import java.util.*;
import static com.gitsnup.mgbaandroid.InputState.*;
public final class InputTest {
    static void expect(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
    public static void main(String[] args){
        InputState p=new InputState();
        p.touch(1,A); p.key(10,70,A); expect(p.frame(),A);
        p.touch(1,0); expect(p.frame(),A); p.key(10,70,0); expect(p.frame(),0);
        p.touch(2,B); p.touch(2,0); expect(p.frame(),B); expect(p.frame(),0);
        p.key(0,5,LEFT); p.motion(8,.9f,0,0,0); expect(p.frame(),0);
        p.motion(8,.5f,0,0,0); expect(p.frame(),0);
        p.motion(8,.2f,0,0,0);expect(p.frame(),LEFT); p.clear();
        p.motion(8,Float.NaN,Float.NaN,-1,1); expect(p.frame(),LEFT|DOWN);
        p.motion(9,0,0,1,0); expect(p.frame(),DOWN); p.disconnect(9);expect(p.frame(),LEFT|DOWN);
        p.disconnect(8);expect(p.frame(),0);
        Map<Integer,Integer> points=new HashMap<>();
        points.put(42,A|UP);points.put(51,START|L);
        p.touches(points);expect(p.frame(),A|UP|START|L);
        points.remove(42);points.put(51,R|SELECT);p.touches(points);expect(p.frame(),R|SELECT);
        p.key(2,51,B);p.cancelTouch();expect(p.frame(),B);
        p.disconnect(2);expect(p.frame(),0);
        p.touch(1,A);p.clear();expect(p.frame(),0);
        // A transient tap may already be released when an unrelated source is retired.
        p.key(101,1,A);p.key(101,1,0);p.disconnect(102);expect(p.frame(),A);expect(p.frame(),0);
        p.key(103,2,B);p.key(103,2,0);p.cancelTouch();expect(p.frame(),B);expect(p.frame(),0);
        p.touch(3,START);p.touch(3,0);p.disconnect(105);expect(p.frame(),START);expect(p.frame(),0);
        p.key(101,1,A);p.key(101,1,0);p.key(105,2,B);p.key(105,2,0);
        p.disconnect(101);expect(p.frame(),B);expect(p.frame(),0);
        p.key(101,1,A);p.key(101,1,0);p.disconnect(101);expect(p.frame(),0);
        p.touch(1,A);p.touch(1,0);p.cancelTouch();expect(p.frame(),0);
        p.motion(105,1,0,0,0);p.motion(105,0,0,0,0);p.disconnect(101);expect(p.frame(),RIGHT);
        p.key(101,1,LEFT);p.motion(105,1,0,0,0);p.motion(105,0,0,0,0);
        expect(p.frame(),LEFT);p.clear();
        // A quick stick reversal before the first guest frame must obey the
        // currently held direction, not cancel it against an obsolete latch.
        p.motion(8,-1,0,0,0); p.motion(8,1,0,0,0); expect(p.held(),RIGHT);
        expect(p.frame(),RIGHT); expect(p.frame(),RIGHT); p.clear();
        p.motion(8,0,0,0,-1); p.motion(8,0,0,0,0); p.motion(8,0,1,0,0);
        p.touch(42,LEFT|A); p.touch(42,0);
        expect(p.frame(),DOWN|LEFT|A); expect(p.frame(),DOWN); p.clear();
        // A genuinely simultaneous opposition still resolves to neutral;
        // two contrary taps already released do not invent a held direction.
        p.motion(8,1,0,-1,0); expect(p.frame(),0); p.clear();
        p.motion(8,1,0,0,0); p.motion(8,-1,0,0,0); p.motion(8,0,0,0,0);
        expect(p.frame(),0);
        // Adapters that settle exactly at the release threshold must
        // release symmetrically on stick and hat, and not re-arm there.
        p.clear();
        p.motion(8,.9f,-.9f,0,0); expect(p.frame(),RIGHT|UP);
        p.motion(8,.36f,-.36f,0,0); expect(p.frame(),RIGHT|UP);
        p.motion(8,.35f,-.35f,0,0); expect(p.frame(),0);
        p.motion(8,.36f,-.36f,0,0); expect(p.frame(),0);
        p.motion(8,0,0,-.55f,.55f); expect(p.frame(),LEFT|DOWN);
        p.motion(8,0,0,-.35f,.35f); expect(p.frame(),0);
        p.motion(8,0,0,-.36f,.36f); expect(p.frame(),0);
        System.out.println("PASS independent sources, short press, neutral opposites, axis hysteresis, touch batch, disconnect and focus clear");
    }
}
