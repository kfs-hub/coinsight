/**
 * CoinSight — Local MS-OFFCRYPTO Excel (.xlsx) Decryptor
 *
 * Supports 100% client-side decryption of password-protected OOXML workbooks:
 * - Agile Encryption (MS-OFFCRYPTO v4.4 — Excel 2010–2026: AES-128/192/256-CBC + SHA-512/256/1)
 * - Standard Encryption (MS-OFFCRYPTO v2.2/v3.2/v4.2 — Excel 2007 & Apache POI: AES-128/192/256-ECB + SHA-1)
 *
 * Zero external dependencies; works identically in Browser and Node.js.
 * Never logs passwords or plaintext workbook contents.
 */

import { ERROR_CODES, ParserError } from '../core/exceptions.js';

// ─── Utility Helpers ───

function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function uint32LE(val) {
  const b = new Uint8Array(4);
  b[0] = val & 0xff;
  b[1] = (val >>> 8) & 0xff;
  b[2] = (val >>> 16) & 0xff;
  b[3] = (val >>> 24) & 0xff;
  return b;
}

function encodeUtf16LE(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = (code >>> 8) & 0xff;
  }
  return out;
}

function decodeBase64(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

function bytesEqual(a, b, len) {
  const n = len ?? Math.min(a.length, b.length);
  if (a.length < n || b.length < n) return false;
  let diff = 0;
  for (let i = 0; i < n; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function padOrTruncate(bytes, targetLen, padByte = 0x36) {
  const out = new Uint8Array(targetLen);
  out.fill(padByte);
  out.set(bytes.subarray(0, Math.min(bytes.length, targetLen)));
  return out;
}

// ─── Synchronous SHA-1, SHA-256, SHA-512 (for fast 100k spinCount loops) ───

function rotr32(x, n) { return (x >>> n) | (x << (32 - n)); }
function rotl32(x, n) { return (x << n) | (x >>> (32 - n)); }

export function sha1(data) {
  const msg = data instanceof Uint8Array ? data : new Uint8Array(data);
  const len = msg.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Int32Array(80);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(off + i * 4, false);
    for (let i = 16; i < 80; i++) w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);

    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const temp = (rotl32(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = rotl32(b, 30); b = a; a = temp;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }

  const out = new Uint8Array(20);
  const outDv = new DataView(out.buffer);
  outDv.setInt32(0, h0, false); outDv.setInt32(4, h1, false); outDv.setInt32(8, h2, false);
  outDv.setInt32(12, h3, false); outDv.setInt32(16, h4, false);
  return out;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

export function sha256(data) {
  const msg = data instanceof Uint8Array ? data : new Uint8Array(data);
  const len = msg.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, idx) => outDv.setUint32(idx * 4, v, false));
  return out;
}

const SHA512_K = [
  0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
  0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
  0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
  0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
  0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
  0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
  0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
  0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
  0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
  0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
  0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
  0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
  0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
  0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
  0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
  0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
  0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
  0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
  0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
  0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n
];

const MASK64 = 0xffffffffffffffffn;
function rotr64(x, n) { return ((x >> n) | (x << (64n - n))) & MASK64; }

export function sha512(data) {
  const msg = data instanceof Uint8Array ? data : new Uint8Array(data);
  const len = msg.length;
  const bitLen = BigInt(len) * 8n;
  const paddedLen = Math.ceil((len + 17) / 128) * 128;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setBigUint64(paddedLen - 8, bitLen, false);

  let h0 = 0x6a09e667f3bcc908n, h1 = 0xbb67ae8584caa73bn, h2 = 0x3c6ef372fe94f82bn, h3 = 0xa54ff53a5f1d36f1n;
  let h4 = 0x510e527fade682d1n, h5 = 0x9b05688c2b3e6c1fn, h6 = 0x1f83d9abfb41bd6bn, h7 = 0x5be0cd19137e2179n;
  const w = new BigUint64Array(80);

  for (let off = 0; off < paddedLen; off += 128) {
    for (let i = 0; i < 16; i++) w[i] = dv.getBigUint64(off + i * 8, false);
    for (let i = 16; i < 80; i++) {
      const s0 = rotr64(w[i - 15], 1n) ^ rotr64(w[i - 15], 8n) ^ (w[i - 15] >> 7n);
      const s1 = rotr64(w[i - 2], 19n) ^ rotr64(w[i - 2], 61n) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 80; i++) {
      const S1 = rotr64(e, 14n) ^ rotr64(e, 18n) ^ rotr64(e, 41n);
      const ch = (e & f) ^ ((~e & MASK64) & g);
      const t1 = (h + S1 + ch + SHA512_K[i] + w[i]) & MASK64;
      const S0 = rotr64(a, 28n) ^ rotr64(a, 34n) ^ rotr64(a, 39n);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) & MASK64;
      h = g; g = f; f = e; e = (d + t1) & MASK64;
      d = c; c = b; b = a; a = (t1 + t2) & MASK64;
    }
    h0 = (h0 + a) & MASK64; h1 = (h1 + b) & MASK64; h2 = (h2 + c) & MASK64; h3 = (h3 + d) & MASK64;
    h4 = (h4 + e) & MASK64; h5 = (h5 + f) & MASK64; h6 = (h6 + g) & MASK64; h7 = (h7 + h) & MASK64;
  }

  const out = new Uint8Array(64);
  const outDv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, idx) => outDv.setBigUint64(idx * 8, v, false));
  return out;
}

