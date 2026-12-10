import java.util.Arrays;
class Probe {
    static final int[][] EXPECT = {{1,165,-83,2},{0,128,-128,3},{1,255,127,0}};
    static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    static final class Memory {
        byte[] destination = {(byte)0x55,(byte)0x55,(byte)0x55,(byte)0x55};
        int register, cycles, stores, retire;
        void crt(int word) {
            register = word; cycles++; retire++; // retired word load
            check(Arrays.equals(destination, new byte[]{0x55,0x55,0x55,0x55}));
            writeWord(register);
        }
        void writeWord(int word) {
            for (int i=0;i<4;i++) destination[i]=(byte)(word >>> (8*i));
            cycles++; stores++; retire++; // one observable bus store
        }
        boolean flag() { return destination[0] != 0; }
        int counter() { return destination[1] & 255; }
        int drift() { return destination[2]; }
        int phase() { return destination[3] & 3; }
        void mutate() { destination[1] ^= 0x20; destination[3] ^= 1; }
    }
    public static void main(String[] args) {
        for (int i=0;i<EXPECT.length;i++) {
            Memory m = new Memory();
            m.crt(Initializers.words[i]);
            int[] t=EXPECT[i];
            check(m.stores == 1 && m.retire == 2 && m.cycles == 2);
            check(m.flag()==(t[0]!=0) && m.counter()==t[1] && m.drift()==t[2] && m.phase()==t[3]);
            m.mutate();
            check(m.flag()==(t[0]!=0) && m.counter()==(t[1]^32) && m.drift()==t[2] && m.phase()==(t[3]^1));
        }
        System.out.println("PASS one modeled word-store / two retirements and split readers/mutations, no ROM");
    }
}
