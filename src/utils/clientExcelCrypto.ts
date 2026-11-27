/**
 * ============================================================================
 * [오프라인 복호화 엔진] 브라우저/웹뷰 내장 암호화 엑셀(.xlsx) 복호화기 (clientExcelCrypto.ts)
 * ============================================================================
 * 1. 존재 이유:
 *    카카오뱅크 등에서 내려받는 비밀번호 보호 엑셀(.xlsx)은 OLE CFB 컨테이너 내부에
 *    ECMA-376 Agile(4.4) 또는 Standard(3.2/4.2) 규격으로 암호화되어 저장됩니다.
 *    이 모듈은 Node.js 서버(`/api/excel/parse`) 없이 브라우저 및 안드로이드 WebView
 *    내부에서 100% 오프라인으로 암호를 검증하고 복호화합니다.
 * 2. 동작 방식:
 *    - SheetJS(`xlsx`) 내장 `CFB` 파서로 `EncryptionInfo`와 `EncryptedPackage` 추출
 *    - `crypto.subtle` (미지원 환경에서는 `crypto-js`)로 10만 회 반복 해시 키 유도
 *    - `crypto-js` AES-CBC/ECB NoPadding 복호화로 원본 `.xlsx` ZIP 바이너리 복원
 * ============================================================================
 */
import CryptoJS from 'crypto-js';
import * as XLSX from 'xlsx';

export class ClientExcelCryptoError extends Error {
  code: 'PASSWORD_REQUIRED' | 'INVALID_PASSWORD' | 'UNSUPPORTED_ENCRYPTION';

  constructor(
    code: 'PASSWORD_REQUIRED' | 'INVALID_PASSWORD' | 'UNSUPPORTED_ENCRYPTION',
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const BLOCK_KEYS = {
  verifierHashInput: new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]),
  verifierHashValue: new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]),
  encryptedKeyValue: new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]),
};

function toUint8Array(data: number[] | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function readUInt16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUInt32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeUInt32LE(value: number): Uint8Array {
  const out = new Uint8Array(4);
  out[0] = value & 0xff;
  out[1] = (value >>> 8) & 0xff;
  out[2] = (value >>> 16) & 0xff;
  out[3] = (value >>> 24) & 0xff;
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function encodeUtf16LE(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = (code >>> 8) & 0xff;
  }
  return out;
}

function bytesToWordArray(bytes: Uint8Array): CryptoJS.lib.WordArray {
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    words[i >>> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  return CryptoJS.lib.WordArray.create(words, bytes.length);
}

function wordArrayToBytes(wa: CryptoJS.lib.WordArray): Uint8Array {
  const len = wa.sigBytes;
  const words = wa.words;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = (words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  }
  return out;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function fitKeyLength(bytes: Uint8Array, targetLen: number, fillByte = 0x36): Uint8Array {
  if (bytes.length === targetLen) return bytes;
  if (bytes.length > targetLen) return bytes.subarray(0, targetLen);
  const out = new Uint8Array(targetLen);
  out.fill(fillByte);
  out.set(bytes, 0);
  return out;
}

type SupportedHashAlg = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';

function normalizeHashAlg(raw: string): SupportedHashAlg {
  const upper = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upper === 'SHA512') return 'SHA-512';
  if (upper === 'SHA384') return 'SHA-384';
  if (upper === 'SHA256') return 'SHA-256';
  return 'SHA-1';
}

function hashSyncCryptoJs(alg: SupportedHashAlg, data: Uint8Array): Uint8Array {
  const wa = bytesToWordArray(data);
  let hashed: CryptoJS.lib.WordArray;
  if (alg === 'SHA-512') hashed = CryptoJS.SHA512(wa);
  else if (alg === 'SHA-384') hashed = CryptoJS.SHA384(wa);
  else if (alg === 'SHA-256') hashed = CryptoJS.SHA256(wa);
  else hashed = CryptoJS.SHA1(wa);
  return wordArrayToBytes(hashed);
}

async function digestBytes(alg: SupportedHashAlg, data: Uint8Array): Promise<Uint8Array> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    const res = await globalThis.crypto.subtle.digest(alg, buf);
    return new Uint8Array(res);
  }
  return hashSyncCryptoJs(alg, data);
}

