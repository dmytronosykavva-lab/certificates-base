/**
 * Pure-JS OpenBSD/PHP bcrypt ($2y$) implementation with zero external dependencies.
 * Generates Blowfish initial P/S tables directly from hex digits of pi - 3 via Machin's formula.
 * Verified against official OpenBSD/PHP test vectors.
 */
import crypto from 'node:crypto';

const BCRYPT_ALPHABET = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const BCRYPT_DECODE = new Int16Array(128).fill(-1);
for (let i = 0; i < BCRYPT_ALPHABET.length; i++) {
  BCRYPT_DECODE[BCRYPT_ALPHABET.charCodeAt(i)] = i;
}

// Compute floor(scale * atan(1/x)) via Taylor series in BigInt
function atanRecip(x, scale) {
  const xBig = BigInt(x);
  const xSq = xBig * xBig;
  let term = scale / xBig;
  let sum = term;
  let n = 1n;
  while (term !== 0n) {
    term = term / xSq;
    const contrib = term / (2n * n + 1n);
    if (contrib === 0n) break;
    if (n % 2n === 1n) {
      sum -= contrib;
    } else {
      sum += contrib;
    }
    n += 1n;
  }
  return sum;
}

let cachedInitState = null;

function getBlowfishInitTables() {
  if (cachedInitState) return cachedInitState;

  const pLen = 18;
  const sLen = 1024; // 4 * 256
  const totalWords = pLen + sLen; // 1042
  const neededHexDigits = totalWords * 8; // 8336
  const guardHexDigits = 32;
  const shiftHex = neededHexDigits + guardHexDigits;
  const scale = 16n ** BigInt(shiftHex);

  // Machin's formula: pi = 16 * atan(1/5) - 4 * atan(1/239)
  const piScaled = 16n * atanRecip(5, scale) - 4n * atanRecip(239, scale);
  const fracScaled = piScaled - 3n * scale;
  const hexFull = fracScaled.toString(16).padStart(shiftHex, '0').slice(0, neededHexDigits);

  const P = new Uint32Array(pLen);
  const S = new Uint32Array(sLen);
  let pos = 0;
  for (let i = 0; i < pLen; i++) {
    P[i] = parseInt(hexFull.slice(pos, pos + 8), 16) >>> 0;
    pos += 8;
  }
  for (let i = 0; i < sLen; i++) {
    S[i] = parseInt(hexFull.slice(pos, pos + 8), 16) >>> 0;
    pos += 8;
  }

  cachedInitState = { P, S };
  return cachedInitState;
}

function bfRound(xl, xr, n, P, S) {
  let a = (xr >>> 24) & 0xff;
  let b = (xr >>> 16) & 0xff;
  let c = (xr >>> 8) & 0xff;
  let d = xr & 0xff;
  let f = (S[a] + S[256 + b]) >>> 0;
  f = (f ^ S[512 + c]) >>> 0;
  f = (f + S[768 + d]) >>> 0;
  return (xl ^ f ^ P[n]) >>> 0;
}

function bfEncipher(lr, offset, P, S) {
  let xl = lr[offset] >>> 0;
  let xr = lr[offset + 1] >>> 0;

  xl = (xl ^ P[0]) >>> 0;
  for (let i = 1; i < 16; i += 2) {
    xr = bfRound(xr, xl, i, P, S);
    xl = bfRound(xl, xr, i + 1, P, S);
  }
  xr = (xr ^ P[17]) >>> 0;

  lr[offset] = xr;
  lr[offset + 1] = xl;
}

function readKeyWordBE(key, state) {
  let word = 0;
  let idx = state.idx;
  for (let i = 0; i < 4; i++) {
    word = ((word << 8) | key[idx]) >>> 0;
    idx++;
    if (idx >= key.length) idx = 0;
  }
  state.idx = idx;
  return word >>> 0;
}

