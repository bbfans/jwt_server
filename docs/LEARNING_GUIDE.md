# 分步学习指南

建议按顺序做完 7 个实验。每一步都先观察成功结果，再主动制造一个失败结果。

## 0. 先认识角色

这个项目把授权服务器和资源服务器放在同一个进程里，但概念上仍是两个角色：

```text
Client ----申请 token----> Authorization Server (/authorize, /token)
Client ----Bearer JWT----> Resource Server      (/api/messages)
```

授权服务器签发 JWT。资源服务器不因为“能解码 payload”就信任它，而是依次检查：

1. 只接受白名单算法 RS256，并使用公钥验签。
2. `iss` 必须是 `http://localhost:9901`。
3. `aud` 必须包含 `learning-api`。
4. 当前时间必须在 `nbf` 和 `exp` 之间。
5. 最后检查接口需要的 `scope`。

## 1. client_credentials + client_secret

```bash
TOKEN_RESPONSE=$(curl -sS -X POST http://localhost:9901/token \
  -u 'service-secret:service-secret' \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=client_credentials' \
  --data-urlencode 'scope=messages:read')

echo "$TOKEN_RESPONSE"
```

这里的 HTTP Basic 用户名是 `client_id`，密码是 `client_secret`。它证明的是
“调用者是哪个应用”，没有用户参与，所以 JWT 的 `sub` 是
`service-secret`，不是 `alice`。

取出并解码 payload：

```bash
ACCESS_TOKEN=$(node -e 'const x=JSON.parse(process.argv[1]);process.stdout.write(x.access_token)' "$TOKEN_RESPONSE")
node -e 'console.log(JSON.parse(Buffer.from(process.argv[1].split(".")[1],"base64url")))' "$ACCESS_TOKEN"
```

注意：上面的命令只是解码，不是验签。真正的验证发生在 API 内。

```bash
curl -sS http://localhost:9901/api/messages \
  -H "authorization: Bearer $ACCESS_TOKEN"
```

失败实验：把 scope 改为 `admin`。客户端配置的 `client_scope` 中没有它，token
端点会返回 `invalid_scope`。

## 2. authorization_code + PKCE

授权码把“用户登录”与“client 后端换 token”分成两步。直接运行
`./scripts/demo.sh` 可以看到完整 curl 请求。重点追踪这几个值：

- `code_verifier` 只由 client 保存。
- `/authorize` 只收到它的 SHA-256 `code_challenge`。
- 一次性 `code` 通过 redirect URI 返回。
- `/token` 同时校验 code、client secret、redirect URI 和 verifier。

成功后 JWT 的 `sub` 是 `user-alice`，因为此时 token 描述的是用户；
`client_id` 仍然是 `learning-web`，两者不要混淆。

失败实验：复制脚本中的 code 再换一次 token，会得到 `invalid_grant`。数据库中的
`authorization_codes.used_at` 已记录第一次使用时间。

## 3. refresh_token 与 persisted grant

authorization code 请求包含 `offline_access` 时会同时返回 refresh token。它不是
JWT，而是高熵随机字符串；数据库只保存其 SHA-256 摘要。

```bash
docker compose exec jwt-learning \
  node scripts/inspect-db.mjs /app/data/jwt-learning.db
```

使用 refresh token 后，旧记录的 `revoked_at` 会被写入，同时创建新记录。这就是
refresh token rotation。再次使用旧值会得到 `invalid_grant`。

`grant_type=refresh_token` 表示“这次如何取得 access token”；SQLite 中那条仍有效的
记录才是 persisted grant，表示“这段离线授权现在是否还有效”。

## 4. client_assertion 与 client_secret

先生成一次性 assertion：

```bash
npm run keys:generate
ASSERTION=$(node scripts/create-client-assertion.mjs)
```

