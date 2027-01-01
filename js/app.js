/* SchemaSmith UI logic */
(function () {
  const C = window.SchemaCore;
  const $ = (id) => document.getElementById(id);
  const REPO = 'HONG0430i/schemasmith';

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function copyText(t) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).catch(() => fallbackCopy(t));
    return Promise.resolve(fallbackCopy(t));
  }
  function fallbackCopy(t) {
    const ta = document.createElement('textarea');
    ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    document.body.removeChild(ta);
  }
  function downloadFile(name, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
  }
  function encodePayload(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodePayload(s) {
    s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  const SAMPLES = {
    page: {
      code: 0, msg: 'ok', trace_id: '9f8b1c2d-1234-4abc-9def-0123456789ab',
      data: {
        page: 1, page_size: 20, total: 137, has_next: true,
        list: [
          { user_id: 'U10023', nickname: '夜归人', email: 'night@example.com', phone: '13812340001', vip: true, balance: 88.5, registered_at: '2026-09-01T08:00:00Z', avatar_url: 'https://example.com/a.png', tags: ['java', 'go'], address: { province: '江苏', city: '南京', zip: null } },
          { user_id: 'U10024', nickname: '星河', email: 'star@example.com', phone: '13912340002', vip: false, balance: 0, registered_at: '2026-10-11T10:00:00Z', avatar_url: 'https://example.com/b.png', tags: ['python'], address: { province: '浙江', city: '杭州', zip: '310000' } }
        ]
      }
    },
    webhook: {
      ref: 'refs/heads/main',
      repository: { id: 1001, full_name: 'HONG0430i/schemasmith', private: false, html_url: 'https://github.com/HONG0430i/schemasmith', description: 'JSON model factory', stargazers_count: 42 },
      commits: [{ id: 'abc123', message: 'feat: add mock generator', timestamp: '2027-01-02T12:00:00+08:00', author: { name: 'dev', email: 'dev@example.com', username: 'dev' }, added: ['src/a.ts'], removed: [] }],
      pusher: { name: 'dev', email: 'dev@example.com' },
      forced: false
    },
    iot: {
      device_id: 'SN-2027-0091', model: 'TH-Pro',
      ts: 1735742400, online: true,
      sensors: { temperature: 23.6, humidity: 48.2, pm25: 12, pressure: 1013.25, co2: null },
      alarms: [{ level: 2, code: 'TEMP_HIGH', message: '温度过高告警', occurred_at: '2027-01-02T12:00:00Z' }],
      location: { lat: 32.0603, lng: 118.7969, city: '南京' }
    }
  };

  const state = {
    outTab: 'ts',
    currentText: '',
    schema: null,
    validObj: null,
    outputs: { ts: '', py: '', go: '', sql: '', schema: '', mock: '' },
    mockList: [],
    ext: { ts: 'ts', py: 'py', go: 'go', sql: 'sql', schema: 'schema.json', mock: 'mock.json' },
    mime: { ts: 'text/typescript;charset=utf-8', py: 'text/x-python;charset=utf-8', go: 'text/x-go;charset=utf-8', sql: 'application/sql;charset=utf-8', schema: 'application/json;charset=utf-8', mock: 'application/json;charset=utf-8' },
  };

  function fmtLineError(text, e) {
    const msg = e.message || String(e);
    const posMatch = msg.match(/position (\d+)/i);
    let lineInfo = '';
    if (posMatch) {
      const pos = parseInt(posMatch[1], 10);
      const line = text.slice(0, pos).split('\n').length;
      lineInfo = `（大约在第 ${line} 行）`;
    }
    return `JSON 语法有误：${msg}${lineInfo}`;
  }

  function countNodes(s, n = { v: 0 }) {
    if (!s || n.v > 100000) return n.v;
    n.v++;
    if (s.properties) Object.values(s.properties).forEach((x) => countNodes(x, n));
    if (s.items) countNodes(s.items, n);
    return n.v;
  }

  function regenerate(force = false) {
    const raw = $('json-input').value;
    const trimmed = raw.trim();
    const statusEl = $('json-status');
    if (!trimmed) {
      statusEl.className = 'muted';
      statusEl.textContent = '请输入 JSON 内容';
      Object.keys(state.outputs).forEach((k) => state.outputs[k] = '// 请输入有效的 JSON 后自动生成');
      renderOutput();
      return;
    }
    let obj;
    try { obj = JSON.parse(trimmed); } catch (e) {
      if (!force) {
        // Only show red error if user paused typing
        statusEl.className = 'status-err';
        statusEl.textContent = fmtLineError(trimmed, e);
        return;
      }
      statusEl.className = 'status-err';
      statusEl.textContent = fmtLineError(trimmed, e);
      return;
    }
    state.currentText = trimmed;
    state.validObj = obj;
    state.schema = C.inferSchema(obj);
    const rootName = ($('root-name').value || 'Root').trim() || 'Root';
    const tableName = ($('table-name').value || 'my_table').trim() || 'my_table';
    state.outputs.ts = C.toTypeScript(state.schema, rootName);
    state.outputs.py = C.toPydantic(state.schema, rootName);
    state.outputs.go = C.toGoStructs(state.schema, rootName);
    state.outputs.sql = C.toSQL(state.schema, tableName);
    state.outputs.schema = JSON.stringify(C.toDraft(state.schema), null, 2) + '\n';
    const mCount = Math.max(1, Math.min(500, parseInt($('mock-count').value || '5', 10)));
    const seed = parseInt($('mock-seed').value || '42', 10) || 42;
    state.mockList = C.mockFromSchema(state.schema, mCount, seed);
    state.outputs.mock = JSON.stringify(state.mockList, null, 2);

    statusEl.className = 'status-ok';
    const kind = Array.isArray(obj) ? `数组（${obj.length} 个元素）` : (typeof obj === 'object' && obj !== null ? `对象（${Object.keys(obj).length} 个字段）` : typeof obj);
    statusEl.textContent = `✅ JSON 有效 · 根类型：${kind} · 字段类型节点：${countNodes(state.schema)}`;
    renderOutput();
  }
  window.regenerateSchemaSmith = regenerate;

  function renderOutput() {
    const code = state.outputs[state.outTab] || '';
    $('code-text').textContent = code;
    $('output-code').scrollTop = 0;
    $('out-meta').textContent = `${code ? code.split('\n').length : 0} 行 · ${code.length} 字符`;
    $('mock-toolbar').classList.toggle('hidden', state.outTab !== 'mock');
    document.querySelectorAll('.otab').forEach((b) => b.classList.toggle('active', b.dataset.out === state.outTab));
  }

  document.querySelectorAll('.otab').forEach((b) => b.addEventListener('click', () => {
    state.outTab = b.dataset.out;
    renderOutput();
  }));

  let debounce = null;
  $('json-input').addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => regenerate(false), 280);
  });
  $('root-name').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => regenerate(false), 250); });
  $('table-name').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => regenerate(false), 250); });
  $('mock-count').addEventListener('change', () => regenerate(false));
  $('mock-seed').addEventListener('change', () => regenerate(false));

  $('btn-format').addEventListener('click', () => {
    try { const o = JSON.parse($('json-input').value); $('json-input').value = JSON.stringify(o, null, 2); regenerate(true); }
    catch (e) { toast('JSON 有语法错误，无法格式化'); }
  });
  $('btn-minify').addEventListener('click', () => {
    try { const o = JSON.parse($('json-input').value); $('json-input').value = JSON.stringify(o); regenerate(true); }
    catch (e) { toast('JSON 有语法错误，无法压缩'); }
  });
  $('sample-select').addEventListener('change', (e) => {
    const k = e.target.value;
    if (!k) return;
    const rootNames = { page: 'PageResponse', webhook: 'PushEvent', iot: 'TelemetryPayload' };
    const tableNames = { page: 'user_page', webhook: 'git_push_event', iot: 'iot_telemetry' };
    $('json-input').value = JSON.stringify(SAMPLES[k], null, 2);
    $('root-name').value = rootNames[k];
    $('table-name').value = tableNames[k];
    regenerate(true);
    e.target.value = '';
  });
  $('btn-mock-reroll').addEventListener('click', () => {
    $('mock-seed').value = String(Math.floor(Math.random() * 100000));
    regenerate(true);
  });
  $('btn-copy-out').addEventListener('click', () => {
    copyText(state.outputs[state.outTab] || '').then(() => toast('已复制到剪贴板'));
  });
  $('btn-dl-out').addEventListener('click', () => {
    const ext = state.ext[state.outTab];
    const base = ($('root-name').value || 'Model').trim();
    const name = state.outTab === 'mock' ? 'mock.json' : `${base}.${ext}`;
    downloadFile(name, state.outputs[state.outTab], state.mime[state.outTab]);
    toast('已下载 ' + name);
  });
  $('btn-download-input').addEventListener('click', () => {
    const raw = $('json-input').value;
    if (!raw.trim()) return toast('没有可下载的内容');
    downloadFile('sample.json', raw, 'application/json;charset=utf-8');
  });

  $('btn-mock-server').addEventListener('click', () => {
    if (!state.schema) return;
    const js = `// 零依赖 Node Mock 服务器 —— 由 SchemaSmith 生成\n// 用法：保存为 mock-server.js，运行 node mock-server.js，然后访问 http://localhost:3000/api\nconst http = require('http');\nconst DATA = ${JSON.stringify(state.mockList, null, 2)};\nconst PORT = process.env.PORT || 3000;\nhttp.createServer((req, res) => {\n  res.setHeader('Access-Control-Allow-Origin', '*');\n  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');\n  res.setHeader('Access-Control-Allow-Headers', '*');\n  res.setHeader('Content-Type', 'application/json; charset=utf-8');\n  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }\n  if (req.url === '/api' || req.url === '/api/') { res.writeHead(200); return res.end(JSON.stringify(DATA, null, 2)); }\n  const m = req.url.match(/^\\/api\\/(\\d+)$/);\n  if (m && DATA[Number(m[1])] !== undefined) { res.writeHead(200); return res.end(JSON.stringify(DATA[Number(m[1])], null, 2)); }\n  res.writeHead(404); res.end(JSON.stringify({ error: 'Not Found', hint: 'Try GET /api or /api/0' }));\n}).listen(PORT, () => console.log('Mock server ready: http://localhost:' + PORT + '/api'));\n`;
    downloadFile('mock-server.js', js, 'text/javascript;charset=utf-8');
    toast('已下载 mock-server.js！本机装有 Node 的话运行 node mock-server.js 即可启动接口');
  });

  $('btn-upload').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => { $('json-input').value = String(reader.result); regenerate(true); toast('已导入文件 ' + f.name); };
    reader.readAsText(f, 'utf-8');
    e.target.value = '';
  });

  $('btn-share-link').addEventListener('click', () => {
    const raw = $('json-input').value.trim();
    if (raw.length > 6500) return toast('JSON 超过 6500 字符，URL 过长容易被聊天软件截断，建议改用「下载 JSON」发文件');
    const payload = { t: $('root-name').value, tb: $('table-name').value, j: raw };
    const url = location.href.split('#')[0] + '#s=' + encodePayload(payload);
    copyText(url).then(() => toast('分享链接已复制！别人点开网址就会自动载入这份 JSON 并生成模型'));
  });

  $('btn-publish-schema').addEventListener('click', () => {
    const raw = $('json-input').value.trim();
    let obj;
    try { obj = JSON.parse(raw); } catch { return toast('当前 JSON 有语法错误，修正后再投稿'); }
    if (raw.length > 12000) return toast('内容过长，建议精简后再投稿');
    const title = `【Schema】${$('root-name').value.trim() || '自定义数据模型'}`;
    const inner = JSON.stringify({
      title: $('root-name').value.trim() || '自定义数据模型',
      rootName: $('root-name').value.trim() || 'ApiResponse',
      desc: '（请在帖子下方补充一句这个结构的用途说明）',
      jsonText: JSON.stringify(obj),
    }, null, 2);
    const body = `<!-- schemasmith-schema -->\n下面是可用于 SchemaSmith 的接口数据模型模板：\n\n\`\`\`json\n${inner}\n\`\`\`\n\n### 适用场景\n（补充场景说明，方便其他开发者检索和使用）\n`;
    const qs = new URLSearchParams({ title, body, labels: 'schema' });
    window.open(`https://github.com/${REPO}/issues/new?` + qs.toString(), '_blank', 'noopener');
    toast('已打开 GitHub 投稿页，点 Submit 后模板广场会自动收录');
  });

  // ---------------- Tabs & Plaza ----------------
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === t));
    $('view-workbench').classList.toggle('hidden', t !== 'workbench');
    $('view-plaza').classList.toggle('hidden', t !== 'plaza');
    if (t === 'plaza') loadPlaza(false);
  }));
  $('btn-refresh-plaza').addEventListener('click', () => loadPlaza(true));

  let plazaItems = [];
  function parsePlazaIssues(raw) {
    const out = [];
    for (const it of raw || []) {
      if (it.pull_request) continue;
      const body = it.body || '';
      if (!body.includes('schemasmith-schema')) continue;
      const m = body.match(/```json\s*\n([\s\S]*?)```/);
      if (!m) continue;
      try {
        const p = JSON.parse(m[1]);
        if (!p.jsonText || typeof p.jsonText !== 'string') continue;
        JSON.parse(p.jsonText); // validate inner JSON
        out.push({
          title: String(p.title || it.title).slice(0, 50),
          rootName: String(p.rootName || 'ApiResponse').slice(0, 30),
          desc: String(p.desc || '').slice(0, 160),
          jsonText: p.jsonText,
          author: it.user ? it.user.login : 'anonymous',
          url: it.html_url,
        });
      } catch {}
    }
    return out;
  }

  async function loadPlaza(force) {
    const CACHE_KEY = 'ss_plaza_cache_v2';
    const TTL = 15 * 60 * 1000;
    if (!force && plazaItems.length) return renderPlaza();
    if (!force) {
      try {
        const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
        if (c && Array.isArray(c.items) && c.items.length && Date.now() - c.at < TTL) {
          plazaItems = c.items;
          $('plaza-badge').textContent = String(plazaItems.length);
          renderPlaza();
          return;
        }
      } catch {}
    }
    const box = $('plaza-list');
    box.innerHTML = '<div class="muted">正在从 GitHub Issues 拉取模板…</div>';
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/issues?state=all&per_page=100`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 403 || r.status === 429 ? '（GitHub 匿名 API 配额受限）' : ''));
      const raw = await r.json();
      const filtered = (Array.isArray(raw) ? raw : []).filter((it) => !it.pull_request && (it.labels || []).some((l) => (typeof l === 'string' ? l : l.name) === 'schema'));
      plazaItems = parsePlazaIssues(filtered);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items: plazaItems })); } catch {}
      $('plaza-badge').textContent = String(plazaItems.length);
      renderPlaza();
    } catch (e) {
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch {}
      const itemsToShow = (plazaItems && plazaItems.length) ? plazaItems : (cached && cached.items ? cached.items : []);
      const webUrl = `https://github.com/${REPO}/issues?q=is%3Aissue+label%3Aschema`;
      if (itemsToShow.length) {
        plazaItems = itemsToShow;
        $('plaza-badge').textContent = String(plazaItems.length);
        renderPlaza();
        box.insertAdjacentHTML('afterbegin', `<div class="muted" style="grid-column:1/-1;padding:10px 14px;font-size:12px;background:#0d1526;border:1px solid var(--border);border-radius:10px;">⚡ 已展示本地缓存的 ${plazaItems.length} 个模板（GitHub 匿名接口配额暂时受限）。<a href="${webUrl}" target="_blank" rel="noopener">点此在 GitHub 网页直接浏览最新模板（不占接口配额）↗</a></div>`);
      } else {
        box.innerHTML = `<div class="muted">暂时拉取失败（${esc(e.message)}）。<a href="${webUrl}" target="_blank" rel="noopener">点此直接在 GitHub 网页浏览模板 ↗</a>，或稍后点「刷新列表」重试。</div>`;
      }
    }
  }

  function renderPlaza() {
    const box = $('plaza-list');
    box.innerHTML = '';
    if (!plazaItems.length) {
      box.innerHTML = '<div class="muted" style="padding:20px">暂时还没有模板，去工作台点「分享到模板广场」发布第一个吧！</div>';
      return;
    }
    for (const p of plazaItems) {
      const card = document.createElement('div');
      card.className = 'p-card';
      card.innerHTML = `<div class="p-tags"><span class="p-tag">${esc(p.rootName)}</span></div>
        <h3>${esc(p.title)}</h3>
        <p class="p-desc">${esc(p.desc || '点击一键载入工作台，即可生成各语言类型定义和 Mock 数据。')}</p>
        <div class="p-meta">来自 GitHub @${esc(p.author)}</div>`;
      const row = document.createElement('div');
      row.className = 'row-actions';
      const b = document.createElement('button');
      b.className = 'btn btn-xs btn-primary';
      b.textContent = '⚡ 一键载入工作台';
      b.addEventListener('click', () => {
        $('json-input').value = JSON.stringify(JSON.parse(p.jsonText), null, 2);
        $('root-name').value = p.rootName;
        switchToWorkbench();
        regenerate(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast(`已载入模板「${p.title}」，右侧各语言模型已生成`);
      });
      const a = document.createElement('a');
      a.className = 'btn btn-xs'; a.href = p.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '原帖讨论 ↗';
      row.appendChild(b); row.appendChild(a);
      card.appendChild(row);
      box.appendChild(card);
    }
  }

  function switchToWorkbench() {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === 'workbench'));
    $('view-workbench').classList.remove('hidden');
    $('view-plaza').classList.add('hidden');
  }

  // Init
  $('json-input').value = JSON.stringify(SAMPLES.page, null, 2);
  $('root-name').value = 'PageResponse';
  $('table-name').value = 'user_page';
  regenerate(true);

  // Preload plaza badge count in background
  loadPlaza(false).catch(() => {});

  // Parse #s= link
  (function checkHash() {
    const m = location.hash.match(/^#s=([^&]+)$/);
    if (!m) return;
    try {
      const p = decodePayload(m[1]);
      if (typeof p.j !== 'string') throw new Error('链接参数缺少 JSON');
      $('json-input').value = JSON.stringify(JSON.parse(p.j), null, 2);
      if (p.t) $('root-name').value = p.t;
      if (p.tb) $('table-name').value = p.tb;
      switchToWorkbench();
      regenerate(true);
      toast('已从分享链接载入 JSON 模型');
    } catch (e) { toast('分享链接解析失败：' + e.message); }
  })();

  window.__SS_TEST__ = { state, regenerate, SAMPLES, decodePayload, encodePayload, parsePlazaIssues };
})();