function eksExpandKey(P, S, data, key) {
  const keyState = { idx: 0 };
  for (let i = 0; i < 18; i++) {
    P[i] = (P[i] ^ readKeyWordBE(key, keyState)) >>> 0;
  }

  const dataState = { idx: 0 };
  const lr = new Uint32Array(2);
  for (let i = 0; i < 18; i += 2) {
    lr[0] = (lr[0] ^ readKeyWordBE(data, dataState)) >>> 0;
    lr[1] = (lr[1] ^ readKeyWordBE(data, dataState)) >>> 0;
    bfEncipher(lr, 0, P, S);
    P[i] = lr[0];
    P[i + 1] = lr[1];
  }
  for (let i = 0; i < 1024; i += 2) {
    lr[0] = (lr[0] ^ readKeyWordBE(data, dataState)) >>> 0;
    lr[1] = (lr[1] ^ readKeyWordBE(data, dataState)) >>> 0;
    bfEncipher(lr, 0, P, S);
    S[i] = lr[0];
    S[i + 1] = lr[1];
  }
}

function eksKey(P, S, key) {
  const keyState = { idx: 0 };
  for (let i = 0; i < 18; i++) {
    P[i] = (P[i] ^ readKeyWordBE(key, keyState)) >>> 0;
  }

  const lr = new Uint32Array(2);
  for (let i = 0; i < 18; i += 2) {
    bfEncipher(lr, 0, P, S);
    P[i] = lr[0];
    P[i + 1] = lr[1];
  }
  for (let i = 0; i < 1024; i += 2) {
    bfEncipher(lr, 0, P, S);
    S[i] = lr[0];
    S[i + 1] = lr[1];
  }
}

function bcryptBase64Encode(bytes, length) {
  let out = '';
  let off = 0;
  while (off < length) {
    let c1 = bytes[off++] & 0xff;
    out += BCRYPT_ALPHABET[(c1 >>> 2) & 0x3f];
    c1 = (c1 & 0x03) << 4;
    if (off >= length) {
      out += BCRYPT_ALPHABET[c1 & 0x3f];
      break;
    }

    let c2 = bytes[off++] & 0xff;
    c1 |= (c2 >>> 4) & 0x0f;
    out += BCRYPT_ALPHABET[c1 & 0x3f];
    c1 = (c2 & 0x0f) << 2;
    if (off >= length) {
      out += BCRYPT_ALPHABET[c1 & 0x3f];
      break;
    }

    c2 = bytes[off++] & 0xff;
    c1 |= (c2 >>> 6) & 0x03;
    out += BCRYPT_ALPHABET[c1 & 0x3f];
    out += BCRYPT_ALPHABET[c2 & 0x3f];
  }
  return out;
}

function bcryptBase64Decode(str, maxBytes) {
  const out = new Uint8Array(maxBytes);
  let off = 0;
  let oLen = 0;
  const sLen = str.length;

  while (off < sLen - 1 && oLen < maxBytes) {
    const code1 = str.charCodeAt(off++);
    const code2 = str.charCodeAt(off++);
    const c1 = code1 < 128 ? BCRYPT_DECODE[code1] : -1;
    const c2 = code2 < 128 ? BCRYPT_DECODE[code2] : -1;
    if (c1 === -1 || c2 === -1) break;

    out[oLen++] = ((c1 << 2) | ((c2 & 0x30) >>> 4)) & 0xff;
    if (oLen >= maxBytes || off >= sLen) break;

    const code3 = str.charCodeAt(off++);
    const c3 = code3 < 128 ? BCRYPT_DECODE[code3] : -1;
    if (c3 === -1) break;

    out[oLen++] = (((c2 & 0x0f) << 4) | ((c3 & 0x3c) >>> 2)) & 0xff;
    if (oLen >= maxBytes || off >= sLen) break;

    const code4 = str.charCodeAt(off++);
    const c4 = code4 < 128 ? BCRYPT_DECODE[code4] : -1;
    if (c4 === -1) break;

    out[oLen++] = (((c3 & 0x03) << 6) | c4) & 0xff;
  }

  return out.subarray(0, oLen);
}