密钥只生成在被 Git 忽略的 `data/` 目录。通过 Docker Compose 运行时，
`./scripts/demo.sh` 会直接在容器内使用 Docker volume 中的私钥生成 assertion。

再把它作为 `client_credentials` grant 的客户端认证方式：

```bash
curl -sS -X POST http://localhost:9901/token \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=client_credentials' \
  --data-urlencode 'client_id=service-assertion' \
  --data-urlencode 'client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer' \
  --data-urlencode "client_assertion=$ASSERTION" \
  --data-urlencode 'scope=messages:read'
```

两者的差别：

| client_secret | client_assertion |
|---|---|
| client 和授权服务器都持有同一 secret | client 持私钥，授权服务器只持公钥 |
| 每次发送同一个 secret | 每次发送短期、带 `jti` 的签名 JWT |
| secret 泄露后双方都要轮换配置 | 私钥不离开 client，可独立轮换公钥 |

assertion 的 `aud` 是 token endpoint (`http://localhost:9901/token`)，因为它是给授权
服务器验证的。access token 的 `aud` 是 `learning-api`，因为它是给资源服务器用的。
这是最值得对照观察的一点。

失败实验：原样重复提交同一个 assertion。SQLite 已保存其 `jti`，第二次会返回
`invalid_client`。

## 5. iss / aud / sub / scope

对任意成功 access token 解码 payload，并回答：

- `iss`：谁签发了 token？
- `aud`：哪个资源服务应该接收它？
- `sub`：token 描述的是用户还是 client？
- `scope`：这个主体在该 API 上被允许做什么？

只申请 `messages:read` 后调用写接口：

```bash
curl -i -X POST http://localhost:9901/api/messages \
  -H "authorization: Bearer $ACCESS_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"message":"hello"}'
```

预期是 HTTP 403 和 `insufficient_scope`。它说明“JWT 完全有效”和“有权执行当前
操作”是两层独立判断。

## 6. 建议阅读代码顺序

1. `src/security.ts`：先看 access token 如何签发、如何固定算法及校验 claim。
2. `src/oauth.ts`：比较 secret 和 assertion 两种客户端认证。
3. `src/app.ts`：顺着三个 `grant_type` 分支看 subject、scope、refresh token 的变化。
4. `src/database.ts`：观察授权码和 refresh token 如何持久化、使用和撤销。
5. `test/app.test.ts`：把每个测试当成可执行协议示例。

完成标准不是记住字段定义，而是能在看到一次请求时说清楚：谁正在认证、授权从哪
里来、token 发给谁、哪个状态保存在 client、哪个状态保存在服务器、重放时为何会
失败。

## 7. 用官方 mock-oauth2-server 做对照

```bash
./scripts/demo-mock.sh
```

这个脚本同样跑 `client_credentials`、`authorization_code` 和 `refresh_token`，但 token
由 `mock-oauth2-server:5.0.2` 签发。TypeScript 的 `/api/mock-messages` 不共享它的
私钥，而是从 `http://mock-oauth2-server:9902/default/jwks` 取得公钥，再严格校验：

- `iss = http://localhost:9902/default`
- `aud = learning-api`
- `scope` 包含 `messages:read`

打开 `http://localhost:9902/default/debugger` 可以用浏览器观察完整 authorization code
跳转。`mock/config.json` 展示了如何按 `grant_type` 定制 `sub`、`aud`、`scope` 和
`grant_type` claim。

注意这个 mock 的目标是测试 token 消费方，不是模拟安全的客户端注册数据库；它会
接受任意示例 client secret。要学习 `client_secret` 与 `client_assertion` 的真实校验
和防重放，仍应看本项目的 `src/oauth.ts` 与 `./scripts/demo.sh`。两套组合的分工是：

| 组件 | 最适合观察 |
|---|---|
| mock-oauth2-server | discovery、JWKS、快速定制 grant / claim |
| TypeScript + SQLite server | client 认证、PKCE、一次性 code、persisted grant、撤销 |
