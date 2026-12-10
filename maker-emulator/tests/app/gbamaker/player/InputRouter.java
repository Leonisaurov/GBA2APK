package app.gbamaker.player;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** Combines Android-adapted input sources into the active-high mGBA key mask. */
public final class InputRouter {
    public static final int A=1, B=2, SELECT=4, START=8, RIGHT=16, LEFT=32,
            UP=64, DOWN=128, R=256, L=512, ALL=1023;

    private static final class Axis {
        final int negative, positive;
        final float press, release;
        int side;

        Axis(int negative, int positive, float press, float release) {
            this.negative=negative; this.positive=positive;
            this.press=press; this.release=release;
        }

        void sample(float value) {
            if (Float.isNaN(value) || Float.isInfinite(value)) {
                side=0;
                return;
            }
            // A sign reversal can press the opposite button without an intermediate zero.
            if (negative != 0 && value <= -press) side=-1;
            else if (positive != 0 && value >= press) side=1;
            else if ((side < 0 && value >= -release) ||
                     (side > 0 && value <= release)) side=0;
        }

        int mask() { return side < 0 ? negative : side > 0 ? positive : 0; }
    }

    private static final class Controller {
        final Map<Integer,Integer> keys=new HashMap<>();
        final Set<Integer> down=new HashSet<>();
        final Map<Integer,Axis> axes=new HashMap<>();
    }

    private final Map<Integer,Integer> touch=new HashMap<>();
    private final Map<Integer,Controller> controllers=new HashMap<>();
    private volatile int combined;

    public int mask() { return combined; }

    /** The same pointer may hold a diagonal. Use zero for pointer up/cancel. */
    public synchronized void setTouch(int pointerId, int gbaMask) {
        if ((gbaMask & ~ALL) != 0) throw new IllegalArgumentException("invalid GBA mask");
        if (gbaMask == 0) touch.remove(pointerId);
        else touch.put(pointerId,gbaMask);
        recompute();
    }

    public synchronized void clearTouch() {
        touch.clear();
        recompute();
    }

    /** Mapping changes release that physical input until another sample arrives. */
    public synchronized void bindKey(int deviceId, int keyCode, int gbaButton) {
        validateButton(gbaButton);
        Controller c=controller(deviceId);
        // Reapplying an unchanged profile must not interrupt a held input.
        Integer before=c.keys.get(keyCode);
        if (gbaButton == (before == null ? 0 : before)) return;
        c.down.remove(keyCode);
        if (gbaButton == 0) c.keys.remove(keyCode);
        else c.keys.put(keyCode,gbaButton);
        recompute();
    }

    public synchronized boolean key(int deviceId, int keyCode, boolean pressed) {
        Controller c=controllers.get(deviceId);
        if (c == null || !c.keys.containsKey(keyCode)) return false;
        if (pressed) c.down.add(keyCode);
        else c.down.remove(keyCode);
        recompute();
        return true;
    }

    /** Axes take normalized Android values; threshold endpoints are inclusive. */
    public synchronized void bindAxis(int deviceId, int axisId, int negativeButton,
            int positiveButton, float press, float release) {
        validateButton(negativeButton);
        validateButton(positiveButton);
        if (!(press > 0f && press <= 1f && release >= 0f && release < press))
            throw new IllegalArgumentException("expected 0 <= release < press <= 1");
        Controller c=controller(deviceId);
        Axis previous=c.axes.get(axisId);
        if (previous != null && previous.negative == negativeButton &&
                previous.positive == positiveButton && previous.press == press &&
                previous.release == release) return;
        if ((negativeButton | positiveButton) == 0) c.axes.remove(axisId);
        else c.axes.put(axisId,new Axis(negativeButton,positiveButton,press,release));
        recompute();
    }

    public synchronized boolean axis(int deviceId, int axisId, float value) {
        Controller c=controllers.get(deviceId);
        Axis a=c == null ? null : c.axes.get(axisId);
        if (a == null) return false;
        a.sample(value);
        recompute();
        return true;
    }

    /** Android device IDs can be reused; delete transient bindings on disconnect. */
    public synchronized void disconnect(int deviceId) {
        controllers.remove(deviceId);
        recompute();
    }

    /** Release all sources on focus loss while preserving connected device mappings. */
    public synchronized void releaseAll() {
        touch.clear();
        for (Controller c : controllers.values()) {
            c.down.clear();
            for (Axis a : c.axes.values()) a.side=0;
        }
        recompute();
    }

    private Controller controller(int deviceId) {
        Controller c=controllers.get(deviceId);
        if (c == null) {
            c=new Controller();
            controllers.put(deviceId,c);
        }
        return c;
    }

    private static void validateButton(int button) {
        if ((button & ~ALL) != 0 || Integer.bitCount(button)>1)
            throw new IllegalArgumentException("expected zero or one GBA button");
    }

    private void recompute() {
        int next=0;
        for (int buttons : touch.values()) next |= buttons;
        for (Controller c : controllers.values()) {
            for (int k : c.down) next |= c.keys.get(k);
            for (Axis a : c.axes.values()) next |= a.mask();
        }
        // Equally held opposing directions neutralize only their own axis.
        if ((next & (LEFT|RIGHT)) == (LEFT|RIGHT)) next &= ~(LEFT|RIGHT);
        if ((next & (UP|DOWN)) == (UP|DOWN)) next &= ~(UP|DOWN);
        combined=next;
    }
}
