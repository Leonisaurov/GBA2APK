#include "gba_hal.h"
#include <stdlib.h>
#include <string.h>

static uint16_t framebuffer[GBA_WIDTH * GBA_HEIGHT];

void gba_hal_init(void) {
    memset(framebuffer, 0, sizeof(framebuffer));
    /* TODO: inicializar memoria GBA, codigo del juego, etc. */
}

void gba_hal_run_frame(void) {
    /* TODO: ejecutar un frame del juego recompilado */
}

void gba_hal_set_input(uint16_t buttons) {
    /* TODO: mapear a estado de botones del juego */
    (void)buttons;
}

const uint16_t* gba_hal_get_framebuffer(void) {
    return framebuffer;
}

int gba_hal_save_load(const char* path, int load) {
    /* TODO: flash/EEPROM persistente */
    (void)path; (void)load;
    return 0;
}
