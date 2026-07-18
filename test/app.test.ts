import assert from "node:assert/strict";
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { SignJWT } from "jose";
import { createApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
import { LearningDatabase } from "../src/database.js";
import { CLIENT_ASSERTION_TYPE } from "../src/oauth.js";
import { pkceChallenge } from "../src/security.js";

const workDirectory = mkdtempSync(path.join(tmpdir(), "jwt-learning-test-"));
const assertionPrivateKeyPath = path.join(workDirectory, "assertion-client-private.pem");
const assertionPublicKeyPath = path.join(workDirectory, "assertion-client-public.pem");
const assertionKeyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
writeFileSync(
  assertionPrivateKeyPath,
  assertionKeyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
  { mode: 0o600 },
);
writeFileSync(
  assertionPublicKeyPath,
  assertionKeyPair.publicKey.export({ type: "spki", format: "pem" }),
  { mode: 0o644 },
);
const config: AppConfig = {
  host: "127.0.0.1",
  port: 0,
  issuer: "http://issuer.test",
  audience: "learning-api",
  databasePath: path.join(workDirectory, "test.db"),
  signingKeyPath: path.join(workDirectory, "signing.pem"),
  assertionClientPublicKeyPath: assertionPublicKeyPath,
  accessTokenTtlSeconds: 300,
  refreshTokenTtlSeconds: 3600,
  authorizationCodeTtlSeconds: 120,
  mockIssuer: undefined,
  mockAudience: undefined,
  mockJwksUrl: undefined,
};

let server: Server;
let baseUrl: string;
let closeDatabase: () => void;

before(async () => {
  const runtime = await createApp(config);
  closeDatabase = () => runtime.database.close();
  await new Promise<void>((resolve) => {
    server = runtime.app.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  assert(address && typeof address === "object");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  closeDatabase();
  rmSync(workDirectory, { recursive: true, force: true });
});

function form(input: Record<string, string>): URLSearchParams {
  return new URLSearchParams(input);
}

async function json(response: Response): Promise<Record<string, any>> {
  return response.json() as Promise<Record<string, any>>;
}

test("根路径提供中文学习控制台和服务状态", async () => {
  const pageResponse = await fetch(`${baseUrl}/`);
  assert.equal(pageResponse.status, 200);
  assert.match(pageResponse.headers.get("content-security-policy") ?? "", /connect-src 'self'/);
  const html = await pageResponse.text();
  assert.match(html, /JWT 本地学习控制台/);
  assert.match(html, /授权码 \+ PKCE/);

  const statusResponse = await fetch(`${baseUrl}/api/status`);
  assert.equal(statusResponse.status, 200);
  assert.deepEqual(await json(statusResponse), { app: true, mock: false });
});

test("mock debugger 的宿主和容器端口保持一致", () => {
  const compose = readFileSync("docker-compose.yml", "utf8");
  assert.match(compose, /BIND_ADDRESS:-127\.0\.0\.1}:9902:9902/);
  assert.match(compose, /SERVER_PORT: "9902"/);
  assert.match(compose, /localhost:9902\/isalive/);
  assert.match(compose, /mock-oauth2-server:9902\/default\/jwks/);
});

test("Compose 支持用内网 IP 生成 issuer 和端口绑定", () => {
  const compose = readFileSync("docker-compose.yml", "utf8");
  const startLan = readFileSync("scripts/start-lan.sh", "utf8");
  assert.match(compose, /ISSUER: "http:\/\/\$\{PUBLIC_HOST:-localhost}:9901"/);
  assert.match(compose, /MOCK_ISSUER: "http:\/\/\$\{PUBLIC_HOST:-localhost}:9902\/default"/);
  assert.match(compose, /BIND_ADDRESS:-127\.0\.0\.1}:9901:3000/);
  assert.match(compose, /HOST: "0\.0\.0\.0"/);
  assert.match(startLan, /PUBLIC_HOST="\$LAN_IP" BIND_ADDRESS="0\.0\.0\.0" docker compose up/);
  const mockDemo = readFileSync("scripts/demo-mock.sh", "utf8");
  assert.match(mockDemo, /APP_URL="\$\{APP_URL:-\$\{API_URL%\/api\/mock-messages}}"/);
  assert.doesNotMatch(mockDemo, /redirect_uri=http:\/\/localhost:9901/);
});

test("内网 HTTP 可通过同源端点计算 PKCE challenge", async () => {
  const verifier = "lan-http-pkce-verifier-0123456789-abcdefghijklmnopqrstuvwxyz";
  const response = await fetch(`${baseUrl}/api/pkce-challenge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ verifier }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await json(response), { challenge: pkceChallenge(verifier) });

  const invalid = await fetch(`${baseUrl}/api/pkce-challenge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ verifier: "short" }),
  });
  assert.equal(invalid.status, 400);
});

test("client_credentials 使用 secret，JWT 可访问正确 scope 的 API", async () => {
  const response = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("service-secret:service-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ grant_type: "client_credentials", scope: "messages:read" }),
  });
  assert.equal(response.status, 200);
  const token = (await json(response)).access_token;

  const apiResponse = await fetch(`${baseUrl}/api/messages`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(apiResponse.status, 200);
  const payload = await json(apiResponse);
  assert.equal(payload.token_claims.iss, config.issuer);
  assert.equal(payload.token_claims.aud, config.audience);
  assert.equal(payload.token_claims.sub, "service-secret");

  const writeResponse = await fetch(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ message: "denied" }),
  });
  assert.equal(writeResponse.status, 403);
});

