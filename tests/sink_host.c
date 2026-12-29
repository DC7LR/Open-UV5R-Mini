/* A pretend phone against the BT SPEAKER app's sink.c and rfcomm.c: SDP, the serial port, the channels, AVDTP, then media frames cut into ACL packets, decoded with the
 * app's sbcdec.c. argv: a file of SBC, the file for the sound. Run by tests/sink_host.py. */
#include <stdio.h>
#include <string.h>
#include "sink.h"
#include "sbcdec.h"
#include "rfcomm.h"

static uint8_t got[16][256];
static unsigned ngot, fails;
#define OK(c, what) do { if (!(c)) { fails++; printf("FAIL %s\n", what); } } while (0)

static bool full;                        /* the controller has no room */
static char heard[256];
static unsigned nheard, asked;
static void rx(const uint8_t *d, uint16_t n) { memcpy(heard + nheard, d, n); nheard += n; }
static void auth(uint16_t h) { (void)h; asked++; }

static int out(uint16_t h, const uint8_t *f, uint16_t n)
{
	if (full)
		return -1;
	OK(h == 0x40 && n <= 256 && n == (f[0] | f[1] << 8) + 4, "a whole frame on the link");
	if (ngot < 16 && n <= 256)
		memcpy(got[ngot++], f, n);
	return 0;
}

static void l2(uint16_t cid, const uint8_t *d, uint16_t n, unsigned cut)   /* a frame to the radio, in ACL packets of cut bytes */
{
	uint8_t f[1100] = { (uint8_t)n, (uint8_t)(n >> 8), (uint8_t)cid, (uint8_t)(cid >> 8) };

	memcpy(f + 4, d, n);
	for (unsigned i = 0; i < n + 4u; i += cut)
		SPP_Acl(0x40, i ? 1 : 2, f + i, (uint16_t)(n + 4u - i < cut ? n + 4u - i : cut));
}

static uint16_t channel(uint16_t psm, uint16_t mine)   /* open one, both sides configured; its number there, 0: refused */
{
	uint8_t c[8] = { 2, 1, 4, 0, (uint8_t)psm, 0, (uint8_t)mine, 0 }, cf[12] = { 4, 2, 8, 0, 0, 0, 0, 0, 1, 2, 0xA0, 2 }, r[10] = { 5, 0, 6, 0 };
	uint16_t to;

	ngot = 0;
	l2(1, c, 8, 27);
	OK(ngot && got[0][4] == 3, "an answer to the connection");
	if (got[0][12] || got[0][13])
		return 0;
	to = (uint16_t)(got[0][8] | got[0][9] << 8);
	OK(ngot == 2 && got[1][4] == 4 && got[1][8] == mine, "its own configuration request");
	cf[4] = (uint8_t)to;
	r[1] = got[1][5];
	r[4] = (uint8_t)to;
	l2(1, cf, 12, 27);
	OK(ngot == 3 && got[2][4] == 5 && !got[2][12], "our configuration taken");
	l2(1, r, 10, 27);
	return to;
}

static const uint8_t *ask(uint16_t cid, const void *d, uint16_t n)
{
	ngot = 0;
	l2(cid, d, n, 27);
	OK(ngot == 1, "one answer");
	return got[0] + 4;
}

static uint8_t crc(const uint8_t *d, unsigned n)   /* TS 07.10, 5.2.1.6 */
{
	uint8_t c = 0xFF;

	while (n--)
		for (unsigned k = (c ^= *d++, 0); k < 8; k++)
			c = (uint8_t)(c & 1 ? c >> 1 ^ 0xE0 : c >> 1);
	return (uint8_t)(0xFF - c);
}

/* an RFCOMM frame from the phone; credit < 0: none */
static void rf(uint16_t cid, uint8_t addr, uint8_t ctrl, int credit, const char *d, unsigned n)
{
	uint8_t f[200] = { addr, (uint8_t)(ctrl | (credit >= 0 ? 0x10 : 0)), (uint8_t)(n << 1 | 1) };
	unsigned k = 3;

	if (credit >= 0)
		f[k++] = (uint8_t)credit;
	memcpy(f + k, d, n);
	f[k + n] = crc(f, (ctrl & 0xEF) == 0xEF ? 2 : 3);
	l2(cid, f, (uint16_t)(k + n + 1), 27);
}

static bool has(const uint8_t *a, uint8_t hi, uint8_t lo)
{
	for (unsigned i = 7; i < 60; i++)
		if (a[i] == 0x19 && a[i + 1] == hi && a[i + 2] == lo)
			return true;
	return false;
}

