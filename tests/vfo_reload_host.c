/* See tests/vfo_reload_host.py. Frequencies in 10 Hz. */
#include <stdio.h>
#include <string.h>
#include "radio/radio.h"
#include "store/calib.h"
#include "store/channels.h"
#include "store/settings.h"

#define FREQ_SAVED_MAX 99999999u
enum { EXT_MOD_A = 0, EXT_CH_A = 2 };
typedef struct { Vfo_t vfo; bool mr; int ch; char name[CHANNEL_NAME_MAX + 1u]; } Side_t;

Vfo_t gVfo;
StockSettings_t gStock;
const uint8_t RADIO_StepCount = 10;
static Side_t s_side[2];
static Vfo_t s_vfo_keep[2];
static bool s_vfo_kept[2], s_mr;
static uint8_t s_active;
static int s_ch;
static char s_ch_name[CHANNEL_NAME_MAX + 1u];
static uint32_t s_ch_tx;                 /* the channel's transmit frequency; 0 = receive only */

void RADIO_Apply(void) {}
static bool ext_ok(void) { return true; }
int CHANNEL_Next(int n, int dir) { return n + dir; }
static void channel_show(int n)
{
	s_ch = n;
	gVfo.freq = 14492500u;
	gVfo.tx_freq = s_ch_tx;
	gVfo.rx_only = s_ch_tx == 0;
}
#include "vfo_reload.inc"

static int bad;
static void check(bool ok, const char *what) { bad += !ok; printf("%s %s\n", ok ? "ok  " : "FAIL", what); }

static void stock(int8_t shift, uint32_t offset)
{
	memset(&gStock, 0, sizeof gStock);
	gStock.have_vfo = true;
	gStock.raw[SET_WORK_MODE] = 0x11;    /* both sides show a channel */
	gStock.vfo[0].freq = 44600000u;
	gStock.vfo[1].freq = 12345625u;
	gStock.vfo[0].shift = shift;
	gStock.vfo[0].offset = offset;
}

int main(void)
{
	stock(0, 0);
	s_ch_tx = 14492500u;
	reload();                            /* power-on */
	reload();                            /* after a cable upload, a channel in gVfo */
	save();
	check(s_vfo_keep[0].tx_freq == 0 && s_vfo_keep[1].tx_freq == 0, "the channel's transmit frequency stays out of both VFOs");
	check(!gStock.vfo[0].shift && !gStock.vfo[1].shift, "no shift is saved for a VFO that had none");

	stock(1, 500000u);
	reload();
	save();
	check(s_vfo_keep[0].tx_freq == 45100000u && s_vfo_keep[1].tx_freq == 0, "a VFO's own shift is kept, on its side only");
	check(gStock.vfo[0].shift == 1 && gStock.vfo[0].offset == 500000u && !gStock.vfo[1].shift, "and saved as it was");

	stock(0, 0);
	s_ch_tx = 0;
	reload();
	reload();
	check(!s_vfo_keep[0].rx_only && !s_vfo_keep[1].rx_only, "a receive-only channel does not make the VFOs receive-only");
	puts(bad ? "FAIL" : "OK");
	return bad != 0;
}
