import { MemoryCardSchema, MemoryTombstoneSchema, type MemoryCard, type MemoryTombstone } from "@cave/contracts/v2";

export type RecordValue = MemoryCard | MemoryTombstone;
export type Row = { account_id: string; id: string; version: number; sequence: number; sealed: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function additionalData(owner: string, id: string, version: number) {
  return encoder.encode(`memory:v1:${owner}:${id}:${version}`);
}

// Cards can exceed the argument limit of a single String.fromCharCode call.
function base64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

export function memoryCipher(keyHex: string) {
  if (!/^[a-f0-9]{64}$/iu.test(keyHex)) throw new Error("memory-key-invalid");
  const raw = Uint8Array.from(keyHex.match(/../gu) ?? [], pair => Number.parseInt(pair, 16));
  const key = crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  return {
    async seal(value: RecordValue) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({
        name: "AES-GCM", iv, additionalData: additionalData(value.ownerAccountId, value.id, value.version),
      }, await key, encoder.encode(JSON.stringify(value)));
      return base64(iv) + base64(new Uint8Array(data)); // 12-byte IV needs no padding
    },
    async open(row: Row) {
      const bytes = Uint8Array.from(atob(row.sealed), char => char.charCodeAt(0));
      const plaintext = await crypto.subtle.decrypt({
        name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: additionalData(row.account_id, row.id, row.version),
      }, await key, bytes.slice(12));
      const record = MemoryCardSchema.or(MemoryTombstoneSchema).parse(JSON.parse(decoder.decode(plaintext)));
      if (record.ownerAccountId !== row.account_id || record.id !== row.id || record.version !== row.version) {
        throw new Error("memory-record-invalid");
      }
      return record;
    },
  };
}