function aesCbcDecryptNoPadding(
  ciphertext: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array
): Uint8Array {
  const decrypted = CryptoJS.AES.decrypt(
    { ciphertext: bytesToWordArray(ciphertext) } as CryptoJS.lib.CipherParams,
    bytesToWordArray(key),
    {
      iv: bytesToWordArray(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.NoPadding,
    }
  );
  return wordArrayToBytes(decrypted);
}

function aesEcbDecryptNoPadding(ciphertext: Uint8Array, key: Uint8Array): Uint8Array {
  const decrypted = CryptoJS.AES.decrypt(
    { ciphertext: bytesToWordArray(ciphertext) } as CryptoJS.lib.CipherParams,
    bytesToWordArray(key),
    {
      mode: CryptoJS.mode.ECB,
      padding: CryptoJS.pad.NoPadding,
    }
  );
  return wordArrayToBytes(decrypted);
}

/**
 * OLE CFB 매직 바이트와 EncryptionInfo/EncryptedPackage 스트림 존재 여부를 확인합니다.
 */
export function isEncryptedExcelBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  for (let i = 0; i < OLE_MAGIC.length; i += 1) {
    if (bytes[i] !== OLE_MAGIC[i]) return false;
  }
  try {
    const cfb = XLSX.CFB.read(bytes, { type: 'array' });
    const hasEncInfo = Boolean(XLSX.CFB.find(cfb, '/EncryptionInfo'));
    const hasEncPkg = Boolean(XLSX.CFB.find(cfb, '/EncryptedPackage'));
    return hasEncInfo && hasEncPkg;
  } catch {
    return false;
  }
}

async function deriveAgilePasswordHash(
  password: string,
  salt: Uint8Array,
  hashAlg: SupportedHashAlg,
  spinCount: number
): Promise<Uint8Array> {
  const pwBytes = encodeUtf16LE(password);
  let h = await digestBytes(hashAlg, concatBytes(salt, pwBytes));

  const subtle = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto.subtle : undefined;
  if (subtle) {
    // 4바이트 카운터 + 해시 버퍼를 재사용해 10만 회 WebCrypto 호출 시 할당 오버헤드를 최소화합니다.
    const iterBuf = new Uint8Array(4 + h.length);
    const iterView = new DataView(iterBuf.buffer);
    for (let i = 0; i < spinCount; i += 1) {
      iterView.setUint32(0, i, true);
      iterBuf.set(h, 4);
      const next = await subtle.digest(hashAlg, iterBuf.buffer);
      h = new Uint8Array(next);
    }
    return h;
  }

  for (let i = 0; i < spinCount; i += 1) {
    h = hashSyncCryptoJs(hashAlg, concatBytes(writeUInt32LE(i), h));
  }
  return h;
}

