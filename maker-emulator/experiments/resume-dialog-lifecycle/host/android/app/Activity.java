package android.app;
public class Activity {
    private boolean finishing, destroyed;
    public AlertDialog shown;
    public boolean isFinishing(){return finishing;}
    public boolean isDestroyed(){return destroyed;}
    public void markFinished(){finishing=true;}
    public void markDestroyed(){destroyed=true;}
}
