#ifndef GBA_HAL_H
#define GBA_HAL_H

#include <stdint.h>

/* Framebuffer GBA: 240x160, RGB565 */
#define GBA_WIDTH  240
#define GBA_HEIGHT 160

void gba_hal_init(void);
void gba_hal_run_frame(void);
void gba_hal_set_input(uint16_t buttons);
const uint16_t* gba_hal_get_framebuffer(void);
int  gba_hal_save_load(const char* path, int load); /* 0 save, 1 load */

#endif /* GBA_HAL_H */