function hashByName(alg, data) {
  const norm = String(alg || 'SHA512').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (norm === 'SHA1') return sha1(data);
  if (norm === 'SHA256') return sha256(data);
  if (norm === 'SHA512') return sha512(data);
  throw new ParserError(ERROR_CODES.UNSUPPORTED_FORMAT, `Unsupported Office hash algorithm: ${alg}`);
}

// ─── FIPS-197 AES-128 / AES-192 / AES-256 (ECB & CBC) ───

const SBOX = new Uint8Array(256);
const INV_SBOX = new Uint8Array(256);
const RCON = new Uint8Array(15);

(function initAesTables() {
  function gmul(a, b) {
    let p = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>>= 1;
    }
    return p;
  }
  function ginv(a) {
    if (a === 0) return 0;
    let res = 1;
    let base = a;
    let exp = 254;
    while (exp > 0) {
      if (exp & 1) res = gmul(res, base);
      base = gmul(base, base);
      exp >>>= 1;
    }
    return res;
  }
  for (let x = 0; x < 256; x++) {
    const inv = ginv(x);
    let s = inv ^ ((inv << 1) | (inv >>> 7)) ^ ((inv << 2) | (inv >>> 6)) ^ ((inv << 3) | (inv >>> 5)) ^ ((inv << 4) | (inv >>> 4)) ^ 0x63;
    s &= 0xff;
    SBOX[x] = s;
    INV_SBOX[s] = x;
  }
  let rc = 1;
  for (let i = 1; i < RCON.length; i++) {
    RCON[i] = rc;
    rc = gmul(rc, 2);
  }
})();

function xtime(a) { return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; }
function mul(a, b) {
  let r = 0;
  let x = a;
  let y = b;
  while (y > 0) {
    if (y & 1) r ^= x;
    x = xtime(x);
    y >>>= 1;
  }
  return r;
}

function aesExpandKey(key) {
  const nk = key.length / 4; // 4, 6, or 8
  const nr = nk + 6;         // 10, 12, or 14
  const w = new Uint8Array(16 * (nr + 1));
  w.set(key);

  const temp = new Uint8Array(4);
  for (let i = nk; i < 4 * (nr + 1); i++) {
    const off = (i - 1) * 4;
    temp[0] = w[off]; temp[1] = w[off + 1]; temp[2] = w[off + 2]; temp[3] = w[off + 3];
    if (i % nk === 0) {
      const t = temp[0];
      temp[0] = SBOX[temp[1]] ^ RCON[i / nk];
      temp[1] = SBOX[temp[2]];
      temp[2] = SBOX[temp[3]];
      temp[3] = SBOX[t];
    } else if (nk > 6 && i % nk === 4) {
      temp[0] = SBOX[temp[0]]; temp[1] = SBOX[temp[1]]; temp[2] = SBOX[temp[2]]; temp[3] = SBOX[temp[3]];
    }
    const prevOff = (i - nk) * 4;
    const dstOff = i * 4;
    w[dstOff] = w[prevOff] ^ temp[0];
    w[dstOff + 1] = w[prevOff + 1] ^ temp[1];
    w[dstOff + 2] = w[prevOff + 2] ^ temp[2];
    w[dstOff + 3] = w[prevOff + 3] ^ temp[3];
  }
  return { w, nr };
}