test("authorization_code 使用 PKCE，refresh token 会轮换", async () => {
  const verifier = "test-verifier-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDE";
  const authorizeResponse = await fetch(`${baseUrl}/authorize`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({
      response_type: "code",
      client_id: "learning-web",
      redirect_uri: `${config.issuer}/callback`,
      username: "alice",
      password: "password123",
      scope: "openid messages:read offline_access",
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: "S256",
      state: "test-state",
    }),
  });
  assert.equal(authorizeResponse.status, 302);
  const locationHeader = authorizeResponse.headers.get("location");
  assert(locationHeader);
  const location = new URL(locationHeader);
  const code = location.searchParams.get("code");
  assert(code);
  assert.equal(location.searchParams.get("state"), "test-state");

  const tokenRequest = () => fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("learning-web:web-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: `${config.issuer}/callback`,
    }),
  });
  const invalidPkceResponse = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("learning-web:web-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({
      grant_type: "authorization_code",
      code,
      code_verifier: `${verifier}-wrong`,
      redirect_uri: `${config.issuer}/callback`,
    }),
  });
  assert.equal(invalidPkceResponse.status, 400);
  const tokenResponse = await tokenRequest();
  assert.equal(tokenResponse.status, 200);
  const firstTokens = await json(tokenResponse);
  assert(firstTokens.access_token);
  assert(firstTokens.refresh_token);
  assert.equal((await tokenRequest()).status, 400, "authorization code 必须只能使用一次");

  const refresh = () => fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("learning-web:web-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ grant_type: "refresh_token", refresh_token: firstTokens.refresh_token }),
  });
  const invalidScopeResponse = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("learning-web:web-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({
      grant_type: "refresh_token",
      refresh_token: firstTokens.refresh_token,
      scope: "admin",
    }),
  });
  assert.equal(invalidScopeResponse.status, 400);
  const refreshResponse = await refresh();
  assert.equal(refreshResponse.status, 200);
  const refreshedTokens = await json(refreshResponse);
  assert(refreshedTokens.refresh_token);
  assert.equal((await refresh()).status, 400, "旧 refresh token 轮换后必须失效");

  const revokeResponse = await fetch(`${baseUrl}/revoke`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("learning-web:web-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ token: refreshedTokens.refresh_token }),
  });
  assert.equal(revokeResponse.status, 200);
  const revokedRefreshResponse = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("learning-web:web-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ grant_type: "refresh_token", refresh_token: refreshedTokens.refresh_token }),
  });
  assert.equal(revokedRefreshResponse.status, 400);
});

test("private_key_jwt assertion 可认证且相同 jti 不可重放", async () => {
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer("service-assertion")
    .setSubject("service-assertion")
    .setAudience(`${config.issuer}/token`)
    .setJti("one-time-test-assertion")
    .setIssuedAt(now)
    .setExpirationTime(now + 120)
    .sign(createPrivateKey(readFileSync(assertionPrivateKeyPath, "utf8")));
  const body = form({
    grant_type: "client_credentials",
    client_id: "service-assertion",
    client_assertion_type: CLIENT_ASSERTION_TYPE,
    client_assertion: assertion,
    scope: "messages:read",
  });
  const first = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  assert.equal(first.status, 200);
  const replay = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  assert.equal(replay.status, 401);
  assert.equal((await json(replay)).error, "invalid_client");
});

test("重启时会把 private_key_jwt 客户端同步到最新公钥", () => {
  const databasePath = path.join(workDirectory, "key-rotation.db");
  const firstKeyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const secondKeyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const firstPublicKeyPath = path.join(workDirectory, "first-public.pem");
  const secondPublicKeyPath = path.join(workDirectory, "second-public.pem");
  const firstPublicKey = firstKeyPair.publicKey.export({ type: "spki", format: "pem" }).toString();
  const secondPublicKey = secondKeyPair.publicKey.export({ type: "spki", format: "pem" }).toString();
  writeFileSync(firstPublicKeyPath, firstPublicKey);
  writeFileSync(secondPublicKeyPath, secondPublicKey);

  const firstDatabase = new LearningDatabase(databasePath, firstPublicKeyPath, "http://issuer/callback");
  firstDatabase.close();

  const secondDatabase = new LearningDatabase(databasePath, secondPublicKeyPath, "http://issuer/callback");
  assert.equal(secondDatabase.getClient("service-assertion")?.public_key, secondPublicKey);
  secondDatabase.close();
});

test("客户端不能申请未配置的 scope", async () => {
  const response = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("service-secret:service-secret").toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ grant_type: "client_credentials", scope: "admin" }),
  });
  assert.equal(response.status, 400);
  assert.equal((await json(response)).error, "invalid_scope");
});

test("签名正确但 audience 错误的 JWT 仍会被资源 API 拒绝", async () => {
  const now = Math.floor(Date.now() / 1000);
  const wrongAudienceToken = await new SignJWT({ scope: "messages:read" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(config.issuer)
    .setAudience("another-api")
    .setSubject("service-secret")
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(createPrivateKey(readFileSync(config.signingKeyPath, "utf8")));
  const response = await fetch(`${baseUrl}/api/messages`, {
    headers: { authorization: `Bearer ${wrongAudienceToken}` },
  });
  assert.equal(response.status, 401);
  assert.equal((await json(response)).error, "invalid_token");
});
