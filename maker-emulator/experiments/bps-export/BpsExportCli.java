package app.gbamaker.maker;

import java.nio.file.Paths;

final class BpsExportCli {
    public static void main(String[] args)throws Exception{
        if(args.length==3)BpsExport.write(Paths.get(args[0]),Paths.get(args[1]),Paths.get(args[2]));
        else if(args.length==4&&args[0].equals("--apply"))
            BpsPatch.apply(Paths.get(args[1]).toFile(),Paths.get(args[2]).toFile(),Paths.get(args[3]).toFile());
        else throw new IllegalArgumentException("expected original.gba modified.gba output.bps");
    }
}
