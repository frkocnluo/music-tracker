/**
 * SONIC RADAR · Studio Edition HTML 骨架
 *
 * 融合四组真实参考网站的核心结构语言：
 *  1. FREOCAST (freocast.net)           — 顶部全宽常驻广播播放条 + 简洁 Discover 导航 + 可折叠筛选抽屉 + 封面下 1px 细线标头
 *  2. Space Between People              — 极度克制的留白与双行文字导航 + 标志性纯蓝细线衬线目录（List）与无噪画廊（Grid）
 *  3. Visions du Réel                   — 纯白画布 + 瑞士原色信号点（朱红/钴蓝/纯黑）+ 零圆角直角比例
 *  4. A Further Sea (Ivory LL)          — 左右垂直档案边框 rail + 高对比衬线 × 档案等宽数字
 */

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderShell({ cssHash = 'v4', jsHash = 'v4', featuredHash = '', meta = {} } = {}) {
  const total = meta.totalEntries || 0;
  const playable = meta.counts?.playable || 0;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Sonic Radar — Music Archive &amp; Listening Room</title>
<meta name="description" content="直连全球权威乐评、地下独立媒体、现场演出与华语独立源的日常挖歌档案，支持 30 秒真实试听、增量新上榜与本地待听箱。">
<meta property="og:type" content="website">
<meta property="og:title" content="Sonic Radar — Music Archive &amp; Listening Room">
<meta property="og:description" content="摆脱算法滞后，直连全球先锋与华语独立新声：真试听、增量感知、本地挖歌工作流。">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' fill='%23ffffff'/%3E%3Ccircle cx='50' cy='50' r='34' fill='none' stroke='%230057ff' stroke-width='7'/%3E%3Ccircle cx='50' cy='50' r='9' fill='%230057ff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400&family=Noto+Serif+SC:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/css/style.css?h=${esc(cssHash)}">
</head>
<body data-view="featured" data-featured-hash="${esc(featuredHash)}">

<!-- 1. FREOCAST 式顶部常驻广播试听条 -->
<div class="broadcast-bar" id="player-dock" data-state="idle" role="region" aria-label="试听广播条">
  <button type="button" class="bc-status" id="bc-quick-play" title="一键开始连续试听 (Space)">
    <span class="bc-dot" aria-hidden="true"></span>
    <span id="bc-status-label">LISTENING ROOM</span>
  </button>

  <div class="bc-stream">
    <div class="bc-controls">
      <button type="button" class="bc-btn" id="dock-prev" title="上一首 (P)" aria-label="上一首">⏮</button>
      <button type="button" class="bc-play-btn" id="dock-play" title="播放/暂停 (Space)" aria-label="播放/暂停">▶</button>
      <button type="button" class="bc-btn" id="dock-next" title="下一首 (N)" aria-label="下一首">⏭</button>
    </div>

    <div class="bc-now" id="bc-now">
      <span class="bc-title" id="dock-title">点击任意唱片或按 Space 连续试听</span>
      <span class="bc-sep" aria-hidden="true">—</span>
      <span class="bc-sub" id="dock-sub">${playable} 首真实音源就绪</span>
    </div>

    <div class="bc-right">
      <span class="bc-timer" id="dock-timer" hidden><span id="dock-cur">0:00</span> / <span id="dock-dur">0:30</span></span>
      <button type="button" class="bc-link-btn" id="dock-save" hidden title="收藏到待听箱 (S)">收藏</button>
      <button type="button" class="bc-link-btn" id="dock-listened" hidden title="标记已听 (X)">已听</button>
      <div class="bc-links" id="dock-links"></div>
    </div>

    <div class="bc-scrubber" id="dock-progress-row" hidden>
      <div class="bc-scrubber-fill" id="dock-scrubber-fill"></div>
      <input type="range" id="dock-seek" class="bc-seek" min="0" max="100" value="0" step="0.25" aria-label="播放进度">
    </div>
  </div>

  <button type="button" class="bc-auto active" id="dock-autoplay" aria-pressed="true" title="30 秒试听结束后自动播下一首">连播 ON</button>
</div>

<!-- 2. A Further Sea 式左右垂直档案边栏（桌面端框架感） -->
<button type="button" class="edge-rail left" id="rail-top-btn" aria-label="回到顶部">
  <span>SONIC RADAR · ARCHIVE 2026</span>
</button>

<button type="button" class="edge-rail right" id="drawer-toggle-btn" aria-expanded="false" aria-controls="index-drawer">
  <span>SOURCES <em id="header-health-mini">—</em></span>
</button>

<!-- 3. 主画布 -->
<div class="frame">
  <!-- Space Between People 式双行极简顶栏 -->
  <header class="site-head">
    <div class="head-row primary">
      <a href="#" class="brand" id="brand-reset">Sonic Radar</a>

      <nav class="primary-nav" aria-label="主视图">
        <button type="button" class="view-tab active" data-view="featured" aria-pressed="true">精选</button>
        <button type="button" class="view-tab" data-view="releases" aria-pressed="false">发行<sup id="count-releases">—</sup></button>
        <button type="button" class="view-tab" data-view="live" aria-pressed="false">现场<sup id="count-live">—</sup></button>
        <button type="button" class="view-tab" data-view="editorial" aria-pressed="false">专栏<sup id="count-editorial">—</sup></button>
        <button type="button" class="view-tab" data-view="crate" aria-pressed="false">待听箱<sup id="count-crate">0</sup></button>
      </nav>

      <div class="head-tools">
        <button type="button" class="delta-trigger" id="since-visit-btn" hidden>+<span id="since-visit-count">0</span> 新上榜</button>
        <button type="button" class="tool-trigger" id="drawer-mobile-btn">信源</button>
        <button type="button" class="tool-trigger" id="shortcuts-btn" aria-expanded="false" title="快捷键 (?)">?</button>
      </div>
    </div>

    <div class="head-row sub" id="head-sub" hidden>
      <div class="sub-left">
        <div class="layout-switch" role="group" aria-label="视图模式">
          <button type="button" class="mode-btn active" data-layout="grid" aria-pressed="true">画廊 Grid</button>
          <button type="button" class="mode-btn" data-layout="list" aria-pressed="false">目录 List</button>
        </div>

        <span class="sub-divider" aria-hidden="true"></span>

        <div class="quick-filters" role="group" aria-label="快捷筛选">
          <button type="button" class="qf-btn active" data-status="all" aria-pressed="true">全部</button>
          <button type="button" class="qf-btn" data-status="new" aria-pressed="false">48h 新声</button>
          <button type="button" class="qf-btn" data-status="playable" aria-pressed="false">可直听</button>
          <button type="button" class="qf-btn" data-status="consensus" aria-pressed="false">多源共识</button>
          <button type="button" class="qf-btn" data-status="rated" aria-pressed="false">已评分</button>
          <button type="button" class="qf-btn" data-region-quick="sinophone" aria-pressed="false">华语独立</button>
        </div>
      </div>

      <div class="sub-right">
        <span class="active-source-inline" id="active-source-chip" hidden>
          <strong id="active-source-name"></strong>
          <button type="button" id="clear-source-btn" aria-label="清除信源">×</button>
        </span>

        <div class="search-inline">
          <input type="search" id="search-input" class="search-input" placeholder="检索…" aria-label="检索">
          <span class="search-count" id="result-count">—</span>
        </div>

        <button type="button" class="filter-toggle" id="filter-drawer-toggle" aria-expanded="false" aria-controls="filter-panel">
          筛选 <span class="filter-arrow">▾</span>
        </button>

        <button type="button" id="clear-filters" class="reset-trigger" hidden>重置</button>
      </div>
    </div>

    <!-- FREOCAST 式折叠式流派/排序/区域面板（默认收起，保持首屏绝对干净） -->
    <div class="filter-panel" id="filter-panel" hidden>
      <div class="fp-row">
        <span class="fp-label">区域</span>
        <div class="fp-items" role="group" aria-label="区域筛选">
          <button type="button" class="fp-chip active" data-region="all" aria-pressed="true">全部</button>
          <button type="button" class="fp-chip" data-region="global" aria-pressed="false">全球</button>
          <button type="button" class="fp-chip" data-region="sinophone" aria-pressed="false">华语独立</button>
        </div>

        <span class="fp-label">排序</span>
        <select id="sort-select" class="fp-select" aria-label="排序方式">
          <option value="new">新上榜优先</option>
          <option value="date">发布日期</option>
          <option value="playable">可直听优先</option>
          <option value="score">评分从高到低</option>
        </select>

        <label class="fp-check">
          <input type="checkbox" id="hide-listened-toggle">
          <span>隐藏已听</span>
        </label>
      </div>

      <div class="fp-row">
        <span class="fp-label">流派</span>
        <div class="fp-items" id="genre-pills" aria-label="流派筛选"></div>
      </div>
    </div>
  </header>

  <main class="main-canvas">
    <div id="degrade-banner" class="degrade-strip" role="status" hidden></div>

    <div class="crate-bar" id="crate-toolbar" hidden>
      <div class="crate-bar-left">
        <span class="crate-bar-title">Listening Crate</span>
        <span class="crate-bar-meta" id="crate-summary">0 张唱片保存在本地浏览器</span>
      </div>
      <div class="crate-bar-actions">
        <button type="button" class="rule-btn" id="crate-play-all">▶ 连续试听</button>
        <button type="button" class="rule-btn" id="crate-copy-md">复制清单</button>
        <button type="button" class="rule-btn" id="crate-export">导出 JSON</button>
        <label class="rule-btn" for="crate-import-input">导入 JSON</label>
        <input type="file" id="crate-import-input" accept="application/json" hidden>
      </div>
    </div>

    <section class="featured-canvas" id="featured-canvas" aria-label="大画幅策展精选">
      <div class="loading-state">Loading exhibition…</div>
    </section>

    <div class="release-grid" id="release-grid" data-layout="grid" aria-live="polite" hidden>
      <div class="loading-state">Loading archive (${total} entries · ${playable} playable)…</div>
    </div>

    <div class="empty-state" id="empty-state" hidden></div>

    <div class="load-more-wrap" id="load-more-wrap" hidden>
      <button type="button" class="btn-load-more" id="load-more-btn">载入更多</button>
    </div>

    <footer class="archive-footer">
      <span id="sync-stamp">快照加载中…</span>
      <span class="spectrum-bar" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></span>
      <a href="https://github.com/frkocnluo/music-tracker/actions" target="_blank" rel="noopener noreferrer">GitHub Actions Sync ↗</a>
    </footer>
  </main>

  <noscript>
    <div class="empty-state">Sonic Radar 需要启用 JavaScript 以读取 data/radar.json。</div>
  </noscript>
</div>

<!-- 悬浮封面预览（仅 List 目录模式悬停时呈现，苏黎世编目交互） -->
<div class="list-hover-preview" id="list-hover-preview" aria-hidden="true" hidden>
  <img id="list-hover-img" alt="">
</div>

<!-- YouTube 现场/MV 悬浮监视窗（仅播放视频音源时浮现于右下角） -->
<div class="video-monitor" id="video-monitor" hidden>
  <div class="vm-head">
    <span id="vm-title">LIVE MONITOR</span>
    <button type="button" id="dock-close" aria-label="关闭视频">×</button>
  </div>
  <div class="dock-stage" id="dock-stage"></div>
</div>

<!-- 滑出式信源档案与偏好抽屉 -->
<div class="drawer-backdrop" id="drawer-backdrop" hidden></div>
<aside class="index-drawer" id="index-drawer" aria-label="信源档案与偏好" hidden>
  <div class="drawer-head">
    <h2>Sources &amp; Preferences</h2>
    <button type="button" class="drawer-close" id="drawer-close-btn" aria-label="关闭">关闭 ×</button>
  </div>

  <div class="drawer-body">
    <section class="drawer-section">
      <div class="drawer-sec-head">
        <h3>待听箱 Crate</h3>
        <span class="mono-num" id="rail-crate-count">0</span>
      </div>
      <div class="rail-crate-list" id="rail-crate-list">
        <p class="drawer-empty">点击「收藏」或按 S 键收入待听箱。</p>
      </div>
      <div class="drawer-inline-actions">
        <button type="button" class="drawer-link" id="open-crate-view-btn">打开待听箱 →</button>
        <button type="button" class="drawer-link" id="mark-all-read-btn">标记当前已阅</button>
      </div>
    </section>

    <section class="drawer-section">
      <div class="drawer-sec-head">
        <h3>实时信源（点击直筛）</h3>
        <span class="mono-num" id="rail-health-summary">—</span>
      </div>
      <div class="source-list" id="source-list"></div>
    </section>

    <section class="drawer-section">
      <div class="drawer-sec-head">
        <h3>首选听歌平台</h3>
      </div>
      <div class="pref-platforms" id="pref-platforms" role="group" aria-label="首选听歌平台"></div>
    </section>

    <section class="drawer-section">
      <div class="drawer-sec-head">
        <h3>独立唱片店书签</h3>
      </div>
      <div class="bookmark-list" id="bookmark-list"></div>
    </section>
  </div>
</aside>

<div class="shortcuts-popover" id="shortcuts-popover" role="dialog" aria-label="键盘快捷键" hidden>
  <div class="shortcuts-head">
    <strong>Keyboard Digging</strong>
    <button type="button" id="shortcuts-close" aria-label="关闭">×</button>
  </div>
  <dl class="shortcuts-list">
    <div><dt>J / K</dt><dd>下一张 / 上一张</dd></div>
    <div><dt>Space</dt><dd>试听 / 暂停</dd></div>
    <div><dt>N / P</dt><dd>下一首 / 上一首</dd></div>
    <div><dt>S</dt><dd>收藏进待听箱</dd></div>
    <div><dt>X</dt><dd>标记已听</dd></div>
    <div><dt>V</dt><dd>切换画廊 / 蓝线目录</dd></div>
    <div><dt>F</dt><dd>展开 / 收起筛选</dd></div>
    <div><dt>/</dt><dd>聚焦检索</dd></div>
    <div><dt>Esc</dt><dd>关闭抽屉或弹窗</dd></div>
  </dl>
</div>

<div class="toast" id="toast" role="status" aria-live="polite" hidden></div>

<script src="assets/js/app.js?h=${esc(jsHash)}"></script>
</body>
</html>
`;
}
