import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

const mobileRequire = createRequire(new URL("../apps/mobile/package.json", import.meta.url));
const expoRequire = createRequire(mobileRequire.resolve("expo/package.json"));
const cliRequire = createRequire(expoRequire.resolve("@expo/cli/package.json"));
const forge = cliRequire("node-forge");

describe("Expo CLI node-forge RSA verification", () => {
  it("uses the upstream fix in the CLI and certificate toolchain", () => {
    const certificates = createRequire(cliRequire.resolve("@expo/code-signing-certificates/package.json"));
    expect(cliRequire("node-forge/package.json").version).toBe("1.4.1");
    expect(certificates.resolve("node-forge")).toBe(cliRequire.resolve("node-forge"));
  });

  it("accepts a valid DigestInfo and rejects an extra nested element", () => {
    const { publicKey, privateKey } = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 });
    const digest = forge.md.sha256.create().update("CAVE signing check").digest().getBytes();
    const { Class, Type } = forge.asn1;
    const item = (type: number, value: unknown, constructed = false) =>
      forge.asn1.create(Class.UNIVERSAL, type, constructed, value);
    const digestInfo = (extra: boolean) => forge.asn1.toDer(item(Type.SEQUENCE, [
      item(Type.SEQUENCE, [
        item(Type.OID, forge.asn1.oidToDer(forge.oids.sha256).getBytes()),
        item(Type.NULL, ""),
        ...(extra ? [item(Type.OCTETSTRING, "unconsumed garbage")] : []),
      ], true),
      item(Type.OCTETSTRING, digest),
    ], true)).getBytes();

    expect(publicKey.verify(digest, privateKey.sign(digestInfo(false), "NONE"))).toBe(true);
    expect(() => publicKey.verify(digest, privateKey.sign(digestInfo(true), "NONE")))
      .toThrow(/DigestInfo value/u);
  });
});
