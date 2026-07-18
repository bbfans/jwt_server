import type { AppConfig } from "./config.js";

export function learningConsoleHtml(config: AppConfig): string {
  const runtimeConfig = JSON.stringify({
    issuer: config.issuer,
    audience: config.audience,
    mockIssuer: config.mockIssuer ?? null,
  }).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>JWT 本地学习控制台</title>
  <style>
    :root {
      color-scheme: dark;
      --canvas: oklch(15% 0.008 165);
      --sidebar: oklch(18% 0.01 165);
      --surface: oklch(21% 0.012 165);
      --raised: oklch(25% 0.014 165);
      --text: oklch(92% 0.012 165);
      --muted: oklch(68% 0.02 165);
      --faint: oklch(51% 0.018 165);
      --accent: oklch(76% 0.14 158);
      --amber: oklch(79% 0.13 79);
      --red: oklch(70% 0.15 28);
      --line: color-mix(in oklch, var(--text) 8%, transparent);
      --r-sm: 4px;
      --r-md: 8px;
      --r-lg: 12px;
    }
    * { box-sizing: border-box; }
    html { background: var(--canvas); }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--canvas);
      color: var(--text);
      font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    button, input, textarea, select { font: inherit; }
    button, a { touch-action: manipulation; }
    .shell { min-height: 100vh; display: grid; grid-template-columns: 268px minmax(0, 1fr); }
    aside {
      position: sticky;
      top: 0;
      height: 100vh;
      display: flex;
      flex-direction: column;
      padding: 24px 18px;
      background: var(--sidebar);
      box-shadow: inset -1px 0 var(--line);
    }
    .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 30px; }
    .brand-mark {
      width: 38px; height: 38px; display: grid; place-items: center;
      border-radius: var(--r-md); background: var(--accent); color: oklch(18% 0.03 158);
      font: 850 14px/1 ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .brand strong { display: block; font-size: 15px; }
    .brand span { color: var(--muted); font-size: 12px; }
    nav { display: grid; gap: 4px; }
    .nav-button {
      min-height: 42px; border: 0; border-radius: var(--r-sm); padding: 0 12px;
      background: transparent; color: var(--muted); text-align: left; cursor: pointer;
      transition: transform 120ms cubic-bezier(0.16,1,0.3,1), background-color 120ms ease-out, color 120ms ease-out;
    }
    .nav-button[aria-selected="true"] { background: var(--raised); color: var(--text); }
    .nav-button:active, .primary:active, .secondary:active { transform: scale(0.98); }
    .service-strip { margin-top: auto; padding-top: 20px; box-shadow: inset 0 1px var(--line); }
    .service-strip h2 { margin: 0 0 12px; color: var(--faint); font-size: 11px; font-weight: 700; }
    .service-row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; font-size: 12px; }
    .state { display: inline-flex; align-items: center; gap: 7px; color: var(--muted); }
    .state::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--faint); }
    .state.ok { color: var(--accent); }
    .state.ok::before { background: var(--accent); box-shadow: 0 0 0 3px color-mix(in oklch, var(--accent) 14%, transparent); }
    main { min-width: 0; padding: 30px clamp(20px, 4vw, 54px) 64px; }
    .topbar { display: flex; justify-content: space-between; align-items: start; gap: 24px; margin-bottom: 32px; }
    .eyebrow { color: var(--accent); font: 700 11px/1 ui-monospace, SFMono-Regular, Consolas, monospace; }
    h1 { margin: 10px 0 6px; font-size: clamp(25px, 3vw, 38px); line-height: 1.1; text-wrap: balance; }
    .topbar p { margin: 0; color: var(--muted); }
    .endpoint { padding: 9px 11px; border-radius: var(--r-sm); background: var(--surface); color: var(--muted); font: 12px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace; }
    .view { display: none; }
    .view.active { display: block; animation: enter 220ms cubic-bezier(0.16,1,0.3,1) both; }
    @keyframes enter { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    .section-head { margin-bottom: 18px; }
    .section-head h2 { margin: 0 0 5px; font-size: 20px; }
    .section-head p { margin: 0; color: var(--muted); line-height: 1.6; }
    .flow { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; overflow: hidden; border-radius: var(--r-md); background: var(--line); }
    .flow-step { min-height: 148px; padding: 22px; background: var(--surface); }
    .flow-step b { display: block; margin-bottom: 20px; color: var(--accent); font: 700 12px/1 ui-monospace, SFMono-Regular, Consolas, monospace; }
    .flow-step strong { display: block; margin-bottom: 8px; font-size: 17px; }
    .flow-step span { color: var(--muted); font-size: 13px; line-height: 1.6; }
    .claims-table { width: 100%; margin-top: 26px; border-collapse: collapse; }
    .claims-table th, .claims-table td { padding: 14px 12px; text-align: left; box-shadow: inset 0 -1px var(--line); }
    .claims-table th { color: var(--faint); font-size: 11px; }
    .claims-table code { color: var(--amber); font-size: 13px; }
    .workspace { display: grid; grid-template-columns: minmax(300px, 0.82fr) minmax(360px, 1.18fr); gap: 20px; align-items: start; }
    .panel { background: var(--surface); border-radius: var(--r-md); padding: 22px; }
    .panel h3 { margin: 0 0 18px; font-size: 16px; }
    .field-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    label { display: block; margin-bottom: 7px; color: var(--muted); font-size: 12px; font-weight: 650; }
    input, textarea, select {
      width: 100%; min-height: 42px; padding: 10px 11px; border: 1px solid var(--line);
      border-radius: var(--r-sm); background: var(--raised); color: var(--text);
    }
    textarea { min-height: 168px; resize: vertical; font: 12px/1.55 ui-monospace, SFMono-Regular, Consolas, monospace; }
    input:focus-visible, textarea:focus-visible, select:focus-visible, button:focus-visible, a:focus-visible {
      outline: 2px solid var(--accent); outline-offset: 2px;
    }
    .form-row { margin-bottom: 14px; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
    .primary, .secondary, .tool-link {
      min-height: 42px; display: inline-flex; align-items: center; justify-content: center;
      border-radius: var(--r-sm); padding: 0 16px; cursor: pointer; text-decoration: none;
      transition: transform 120ms cubic-bezier(0.16,1,0.3,1), opacity 120ms ease-out;
    }
    .primary { border: 0; background: var(--accent); color: oklch(18% 0.03 158); font-weight: 750; }
    .secondary, .tool-link { border: 1px solid var(--line); background: var(--raised); color: var(--text); }
    .primary[disabled] { opacity: 0.55; cursor: wait; }
    .result { min-height: 360px; margin: 0; overflow: auto; white-space: pre-wrap; word-break: break-word; color: var(--accent); font: 12px/1.65 ui-monospace, SFMono-Regular, Consolas, monospace; }
    .result.error { color: var(--red); }
    .hint { color: var(--faint); font-size: 12px; line-height: 1.6; }
    .tool-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .tool-link { min-height: 64px; justify-content: flex-start; }
    .tool-link span { display: block; }
    .tool-link small { display: block; margin-top: 4px; color: var(--muted); }
    @media (hover:hover) {
      .nav-button:hover { background: color-mix(in oklch, var(--raised) 70%, transparent); color: var(--text); }
      .primary:hover, .secondary:hover, .tool-link:hover { opacity: 0.88; }
    }
    @media (max-width: 860px) {
      .shell { display: block; }
      aside { position: static; width: auto; height: auto; padding: 16px; }
      .brand { margin-bottom: 14px; }
      nav { display: flex; overflow-x: auto; padding-bottom: 3px; }
      .nav-button { flex: 0 0 auto; }
      .service-strip { display: none; }
      main { padding: 24px 16px 48px; }
      .topbar { display: block; }
      .endpoint { margin-top: 16px; overflow-wrap: anywhere; }
      .flow, .workspace { grid-template-columns: 1fr; }
      .flow { gap: 1px; }
    }
    @media (max-width: 520px) {
      .field-grid, .tool-list { grid-template-columns: 1fr; }
      .panel { padding: 18px 15px; }
      h1 { font-size: 26px; }
      .claims-table thead { display: none; }
      .claims-table tbody, .claims-table tr, .claims-table td { display: block; }
      .claims-table tr {
        display: grid;
        grid-template-columns: 62px minmax(0, 1fr);
        padding: 13px 0;
        box-shadow: inset 0 -1px var(--line);
      }
      .claims-table td { padding: 3px 12px; box-shadow: none; }
      .claims-table td:nth-child(3) { grid-column: 2; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
    }
    @media (prefers-reduced-motion: reduce) { .view.active { animation: none; } * { scroll-behavior: auto !important; } }
  </style>
</head>
<body>
  <div class="shell">
    <aside>
      <div class="brand"><div class="brand-mark">JWT</div><div><strong>本地鉴权实验台</strong><span>TypeScript · SQLite</span></div></div>
      <nav aria-label="学习功能">
        <button class="nav-button" data-view="overview" aria-selected="true">概览</button>
        <button class="nav-button" data-view="client">客户端凭据</button>
        <button class="nav-button" data-view="code">授权码 + PKCE</button>
        <button class="nav-button" data-view="decode">JWT 解码</button>
        <button class="nav-button" data-view="tools">服务入口</button>
      </nav>
      <div class="service-strip">
        <h2>服务状态</h2>
        <div class="service-row"><span>TypeScript API</span><span class="state" id="app-state">检查中</span></div>
        <div class="service-row"><span>Mock OAuth2</span><span class="state" id="mock-state">检查中</span></div>
      </div>
    </aside>

    <main>
      <header class="topbar">
        <div><div class="eyebrow">JWT / OAUTH2 LEARNING WORKSPACE</div><h1>看见每一次授权发生了什么</h1><p>请求令牌、检查 Claims、调用资源 API。</p></div>
        <div class="endpoint" id="issuer-label"></div>
      </header>

      <section class="view active" id="view-overview">
        <div class="section-head"><h2>认证链路</h2><p>授权服务器负责签发，资源服务器负责验证和授权。</p></div>
        <div class="flow">
          <div class="flow-step"><b>01 · CLIENT</b><strong>客户端发起请求</strong><span>携带 grant、scope，以及 secret 或 assertion。</span></div>
          <div class="flow-step"><b>02 · ISSUER</b><strong>授权服务器签发</strong><span>验证客户端与授权状态，生成带签名的 access token。</span></div>
          <div class="flow-step"><b>03 · API</b><strong>资源服务器放行</strong><span>依次校验签名、iss、aud、有效期和 scope。</span></div>
        </div>
        <table class="claims-table">
          <thead><tr><th>CLAIM</th><th>回答的问题</th><th>本项目示例</th></tr></thead>
          <tbody>
            <tr><td><code>iss</code></td><td>谁签发了令牌</td><td id="claim-iss"></td></tr>
            <tr><td><code>aud</code></td><td>令牌交给哪个 API</td><td id="claim-aud"></td></tr>
            <tr><td><code>sub</code></td><td>令牌描述的主体是谁</td><td>user-alice / client_id</td></tr>
            <tr><td><code>scope</code></td><td>主体被允许做什么</td><td>messages:read / messages:write</td></tr>
          </tbody>
        </table>
      </section>

      <section class="view" id="view-client">
        <div class="section-head"><h2>Client Credentials</h2><p>服务对服务认证，token 的 sub 是 client_id。</p></div>
        <div class="workspace">
          <form class="panel" id="client-form">
            <h3>申请 Access Token</h3>
            <div class="field-grid">
              <div class="form-row"><label for="client-id">Client ID</label><input id="client-id" value="service-secret" required></div>
              <div class="form-row"><label for="client-secret">Client Secret</label><input id="client-secret" type="password" value="service-secret" required autocomplete="off"></div>
            </div>
            <div class="form-row"><label for="client-scope">Scope</label><input id="client-scope" value="messages:read messages:write" required></div>
            <div class="actions"><button class="primary" type="submit">申请并验证</button></div>
            <p class="hint">服务端会用 scrypt 校验 secret；access token 使用 RS256 签名。</p>
          </form>
          <div class="panel"><h3>响应与 Claims</h3><pre class="result" id="client-result">等待请求...</pre></div>
        </div>
      </section>

      <section class="view" id="view-code">
        <div class="section-head"><h2>Authorization Code + PKCE</h2><p>模拟用户登录、一次性 code 交换和 refresh token 持久化。</p></div>
        <div class="workspace">
          <form class="panel" id="code-form">
            <h3>用户授权</h3>
            <div class="field-grid">
              <div class="form-row"><label for="username">用户名</label><input id="username" value="alice" required></div>
              <div class="form-row"><label for="password">密码</label><input id="password" type="password" value="password123" required></div>
            </div>
            <div class="field-grid">
              <div class="form-row"><label for="web-client-id">Client ID</label><input id="web-client-id" value="learning-web" required></div>
              <div class="form-row"><label for="web-secret">Client Secret</label><input id="web-secret" type="password" value="web-secret" required autocomplete="off"></div>
            </div>
            <div class="form-row"><label for="code-scope">Scope</label><input id="code-scope" value="openid profile messages:read offline_access" required></div>
            <div class="actions"><button class="primary" type="submit">登录并交换 Token</button></div>
            <p class="hint">verifier 在浏览器随机生成；内网 HTTP 模式使用同源工具端点计算 SHA-256，授权端点只收到 challenge。</p>
          </form>
          <div class="panel"><h3>授权结果</h3><pre class="result" id="code-result">等待授权...</pre></div>
        </div>
      </section>

      <section class="view" id="view-decode">
        <div class="section-head"><h2>JWT 解码器</h2><p>解码只读取 Header/Payload，不代表签名验证通过。</p></div>
        <div class="workspace">
          <div class="panel"><label for="jwt-input">JWT</label><textarea id="jwt-input" placeholder="eyJhbGciOiJSUzI1NiIs..."></textarea><div class="actions"><button class="primary" id="decode-button" type="button">解码</button><button class="secondary" id="clear-button" type="button">清空</button></div></div>
          <div class="panel"><h3>Header / Payload</h3><pre class="result" id="decode-result">等待输入...</pre></div>
        </div>
      </section>

      <section class="view" id="view-tools">
        <div class="section-head"><h2>服务入口</h2><p>中文控制台是主入口，官方 debugger 用于观察标准 OIDC 跳转细节。</p></div>
        <div class="tool-list">
          <a class="tool-link" href="/.well-known/jwks.json" target="_blank"><span>本地 JWKS<small>TypeScript access token 公钥</small></span></a>
          <a class="tool-link" id="mock-debugger-link" target="_blank"><span>官方 OAuth2 Debugger<small>第三方高级工具（英文）</small></span></a>
          <a class="tool-link" id="mock-discovery-link" target="_blank"><span>Mock Discovery<small>OpenID Configuration</small></span></a>
          <a class="tool-link" href="/health" target="_blank"><span>健康检查<small>Issuer 与 Audience 配置</small></span></a>
        </div>
      </section>
    </main>
  </div>

  <script>
    const CONFIG = ${runtimeConfig};
    const byId = (id) => document.getElementById(id);
    const pretty = (value) => JSON.stringify(value, null, 2);
    const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const decodePart = (part) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')), (c) => c.charCodeAt(0))));
    const decodeJwt = (token) => {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('JWT 必须包含 Header.Payload.Signature 三段');
      return { header: decodePart(parts[0]), payload: decodePart(parts[1]), signature: parts[2] };
    };
    const setResult = (id, value, isError = false) => {
      const node = byId(id); node.textContent = typeof value === 'string' ? value : pretty(value); node.classList.toggle('error', isError);
    };
    const requestJson = async (url, options) => {
      const response = await fetch(url, options);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error + ': ' + (data.error_description || response.status));
      return data;
    };

    document.querySelectorAll('.nav-button').forEach((button) => button.addEventListener('click', () => {
      document.querySelectorAll('.nav-button').forEach((item) => item.setAttribute('aria-selected', String(item === button)));
      document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.id === 'view-' + button.dataset.view));
    }));

    byId('issuer-label').textContent = CONFIG.issuer + '  ->  ' + CONFIG.audience;
    byId('claim-iss').textContent = CONFIG.issuer;
    byId('claim-aud').textContent = CONFIG.audience;
    if (CONFIG.mockIssuer) {
      byId('mock-debugger-link').href = CONFIG.mockIssuer + '/debugger';
      byId('mock-discovery-link').href = CONFIG.mockIssuer + '/.well-known/openid-configuration';
    }

    fetch('/api/status').then((response) => response.json()).then((status) => {
      byId('app-state').textContent = status.app ? '正常' : '异常'; byId('app-state').classList.toggle('ok', status.app);
      byId('mock-state').textContent = status.mock ? '正常' : '异常'; byId('mock-state').classList.toggle('ok', status.mock);
    }).catch(() => { byId('app-state').textContent = '异常'; byId('mock-state').textContent = '异常'; });

    byId('client-form').addEventListener('submit', async (event) => {
      event.preventDefault(); const button = event.submitter; button.disabled = true; setResult('client-result', '正在申请 token...');
      try {
        const body = new URLSearchParams({ grant_type: 'client_credentials', scope: byId('client-scope').value });
        const tokenResponse = await requestJson('/token', { method: 'POST', headers: { authorization: 'Basic ' + btoa(byId('client-id').value + ':' + byId('client-secret').value), 'content-type': 'application/x-www-form-urlencoded' }, body });
        const apiResponse = await requestJson('/api/messages', { headers: { authorization: 'Bearer ' + tokenResponse.access_token } });
        byId('jwt-input').value = tokenResponse.access_token;
        setResult('client-result', { token_response: { ...tokenResponse, access_token: tokenResponse.access_token.slice(0, 34) + '...' }, claims: decodeJwt(tokenResponse.access_token).payload, api: apiResponse });
      } catch (error) { setResult('client-result', error.message, true); } finally { button.disabled = false; }
    });

    byId('code-form').addEventListener('submit', async (event) => {
      event.preventDefault(); const button = event.submitter; button.disabled = true; setResult('code-result', '正在生成 PKCE 并登录...');
      try {
        const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
        let challenge;
        if (crypto.subtle) {
          const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
          challenge = base64url(new Uint8Array(digest));
        } else {
          const pkce = await requestJson('/api/pkce-challenge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verifier }) });
          challenge = pkce.challenge;
        }
        const clientId = byId('web-client-id').value;
        const authorizeBody = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: CONFIG.issuer + '/callback', username: byId('username').value, password: byId('password').value, scope: byId('code-scope').value, code_challenge: challenge, code_challenge_method: 'S256', state: 'chinese-console' });
        const authorizeResponse = await fetch('/authorize', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: authorizeBody });
        const callback = await authorizeResponse.json();
        if (!callback.code) throw new Error('授权端点没有返回 code');
        const tokenBody = new URLSearchParams({ grant_type: 'authorization_code', code: callback.code, code_verifier: verifier, redirect_uri: CONFIG.issuer + '/callback' });
        const tokenResponse = await requestJson('/token', { method: 'POST', headers: { authorization: 'Basic ' + btoa(clientId + ':' + byId('web-secret').value), 'content-type': 'application/x-www-form-urlencoded' }, body: tokenBody });
        byId('jwt-input').value = tokenResponse.access_token;
        setResult('code-result', { state: callback.state, pkce: { verifier: verifier.slice(0, 18) + '...', challenge }, token_response: { ...tokenResponse, access_token: tokenResponse.access_token.slice(0, 34) + '...', refresh_token: tokenResponse.refresh_token ? tokenResponse.refresh_token.slice(0, 18) + '...' : undefined }, claims: decodeJwt(tokenResponse.access_token).payload });
      } catch (error) { setResult('code-result', error.message, true); } finally { button.disabled = false; }
    });

    byId('decode-button').addEventListener('click', () => { try { setResult('decode-result', decodeJwt(byId('jwt-input').value.trim())); } catch (error) { setResult('decode-result', error.message, true); } });
    byId('clear-button').addEventListener('click', () => { byId('jwt-input').value = ''; setResult('decode-result', '等待输入...'); });
  </script>
</body>
</html>`;
}
