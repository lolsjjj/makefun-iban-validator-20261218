// Author: lolsjjj — bulk IBAN mod-97 validator, single byte-scan edition.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// One pass over the raw input bytes; no per-line string is ever built.
// Spaces are skipped and a-z is folded to A-Z as bytes arrive.
//
// Checksum without division in the hot loop. The rearranged IBAN number is
// rest * 10^6 + head, where head is the first four characters expanded to
// exactly six digits and rest is everything after them expanded (digit =
// 1 decimal digit, letter = 2, A=10 .. Z=35). Since 10^6 = 27 (mod 97),
// only rest mod 97 and head are needed. For rest we accumulate a weighted
// sum instead of the number itself: with 68 = 10^-1 (mod 97), a character
// whose expanded digits start at digit index i contributes C * 68^i, where
// C = d for a digit and C = tens + 68 * ones for a letter (so the letter's
// second digit lands at index i+1). The sum stays under ~2e6, and one
// mod 97 at end of line recovers rest mod 97 via PW[i] = 27 * 10^(i-1).
//
// A 256-entry table packs everything about a byte into one integer:
//   digit:  C * 256 + 65      letter: C * 256 + 66      space: 0
//   LF: -8                     anything else: -12
// The low byte is a step for the packed counter p = length * 64 + i:
// a digit adds 65 (length+1, i+1), a letter adds 66 (length+1, i+2), and
// a space adds 0 with C = 0, so spaces flow through the hot loop with no
// branch of their own. length > 34 is p >= 2240. The low two bits classify
// a byte on their own: 1 digit, 2 letter, 0 other (space/LF/bad/non-ASCII).
//
// As soon as a line is decided INVALID (bad leading letters, a letter in
// the check digits, a punctuation / non-ASCII byte, or a 35th character)
// the rest of the line is skipped by scanning for the next LF. Answer
// lines are written byte by byte into one preallocated buffer (emit is
// inlined at each site; the buffer doubles if a test of mostly empty lines
// ever outgrows it).

const T = new Int32Array(256).fill(-12);
for (let b = 48; b <= 57; b++) T[b] = (b - 48) * 256 + 65;
for (let b = 65; b <= 90; b++) {
  const v = b - 55;
  T[b] = (Math.floor(v / 10) + 68 * (v % 10)) * 256 + 66;
}
for (let b = 97; b <= 122; b++) {
  const v = b - 87;
  T[b] = (Math.floor(v / 10) + 68 * (v % 10)) * 256 + 66;
}
T[32] = 0; // space: zero contribution, zero step
T[10] = -8; // LF

const W = new Uint8Array(64); // W[i] = 68^i mod 97
W[0] = 1;
for (let i = 1; i < 64; i++) W[i] = (W[i - 1] * 68) % 97;
const PW = new Int32Array(64); // PW[i] = 27 * 10^(i-1) mod 97, i >= 1
PW[1] = 27;
for (let i = 2; i < 64; i++) PW[i] = (PW[i - 1] * 10) % 97;

const inName = readdirSync('/input').find((f) => f.endsWith('.in'));
const buf = readFileSync('/input/' + inName);
const n = buf.length;

let cap = n + 1024;
let out = Buffer.allocUnsafe(cap);
let o = 0;

