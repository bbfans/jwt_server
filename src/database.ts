import { readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword, tokenHash, verifyPassword } from "./security.js";

export interface ClientRecord {
  client_id: string;
  name: string;
  secret_salt: string | null;
  secret_hash: string | null;
  auth_method: "client_secret" | "private_key_jwt";
  allowed_grants: string;
  allowed_scopes: string;
  redirect_uri: string | null;
  public_key: string | null;
}

export interface AuthorizationCodeRecord {
  code_hash: string;
  client_id: string;
  subject: string;
  redirect_uri: string;
  scopes: string;
  code_challenge: string;
  expires_at: number;
  used_at: number | null;
}

export interface RefreshTokenRecord {
  token_hash: string;
  client_id: string;
  subject: string;
  scopes: string;
  expires_at: number;
  revoked_at: number | null;
}

export class LearningDatabase {
  readonly raw: DatabaseSync;

  constructor(
    databasePath: string,
    assertionClientPublicKeyPath: string,
    learningRedirectUri: string,
  ) {
    if (databasePath !== ":memory:") {
      mkdirSync(path.dirname(databasePath), { recursive: true });
    }
    this.raw = new DatabaseSync(databasePath);
    this.raw.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    this.migrate();
    this.seed(readFileSync(assertionClientPublicKeyPath, "utf8"), learningRedirectUri);
  }

