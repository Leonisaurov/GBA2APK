package com.gba2apk.game;

public final class PrivateIwramDiagnosticsProbe {
    private static String stop(Game game, int key, String reason) {
        game.key=key;
        try { game.unsupported(reason); }
        catch(IllegalStateException ex) { return ex.getMessage(); }
        throw new AssertionError("missing stop");
    }
    public static void main(String[] args) {
        Game game=new Game(new byte[0]);
        game.iwram[0x7ffc]=(byte)0xde; game.iwram[0x7ffd]=(byte)0xad;
        game.iwram[0x7ffe]=(byte)0xbe; game.iwram[0x7fff]=(byte)0xef;
        String reason="bloque sin traducir";
        String normal=stop(game,0x03007ffd,reason);
        if(!normal.startsWith(reason+" PC=3007ffc modo=Thumb")||normal.contains("deadbeef")||
                normal.contains("bytesIWRAM=")) throw new AssertionError("unsafe default");
        game.privateIwramDiagnostics=true;
        if(!stop(game,0x03007ffd,reason).endsWith("bytesIWRAM=deadbeef"))
            throw new AssertionError("opt-in read must stop at region end");
        if(stop(game,0x08007ffd,reason).contains("bytesIWRAM=")||
                stop(game,0x03007ffd,"otra parada").contains("bytesIWRAM="))
            throw new AssertionError("wrong domain or reason");
        if(stop(new Game(new byte[0]),0x03007ffd,reason).contains("bytesIWRAM="))
            throw new AssertionError("opt-in affected another instance");
        System.out.println("PASS normal detached failure omits RAM; private opt-in bounds and scopes local diagnostics");
    }
}