function extractXmlTagAttrs(xml: string, tagSuffix: string): Record<string, string> | null {
  const regex = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagSuffix}\\b([^>]*)/?>`, 'i');
  const match = xml.match(regex);
  if (!match) return null;
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(match[1])) !== null) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

async function decryptAgilePackage(params: {
  encryptionInfo: Uint8Array;
  encryptedPackage: Uint8Array;
  password: string;
}): Promise<Uint8Array> {
  const xmlText = new TextDecoder('utf-8').decode(params.encryptionInfo.subarray(8)).replace(/\0+$/, '');
  const keyDataAttrs = extractXmlTagAttrs(xmlText, 'keyData');
  const encryptedKeyAttrs = extractXmlTagAttrs(xmlText, 'encryptedKey');

  if (!keyDataAttrs || !encryptedKeyAttrs) {
    throw new ClientExcelCryptoError(
      'UNSUPPORTED_ENCRYPTION',
      '엑셀 암호화 메타데이터를 해석할 수 없습니다.'
    );
  }

  const dataSalt = base64ToBytes(keyDataAttrs.saltValue || '');
  const dataHashAlg = normalizeHashAlg(keyDataAttrs.hashAlgorithm || 'SHA512');
  const dataBlockSize = Number(keyDataAttrs.blockSize || '16');
  const dataKeyBytes = Number(keyDataAttrs.keyBits || '256') / 8;

  const spinCount = Number(encryptedKeyAttrs.spinCount || '100000');
  const encSalt = base64ToBytes(encryptedKeyAttrs.saltValue || '');
  const encHashAlg = normalizeHashAlg(encryptedKeyAttrs.hashAlgorithm || 'SHA512');
  const encKeyBytes = Number(encryptedKeyAttrs.keyBits || '256') / 8;
  const encVerifierHashInput = base64ToBytes(encryptedKeyAttrs.encryptedVerifierHashInput || '');
  const encVerifierHashValue = base64ToBytes(encryptedKeyAttrs.encryptedVerifierHashValue || '');
  const encKeyValue = base64ToBytes(encryptedKeyAttrs.encryptedKeyValue || '');

  const baseHash = await deriveAgilePasswordHash(params.password, encSalt, encHashAlg, spinCount);

  const kVerifierInput = fitKeyLength(
    await digestBytes(encHashAlg, concatBytes(baseHash, BLOCK_KEYS.verifierHashInput)),
    encKeyBytes
  );
  const kVerifierValue = fitKeyLength(
    await digestBytes(encHashAlg, concatBytes(baseHash, BLOCK_KEYS.verifierHashValue)),
    encKeyBytes
  );

  const verifierInputPlain = aesCbcDecryptNoPadding(encVerifierHashInput, kVerifierInput, encSalt);
  const computedVerifierHash = await digestBytes(encHashAlg, verifierInputPlain);
  const expectedVerifierHash = aesCbcDecryptNoPadding(
    encVerifierHashValue,
    kVerifierValue,
    encSalt
  ).subarray(0, computedVerifierHash.length);

  if (!equalBytes(computedVerifierHash, expectedVerifierHash)) {
    throw new ClientExcelCryptoError(
      'INVALID_PASSWORD',
      '비밀번호가 일치하지 않거나 복호화할 수 없는 형식입니다.'
    );
  }

  const kSecret = fitKeyLength(
    await digestBytes(encHashAlg, concatBytes(baseHash, BLOCK_KEYS.encryptedKeyValue)),
    encKeyBytes
  );
  const secretKey = aesCbcDecryptNoPadding(encKeyValue, kSecret, encSalt).subarray(0, dataKeyBytes);

  // EncryptedPackage: 앞 8바이트(UInt64LE 중 하위 32비트 사용)가 복호화 후 실제 파일 크기
  const totalSize = readUInt32LE(params.encryptedPackage, 0);
  const cipherBody = params.encryptedPackage.subarray(8);
  const segmentSize = 4096;
  const chunks: Uint8Array[] = [];

  let segIndex = 0;
  for (let offset = 0; offset < cipherBody.length; offset += segmentSize) {
    const end = Math.min(offset + segmentSize, cipherBody.length);
    const segment = cipherBody.subarray(offset, end);
    const ivHash = await digestBytes(dataHashAlg, concatBytes(dataSalt, writeUInt32LE(segIndex)));
    const iv = fitKeyLength(ivHash, dataBlockSize);
    chunks.push(aesCbcDecryptNoPadding(segment, secretKey, iv));
    segIndex += 1;
  }

  return concatBytes(...chunks).subarray(0, totalSize);
}

async function decryptStandardPackage(params: {
  encryptionInfo: Uint8Array;
  encryptedPackage: Uint8Array;
  password: string;
}): Promise<Uint8Array> {
  const info = params.encryptionInfo;
  const headerSize = readUInt32LE(info, 8);
  const headerStart = 12;
  const keyBits = readUInt32LE(info, headerStart + 16);
  const keyLen = (keyBits || 128) / 8;

  // EncryptionHeader 가변 길이 CSPName 이후 EncryptionVerifier 위치 계산
  const verifierStart = headerStart + headerSize;
  const saltSize = readUInt32LE(info, verifierStart);
  const salt = info.subarray(verifierStart + 4, verifierStart + 4 + saltSize);
  const encryptedVerifier = info.subarray(
    verifierStart + 4 + saltSize,
    verifierStart + 4 + saltSize + 16
  );
  const verifierHashSize = readUInt32LE(info, verifierStart + 4 + saltSize + 16);
  const encryptedVerifierHash = info.subarray(
    verifierStart + 4 + saltSize + 20,
    verifierStart + 4 + saltSize + 20 + 32
  );

  // MS-OFFCRYPTO Standard SHA-1 50,000회 키 유도
  let h = await digestBytes('SHA-1', concatBytes(salt, encodeUtf16LE(params.password)));
  const subtle = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto.subtle : undefined;
  if (subtle) {
    const iterBuf = new Uint8Array(4 + h.length);
    const iterView = new DataView(iterBuf.buffer);
    for (let i = 0; i < 50000; i += 1) {
      iterView.setUint32(0, i, true);
      iterBuf.set(h, 4);
      h = new Uint8Array(await subtle.digest('SHA-1', iterBuf.buffer));
    }
  } else {
    for (let i = 0; i < 50000; i += 1) {
      h = hashSyncCryptoJs('SHA-1', concatBytes(writeUInt32LE(i), h));
    }
  }

  const hFinal = await digestBytes('SHA-1', concatBytes(h, writeUInt32LE(0)));
  const x1Buf = new Uint8Array(64).fill(0x36);
  const x2Buf = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < hFinal.length; i += 1) {
    x1Buf[i] ^= hFinal[i];
    x2Buf[i] ^= hFinal[i];
  }
  const x1 = await digestBytes('SHA-1', x1Buf);
  const x2 = await digestBytes('SHA-1', x2Buf);
  const derivedKey = concatBytes(x1, x2).subarray(0, keyLen);

  const decryptedVerifier = aesEcbDecryptNoPadding(encryptedVerifier, derivedKey);
  const computedHash = await digestBytes('SHA-1', decryptedVerifier);
  const decryptedVerifierHash = aesEcbDecryptNoPadding(encryptedVerifierHash, derivedKey).subarray(
    0,
    verifierHashSize
  );

  if (!equalBytes(computedHash.subarray(0, verifierHashSize), decryptedVerifierHash)) {
    throw new ClientExcelCryptoError(
      'INVALID_PASSWORD',
      '비밀번호가 일치하지 않거나 복호화할 수 없는 형식입니다.'
    );
  }

  const totalSize = readUInt32LE(params.encryptedPackage, 0);
  const cipherBody = params.encryptedPackage.subarray(8);
  return aesEcbDecryptNoPadding(cipherBody, derivedKey).subarray(0, totalSize);
}

/**
 * 암호화된 `.xlsx` 바이트와 비밀번호를 받아 복호화된 순수 `.xlsx` 바이트를 반환합니다.
 */
export async function decryptExcelBytesOffline(
  bytes: Uint8Array,
  password: string
): Promise<Uint8Array> {
  if (!password) {
    throw new ClientExcelCryptoError(
      'PASSWORD_REQUIRED',
      '비밀번호로 보호된 엑셀 파일입니다. 비밀번호를 입력해주세요.'
    );
  }

  const cfb = XLSX.CFB.read(bytes, { type: 'array' });
  const encInfoEntry = XLSX.CFB.find(cfb, '/EncryptionInfo');
  const encPkgEntry = XLSX.CFB.find(cfb, '/EncryptedPackage');
  if (!encInfoEntry || !encPkgEntry) {
    throw new ClientExcelCryptoError(
      'UNSUPPORTED_ENCRYPTION',
      '지원되지 않는 암호화 엑셀 구조입니다.'
    );
  }

  const encryptionInfo = toUint8Array(encInfoEntry.content as number[] | Uint8Array);
  const encryptedPackage = toUint8Array(encPkgEntry.content as number[] | Uint8Array);

  const major = readUInt16LE(encryptionInfo, 0);
  const minor = readUInt16LE(encryptionInfo, 2);

  if (major === 4 && minor === 4) {
    return decryptAgilePackage({ encryptionInfo, encryptedPackage, password });
  }
  if ((major === 3 || major === 4) && minor === 2) {
    return decryptStandardPackage({ encryptionInfo, encryptedPackage, password });
  }

  throw new ClientExcelCryptoError(
    'UNSUPPORTED_ENCRYPTION',
    `지원되지 않는 엑셀 암호화 버전(${major}.${minor})입니다.`
  );
}
