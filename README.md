# JWT / OAuth2 本地学习服务器

这是一个面向学习的 TypeScript + SQLite 项目，并按原始建议配套运行官方
`navikt/mock-oauth2-server`。它把目录中
`jwt-issuer-audience-zh.html` 讲到的概念变成可以实际调用的服务：

- `authorization_code + PKCE`、`client_credentials`、`refresh_token`
- `iss`、`aud`、`sub`、`scope`、`exp`、`nbf`、`iat`、`jti`
- `client_secret_basic` / `client_secret_post` 与 `private_key_jwt` (`client_assertion`)
- SQLite 中的一次性 authorization code、refresh token 和 assertion 防重放记录
- RS256 access token、JWKS、签名与 claim 校验、scope 授权

它不是完整 OAuth2/OIDC 产品，不能直接用于生产环境。

## 最快开始

要求：Docker Desktop（或 Docker Engine + Compose）。

```bash
docker compose up --build -d
docker compose ps
curl http://localhost:9901/health
```

两个容器状态都变为 `healthy` 后，在项目目录运行两组演示：

```bash
./scripts/demo.sh
./scripts/demo-mock.sh
```

浏览器学习入口：

- 中文 JWT 控制台：`http://localhost:9901`
- 中文 Mock 授权页：从控制台的授权流程进入
- 官方 Debugger：`http://localhost:9902/default/debugger`（第三方页面为英文）

第一组使用 TypeScript + SQLite 服务，完整跑 authorization code、refresh token、
client secret、client assertion 和受保护 API。第二组使用官方 mock server 跑三种
grant，再由 TypeScript API 通过 mock JWKS 验证 token。两者都会打印 payload。
服务地址是：

- Issuer: `http://localhost:9901`
- Audience: `learning-api`
- JWKS: `http://localhost:9901/.well-known/jwks.json`
- API: `http://localhost:9901/api/messages`
- Mock issuer: `http://localhost:9902/default`
- Mock debugger: `http://localhost:9902/default/debugger`
- Mock token API: `http://localhost:9901/api/mock-messages`

停止服务：

```bash
docker compose down
```

## 内网 IP 访问

macOS / Linux 可以自动识别当前默认网卡的内网 IPv4，并用它配置 issuer、callback
和 Mock 地址：

```bash
./scripts/start-lan.sh
```

也可以显式指定地址：

```bash
./scripts/start-lan.sh 192.168.1.20
```

启动后，同一局域网设备访问：

```text
http://<内网IP>:9901                         中文学习控制台
http://<内网IP>:9902/default/debugger        Mock Debugger
```

Compose 默认只绑定 `127.0.0.1`。`start-lan.sh` 会显式改为 `0.0.0.0`，并让 JWT
的 `iss`、authorization code callback 和 Mock issuer 使用指定的内网 IP。内网 IP
变化后重新运行脚本。若其他设备无法连接，请确认操作系统防火墙允许 Docker 接收
`9901/9902` 入站连接，以及两台设备没有启用访客网络/AP 隔离。该项目使用明文 HTTP
和公开示例凭据，只能放在可信局域网，不要映射到公网。

`docker compose down` 会保留 SQLite volume。需要从空数据库重新开始时使用
`docker compose down -v`，这会删除所有本项目的授权记录和本地教学密钥。

## 本地示例身份

这些用户名和 client secret 是公开的固定教学值，只能用于本地学习。用于
`private_key_jwt` 的 RSA 密钥不会提交到 Git；首次启动时会在 `data/` 或 Docker
volume 中自动生成。

| 类型 | ID / 用户名 | 凭据 | 允许的 grant |
|---|---|---|---|
| 用户 | `alice` | `password123` | authorization code 中模拟登录 |
| Web client | `learning-web` | `web-secret` | authorization_code, refresh_token |
| 服务 client | `service-secret` | `service-secret` | client_credentials |
| 服务 client | `service-assertion` | 本地生成的 assertion 私钥 | client_credentials |

## 结构

```text
src/app.ts       HTTP 端点、grant 流程、资源 API
src/oauth.ts     客户端认证、grant/scope 检查
src/security.ts  密码派生、PKCE、JWT 签发与校验
src/database.ts  SQLite schema、seed 和 persisted grant
scripts/demo.sh  可重复执行的 curl 学习脚本
scripts/generate-demo-keys.mjs  生成被 Git 忽略的本地教学密钥
mock/config.json  mock-oauth2-server 的 claim / grant 映射
scripts/demo-mock.sh  官方 mock server 的三种 grant 对照脚本
test/app.test.ts 端到端协议和安全行为测试
```

数据库内只保存 secret/password 的 scrypt 派生值、code/token 的 SHA-256
摘要，不保存原始 refresh token。access token 签名私钥和 assertion 教学密钥在
第一次启动时生成到 `data/` 或 Docker volume，重启不会改变，也不会进入 Git。

## 开发运行

要求 Node.js 24，因为项目使用官方内置的 `node:sqlite`。

```bash
npm install
npm run dev
```

`npm run dev` 会先执行 `npm run keys:generate`。生成的 PEM 文件位于 `data/`，已由
`.gitignore` 排除。本地 Node 服务默认只监听 `127.0.0.1`；容器内会显式监听
`0.0.0.0`，再由 Compose 控制宿主机端口绑定。

另一个终端运行：

```bash
./scripts/demo.sh
npm test
```

本地开发模式如需同时运行 mock 对照实验，先只启动 mock 容器，再为 TypeScript 服务
配置 mock issuer：

```bash
docker compose up -d mock-oauth2-server
MOCK_ISSUER=http://localhost:9902/default \
MOCK_AUDIENCE=learning-api \
MOCK_JWKS_URL=http://localhost:9902/default/jwks \
npm run dev
```

然后在另一个终端运行 `./scripts/demo-mock.sh`。生产式启动可使用 `npm start`，它会先
构建 TypeScript，再生成本地教学密钥并启动服务。

查看本地 SQLite 里的 persisted grant：

```bash
node scripts/inspect-db.mjs
```

查看 Docker volume 中的数据库：

```bash
docker compose exec jwt-learning node scripts/inspect-db.mjs /app/data/jwt-learning.db
```

更完整的分步实验、预期结果和思考题见
[docs/LEARNING_GUIDE.md](docs/LEARNING_GUIDE.md)。

## 安全边界

- `/authorize` 用表单中的用户名密码模拟用户登录，只为方便 curl 教学；真实系统应使用独立登录会话、同意页和 CSRF 防护。
- 本项目没有完整 OIDC discovery、ID Token、动态注册、MFA、审计或密钥轮换。
- `mock-oauth2-server` 是协议测试替身，不验证真实 client 注册信息；客户端认证的真实
  校验请看 TypeScript 服务的 `/token` 和 `src/oauth.ts`。
- Docker 默认是明文 HTTP，仅适用于本机；真实 token 必须通过 TLS 传输。
- 示例 client secret 是公开教学值，绝不能复制到真实系统。
- 本地生成的教学私钥也不能用于其他系统；删除 `data/` 或 Docker volume 后会重新生成。
- access JWT 只能被验签和校验，不代表 payload 被加密；不要把密码或密钥放进 claim。

漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## License

[MIT](LICENSE)
