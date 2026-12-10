package app.gbamaker.maker;

/** Registered remote providers. Each has an independent, explicit opt-in and result group. */
enum CoverProvider {
    LIBRETRO("libretro","Libretro","Arte del editor","Buscar carátulas y capturas en Libretro",
        "Se consultan índices públicos de GBA en GitHub (títulos e imágenes), y se cargan hasta seis imágenes. "
        +"El título, la región y los datos de tu ROM se comparan en tu dispositivo. No se envían la ROM ni su huella. "
        +"El arte sigue siendo de sus titulares; úsalo solo si tienes derecho a hacerlo."),
    WIKIMEDIA("wikimedia","Wikimedia Commons","Imágenes reutilizables","Buscar imágenes reutilizables en Wikimedia",
        "Se harán hasta dos consultas con los títulos indicados y se cargarán hasta seis miniaturas desde Wikimedia. "
        +"No se envían ROM, parche, ruta ni huella."),
    OPENVERSE("openverse","Openverse","Fotos temáticas CC0","Buscar fotos temáticas en Openverse",
        "Se enviarán las palabras que escribas a Openverse. Las fotos se cargarán desde el directorio de fotos de WordPress, "
        +"que solo acepta fotos CC0. No son portadas oficiales. No se envían ROM, parche, ruta ni huella.");

    final String id,label,kind,action,consent;
    CoverProvider(String id,String label,String kind,String action,String consent){
        this.id=id;this.label=label;this.kind=kind;this.action=action;this.consent=consent;
    }
}