// "OrpheanBeholderScryDoubt" as 6 big-endian 32-bit words
const BF_CRYPT_CIPHERTEXT = new Uint32Array([
  0x4f727068, 0x65616e42, 0x65686f6c, 0x64657253, 0x63727944, 0x6f756274,
]);

export function bcryptHashWithSalt(password, fullSalt) {
  const m = /^\$(2[aby])\$(\d{2})\$([./A-Za-z0-9]{22})/.exec(fullSalt);
  if (!m) {
    throw new Error(`Invalid bcrypt salt format: ${fullSalt}`);
  }
  const version = m[1];
  const cost = Number.parseInt(m[2], 10);
  if (cost < 4 || cost > 16) {
    throw new Error(`Unsupported bcrypt cost factor: ${cost}`);
  }
  const saltEncoded = m[3];
  const saltBytes = bcryptBase64Decode(saltEncoded, 16);
  if (saltBytes.length !== 16) {
    throw new Error('Decoded bcrypt salt must be exactly 16 bytes.');
  }

  const pwBuf = Buffer.from(String(password), 'utf8');
  const clampedLen = Math.min(pwBuf.length, 72);
  const key = new Uint8Array(clampedLen + 1);
  for (let i = 0; i < clampedLen; i++) {
    key[i] = pwBuf[i];
  }
  key[clampedLen] = 0; // trailing NUL required by $2a$/$2b$/$2y$

  const init = getBlowfishInitTables();
  const P = new Uint32Array(init.P);
  const S = new Uint32Array(init.S);

  eksExpandKey(P, S, saltBytes, key);
  const rounds = 1 << cost;
  for (let i = 0; i < rounds; i++) {
    eksKey(P, S, key);
    eksKey(P, S, saltBytes);
  }

  const cdata = new Uint32Array(BF_CRYPT_CIPHERTEXT);
  for (let r = 0; r < 64; r++) {
    bfEncipher(cdata, 0, P, S);
    bfEncipher(cdata, 2, P, S);
    bfEncipher(cdata, 4, P, S);
  }

  const outBytes = new Uint8Array(24);
  for (let i = 0; i < 6; i++) {
    outBytes[i * 4] = (cdata[i] >>> 24) & 0xff;
    outBytes[i * 4 + 1] = (cdata[i] >>> 16) & 0xff;
    outBytes[i * 4 + 2] = (cdata[i] >>> 8) & 0xff;
    outBytes[i * 4 + 3] = cdata[i] & 0xff;
  }

  const hashEncoded = bcryptBase64Encode(outBytes, 23);
  const costStr = String(cost).padStart(2, '0');
  return `$${version}$${costStr}$${saltEncoded}${hashEncoded}`;
}

export function bcryptHash(password, cost = 10) {
  const saltBytes = crypto.randomBytes(16);
  const saltEncoded = bcryptBase64Encode(saltBytes, 16);
  const costStr = String(cost).padStart(2, '0');
  return bcryptHashWithSalt(password, `$2y$${costStr}$${saltEncoded}`);
}

export function verifyBcryptSelfTest() {
  const vectors = [
    {
      password: '',
      salt: '$2y$06$DCq7YPn5Rq63x1Lad4cll.',
      expected: '$2y$06$DCq7YPn5Rq63x1Lad4cll.TV4S6ytwfsfvkgY8jIucDrjc8deX1s.',
    },
    {
      password: 'abcdefghijklmnopqrstuvwxyz',
      salt: '$2a$06$.rCVZVOThsIa97pEDOxvGu',
      expected: '$2a$06$.rCVZVOThsIa97pEDOxvGuRRgzG64bvtJ0938xuqzv18d3ZpQhstC',
    },
  ];

  for (const v of vectors) {
    const actual = bcryptHashWithSalt(v.password, v.salt);
    if (actual !== v.expected) {
      throw new Error(
        `bcrypt self-test FAILED for salt=${v.salt}\n  expected: ${v.expected}\n  actual:   ${actual}`
      );
    }
  }
}
