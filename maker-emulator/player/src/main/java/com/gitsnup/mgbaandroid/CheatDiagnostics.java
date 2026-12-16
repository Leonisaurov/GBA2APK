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
    static String catalogEmpty(String provider,String edition,String artifact,
            CheatCatalog.ParseReport parsed,int accepted){
        if(edition==null)return provider+" no encontró una edición que coincida con tu ROM.";
        if(artifact==null)return provider+" no tiene catálogo de trucos para esta edición.";
        if(accepted>0)return null;
        if(parsed.total==0)return "El catálogo de esta edición está vacío.";
        if(parsed.badSyntax==parsed.total)return "El formato de estos códigos no es compatible.";
        return "Ningún código del catálogo superó la validación.";
    }
    static String pickerEmpty(int entries,String status){
        if(entries>0)return "No hay resultados con estos filtros.";
        return status!=null?status:"No hay códigos disponibles.";
    }
    static String pickerSummary(int selected,int hidden,int visible,int unsupported,String freshness,boolean refreshFailed){
        String counts=selected+" elegidos"+(hidden>0?" ("+hidden+" fuera del filtro)":"")
            +" · "+visible+" resultados";
        String refusal=unsupported>0?"\nFormato no admitido: "+unsupported:"";
        // This footer is intentionally compact. Put a failed refresh before
        // metadata that may be ellipsized, and do not make the old list seem empty.
        String retained=refreshFailed?"No se actualizó. Se conserva la copia.\n":"";
        return retained+counts+refusal+freshness;
    }
    static String explanation(CheatCatalog.ParseReport parsed,int accepted,java.util.Map<Reason,Integer> rejected){
        StringBuilder out=new StringBuilder("En el catálogo: "+parsed.total+" · admitidos: "+accepted);
        if(parsed.badSyntax>0)out.append("\nFormato no admitido: ").append(parsed.badSyntax);
        if(parsed.invalidFields>0)out.append("\nDatos inválidos o incompletos: ").append(parsed.invalidFields);
        if(parsed.overLimit>0)out.append("\nPor encima del límite de lectura: ").append(parsed.overLimit);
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