function addRoundKey(s, w, round) {
  const off = round * 16;
  for (let i = 0; i < 16; i++) s[i] ^= w[off + i];
}

export function aesEncryptBlock(input, key) {
  const { w, nr } = aesExpandKey(key);
  const s = new Uint8Array(input);
  addRoundKey(s, w, 0);

  for (let r = 1; r <= nr; r++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
    // ShiftRows
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    // MixColumns
    if (r < nr) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4;
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        s[i] = mul(a0, 2) ^ mul(a1, 3) ^ a2 ^ a3;
        s[i + 1] = a0 ^ mul(a1, 2) ^ mul(a2, 3) ^ a3;
        s[i + 2] = a0 ^ a1 ^ mul(a2, 2) ^ mul(a3, 3);
        s[i + 3] = mul(a0, 3) ^ a1 ^ a2 ^ mul(a3, 2);
      }
    }
    addRoundKey(s, w, r);
  }
  return s;
}

export function aesDecryptBlock(input, expanded) {
  const { w, nr } = expanded;
  const s = new Uint8Array(input);
  addRoundKey(s, w, nr);

  for (let r = nr - 1; r >= 0; r--) {
    // InvShiftRows
    let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
    // InvSubBytes
    for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]];
    addRoundKey(s, w, r);
    // InvMixColumns
    if (r > 0) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4;
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        s[i] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9);
        s[i + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13);
        s[i + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11);
        s[i + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14);
      }
    }
  }
  return s;
}

export function aesDecryptEcb(ciphertext, key) {
  const expanded = aesExpandKey(key);
  const blockCount = Math.floor(ciphertext.length / 16);
  const out = new Uint8Array(blockCount * 16);
  for (let b = 0; b < blockCount; b++) {
    const dec = aesDecryptBlock(ciphertext.subarray(b * 16, b * 16 + 16), expanded);
    out.set(dec, b * 16);
  }
  return out;
}

export function aesDecryptCbc(ciphertext, key, iv) {
  const expanded = aesExpandKey(key);
  const blockCount = Math.floor(ciphertext.length / 16);
  const out = new Uint8Array(blockCount * 16);
  let prev = iv.subarray(0, 16);

  for (let b = 0; b < blockCount; b++) {
    const block = ciphertext.subarray(b * 16, b * 16 + 16);
    const dec = aesDecryptBlock(block, expanded);
    for (let i = 0; i < 16; i++) dec[i] ^= prev[i];
    out.set(dec, b * 16);
    prev = block;
  }
  return out;
}

export function aesEncryptEcb(plaintext, key) {
  const paddedLen = Math.ceil(plaintext.length / 16) * 16;
  const padded = new Uint8Array(paddedLen);
  padded.set(plaintext);
  const out = new Uint8Array(paddedLen);
  for (let b = 0; b < paddedLen / 16; b++) {
    out.set(aesEncryptBlock(padded.subarray(b * 16, b * 16 + 16), key), b * 16);
  }
  return out;
}

export function aesEncryptCbc(plaintext, key, iv) {
  const paddedLen = Math.ceil(plaintext.length / 16) * 16;
  const padded = new Uint8Array(paddedLen);
  padded.set(plaintext);
  const out = new Uint8Array(paddedLen);
  let prev = iv.subarray(0, 16);
  for (let b = 0; b < paddedLen / 16; b++) {
    const block = new Uint8Array(16);
    for (let i = 0; i < 16; i++) block[i] = padded[b * 16 + i] ^ prev[i];
    const enc = aesEncryptBlock(block, key);
    out.set(enc, b * 16);
    prev = enc;
  }
  return out;
}

// ─── OLE2 CFB Stream Extractor (uses XLSX.CFB when available, with built-in fallback) ───

