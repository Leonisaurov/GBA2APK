import com.gitsnup.mgbaandroid.PadLayout;
import static com.gitsnup.mgbaandroid.InputState.*;
public final class PadTest{
    static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
    static void test(int w,int h){
        PadLayout p=new PadLayout(w,h);
        for(int i=0;i<p.count();i++)eq(p.buttonAt(p.x(i),p.y(i)),p.button(i));
        float x=p.padX(),y=p.padY(),r=p.padRadius();
        eq(p.buttonAt(x,y),0);eq(p.buttonAt(x+r*.8f,y),RIGHT);
        eq(p.buttonAt(x-r*.8f,y),LEFT);eq(p.buttonAt(x,y+r*.8f),DOWN);
        eq(p.buttonAt(x,y-r*.8f),UP);eq(p.buttonAt(x+r*.6f,y+r*.6f),RIGHT|DOWN);
        eq(p.buttonAt(-1,-1),0);eq(p.buttonAt(Float.NaN,100),0);
    }
    public static void main(String[] a){test(720,400);test(1920,720);test(1200,850);test(600,800);
        System.out.println("PASS four layouts, all ten hit zones, DPAD diagonals and dead zone");}
}
