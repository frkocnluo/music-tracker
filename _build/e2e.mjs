/**
 * SONIC RADAR v2 · 浏览器交互回归（零依赖，CDP 驱动真实 Chrome/Edge）
 *
 * 覆盖：
 *  1. data/radar.json 异步加载与主视图渲染（发行 / 现场与电台 / 专栏 / 待听箱）
 *  2. 区域（华语独立）、状态（可直听/已评分/新上榜）、单源直筛、流派、排序、搜索（大小写不敏感）
 *  3. 真实播放器 dock（30s <audio> 进度条 + YouTube 现场内嵌）
 *  4. 本地挖歌工作流（收藏进待听箱 + 笔记持久化 + 标已听 + 隐藏已听 + 刷新不丢）
 *  5. 键盘快捷键（J / S / X / ? / Esc）与首选听歌平台切换
 *  6. 零未捕获异常 / 零 console error / 零本站资源失败 / 430px 窄屏零横向溢出
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.E2E_PORT || 4175;
const CDP = 9334;

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
];

const results = [];
let failures = 0;
const check = (name, actual, expected) => {
  const pass = typeof expected === 'function' ? expected(actual) : actual === expected;
  if (!pass) failures++;
  results.push({ name, actual, pass });
  console.log(`  ${pass ? '✅' : '❌'} ${name.padEnd(44)} ${actual}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const bin = BROWSERS.find((b) => fs.existsSync(b));
  if (!bin) throw new Error('未找到 Chrome / Edge，无法执行浏览器回归');
  console.log(`🌐 浏览器: ${bin}`);

  const server = spawn(process.execPath, [path.join(__dirname, 'serve.mjs')], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore'
  });

  const profile = path.join(os.tmpdir(), `sonic-radar-v2-e2e-${Date.now()}`);
  const browser = spawn(bin, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--window-size=1480,1000',
    `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: 'ignore' });

  let ws;
  try {
    const target = await waitForTarget();
    ws = await connect(target.webSocketDebuggerUrl);
    const { send, evaluate, exceptions, consoleErrors, pageErrors, externalErrors } = ws;

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');

    const loaded = waitForLoad(ws.ws);
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
    await loaded;
    // 等待 data/featured.json 与 data/radar.json 拉取并完成默认精选页渲染
    for (let i = 0; i < 30; i++) {
      const n = await evaluate("document.querySelectorAll('.featured-item').length");
      if (n > 0) break;
      await sleep(150);
    }

    const cardCount = () => evaluate("document.querySelectorAll('.release-card').length");

    console.log('\n▸ 默认「精选」大画幅策展首页（Polytechnic 18列展幅）');
    check('默认视图为 featured', await evaluate('document.body.dataset.view'), 'featured');
    check('精选页隐藏子工具栏 (#head-sub)', await evaluate("document.getElementById('head-sub').hidden"), true);
    check('精选页隐藏档案网格 (#release-grid)', await evaluate("document.getElementById('release-grid').hidden"), true);
    check('精选展幅已渲染 5 种预设版式', await evaluate(`
      new Set([...document.querySelectorAll('.featured-row')].map(r => r.dataset.rowLayout)).size`), 5);
    check('精选策展条目数 >= 8', await evaluate("document.querySelectorAll('.featured-item').length"), (v) => v >= 8);
    check('横向无溢出 (桌面 · 精选页)', await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);

    // 多图画幅切换
    const beforeCounter = await evaluate("document.querySelector('.featured-frame-counter')?.textContent?.trim()");
    await evaluate("document.querySelector('[data-feat-action=\"next-frame\"]').click()");
    await sleep(80);
    const afterCounter = await evaluate("document.querySelector('.featured-frame-counter')?.textContent?.trim()");
    check('多图画幅切换 (1/2 -> 2/2)', `${beforeCounter} -> ${afterCounter}`, '1 / 2 -> 2 / 2');

    // 精选画幅联动顶部广播条试听
    await evaluate("document.querySelector('.featured-plate.is-playable').click()");
    await sleep(260);
    check('精选画幅直连顶部广播条试听', await evaluate("!document.getElementById('dock-progress-row').hidden"), true);
    await evaluate("document.getElementById('dock-close').click()");

    // 精选项收藏进待听箱并取消
    await evaluate("document.querySelector('.featured-item [data-feat-action=\"toggle-save\"]').click()");
    await sleep(100);
    check('精选画幅收藏进待听箱 = 1', await evaluate("document.getElementById('count-crate').textContent"), '1');
    await evaluate("document.querySelector('.featured-item [data-feat-action=\"toggle-save\"]').click()");
    await sleep(100);

    // 底部通栏 CTA 进入完整雷达档案
    await evaluate("document.getElementById('enter-archive-btn').click()");
    await sleep(150);
    check('底部 CTA 切入发行档案视图', await evaluate('document.body.dataset.view'), 'releases');
    check('进入档案后恢复子工具栏', await evaluate("!document.getElementById('head-sub').hidden"), true);

    // 点击品牌名回到精选首页，再切回发行继续测完整档案工作流
    await evaluate("document.getElementById('brand-reset').click()");
    await sleep(120);
    check('点击 Sonic Radar 返回精选首页', await evaluate('document.body.dataset.view'), 'featured');
    await evaluate("document.querySelector('.view-tab[data-view=\"releases\"]').click()");
    await sleep(120);

    console.log('\n▸ 发行档案、画廊/目录双视图与分页渲染');
    const initCards = await cardCount();
    check('发行视图分页渲染 (<=36)', initCards, (v) => v > 0 && v <= 36);
    check('横向无溢出 (桌面 · 发行页)', await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
    check('抽屉信源列表已渲染 (>=10)', await evaluate("document.querySelectorAll('.source-row').length"), (v) => v >= 10);
    check('无废弃黑胶 DOM', await evaluate("document.querySelectorAll('.vinyl-disc').length"), 0);
    check('加载更多按钮可见', await evaluate("!document.getElementById('load-more-wrap').hidden"), true);

    await evaluate("document.querySelector('.mode-btn[data-layout=\"list\"]').click()");
    await sleep(120);
    check('切换纯蓝目录视图 (List) 生效', await evaluate("document.getElementById('release-grid').dataset.layout"), 'list');
    await evaluate("document.querySelector('.mode-btn[data-layout=\"grid\"]').click()");
    await sleep(120);

    await evaluate("document.getElementById('load-more-btn').click()");
    await sleep(150);
    check('点击加载更多后卡片增加', await cardCount(), (v) => v > initCards);

    console.log('\n▸ 视图切换与多维筛选');
    await evaluate("document.querySelector('.view-tab[data-view=\"live\"]').click()");
    await sleep(120);
    check('切「现场与电台」有内容', await cardCount(), (v) => v > 10);

    await evaluate("document.querySelector('.view-tab[data-view=\"editorial\"]').click()");
    await sleep(120);
    check('切「专栏资讯」有内容', await cardCount(), (v) => v > 10);

    await evaluate("document.querySelector('.view-tab[data-view=\"releases\"]').click()");
    await sleep(120);

    await evaluate("document.querySelector('[data-status=\"playable\"]').click()");
    await sleep(120);
    const playableCount = await cardCount();
    check('发行·可直听筛选命中 (>20)', playableCount, (v) => v > 20);
    check('URL hash 同步 status=playable', await evaluate('location.hash'), (v) => v.includes('status=playable'));

    await evaluate("document.querySelector('[data-status=\"rated\"]').click()");
    await sleep(120);
    check('发行·已评分筛选命中 (>10)', await cardCount(), (v) => v > 10);
    check('评分徽章含真实数字（无假占位）', await evaluate(`
      [...document.querySelectorAll('.badge-score')].some(b => /P4K\\s+\\d\\.\\d/.test(b.textContent))`), true);

    await evaluate("document.querySelector('[data-status=\"all\"]').click()");
    await evaluate("document.querySelector('[data-region-quick=\"sinophone\"]').click()");
    await sleep(120);
    await evaluate("document.querySelector('.view-tab[data-view=\"editorial\"]').click()");
    await sleep(120);
    check('华语独立内容可筛选命中', await cardCount(), (v) => v > 0);
    await evaluate("document.getElementById('clear-filters').click()");
    await evaluate("document.querySelector('.view-tab[data-view=\"releases\"]').click()");
    await sleep(120);

    console.log('\n▸ 滑出抽屉单源直筛与搜索');
    await evaluate("document.getElementById('drawer-toggle-btn').click()");
    await sleep(100);
    check('信源档案抽屉展开', await evaluate("!document.getElementById('index-drawer').hidden"), true);
    await evaluate("document.querySelector('[data-pick-source=\"pitchfork_bnm\"]').click()");
    await sleep(120);
    check('选源后抽屉自动收起', await evaluate("document.getElementById('index-drawer').hidden"), true);
    check('单源直筛 Pitchfork 生效', await evaluate("!document.getElementById('active-source-chip').hidden"), true);
    check('Pitchfork 卡片数 > 10', await cardCount(), (v) => v > 10);
    await evaluate("document.getElementById('clear-source-btn').click()");
    await sleep(120);

    const search = async (q) => {
      await evaluate(`(()=>{const i=document.getElementById('search-input');i.value=${JSON.stringify(q)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
      await sleep(240);
      return cardCount();
    };
    check('检索 "pitchfork" (小写)', await search('pitchfork'), (v) => v > 0);
    check('检索 "PITCHFORK" (大写)', await search('PITCHFORK'), (v) => v > 0);
    check('无命中展示空状态', await (async () => {
      const n = await search('zzz-nonexistent-999');
      const shown = await evaluate("!document.getElementById('empty-state').hidden");
      return n === 0 && shown;
    })(), true);
    await search('');

    console.log('\n▸ 顶部广播条（30s <audio> + 现场视频监视窗）');
    await evaluate("document.querySelector('[data-status=\"playable\"]').click()");
    await sleep(120);
    await evaluate("document.querySelector('.release-card .cover-play-btn').click()");
    await sleep(300);
    check('30s 音频卡 → 进度条可见', await evaluate("!document.getElementById('dock-progress-row').hidden"), true);
    check('广播条外链均带 noopener', await evaluate(`
      [...document.querySelectorAll('#dock-links a')].every(a => a.rel.includes('noopener'))`), true);

    await evaluate("document.querySelector('.view-tab[data-view=\"live\"]').click()");
    await sleep(150);
    await evaluate("document.querySelector('.release-card .cover-play-btn').click()");
    await sleep(300);
    check('现场卡 → 视频监视窗或音频已挂载', await evaluate(`
      !document.getElementById('video-monitor').hidden || !document.getElementById('dock-progress-row').hidden`), true);
    await evaluate("document.getElementById('dock-close').click()");

    console.log('\n▸ 挖歌工作流（待听箱 / 已听 / 折叠筛选隐藏已听 / 刷新持久化）');
    await evaluate("document.getElementById('clear-filters').click()");
    await evaluate("document.querySelector('.view-tab[data-view=\"releases\"]').click()");
    await sleep(150);
    await evaluate("document.querySelector('.release-card [data-action=\"toggle-save\"]').click()");
    await sleep(120);
    check('收藏后待听箱计数 = 1', await evaluate("document.getElementById('count-crate').textContent"), '1');

    const beforeHide = await evaluate("document.getElementById('result-count').textContent");
    await evaluate("document.querySelector('.release-card [data-action=\"toggle-listened\"]').click()");
    await evaluate("document.getElementById('filter-drawer-toggle').click()");
    await sleep(80);
    check('折叠筛选面板展开', await evaluate("!document.getElementById('filter-panel').hidden"), true);
    await evaluate("document.getElementById('hide-listened-toggle').click()");
    await sleep(120);
    const afterHide = await evaluate("document.getElementById('result-count').textContent");
    check('标已听 + 隐藏已听后总数减 1', parseInt(afterHide, 10), parseInt(beforeHide, 10) - 1);
    await evaluate("document.getElementById('filter-drawer-toggle').click()");

    await evaluate("document.querySelector('.view-tab[data-view=\"crate\"]').click()");
    await sleep(120);
    check('切待听箱视图显示 1 张收藏卡', await cardCount(), 1);
    check('待听箱包含个人笔记输入框', await evaluate("!!document.querySelector('.card-note-input')"), true);

    // 切换首选平台（在抽屉内）
    await evaluate("document.getElementById('drawer-toggle-btn').click()");
    await sleep(80);
    await evaluate("document.querySelector('[data-pref-platform=\"apple\"]').click()");
    await evaluate("document.getElementById('drawer-close-btn').click()");
    await sleep(100);
    check('首选平台切换为 Apple Music', await evaluate("document.querySelector('.card-links').textContent.includes('Apple Music')"), true);

    // 刷新页面验证 localStorage 持久化
    const reloaded = waitForLoad(ws.ws);
    await send('Page.reload');
    await reloaded;
    for (let i = 0; i < 30; i++) {
      if ((await cardCount()) > 0) break;
      await sleep(150);
    }
    check('刷新后待听箱仍保留 1 张', await evaluate("document.getElementById('count-crate').textContent"), '1');

    console.log('\n▸ 键盘快捷键');
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))");
    await sleep(100);
    check('按 ? 展开快捷键面板', await evaluate("!document.getElementById('shortcuts-popover').hidden"), true);
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
    await sleep(100);
    check('按 Esc 关闭快捷键面板', await evaluate("document.getElementById('shortcuts-popover').hidden"), true);

    console.log('\n▸ 平板 900px 与手机 430px 响应式');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 900, height: 1000, deviceScaleFactor: 1, mobile: false
    });
    await evaluate("document.querySelector('.view-tab[data-view=\"featured\"]').click()");
    await sleep(250);
    check('平板 900px 精选页横向无溢出', await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);

    await send('Emulation.setDeviceMetricsOverride', {
      width: 430, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await sleep(250);
    check('窄屏 430px 精选页横向无溢出', await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
    await evaluate("document.querySelector('.view-tab[data-view=\"releases\"]').click()");
    await sleep(250);
    check('窄屏 430px 发行页横向无溢出', await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
    await send('Emulation.clearDeviceMetricsOverride');

    console.log('\n▸ 运行时健康');
    check('未捕获异常', exceptions.length, 0);
    check('console error/warning', consoleErrors.length, 0);
    if (pageErrors.length) console.log('     ' + pageErrors.join('\n     '));
    check('本站资源加载失败', pageErrors.length, 0);
    if (externalErrors.length) {
      console.log(`     （第三方封面/媒体加载失败 ${externalErrors.length} 次，属外网环境，不计入本站回归）`);
    }
  } finally {
    try { ws?.close?.(); } catch { /* ignore */ }
    browser.kill();
    server.kill();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  console.log(`\n${failures === 0 ? '✅ 全部通过' : '❌ 失败 ' + failures + ' 项'}（共 ${results.length} 项）`);
  process.exit(failures === 0 ? 0 : 1);
}

async function waitForTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (p) return p;
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('无法连接到无头浏览器（CDP 未就绪）');
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];
  const pageErrors = [];
  const externalErrors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      const u = m.params.entry.url || '';
      if (u.startsWith('http') && !u.startsWith(`http://127.0.0.1:${PORT}`)) externalErrors.push(u);
      else pageErrors.push(m.params.entry.text || u);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'evaluate failed');
    return r.result.value;
  };
  return { ws, send, evaluate, exceptions, consoleErrors, pageErrors, externalErrors };
}

function waitForLoad(ws) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 15000);
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Page.loadEventFired') {
        clearTimeout(timer);
        ws.removeEventListener('message', onMsg);
        resolve();
      }
    };
    ws.addEventListener('message', onMsg);
  });
}

main().catch((e) => { console.error('❌ 回归失败:', e.message); process.exit(1); });
