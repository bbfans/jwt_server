import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  type KeyObject,
  createPrivateKey,
  createPublicKey,
} from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { exportJWK, SignJWT, jwtVerify, type JWTPayload } from "jose";

export interface PasswordDigest {
  salt: string;
  hash: string;
}

export function hashPassword(value: string, salt = randomBytes(16).toString("hex")): PasswordDigest {
  return { salt, hash: scryptSync(value, salt, 64).toString("hex") };
}

export function verifyPassword(value: string, salt: string, expectedHash: string): boolean {
  const actual = scryptSync(value, salt, 64);
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function opaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function tokenHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function loadOrCreateSigningKey(keyPath: string): KeyObject {
  try {
    return createPrivateKey(readFileSync(keyPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  mkdirSync(path.dirname(keyPath), { recursive: true });
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(
    keyPath,
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { mode: 0o600 },
  );
  return privateKey;
}

export class TokenService {
  readonly publicKey: KeyObject;

  constructor(
    private readonly privateKey: KeyObject,
    private readonly issuer: string,
    private readonly audience: string,
    private readonly ttlSeconds: number,
  ) {
    this.publicKey = createPublicKey(privateKey);
  }

  async issue(input: {
    subject: string;
    clientId: string;
    scope: string;
    grantType: string;
  }): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      client_id: input.clientId,
      scope: input.scope,
      grant_type: input.grantType,
    })
      .setProtectedHeader({ alg: "RS256", typ: "JWT", kid: "learning-access-key" })
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setSubject(input.subject)
      .setJti(opaqueToken(16))
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + this.ttlSeconds)
      .sign(this.privateKey);
  }

  async verify(token: string): Promise<JWTPayload> {
    const result = await jwtVerify(token, this.publicKey, {
      algorithms: ["RS256"],
      issuer: this.issuer,
      audience: this.audience,
    });
    return result.payload;
  }

  async jwks(): Promise<{ keys: Array<Record<string, unknown>> }> {
    const jwk = await exportJWK(this.publicKey);
    return { keys: [{ ...jwk, alg: "RS256", use: "sig", kid: "learning-access-key" }] };
  }
}
