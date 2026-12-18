# Fastest Bulk IBAN Checksum Validator — one byte scan, no division in the hot loop

[![make.fun bounty](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/c/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/lolsjjj/makefun-iban-validator-20261218/rank.svg)](https://make.fun/c/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/lolsjjj/makefun-iban-validator-20261218/reward.svg)](https://make.fun/c/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Validates one candidate IBAN per line from `/input/<id>.in` and writes
`<CC> VALID` / `<CC> INVALID` (or `XX INVALID` when the first two
non-space characters are not both ASCII letters) per line to
`/output/<id>.out`, per ISO 13616 mod-97: spaces stripped, upper-cased,
length 15..34, pattern `^[A-Z]{2}\d{2}[A-Z0-9]+$`, rearranged number
congruent to 1 mod 97. Pure Node.js standard library, `node main.ts`.

## Algorithm

One pass over the raw input `Buffer`; no per-line string is ever built.

- **Weighted-sum checksum, zero divisions while scanning.** The rearranged
  number is `rest * 10^6 + head`, where `head` is the first four characters
  expanded to exactly six digits and `rest` is the remainder expanded
  (digit = 1 decimal digit, letter = 2). Since `10^6 ≡ 27 (mod 97)`, only
  `rest mod 97` is needed. With `68 = 10^-1 (mod 97)`, a character whose
  expanded digits start at digit index `i` contributes `C * 68^i` to a
  running sum, where `C = d` for a digit and `C = tens + 68 * ones` for a
  letter. The sum stays under ~2e6; a single `mod 97` at end of line (plus
  a precomputed `27 * 10^(i-1)` factor) finishes the check.
- **One packed table entry per byte.** A 256-entry `Int32Array` maps each
  byte to `C * 256 + step`, where the step drives a packed counter
  `p = length * 64 + i`: digit adds 65, letter adds 66, and **space is
  exactly 0** — zero contribution, zero step — so spaces flow through the
  hot loop with no branch of their own. Length > 34 is `p >= 2240`. The
  low two bits classify a byte alone: 1 digit, 2 letter, 0 other
  (space / LF / punctuation / non-ASCII), which also makes the header
  checks (two leading letters, two check digits) single table lookups.
- **Decided lines are skipped, not scanned.** Bad leading letters, a
  letter in the check digits, a punctuation or non-ASCII byte, or a 35th
  character settles the answer immediately; the rest of the line is skipped
  by scanning for the next LF.
- **One output buffer.** Answer lines are written byte by byte into a
  preallocated buffer (emit inlined at each site, doubling only if a test
  of mostly empty lines outgrows it) and written with a single
  `writeFileSync`.

## Benchmarks

Local machine, Node 24, in-process CPU time per run (startup and file I/O
excluded), best of repeated batches:

| input | this program | reference-style byte loop* | naive regex + BigInt |
|---|---|---|---|
| public practice, 95,189 lines / 2.7 MB | **10.8 ms** | 19.7 ms | — |
| generated mixed, 220,000 lines / 5.6 MB | **16.2 ms** | 21.5 ms | 372 ms |

\* A byte loop accumulating the expanded number and reducing mod 97
whenever it passes 10^7 (the approach the bounty rules describe for the
reference program), with the same skip-to-LF and single-buffer output.

Correctness was checked against a naive brief-literal implementation
(regex + string rearrangement + `BigInt` mod 97) on 220,000 generated
lines covering valid IBANs (lengths 15 and 34, check digits 00/01/02/97/
98/99, `XX` country), one-error variants, checksum-passing strings of
length 12–70, letters in the check digits, punctuation and non-ASCII
letters inside and leading, empty and spaces-only lines, and compact /
grouped / scattered-space / lower / mixed-case layouts — byte-identical
output — plus the three public examples.
