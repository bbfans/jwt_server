import path from "node:path";

export interface AppConfig {
  host: string;
  port: number;
  issuer: string;
  audience: string;
  databasePath: string;
  signingKeyPath: string;
  assertionClientPublicKeyPath: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  authorizationCodeTtlSeconds: number;
  mockIssuer?: string;
  mockAudience?: string;
  mockJwksUrl?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databasePath = env.DB_PATH ?? path.resolve("data/jwt-learning.db");

  return {
    host: env.HOST ?? "127.0.0.1",
    port: Number(env.PORT ?? 9901),
    issuer: env.ISSUER ?? "http://localhost:9901",
    audience: env.AUDIENCE ?? "learning-api",
    databasePath,
    signingKeyPath:
      env.SIGNING_KEY_PATH ?? path.join(path.dirname(databasePath), "access-token-private.pem"),
    assertionClientPublicKeyPath:
      env.ASSERTION_CLIENT_PUBLIC_KEY_PATH ??
      path.join(path.dirname(databasePath), "assertion-client-public.pem"),
    accessTokenTtlSeconds: Number(env.ACCESS_TOKEN_TTL_SECONDS ?? 300),
    refreshTokenTtlSeconds: Number(env.REFRESH_TOKEN_TTL_SECONDS ?? 86400),
    authorizationCodeTtlSeconds: Number(env.AUTH_CODE_TTL_SECONDS ?? 120),
    mockIssuer: env.MOCK_ISSUER,
    mockAudience: env.MOCK_AUDIENCE,
    mockJwksUrl: env.MOCK_JWKS_URL,
  };
}
