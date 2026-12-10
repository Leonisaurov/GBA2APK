package com.gitsnup.mgbaandroid;

final class CheatDiagnostics {
    // Mirrors enum DirectCheatPreview. Unknown codes, including lifecycle failures,
    // must not be represented as one of the known parser restrictions.
    enum Reason {
        ACCEPTED, NATIVE_SYNTAX, PATCH_OR_HOOK, INCOMPLETE, OUTSIDE_RAM,
        LIMIT, OPERATION, CONDITIONAL, NO_WRITES, UNAVAILABLE
    }
    static Reason nativeReason(int previewResult){
        switch(previewResult){
            case 0:return Reason.ACCEPTED;
            case -10:return Reason.NATIVE_SYNTAX;
            case -11:return Reason.PATCH_OR_HOOK;
            case -12:return Reason.INCOMPLETE;
            case -13:return Reason.OUTSIDE_RAM;
            case -14:return Reason.LIMIT;
            case -15:return Reason.OPERATION;
            case -16:return Reason.CONDITIONAL;
            case -17:return Reason.NO_WRITES;
            default:return Reason.UNAVAILABLE;
        }
    }
    static String explanation(CheatCatalog.ParseReport parsed,int accepted,java.util.Map<Reason,Integer> rejected){
        StringBuilder out=new StringBuilder("En el catálogo: "+parsed.total+" · admitidos: "+accepted);
        if(parsed.notParsed()>0)out.append("\nNo se leyeron ").append(parsed.notParsed())
            .append(": formato, datos incompletos o límite de tamaño.");
        for(Reason reason:Reason.values()){
            int count=rejected.getOrDefault(reason,0);
            if(count==0||reason==Reason.ACCEPTED)continue;
            final String label;
            switch(reason){
                case NATIVE_SYNTAX:label="el motor no reconoce la instrucción";break;
                case PATCH_OR_HOOK:label="requiere un código maestro o modifica código del juego";break;
                case INCOMPLETE:label="faltan instrucciones del grupo";break;
                case OUTSIDE_RAM:label="acceso fuera de las zonas permitidas";break;
                case LIMIT:label="rebasa el límite del motor";break;
                case CONDITIONAL:label="condición no válida";break;
                case OPERATION:label="operación de memoria no admitida";break;
                case NO_WRITES:label="no contiene una acción utilizable";break;
                default:label="no pudo verificarse";
            }
            out.append("\n").append(count).append(" · ").append(label);
        }
        return out.append("\n\nQue el motor acepte un código no garantiza su efecto en el juego. Guarda una copia de tu partida antes de activarlo.").toString();
    }
    private CheatDiagnostics(){}
}
