export const PROTOCOL = 1;

export function toB64(bytes){
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(b64){
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function encode(msg, binary = new Uint8Array(0)){
  const json = new TextEncoder().encode(JSON.stringify(msg));
  const out = new Uint8Array(4 + json.length + binary.length);
  new DataView(out.buffer).setUint32(0, json.length);
  out.set(json, 4);
  out.set(binary, 4 + json.length);
  return out;
}

export function decode(bytes){
  const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  return {msg:JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + len))), binary:bytes.slice(4 + len)};
}
