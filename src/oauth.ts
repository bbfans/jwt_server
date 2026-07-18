import { createPublicKey } from "node:crypto";
import type { Request } from "express";
import { decodeJwt, jwtVerify } from "jose";
import type { AppConfig } from "./config.js";
import { LearningDatabase, type ClientRecord } from "./database.js";
import { verifyPassword } from "./security.js";

export const CLIENT_ASSERTION_TYPE =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function parseBasicAuthorization(header: string | undefined): [string, string] | undefined {
  if (!header?.startsWith("Basic ")) return undefined;
  try {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 0) return undefined;
    return [
      decodeURIComponent(decoded.slice(0, separator)),
      decodeURIComponent(decoded.slice(separator + 1)),
    ];
  } catch {
    return undefined;
  }
}

async function authenticateAssertion(
  assertion: string,
  requestedClientId: string | undefined,
  database: LearningDatabase,
  config: AppConfig,
): Promise<ClientRecord> {
  let untrusted: ReturnType<typeof decodeJwt>;
  try {
    untrusted = decodeJwt(assertion);
  } catch {
    throw new OAuthError("invalid_client", "client_assertion 格式无效", 401);
  }

  const clientId = requestedClientId ?? untrusted.iss;
  if (!clientId || untrusted.iss !== clientId || untrusted.sub !== clientId) {
    throw new OAuthError("invalid_client", "assertion 的 iss/sub 必须等于 client_id", 401);
  }
  const client = database.getClient(clientId);
  if (!client || client.auth_method !== "private_key_jwt" || !client.public_key) {
    throw new OAuthError("invalid_client", "客户端不支持 private_key_jwt", 401);
  }

  try {
    const { payload } = await jwtVerify(assertion, createPublicKey(client.public_key), {
      algorithms: ["RS256"],
      issuer: clientId,
      subject: clientId,
      audience: `${config.issuer}/token`,
    });
    const now = Math.floor(Date.now() / 1000);
    if (!payload.jti || !payload.exp || payload.exp > now + 300) {
      throw new OAuthError("invalid_client", "assertion 需要 jti，且最长只能有效 5 分钟", 401);
    }
    if (database.isAssertionUsed(payload.jti)) {
      throw new OAuthError("invalid_client", "client_assertion 已使用，拒绝重放", 401);
    }
    database.recordAssertion(payload.jti, clientId, payload.exp);
    return client;
  } catch (error) {
    if (error instanceof OAuthError) throw error;
    throw new OAuthError("invalid_client", "client_assertion 验证失败", 401);
  }
}

export async function authenticateClient(
  request: Request,
  database: LearningDatabase,
  config: AppConfig,
): Promise<ClientRecord> {
  const assertion = typeof request.body.client_assertion === "string"
    ? request.body.client_assertion
    : undefined;
  if (assertion) {
    if (request.body.client_assertion_type !== CLIENT_ASSERTION_TYPE) {
      throw new OAuthError("invalid_client", "client_assertion_type 不受支持", 401);
    }
    return authenticateAssertion(assertion, request.body.client_id, database, config);
  }

  const basic = parseBasicAuthorization(request.get("authorization"));
  const clientId = basic?.[0] ?? request.body.client_id;
  const clientSecret = basic?.[1] ?? request.body.client_secret;
  if (typeof clientId !== "string" || typeof clientSecret !== "string") {
    throw new OAuthError("invalid_client", "需要 client_secret 或 client_assertion", 401);
  }
  const client = database.getClient(clientId);
  if (
    !client ||
    client.auth_method !== "client_secret" ||
    !client.secret_salt ||
    !client.secret_hash ||
    !verifyPassword(clientSecret, client.secret_salt, client.secret_hash)
  ) {
    throw new OAuthError("invalid_client", "客户端认证失败", 401);
  }
  return client;
}

export function splitWords(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

export function requireAllowedGrant(client: ClientRecord, grantType: string): void {
  if (!splitWords(client.allowed_grants).includes(grantType)) {
    throw new OAuthError("unauthorized_client", `客户端不允许使用 ${grantType}`);
  }
}

export function validateScope(requested: string, allowed: string): string {
  const requestedScopes = [...new Set(splitWords(requested))];
  const allowedScopes = new Set(splitWords(allowed));
  if (requestedScopes.some((scope) => !allowedScopes.has(scope))) {
    throw new OAuthError("invalid_scope", "请求包含客户端未获准的 scope");
  }
  return requestedScopes.join(" ");
}

export function hasScope(scopeClaim: unknown, required: string): boolean {
  return typeof scopeClaim === "string" && splitWords(scopeClaim).includes(required);
}