/* the remote control's serial port, with the sound's channels open or not */
static void serial(uint16_t s)
{
	/* what Android asks for createRfcommSocketToServiceRecord: the serial port's UUID in 16 bytes, all attributes */
	static const uint8_t q6[] = { 6, 0, 2, 0, 27, 0x35, 17, 0x1C, 0, 0, 0x11, 1, 0, 0, 0x10, 0, 0x80, 0, 0, 0x80, 0x5F, 0x9B, 0x34, 0xFB, 3, 0xF0, 0x35, 5, 0x0A, 0, 0, 0xFF, 0xFF, 0 };
	static const uint8_t both[] = { 2, 0, 3, 0, 8, 0x35, 3, 0x19, 1, 0, 0, 9, 0 };
	static const uint8_t none[] = { 2, 0, 4, 0, 8, 0x35, 3, 0x19, 0x11, 0x1F, 0, 9, 0 };
	static const uint8_t q4[] = { 4, 0, 5, 0, 14, 0, 1, 0, 2, 3, 0xF0, 0x35, 5, 0x0A, 0, 0, 0xFF, 0xFF, 0 };
	uint8_t c[8] = { 2, 9, 4, 0, 3, 0, 0x60, 0 }, cf[12] = { 4, 10, 8, 0, 0, 0, 0, 0, 1, 2, 0xF0, 3 }, r[10] = { 5, 0, 6, 0 };
	const uint8_t *a = ask(s, q6, sizeof q6);
	uint16_t to;

	OK(a[0] == 7 && has(a, 0x11, 1) && !has(a, 0x11, 0x0B), "the serial port is found by its long UUID, alone");
	a = ask(s, both, sizeof both);
	OK(a[0] == 3 && a[8] == 2 && a[12] == 1 && a[16] == 2, "two services in all");
	a = ask(s, none, sizeof none);
	OK(a[0] == 3 && a[8] == 0, "hands-free is not one of them");
	a = ask(s, q4, sizeof q4);
	OK(a[0] == 5 && a[7] == 0x35 && a[16] == 2, "the second record by its handle");

	ngot = 0; asked = 0;
	l2(1, c, 8, 27);
	OK(ngot == 1 && got[0][4] == 3 && got[0][12] == 1 && asked == 1, "not before the link is encrypted");
	to = (uint16_t)(got[0][8] | got[0][9] << 8);
	ngot = 0;
	SPP_Secure(true);
	OK(ngot == 2 && got[0][5] == 9 && !got[0][12] && got[1][4] == 4, "then it opens");
	cf[4] = r[4] = (uint8_t)to;
	r[1] = got[1][5];
	l2(1, cf, 12, 27);
	l2(1, r, 10, 27);
	ngot = 0;
	rf(to, 0x03, 0x3F, -1, "", 0);
	OK(ngot == 1 && got[0][5] == 0x73, "the multiplexer");
	ngot = 0;
	rf(to, 0x03, 0xEF, -1, "\x83\x11\x04\xF0\x00\x00\xC0\x03\x00\x01", 10);
	OK(ngot == 1 && got[0][7] == 0x81 && got[0][10] == 0xE0 && got[0][13] == 64 && got[0][16] == 4, "64 bytes a frame, 4 frames");
	OK(!SPP_Open(), "not open yet");
	ngot = 0;
	rf(to, 0x13, 0x3F, -1, "", 0);
	OK(ngot == 2 && got[0][5] == 0x73 && SPP_Open(), "the serial port is open");
	nheard = 0;
	ngot = 0;
	rf(to, 0x13, 0xEF, 1, "!ping\r\n", 7);
	OK(nheard == 7 && !memcmp(heard, "!ping\r\n", 7), "a command arrives");
	OK(ngot == 1 && got[0][5] == 0xFF && got[0][7] == 1, "and the phone may send another");
	full = true;                         /* what finds no room must not be lost: the phone would stop for good */
	rf(to, 0x13, 0xEF, -1, "a", 1);
	rf(to, 0x13, 0xEF, -1, "b", 1);
	OK(SPP_Write((const uint8_t *)"x", 1) == 0, "no room");
	full = false;
	ngot = 0;
	RFC_Tick();
	OK(ngot == 1 && got[0][7] == 2, "two owed, given later");
	ngot = 0;
	OK(SPP_Write((const uint8_t *)"@pong\r\n@ok\r\n", 12) == 12 && ngot == 1 && got[0][4] == 0x11 && !memcmp(got[0] + 7, "@pong\r\n@ok\r\n", 12)
	   && got[0][19] == crc(got[0] + 4, 2), "an answer goes back");
	OK(SPP_Write((const uint8_t *)"x", 1) == 1 && SPP_Write((const uint8_t *)"x", 1) == 0, "as many frames as the phone lets");
	ngot = 0;
	RFC_Close();
	OK(ngot == 1 && got[0][5] == 0x53 && !SPP_Open(), "hung up");
	rf(to, 0x13, 0x3F, -1, "", 0);
	OK(SPP_Open(), "and open again");
	rf(to, 0x13, 0x53, -1, "", 0);
	OK(!SPP_Open(), "closed by the phone");
	l2(1, (const uint8_t[]){ 6, 11, 4, 0, (uint8_t)to, 0, 0x60, 0 }, 8, 27);
}

