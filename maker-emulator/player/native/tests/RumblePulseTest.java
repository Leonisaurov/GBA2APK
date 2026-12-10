package com.gitsnup.mgbaandroid;

public final class RumblePulseTest {
    public static void main(String[] args){
        RumblePulse p=new RumblePulse();
        assert p.onFrame(0,0)==RumblePulse.IGNORE;
        assert p.onFrame(700,0)==255;
        for(int i=1;i<32;i++)assert p.onFrame(80,i)==RumblePulse.IGNORE;
        assert p.onFrame(80,32)==80;
        assert p.onFrame(-1,33)==RumblePulse.STOP;
        assert p.onFrame(0,34)==RumblePulse.IGNORE;
        assert p.onFrame(30,34)==30;
        assert p.stop();
        assert !p.stop();
        assert p.onFrame(30,35)==30;
        assert p.onFrame(47,0)==47; // clock reset must not lock the gate
        assert RumblePulse.DURATION_MS>RumblePulse.REFRESH_MS;
        assert RumblePulse.DURATION_MS<=50;
        System.out.println("PASS rumble pulse amplitude, finite duration, rate limit, immediate cut, and clock reset");
    }
}
