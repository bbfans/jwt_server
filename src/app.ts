import express, { type NextFunction, type Request, type Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { AppConfig } from "./config.js";
import { LearningDatabase } from "./database.js";
import {
  authenticateClient,
  hasScope,
  OAuthError,
  requireAllowedGrant,
  validateScope,
} from "./oauth.js";
import {
  loadOrCreateSigningKey,
  opaqueToken,
  pkceChallenge,
  TokenService,
  tokenHash,
} from "./security.js";
import { learningConsoleHtml } from "./ui.js";

interface Runtime {
  app: express.Express;
  database: LearningDatabase;
  tokens: TokenService;
}

function stringField(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new OAuthError("invalid_request", `缺少 ${name}`);
  }
  return value;
}

function bearerToken(request: Request): string {
  const authorization = request.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new OAuthError("invalid_token", "需要 Bearer access token", 401);
  }
  return authorization.slice(7);
}

export async function createApp(config: AppConfig): Promise<Runtime> {
  const database = new LearningDatabase(
    config.databasePath,
    config.assertionClientPublicKeyPath,
    `${config.issuer}/callback`,
  );
  const tokens = new TokenService(
    loadOrCreateSigningKey(config.signingKeyPath),
    config.issuer,
    config.audience,
    config.accessTokenTtlSeconds,
  );
  const app = express();
  const mockJwks = config.mockJwksUrl
    ? createRemoteJWKSet(new URL(config.mockJwksUrl))
    : undefined;
  app.disable("x-powered-by");
  app.use(express.urlencoded({ extended: false, limit: "16kb" }));
  app.use(express.json({ limit: "16kb" }));

  app.get("/", (_request, response) => {
    response.set({
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    });
    response.type("html").send(learningConsoleHtml(config));
  });

  app.get("/api/status", async (_request, response) => {
    let mock = false;
    if (config.mockJwksUrl) {
      try {
        const healthUrl = new URL("/isalive", config.mockJwksUrl);
        const healthResponse = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
        mock = healthResponse.ok;
      } catch {
        mock = false;
      }
    }
    response.json({ app: true, mock });
  });

  app.post("/api/pkce-challenge", (request, response, next) => {
    try {
      const verifier = stringField(request.body.verifier, "verifier");
      if (verifier.length < 43 || verifier.length > 128) {
        throw new OAuthError("invalid_request", "PKCE verifier 长度必须为 43-128 个字符");
      }
      response.set("Cache-Control", "no-store").json({ challenge: pkceChallenge(verifier) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/health", (_request, response) => {
    response.json({ status: "ok", issuer: config.issuer, audience: config.audience });
  });

  app.get("/.well-known/jwks.json", async (_request, response) => {
    response.json(await tokens.jwks());
  });

  app.get("/authorize", (_request, response) => {
    response.type("html").send(`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>本地授权</title>
<body><main><h1>本地 OAuth2 授权模拟</h1>
<p>请通过 README 中的 curl 命令提交登录和 PKCE 参数。</p></main></body></html>`);
  });

  app.post("/authorize", (request, response, next) => {
    try {
      const responseType = stringField(request.body.response_type, "response_type");
      const clientId = stringField(request.body.client_id, "client_id");
      const redirectUri = stringField(request.body.redirect_uri, "redirect_uri");
      const username = stringField(request.body.username, "username");
      const password = stringField(request.body.password, "password");
      const requestedScope = stringField(request.body.scope, "scope");
      const challenge = stringField(request.body.code_challenge, "code_challenge");
      if (responseType !== "code" || request.body.code_challenge_method !== "S256") {
        throw new OAuthError("unsupported_response_type", "只支持 code + PKCE S256");
      }

      const client = database.getClient(clientId);
      if (!client || client.redirect_uri !== redirectUri) {
        throw new OAuthError("invalid_request", "client_id 或 redirect_uri 无效");
      }
      requireAllowedGrant(client, "authorization_code");
      const scope = validateScope(requestedScope, client.allowed_scopes);
      const subject = database.authenticateUser(username, password);
      if (!subject) throw new OAuthError("access_denied", "用户名或密码错误", 401);

      const code = opaqueToken();
      database.saveAuthorizationCode({
        code_hash: tokenHash(code),
        client_id: clientId,
        subject,
        redirect_uri: redirectUri,
        scopes: scope,
        code_challenge: challenge,
        expires_at: Math.floor(Date.now() / 1000) + config.authorizationCodeTtlSeconds,
        used_at: null,
      });
      const location = new URL(redirectUri);
      location.searchParams.set("code", code);
      if (typeof request.body.state === "string") location.searchParams.set("state", request.body.state);
      response.redirect(302, location.toString());
    } catch (error) {
      next(error);
    }
  });

  app.get("/callback", (request, response) => {
    response.json({
      code: request.query.code,
      state: request.query.state,
      next: "将 code、code_verifier 和客户端凭据 POST 到 /token",
    });
  });

  app.post("/token", async (request, response, next) => {
    try {
      const grantType = stringField(request.body.grant_type, "grant_type");
      const client = await authenticateClient(request, database, config);
      requireAllowedGrant(client, grantType);

      let subject: string;
      let scope: string;
      let refreshToken: string | undefined;

      if (grantType === "client_credentials") {
        subject = client.client_id;
        scope = validateScope(
          typeof request.body.scope === "string" ? request.body.scope : client.allowed_scopes,
          client.allowed_scopes,
        );
      } else if (grantType === "authorization_code") {
        const code = stringField(request.body.code, "code");
        const verifier = stringField(request.body.code_verifier, "code_verifier");
        const redirectUri = stringField(request.body.redirect_uri, "redirect_uri");
        const record = database.consumeAuthorizationCode(code, {
          clientId: client.client_id,
          redirectUri,
          codeChallenge: pkceChallenge(verifier),
        });
        if (!record) {
          throw new OAuthError("invalid_grant", "authorization code 或 PKCE 校验失败");
        }
        subject = record.subject;
        scope = record.scopes;
        if (scope.split(" ").includes("offline_access")) {
          refreshToken = opaqueToken();
          database.saveRefreshToken({
            token_hash: tokenHash(refreshToken),
            client_id: client.client_id,
            subject,
            scopes: scope,
            expires_at: Math.floor(Date.now() / 1000) + config.refreshTokenTtlSeconds,
            revoked_at: null,
          });
        }
      } else if (grantType === "refresh_token") {
        const oldRefreshToken = stringField(request.body.refresh_token, "refresh_token");
        const record = database.getActiveRefreshToken(oldRefreshToken, client.client_id);
        if (!record) {
          throw new OAuthError("invalid_grant", "refresh token 无效、过期或已使用");
        }
        subject = record.subject;
        scope = typeof request.body.scope === "string"
          ? validateScope(request.body.scope, record.scopes)
          : record.scopes;
        refreshToken = opaqueToken();
        const replacement = {
          token_hash: tokenHash(refreshToken),
          client_id: client.client_id,
          subject,
          scopes: scope,
          expires_at: Math.floor(Date.now() / 1000) + config.refreshTokenTtlSeconds,
          revoked_at: null,
        };
        if (!database.replaceRefreshToken(oldRefreshToken, client.client_id, replacement)) {
          throw new OAuthError("invalid_grant", "refresh token 已被并发使用");
        }
      } else {
        throw new OAuthError("unsupported_grant_type", "不支持的 grant_type");
      }

      const accessToken = await tokens.issue({
        subject,
        clientId: client.client_id,
        scope,
        grantType,
      });
      response.set("Cache-Control", "no-store").json({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: config.accessTokenTtlSeconds,
        scope,
        ...(refreshToken ? { refresh_token: refreshToken } : {}),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/revoke", async (request, response, next) => {
    try {
      const client = await authenticateClient(request, database, config);
      const token = stringField(request.body.token, "token");
      database.revokeRefreshToken(token, client.client_id);
      response.status(200).end();
    } catch (error) {
      next(error);
    }
  });

  const protect = (requiredScope: string) =>
    async (request: Request, response: Response, next: NextFunction) => {
      try {
        const payload = await tokens.verify(bearerToken(request));
        if (!hasScope(payload.scope, requiredScope)) {
          throw new OAuthError("insufficient_scope", `需要 ${requiredScope}`, 403);
        }
        response.locals.token = payload;
        next();
      } catch (error) {
        if (error instanceof OAuthError) return next(error);
        next(new OAuthError("invalid_token", "access token 验证失败", 401));
      }
    };

  app.get("/api/messages", protect("messages:read"), (_request, response) => {
    response.json({
      messages: ["JWT 签名保护完整性，payload 本身并未加密。"],
      token_claims: response.locals.token,
    });
  });

  app.post("/api/messages", protect("messages:write"), (request, response) => {
    response.status(201).json({
      message: request.body.message ?? null,
      created_by: response.locals.token.sub,
    });
  });

  if (mockJwks && config.mockIssuer && config.mockAudience) {
    app.get("/api/mock-messages", async (request, response, next) => {
      try {
        const { payload } = await jwtVerify(bearerToken(request), mockJwks, {
          algorithms: ["RS256"],
          issuer: config.mockIssuer,
          audience: config.mockAudience,
        });
        if (!hasScope(payload.scope, "messages:read")) {
          throw new OAuthError("insufficient_scope", "需要 messages:read", 403);
        }
        response.json({ source: "mock-oauth2-server", token_claims: payload });
      } catch (error) {
        if (error instanceof OAuthError) return next(error);
        next(new OAuthError("invalid_token", "mock access token 验证失败", 401));
      }
    });
  }

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof OAuthError) {
      if (error.status === 401) response.set("WWW-Authenticate", "Bearer");
      response.status(error.status).json({ error: error.error, error_description: error.message });
      return;
    }
    console.error(error);
    response.status(500).json({ error: "server_error", error_description: "服务器内部错误" });
  });

  return { app, database, tokens };
}