int main(int argc, char **argv)
{
	static const uint8_t sdp[] = { 6, 0, 1, 0, 15, 0x35, 3, 0x19, 0x11, 0x0B, 0xFF, 0xFF, 0x35, 5, 0x0A, 0, 0, 0xFF, 0xFF, 0 };
	static const uint8_t set[] = { 0x40, 3, 1 << 2, 5 << 2, 1, 0, 7, 6, 0, 0, 0x21, 0x15, 2, 35 };
	static const uint8_t bad[] = { 0x50, 3, 1 << 2, 5 << 2, 1, 0, 7, 6, 0, 0, 0x21, 0x15, 2, 53 };
	static const SppHost_t H = { out, rx, auth };
	static uint8_t in[1 << 20];
	static SbcDec_t dec;
	const uint8_t *a;
	uint16_t s, sig, med, at, frames = 0;
	unsigned n, i = 0, seq = 0, cut = 27;
	FILE *f = argc > 2 ? fopen(argv[1], "rb") : 0, *g;

	if (!f)
		return 2;
	n = (unsigned)fread(in, 1, sizeof in, f);
	fclose(f);
	g = fopen(argv[2], "wb");
	SPP_Init(&H);
	SPP_LinkUp(0x40);
	s = channel(1, 0x50);
	OK(s, "the service search");
	a = ask(s, sdp, sizeof sdp);
	OK(a[0] == 7, "a list of attributes");
	for (at = 5; at < 100 && !(a[at] == 0x19 && a[at + 1] == 0x11 && a[at + 2] == 0x0B); at++) {}
	OK(at < 100, "an audio sink in it");
	OK(!channel(0x17, 0x53), "remote control is refused");
	sig = channel(0x19, 0x51);
	OK(sig && sig != s, "the signals' channel");
	a = ask(sig, "\x00\x01", 2);
	OK(a[0] == 2 && a[1] == 1 && a[2] >> 2 == 1 && a[3] == 8, "one free audio sink");
	a = ask(sig, "\x10\x02\x04", 3);
	OK(a[0] == 0x12 && a[4] == 7 && a[6] == 0 && a[7] == 0 && a[8] == 0x3F && a[11] == 35, "it takes SBC");
	a = ask(sig, bad, sizeof bad);
	OK(a[0] == 0x53 && a[2] == 7 && SINK_State() == SINK_LINK, "a better quality than ours is refused");
	a = ask(sig, set, sizeof set);
	OK(a[0] == 0x42 && SINK_State() == SINK_CONFIG, "configured");
	a = ask(sig, "\x40\x07\x04", 3);
	OK(a[0] == 0x43, "no start before the opening");
	a = ask(sig, "\x50\x06\x04", 3);
	OK(a[0] == 0x52, "opened");
	med = channel(0x19, 0x52);
	OK(med == SINK_CID_MEDIA, "the sound's channel");
	OK(!channel(0x19, 0x54), "no third one");
	a = ask(sig, "\x60\x07\x04", 3);
	OK(a[0] == 0x62 && SINK_State() == SINK_STREAM, "playing");
	serial(s);
	OK(SINK_State() == SINK_STREAM, "the sound goes on beside the serial port");
	a = ask(sig, "\x70\x3F\x04", 3);
	OK(a[0] == 0x71, "a signal that does not exist");
	while (i < n) {                      /* the frames as a phone packs them */
		uint8_t m[SINK_MTU] = { 0x80, 0x60, (uint8_t)(seq >> 8), (uint8_t)seq };
		unsigned k, p = 13;
		int16_t pcm[128];
		uint16_t len;

		while (i < n && (k = SBCD_Size(in + i, n - i)) != 0 && i + k <= n && p + k <= SINK_MTU && m[12] < 15) {
			memcpy(m + p, in + i, k);
			p += k; i += k;
			m[12]++;
		}
		if (p == 13)
			break;
		seq++;
		frames = (uint16_t)(frames + m[12]);
		len = SINK_Media(m, (uint16_t)p, &at);
		OK(len == p - 13 && at == 13, "the sound in a media frame");
		for (unsigned q = 0; q < len; q += k) {
			unsigned c;

			k = SBCD_Size(m + at + q, len - q);
			c = SBCD_Decode(&dec, m + at + q, k, pcm);
			OK(c == 128, "a frame decoded");
			fwrite(pcm, 2, c, g);
		}
		l2(med, m, (uint16_t)p, cut);    /* and the host stack does not stumble over them */
		cut = cut == 27 ? 183 : 27;
	}
	{
		int16_t pcm[128];
		uint8_t d[200];

		memcpy(d, in, sizeof d);
		d[5] ^= 0x10;
		OK(SBCD_Decode(&dec, d, sizeof d, pcm) == 0, "a damaged frame is noticed");
	}
	a = ask(sig, "\x10\x09\x04", 3);
	OK(a[0] == 0x12 && SINK_State() == SINK_OPEN, "paused");
	a = ask(sig, "\x20\x08\x04", 3);
	OK(a[0] == 0x22 && SINK_State() == SINK_LINK, "closed");
	SPP_LinkDown();
	OK(SINK_State() == SINK_IDLE, "gone");
	fclose(g);
	printf("%s: %u frames of sound in %u packets\n", fails ? "FAIL" : "ok   the exchange with a pretend phone", frames, seq);
	return fails != 0;
}
