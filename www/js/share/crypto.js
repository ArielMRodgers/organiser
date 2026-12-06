const subtle = () => globalThis.crypto.subtle;
const KEY = 'organiser-device-key';
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const ECDH = {name:'ECDH', namedCurve:'P-256'};

const sha256 = async bytes => new Uint8Array(await subtle().digest('SHA-256', bytes));
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');

// The code is worked out from the fingerprint, never taken from what a peer says, so it can't be faked
// without also faking the key that a hello later proves.
export function codeFromFingerprint(fp){
  if (typeof fp !== 'string' || !/^[0-9a-f]{64}$/.test(fp)) return null;
  const bits = (parseInt(fp.slice(0, 2), 16) << 7) | (parseInt(fp.slice(2, 4), 16) >> 1);
  // 31 symbols, so each 5-bit group is folded into range; the small bias doesn't matter for telling people apart.
  return [10, 5, 0].map(s => CODE_ALPHABET[((bits >> s) & 31) % CODE_ALPHABET.length]).join('');
}
export async function codeFromPublic(raw){ return codeFromFingerprint(hex(await sha256(raw))); }

export async function deviceIdentity(store = localStorage){
  let saved = null;
  try { saved = JSON.parse(store.getItem(KEY)); } catch(e){}
  if (!saved || !saved.priv || !saved.pub){
    const pair = await subtle().generateKey(ECDH, true, ['deriveBits']);
    saved = {priv:await subtle().exportKey('jwk', pair.privateKey), pub:await subtle().exportKey('jwk', pair.publicKey)};
    store.setItem(KEY, JSON.stringify(saved));
  }
  const privateKey = await subtle().importKey('jwk', saved.priv, ECDH, false, ['deriveBits']);
  const publicKey = await subtle().importKey('jwk', saved.pub, ECDH, true, []);
  const publicRaw = new Uint8Array(await subtle().exportKey('raw', publicKey));
  return {publicRaw, privateKey, fp:await fingerprint(publicRaw), code:await codeFromPublic(publicRaw)};
}

export async function fingerprint(raw){ return hex(await sha256(raw)); }

export async function sessionKey(identity, peerPublicRaw){
  const peer = await subtle().importKey('raw', peerPublicRaw, ECDH, false, []);
  const shared = await subtle().deriveBits({name:'ECDH', public:peer}, identity.privateKey, 256);
  const base = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const salt = new TextEncoder().encode([identity.fp, await fingerprint(peerPublicRaw)].sort().join(''));
  return subtle().deriveKey({name:'HKDF', hash:'SHA-256', salt, info:new TextEncoder().encode('organiser-share-v1')},
    base, {name:'AES-GCM', length:256}, false, ['encrypt', 'decrypt']);
}

export async function seal(key, bytes){
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({name:'AES-GCM', iv}, key, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}

export async function open(key, bytes){
  return new Uint8Array(await subtle().decrypt({name:'AES-GCM', iv:bytes.subarray(0, 12)}, key, bytes.subarray(12)));
}