function isOle2Bytes(bytes) {
  return bytes.length >= 512 &&
    bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1;
}

function readCfbFallback(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorShift = dv.getUint16(30, true);
  const miniSectorShift = dv.getUint16(32, true);
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;
  const firstDirSector = dv.getUint32(48, true);
  const miniCutoff = dv.getUint32(56, true);
  const firstMiniFatSector = dv.getUint32(60, true);
  const firstDifatSector = dv.getUint32(68, true);
  const numDifatSectors = dv.getUint32(72, true);

  const ENDOFCHAIN = 0xfffffffe;
  const FREESECT = 0xffffffff;

  const readSector = (secId) => {
    const start = (secId + 1) * sectorSize;
    return bytes.subarray(start, Math.min(bytes.length, start + sectorSize));
  };

  // Collect FAT sector IDs from header DIFAT (109 entries) + extra DIFAT sectors
  const fatSectors = [];
  for (let i = 0; i < 109; i++) {
    const id = dv.getUint32(76 + i * 4, true);
    if (id !== FREESECT && id !== ENDOFCHAIN) fatSectors.push(id);
  }
  let difatSec = firstDifatSector;
  for (let d = 0; d < numDifatSectors && difatSec !== ENDOFCHAIN && difatSec !== FREESECT; d++) {
    const sec = readSector(difatSec);
    const sdv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
    const perSec = sectorSize / 4 - 1;
    for (let i = 0; i < perSec; i++) {
      const id = sdv.getUint32(i * 4, true);
      if (id !== FREESECT && id !== ENDOFCHAIN) fatSectors.push(id);
    }
    difatSec = sdv.getUint32(perSec * 4, true);
  }

  // Build FAT table
  const fat = [];
  for (const fsId of fatSectors) {
    const sec = readSector(fsId);
    const sdv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
    for (let i = 0; i < sectorSize / 4; i++) fat.push(sdv.getUint32(i * 4, true));
  }

  const readChain = (startSec, maxBytes = Infinity) => {
    const chunks = [];
    let cur = startSec;
    let total = 0;
    const seen = new Set();
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < fat.length && !seen.has(cur) && total < maxBytes) {
      seen.add(cur);
      const sec = readSector(cur);
      chunks.push(sec);
      total += sec.length;
      cur = fat[cur];
    }
    const full = concatBytes(...chunks);
    return Number.isFinite(maxBytes) ? full.subarray(0, maxBytes) : full;
  };

  // Directory entries
  const dirBytes = readChain(firstDirSector);
  const dirDv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const entries = [];
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = dirDv.getUint16(off + 64, true);
    const type = dirBytes[off + 66];
    if (type === 0 || nameLen < 2 || nameLen > 64) continue;
    let name = '';
    for (let i = 0; i < nameLen - 2; i += 2) {
      name += String.fromCharCode(dirDv.getUint16(off + i, true));
    }
    const startSec = dirDv.getUint32(off + 116, true);
    const size = dirDv.getUint32(off + 120, true);
    entries.push({ name, type, startSec, size });
  }

  const rootEntry = entries.find(e => e.type === 5);
  const miniStream = rootEntry && rootEntry.startSec !== ENDOFCHAIN && rootEntry.startSec !== FREESECT
    ? readChain(rootEntry.startSec, rootEntry.size)
    : new Uint8Array(0);

  const miniFat = [];
  if (firstMiniFatSector !== ENDOFCHAIN && firstMiniFatSector !== FREESECT) {
    const mfBytes = readChain(firstMiniFatSector);
    const mfdv = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
    for (let i = 0; i + 4 <= mfBytes.length; i += 4) miniFat.push(mfdv.getUint32(i, true));
  }

  const readEntry = (entry) => {
    if (!entry) return null;
    if (entry.size < miniCutoff && miniStream.length > 0 && miniFat.length > 0) {
      const chunks = [];
      let cur = entry.startSec;
      let total = 0;
      const seen = new Set();
      while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < miniFat.length && !seen.has(cur) && total < entry.size) {
        seen.add(cur);
        const start = cur * miniSectorSize;
        chunks.push(miniStream.subarray(start, Math.min(miniStream.length, start + miniSectorSize)));
        total += miniSectorSize;
        cur = miniFat[cur];
      }
      return concatBytes(...chunks).subarray(0, entry.size);
    }
    return readChain(entry.startSec, entry.size);
  };

  const map = new Map();
  for (const e of entries) {
    if (e.type === 2) {
      map.set(e.name.toLowerCase(), () => readEntry(e));
    }
  }
  return map;
}