let pos = 0;
while (pos < n) {
  // First non-space byte: must be an ASCII letter, else XX INVALID.
  let b = buf[pos];
  while (b === 32) {
    pos++;
    if (pos >= n) break;
    b = buf[pos];
  }
  if (pos >= n || b === 10 || (T[b] & 3) !== 2) {
    if (o + 11 > cap) {
      const g = Buffer.allocUnsafe(cap * 2);
      out.copy(g, 0, 0, o); out = g; cap *= 2;
    }
    out[o] = 88; out[o + 1] = 88; out[o + 2] = 32; out[o + 3] = 73;
    out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65; out[o + 7] = 76;
    out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10; o += 11;
    if (pos >= n) break; // spaces to EOF: that was the last line
    while (pos < n && buf[pos] !== 10) pos++;
    if (pos < n) pos++;
    continue;
  }
  const c1 = b >= 97 ? b - 32 : b;
  let head = ((b | 32) - 87) * 100; // v1 * 100, v = letter value 10..35
  pos++;

  // Second non-space byte: must also be an ASCII letter.
  while (pos < n && buf[pos] === 32) pos++;
  if (pos >= n || buf[pos] === 10 || (T[buf[pos]] & 3) !== 2) {
    if (o + 11 > cap) {
      const g = Buffer.allocUnsafe(cap * 2);
      out.copy(g, 0, 0, o); out = g; cap *= 2;
    }
    out[o] = 88; out[o + 1] = 88; out[o + 2] = 32; out[o + 3] = 73;
    out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65; out[o + 7] = 76;
    out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10; o += 11;
    while (pos < n && buf[pos] !== 10) pos++;
    if (pos < n) pos++;
    continue;
  }
  b = buf[pos];
  const c2 = b >= 97 ? b - 32 : b;
  head = (head + ((b | 32) - 87)) * 100; // (v1 * 100 + v2) * 100
  pos++;

  // Check digits: two ASCII digits, completing the six-digit head.
  while (pos < n && buf[pos] === 32) pos++;
  let bad = pos >= n || buf[pos] === 10 || (T[buf[pos]] & 3) !== 1;
  if (!bad) {
    head += (buf[pos] - 48) * 10;
    pos++;
    while (pos < n && buf[pos] === 32) pos++;
    bad = pos >= n || buf[pos] === 10 || (T[buf[pos]] & 3) !== 1;
    if (!bad) {
      head += buf[pos] - 48;
      pos++;
    }
  }
  if (bad) {
    if (o + 11 > cap) {
      const g = Buffer.allocUnsafe(cap * 2);
      out.copy(g, 0, 0, o); out = g; cap *= 2;
    }
    out[o] = c1; out[o + 1] = c2; out[o + 2] = 32; out[o + 3] = 73;
    out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65; out[o + 7] = 76;
    out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10; o += 11;
    while (pos < n && buf[pos] !== 10) pos++;
    if (pos < n) pos++;
    continue;
  }

  // Rest of the line: weighted-sum accumulation. p packs length and the
  // expanded-digit index i; spaces add nothing. The loop needs no pos < n
  // test: past the end buf[pos] is undefined, T[undefined] is undefined,
  // and undefined >= 0 is false, so it breaks like at an LF.
  let acc = 0;
  let p = 256; // length 4, i 0
  let decided = false;
  for (;;) {
    const t = T[buf[pos]];
    if (t >= 0) {
      acc += (t >> 8) * W[p & 63];
      p += t & 255;
      if (p >= 2240) { decided = true; break; } // 35th character
      pos++;
    } else break; // LF or a bad byte
  }
  if (decided || (pos < n && buf[pos] !== 10)) {
    if (o + 11 > cap) {
      const g = Buffer.allocUnsafe(cap * 2);
      out.copy(g, 0, 0, o); out = g; cap *= 2;
    }
    out[o] = c1; out[o + 1] = c2; out[o + 2] = 32; out[o + 3] = 73;
    out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65; out[o + 7] = 76;
    out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10; o += 11;
    while (pos < n && buf[pos] !== 10) pos++;
    if (pos < n) pos++;
    continue;
  }
  if (pos < n) pos++; // consume LF
  const valid = (p >> 6) >= 15 && ((acc % 97) * PW[p & 63] + head) % 97 === 1;
  if (o + 11 > cap) {
    const g = Buffer.allocUnsafe(cap * 2);
    out.copy(g, 0, 0, o); out = g; cap *= 2;
  }
  out[o] = c1;
  out[o + 1] = c2;
  if (valid) {
    out[o + 2] = 32; out[o + 3] = 86; out[o + 4] = 65; out[o + 5] = 76;
    out[o + 6] = 73; out[o + 7] = 68; out[o + 8] = 10; o += 9;
  } else {
    out[o + 2] = 32; out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86;
    out[o + 6] = 65; out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68;
    out[o + 10] = 10; o += 11;
  }
}

writeFileSync('/output/' + inName.slice(0, -3) + '.out', out.subarray(0, o));
