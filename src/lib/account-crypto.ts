import crypto from "node:crypto";

export function getAccountEncryptionKey(): Buffer {
  const raw = process.env.ACCOUNT_ENCRYPTION_KEY ?? "";
  if (!/^[\da-f]{64}$/i.test(raw)) {
    throw new Error(
      "ACCOUNT_ENCRYPTION_KEY must be 64 hexadecimal characters (32 random bytes)."
    );
  }
  return Buffer.from(raw, "hex");
}

export function keyedDigest(namespace: string, value: string): string {
  return crypto
    .createHmac("sha256", getAccountEncryptionKey())
    .update(`${namespace}\0${value}`)
    .digest("hex");
}

export function encryptJson(value: unknown, associatedData: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAccountEncryptionKey(), iv);
  cipher.setAAD(Buffer.from(associatedData));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  });
}

export function decryptJson<T>(encrypted: string, associatedData: string): T {
  const payload = JSON.parse(encrypted) as {
    version?: unknown;
    iv?: unknown;
    tag?: unknown;
    ciphertext?: unknown;
  };
  if (
    payload.version !== 1 ||
    typeof payload.iv !== "string" ||
    typeof payload.tag !== "string" ||
    typeof payload.ciphertext !== "string"
  ) {
    throw new Error("Stored encrypted data has an unsupported format.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getAccountEncryptionKey(),
    Buffer.from(payload.iv, "base64")
  );
  decipher.setAAD(Buffer.from(associatedData));
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as T;
}