function getOle2Stream(bytes, streamName, cfbLib = null) {
  if (cfbLib && typeof cfbLib.read === 'function' && typeof cfbLib.find === 'function') {
    try {
      const cfb = cfbLib.read(bytes, { type: 'array' });
      const found = cfbLib.find(cfb, `/${streamName}`) || cfbLib.find(cfb, streamName);
      if (found && found.content) {
        return found.content instanceof Uint8Array ? found.content : new Uint8Array(found.content);
      }
    } catch {
      // Fall through to built-in OLE2 reader
    }
  }
  const map = readCfbFallback(bytes);
  const getter = map.get(streamName.toLowerCase());
  return getter ? getter() : null;
}

// ─── MS-OFFCRYPTO Agile Encryption (v4.4) ───

function parseXmlAttrs(tagBody) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(tagBody)) !== null) attrs[m[1]] = m[2];
  return attrs;
}

function deriveAgileKey(password, salt, spinCount, hashAlg, blockKey, keyBytes) {
  let h = hashByName(hashAlg, concatBytes(salt, encodeUtf16LE(password)));
  const iterBuf = new Uint8Array(4 + h.length);
  for (let i = 0; i < spinCount; i++) {
    iterBuf[0] = i & 0xff;
    iterBuf[1] = (i >>> 8) & 0xff;
    iterBuf[2] = (i >>> 16) & 0xff;
    iterBuf[3] = (i >>> 24) & 0xff;
    iterBuf.set(h, 4);
    h = hashByName(hashAlg, iterBuf);
  }
  const hKey = hashByName(hashAlg, concatBytes(h, blockKey));
  return padOrTruncate(hKey, keyBytes, 0x36);
}

export function decryptAgilePackage(encryptionInfoBytes, encryptedPackageBytes, password) {
  const xmlText = new TextDecoder('utf-8', { fatal: false })
    .decode(encryptionInfoBytes.subarray(8))
    .replace(/\0+$/, '');

  const keyDataMatch = xmlText.match(/<keyData\b([^>]*)\/?>/i);
  const encKeyMatch = xmlText.match(/<(?:[a-z0-9_]+:)?encryptedKey\b([^>]*)\/?>/i);
  if (!keyDataMatch || !encKeyMatch) {
    throw new ParserError(ERROR_CODES.CORRUPTED_FILE, 'Malformed Office Agile EncryptionInfo XML.');
  }

  const keyData = parseXmlAttrs(keyDataMatch[1]);
  const encKey = parseXmlAttrs(encKeyMatch[1]);

  const spinCount = parseInt(encKey.spinCount || '100000', 10);
  const keyBits = parseInt(encKey.keyBits || '256', 10);
  const keyBytes = keyBits / 8;
  const hashAlg = encKey.hashAlgorithm || 'SHA512';
  const hashSize = parseInt(encKey.hashSize || '64', 10);
  const blockSize = parseInt(encKey.blockSize || '16', 10);
  const encSalt = decodeBase64(encKey.saltValue);
  const iv = padOrTruncate(encSalt, blockSize, 0x36);

  const encVerifierInput = decodeBase64(encKey.encryptedVerifierHashInput);
  const encVerifierHash = decodeBase64(encKey.encryptedVerifierHashValue);
  const encKeyValue = decodeBase64(encKey.encryptedKeyValue);

  // 1. Verify password
  const verifierInputKey = deriveAgileKey(
    password, encSalt, spinCount, hashAlg,
    new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]),
    keyBytes
  );
  const verifierInput = aesDecryptCbc(encVerifierInput, verifierInputKey, iv);

  const verifierHashKey = deriveAgileKey(
    password, encSalt, spinCount, hashAlg,
    new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]),
    keyBytes
  );
  const expectedVerifierHash = aesDecryptCbc(encVerifierHash, verifierHashKey, iv).subarray(0, hashSize);
  const actualVerifierHash = hashByName(hashAlg, verifierInput);

  if (!bytesEqual(expectedVerifierHash, actualVerifierHash, hashSize)) {
    throw new ParserError(
      ERROR_CODES.PASSWORD_INCORRECT,
      'Incorrect password for this Excel statement. Please check and try again.',
      { recoverable: true, isPasswordProtected: true }
    );
  }

  // 2. Decrypt package secret key
  const secretKeyEncKey = deriveAgileKey(
    password, encSalt, spinCount, hashAlg,
    new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]),
    keyBytes
  );
  const pkgKeyBytes = parseInt(keyData.keyBits || '256', 10) / 8;
  const secretKey = aesDecryptCbc(encKeyValue, secretKeyEncKey, iv).subarray(0, pkgKeyBytes);

  // 3. Decrypt 4096-byte segments of /EncryptedPackage
  const pkgDv = new DataView(encryptedPackageBytes.buffer, encryptedPackageBytes.byteOffset, encryptedPackageBytes.byteLength);
  const totalSize = Number(pkgDv.getBigUint64(0, true));
  const pkgSalt = decodeBase64(keyData.saltValue);
  const pkgHashAlg = keyData.hashAlgorithm || 'SHA512';
  const pkgBlockSize = parseInt(keyData.blockSize || '16', 10);

  const encData = encryptedPackageBytes.subarray(8);
  const segmentSize = 4096;
  const out = new Uint8Array(encData.length);

  for (let segIdx = 0, off = 0; off < encData.length; segIdx++, off += segmentSize) {
    const seg = encData.subarray(off, Math.min(encData.length, off + segmentSize));
    const segIv = padOrTruncate(hashByName(pkgHashAlg, concatBytes(pkgSalt, uint32LE(segIdx))), pkgBlockSize, 0x36);
    const decSeg = aesDecryptCbc(seg, secretKey, segIv);
    out.set(decSeg, off);
  }

  return out.subarray(0, totalSize);
}

