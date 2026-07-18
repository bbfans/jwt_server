import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const databasePath = process.env.DB_PATH ?? path.resolve("data/jwt-learning.db");
const publicKeyPath = process.env.ASSERTION_CLIENT_PUBLIC_KEY_PATH ??
  path.join(path.dirname(databasePath), "assertion-client-public.pem");
const privateKeyPath = process.env.CLIENT_PRIVATE_KEY_PATH ??
  path.join(path.dirname(publicKeyPath), "assertion-client-private.pem");

const publicKeyExists = existsSync(publicKeyPath);
const privateKeyExists = existsSync(privateKeyPath);

if (publicKeyExists !== privateKeyExists) {
  throw new Error(
    "Demo assertion key pair is incomplete. Remove the remaining assertion-client PEM file and retry.",
  );
}

if (!publicKeyExists) {
  mkdirSync(path.dirname(publicKeyPath), { recursive: true });
  mkdirSync(path.dirname(privateKeyPath), { recursive: true });

  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(
    privateKeyPath,
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { mode: 0o600 },
  );
  writeFileSync(
    publicKeyPath,
    publicKey.export({ type: "spki", format: "pem" }),
    { mode: 0o644 },
  );
  console.log(`Generated local demo assertion keys in ${path.dirname(privateKeyPath)}`);
}