  private migrate(): void {
    this.raw.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS clients (
        client_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        secret_salt TEXT,
        secret_hash TEXT,
        auth_method TEXT NOT NULL,
        allowed_grants TEXT NOT NULL,
        allowed_scopes TEXT NOT NULL,
        redirect_uri TEXT,
        public_key TEXT
      );
      CREATE TABLE IF NOT EXISTS authorization_codes (
        code_hash TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        subject TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        scopes TEXT NOT NULL,
        code_challenge TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER,
        FOREIGN KEY (client_id) REFERENCES clients(client_id)
      );
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        token_hash TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        subject TEXT NOT NULL,
        scopes TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER,
        FOREIGN KEY (client_id) REFERENCES clients(client_id)
      );
      CREATE TABLE IF NOT EXISTS used_assertions (
        jti TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (client_id) REFERENCES clients(client_id)
      );
    `);
  }

  private seed(assertionPublicKey: string, learningRedirectUri: string): void {
    const userPassword = hashPassword("password123");
    this.raw.prepare(`
      INSERT OR IGNORE INTO users (id, username, password_salt, password_hash)
      VALUES (?, ?, ?, ?)
    `).run("user-alice", "alice", userPassword.salt, userPassword.hash);

    this.insertSecretClient({
      clientId: "learning-web",
      name: "Authorization code learning client",
      secret: "web-secret",
      grants: "authorization_code refresh_token",
      scopes: "openid profile messages:read messages:write offline_access",
      redirectUri: learningRedirectUri,
    });
    this.insertSecretClient({
      clientId: "service-secret",
      name: "Client secret learning service",
      secret: "service-secret",
      grants: "client_credentials",
      scopes: "messages:read messages:write",
      redirectUri: null,
    });
    this.raw.prepare(`
      INSERT OR IGNORE INTO clients
        (client_id, name, auth_method, allowed_grants, allowed_scopes, public_key)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      "service-assertion",
      "Private key JWT learning service",
      "private_key_jwt",
      "client_credentials",
      "messages:read",
      assertionPublicKey,
    );
    this.raw.prepare("UPDATE clients SET public_key = ? WHERE client_id = ?")
      .run(assertionPublicKey, "service-assertion");
    this.raw.prepare("UPDATE clients SET redirect_uri = ? WHERE client_id = ?")
      .run(learningRedirectUri, "learning-web");
  }

  private insertSecretClient(input: {
    clientId: string;
    name: string;
    secret: string;
    grants: string;
    scopes: string;
    redirectUri: string | null;
  }): void {
    const digest = hashPassword(input.secret);
    this.raw.prepare(`
      INSERT OR IGNORE INTO clients
        (client_id, name, secret_salt, secret_hash, auth_method, allowed_grants, allowed_scopes, redirect_uri)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.clientId,
      input.name,
      digest.salt,
      digest.hash,
      "client_secret",
      input.grants,
      input.scopes,
      input.redirectUri,
    );
  }

  getClient(clientId: string): ClientRecord | undefined {
    return this.raw.prepare("SELECT * FROM clients WHERE client_id = ?")
      .get(clientId) as ClientRecord | undefined;
  }

  authenticateUser(username: string, password: string): string | undefined {
    const user = this.raw.prepare("SELECT * FROM users WHERE username = ?").get(username) as
      | { id: string; password_salt: string; password_hash: string }
      | undefined;
    if (!user) return undefined;
    return verifyPassword(password, user.password_salt, user.password_hash) ? user.id : undefined;
  }

  saveAuthorizationCode(record: AuthorizationCodeRecord): void {
    this.raw.prepare(`
      INSERT INTO authorization_codes
        (code_hash, client_id, subject, redirect_uri, scopes, code_challenge, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.code_hash,
      record.client_id,
      record.subject,
      record.redirect_uri,
      record.scopes,
      record.code_challenge,
      record.expires_at,
    );
  }

  consumeAuthorizationCode(
    code: string,
    expected: { clientId: string; redirectUri: string; codeChallenge: string },
  ): AuthorizationCodeRecord | undefined {
    const hash = tokenHash(code);
    const now = Math.floor(Date.now() / 1000);
    this.raw.exec("BEGIN IMMEDIATE");
    try {
      const record = this.raw.prepare(`
        SELECT * FROM authorization_codes
        WHERE code_hash = ? AND client_id = ? AND redirect_uri = ? AND code_challenge = ?
          AND used_at IS NULL AND expires_at > ?
      `).get(
        hash,
        expected.clientId,
        expected.redirectUri,
        expected.codeChallenge,
        now,
      ) as AuthorizationCodeRecord | undefined;
      if (!record) {
        this.raw.exec("ROLLBACK");
        return undefined;
      }
      const result = this.raw.prepare(`
        UPDATE authorization_codes SET used_at = ?
        WHERE code_hash = ? AND used_at IS NULL
      `).run(now, hash);
      if (result.changes !== 1) {
        this.raw.exec("ROLLBACK");
        return undefined;
      }
      this.raw.exec("COMMIT");
      return record;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }

  saveRefreshToken(record: RefreshTokenRecord): void {
    this.raw.prepare(`
      INSERT INTO refresh_tokens
        (token_hash, client_id, subject, scopes, expires_at, revoked_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      record.token_hash,
      record.client_id,
      record.subject,
      record.scopes,
      record.expires_at,
      record.revoked_at,
    );
  }

  getActiveRefreshToken(value: string, clientId: string): RefreshTokenRecord | undefined {
    const hash = tokenHash(value);
    const record = this.raw.prepare("SELECT * FROM refresh_tokens WHERE token_hash = ?")
      .get(hash) as RefreshTokenRecord | undefined;
    if (
      !record ||
      record.client_id !== clientId ||
      record.revoked_at !== null ||
      record.expires_at <= Math.floor(Date.now() / 1000)
    ) {
      return undefined;
    }
    return record;
  }

  replaceRefreshToken(
    oldValue: string,
    clientId: string,
    replacement: RefreshTokenRecord,
  ): boolean {
    const oldHash = tokenHash(oldValue);
    const now = Math.floor(Date.now() / 1000);
    this.raw.exec("BEGIN IMMEDIATE");
    try {
      const result = this.raw.prepare(`
        UPDATE refresh_tokens SET revoked_at = ?
        WHERE token_hash = ? AND client_id = ? AND revoked_at IS NULL AND expires_at > ?
      `).run(now, oldHash, clientId, now);
      if (result.changes !== 1) {
        this.raw.exec("ROLLBACK");
        return false;
      }
      this.saveRefreshToken(replacement);
      this.raw.exec("COMMIT");
      return true;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }

  revokeRefreshToken(value: string, clientId: string): boolean {
    const result = this.raw.prepare(`
      UPDATE refresh_tokens SET revoked_at = ?
      WHERE token_hash = ? AND client_id = ? AND revoked_at IS NULL
    `).run(Math.floor(Date.now() / 1000), tokenHash(value), clientId);
    return result.changes > 0;
  }

  isAssertionUsed(jti: string): boolean {
    return Boolean(this.raw.prepare("SELECT 1 FROM used_assertions WHERE jti = ?").get(jti));
  }

  recordAssertion(jti: string, clientId: string, expiresAt: number): void {
    this.raw.prepare("DELETE FROM used_assertions WHERE expires_at <= ?")
      .run(Math.floor(Date.now() / 1000));
    this.raw.prepare("INSERT INTO used_assertions (jti, client_id, expires_at) VALUES (?, ?, ?)")
      .run(jti, clientId, expiresAt);
  }

  close(): void {
    this.raw.close();
  }
}