// ─── MS-OFFCRYPTO Standard Encryption (v2.2 / v3.2 / v4.2 — Excel 2007 & Apache POI) ───

function deriveStandardKey(password, salt, keyBits) {
  let h = sha1(concatBytes(salt, encodeUtf16LE(password)));
  const iterBuf = new Uint8Array(4 + h.length);
  for (let i = 0; i < 50000; i++) {
    iterBuf[0] = i & 0xff;
    iterBuf[1] = (i >>> 8) & 0xff;
    iterBuf[2] = (i >>> 16) & 0xff;
    iterBuf[3] = (i >>> 24) & 0xff;
    iterBuf.set(h, 4);
    h = sha1(iterBuf);
  }
  const hFinal = sha1(concatBytes(h, uint32LE(0)));

  const x1Buf = new Uint8Array(64).fill(0x36);
  for (let i = 0; i < hFinal.length; i++) x1Buf[i] ^= hFinal[i];
  const x1 = sha1(x1Buf);

  const x2Buf = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < hFinal.length; i++) x2Buf[i] ^= hFinal[i];
  const x2 = sha1(x2Buf);

  return concatBytes(x1, x2).subarray(0, keyBits / 8);
}

export function decryptStandardPackage(encryptionInfoBytes, encryptedPackageBytes, password) {
  const dv = new DataView(encryptionInfoBytes.buffer, encryptionInfoBytes.byteOffset, encryptionInfoBytes.byteLength);
  const headerSize = dv.getUint32(8, true);
  // EncryptionHeader starts at offset 12: flags(0), sizeExtra(4), algId(8), algIdHash(12), keySize(16)
  let keyBits = dv.getUint32(12 + 16, true);
  if (!keyBits) keyBits = 128;

  const verifierOff = 12 + headerSize;
  const saltSize = dv.getUint32(verifierOff, true);
  const salt = encryptionInfoBytes.subarray(verifierOff + 4, verifierOff + 4 + saltSize);
  const encVerifier = encryptionInfoBytes.subarray(verifierOff + 4 + saltSize, verifierOff + 4 + saltSize + 16);
  const verifierHashSize = dv.getUint32(verifierOff + 4 + saltSize + 16, true);
  const encVerifierHash = encryptionInfoBytes.subarray(verifierOff + 4 + saltSize + 20, verifierOff + 4 + saltSize + 20 + 32);

  const key = deriveStandardKey(password, salt, keyBits);
  const verifier = aesDecryptEcb(encVerifier, key);
  const expectedHash = aesDecryptEcb(encVerifierHash, key).subarray(0, verifierHashSize);
  const actualHash = sha1(verifier);

  if (!bytesEqual(expectedHash, actualHash, verifierHashSize)) {
    throw new ParserError(
      ERROR_CODES.PASSWORD_INCORRECT,
      'Incorrect password for this Excel statement. Please check and try again.',
      { recoverable: true, isPasswordProtected: true }
    );
  }

  const pkgDv = new DataView(encryptedPackageBytes.buffer, encryptedPackageBytes.byteOffset, encryptedPackageBytes.byteLength);
  const totalSize = Number(pkgDv.getBigUint64(0, true));
  const decrypted = aesDecryptEcb(encryptedPackageBytes.subarray(8), key);
  return decrypted.subarray(0, totalSize);
}

