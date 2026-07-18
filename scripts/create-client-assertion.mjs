import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { importPKCS8, SignJWT } from "jose";

const issuer = process.env.ISSUER ?? "http://localhost:9901";
const clientId = process.env.CLIENT_ID ?? "service-assertion";
const databasePath = process.env.DB_PATH ?? path.resolve("data/jwt-learning.db");
const keyPath = process.env.CLIENT_PRIVATE_KEY_PATH ??
  path.join(path.dirname(databasePath), "assertion-client-private.pem");
const privateKey = await importPKCS8(await readFile(keyPath, "utf8"), "RS256");
const now = Math.floor(Date.now() / 1000);

const assertion = await new SignJWT({})
  .setProtectedHeader({ alg: "RS256", typ: "JWT" })
  .setIssuer(clientId)
  .setSubject(clientId)
  .setAudience(`${issuer}/token`)
  .setJti(randomUUID())
  .setIssuedAt(now)
  .setExpirationTime(now + 120)
  .sign(privateKey);

process.stdout.write(assertion);