// ─── Public Entry Point ───

/**
 * Inspects an Excel buffer; if it is an MS-OFFCRYPTO encrypted OOXML workbook,
 * decrypts and returns the unlocked .xlsx ZIP Uint8Array.
 * If not encrypted, returns { decrypted: false, bytes }.
 */
export function decryptOfficeWorkbookIfNeeded(bytes, password = '', { cfbLib = null } = {}) {
  if (!isOle2Bytes(bytes)) {
    return { decrypted: false, bytes };
  }

  const encInfo = getOle2Stream(bytes, 'EncryptionInfo', cfbLib);
  const encPkg = getOle2Stream(bytes, 'EncryptedPackage', cfbLib);

  if (!encInfo || !encPkg) {
    // Check for legacy BIFF8 encrypted .xls (Workbook stream containing FILEPASS record 0x002F)
    const wbStream = getOle2Stream(bytes, 'Workbook', cfbLib) || getOle2Stream(bytes, 'Book', cfbLib);
    if (wbStream && wbStream.length >= 16) {
      const wdv = new DataView(wbStream.buffer, wbStream.byteOffset, wbStream.byteLength);
      let off = 0;
      for (let step = 0; step < 25 && off + 4 <= wbStream.length; step++) {
        const recType = wdv.getUint16(off, true);
        const recLen = wdv.getUint16(off + 2, true);
        if (recType === 0x002f) {
          throw new ParserError(
            ERROR_CODES.UNSUPPORTED_FORMAT,
            'This legacy .xls file uses older BIFF8 encryption which browsers cannot decrypt directly. Open it in Excel and Save As .xlsx or .csv, then upload.',
            { recoverable: true, suggestedAction: 'Open in Excel → Save As .xlsx or .csv.' }
          );
        }
        off += 4 + recLen;
      }
    }
    return { decrypted: false, bytes };
  }

  if (!password) {
    throw new ParserError(
      ERROR_CODES.PASSWORD_REQUIRED,
      'This Excel statement is password-protected. Please enter the password to unlock it.',
      { recoverable: true, isPasswordProtected: true }
    );
  }

  const dv = new DataView(encInfo.buffer, encInfo.byteOffset, encInfo.byteLength);
  const vMajor = dv.getUint16(0, true);
  const vMinor = dv.getUint16(2, true);

  let unlockedBytes;
  if (vMajor === 4 && vMinor === 4) {
    unlockedBytes = decryptAgilePackage(encInfo, encPkg, password);
  } else if ((vMajor === 2 || vMajor === 3 || vMajor === 4) && vMinor === 2) {
    unlockedBytes = decryptStandardPackage(encInfo, encPkg, password);
  } else {
    throw new ParserError(
      ERROR_CODES.UNSUPPORTED_FORMAT,
      `Unsupported Excel encryption version (${vMajor}.${vMinor}). Open in Excel and Save As .xlsx or .csv.`,
      { recoverable: true }
    );
  }

  return { decrypted: true, bytes: unlockedBytes };
}
