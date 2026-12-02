/**
 * SONIC RADAR · Studio Edition 前端工作台
 *
 * 交互设计融合四组参考站：
 *  - FREOCAST：顶部常驻全宽广播试听条（一键连续听 30s 真实音源）+ 折叠流派面板
 *  - Space Between People：极简双行衬线顶栏 + 标志性纯蓝细线编目 List（悬停浮现直角封面）
 *  - Visions du Réel：纯白直角画廊网格
 *  - A Further Sea：左右垂直档案边栏（回顶 / 信源档案抽屉）
 */

(() => {
  'use strict';

  const STATE_KEY = 'sonic_radar_v2_state';
  const PAGE_SIZE = 36;

  const PLATFORMS = [
    { id: 'spotify', name: 'Spotify', url: (q) => `https://open.spotify.com/search/${q}` },
    { id: 'apple', name: 'Apple Music', url: (q, e) => e.appleUrl || `https://music.apple.com/search?term=${q}` },
    { id: 'bandcamp', name: 'Bandcamp', url: (q) => `https://bandcamp.com/search?q=${q}` },
    { id: 'netease', name: '网易云', url: (q) => `https://music.163.com/#/search/m/?s=${q}` },
    { id: 'douban', name: '豆瓣', url: (q) => `https://music.douban.com/subject_search?search_text=${q}` },
    { id: 'youtube', name: 'YouTube', url: (q) => `https://www.youtube.com/results?search_query=${q}` }
  ];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(u) {
    if (!u) return '#';
    return /^https?:\/\//i.test(u) ? u : '#';
  }

  function safeAssetUrl(u) {
    if (!u || typeof u !== 'string') return '';
    const trimmed = u.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-z0-9_./-]+$/i.test(trimmed) && !trimmed.includes('..') && !trimmed.startsWith('//')) {
      return trimmed;
    }
    return '';
  }

  function safeAspect(v, fallback = '1 / 1') {
    if (!v) return fallback;
    const s = String(v).trim();
    return /^\d+(\.\d+)?(\s*\/\s*\d+(\.\d+)?)?$/.test(s) ? s : fallback;
  }

  function initials(str) {
    const s = String(str || '').trim();
    if (!s) return 'SR';
    if (/[\u4e00-\u9fff]/.test(s)) return s.slice(0, 2);
    const words = s.split(/\s+/);
    return words.length === 1 ? words[0].slice(0, 2).toUpperCase() : (words[0][0] + words[1][0]).toUpperCase();
  }

  function fmtDate(d) {
    return d ? String(d).replace(/-/g, '.') : '';
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function fmtRelAge(iso) {
    if (!iso) return '';
    const diffH = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 3600000));
    if (diffH < 1) return '刚刚';
    if (diffH < 24) return `${diffH}h 前`;
    return `${Math.round(diffH / 24)}天前`;
  }

  function scoreSortValue(entry) {
    if (!entry.scores) return -1;
    let val = 0;
    if (entry.scores.pitchfork?.score != null) {
      val = Math.max(val, entry.scores.pitchfork.score + (entry.scores.pitchfork.bnm ? 2 : 0));
    }
    if (entry.scores.fantano?.label) {
      const m = entry.scores.fantano.label.match(/(\d{1,2})/);
      if (m) val = Math.max(val, Number(m[1]));
      else if (/CLASSIC/i.test(entry.scores.fantano.label)) val = Math.max(val, 10);
    }
    return val;
  }

  /* ------------------------------------------------------------------ *
   * 本地工作流持久化
   * ------------------------------------------------------------------ */

  function loadUserState() {
    const fallback = {
      saved: {},
      listened: {},
      prefPlatform: 'spotify',
      hideListened: false,
      autoplayNext: true,
      layoutMode: 'grid',
      lastVisitAt: null
    };
    try {
      const raw = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return fallback;
      return {
        saved: raw.saved && typeof raw.saved === 'object' ? raw.saved : {},
        listened: raw.listened && typeof raw.listened === 'object' ? raw.listened : {},
        prefPlatform: PLATFORMS.some((p) => p.id === raw.prefPlatform) ? raw.prefPlatform : 'spotify',
        hideListened: Boolean(raw.hideListened),
        autoplayNext: raw.autoplayNext !== false,
        layoutMode: raw.layoutMode === 'list' ? 'list' : 'grid',
        lastVisitAt: typeof raw.lastVisitAt === 'string' ? raw.lastVisitAt : null
      };
    } catch {
      return fallback;
    }
  }

  const userState = loadUserState();
  const prevVisitMs = userState.lastVisitAt ? Date.parse(userState.lastVisitAt) : NaN;

  function persistUserState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(userState));
    } catch { /* ignore */ }
  }

  function stampCurrentVisit() {
    userState.lastVisitAt = new Date().toISOString();
    persistUserState();
  }

  window.addEventListener('pagehide', stampCurrentVisit);

  /* ------------------------------------------------------------------ *
   * 运行时状态
   * ------------------------------------------------------------------ */

  const VALID_VIEWS = ['featured', 'releases', 'live', 'editorial', 'crate'];
  const VALID_FEATURED_LAYOUTS = new Set([
    'diptych-centered',
    'triptych-equal',
    'triptych-staggered',
    'diptych-bleed',
    'solo-editorial'
  ]);

  let payload = null;
  let entryMap = new Map();
  let searchCache = new Map();

  let featuredConfig = null;
  let featuredRows = [];
  let featuredEntries = [];
  let featuredEntryMap = new Map();
  const frameIndexMap = new Map();

  const filter = {
    view: 'featured',
    region: 'all',
    status: 'all',
    genre: 'all',
    source: '',
    sort: 'new',
    q: ''
  };

  let visibleEntries = [];
  let renderedCount = PAGE_SIZE;
  let focusedIndex = -1;
  let openMenuCardId = null;

  const audioEl = new Audio();
  audioEl.preload = 'none';
  let player = {
    entryId: null,
    mode: 'none',
    embedId: '',
    playing: false
  };

  /* ------------------------------------------------------------------ *
   * Toast、抽屉、筛选面板
   * ------------------------------------------------------------------ */

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function setDrawerOpen(open) {
    const drawer = $('#index-drawer');
    const backdrop = $('#drawer-backdrop');
    const btn = $('#drawer-toggle-btn');
    if (!drawer || !backdrop) return;
    drawer.hidden = !open;
    backdrop.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', String(open));
  }

  function setFilterPanelOpen(open) {
    const panel = $('#filter-panel');
    const btn = $('#filter-drawer-toggle');
    if (!panel || !btn) return;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }

  /* ------------------------------------------------------------------ *
   * URL Hash 状态
   * ------------------------------------------------------------------ */

  function readHashIntoFilter() {
    const raw = location.hash.slice(1).trim();
    if (!raw) {
      filter.view = 'featured';
      return;
    }
    if (VALID_VIEWS.includes(raw)) {
      filter.view = raw;
      return;
    }
    const p = new URLSearchParams(raw);
    const v = p.get('view');
    if (VALID_VIEWS.includes(v)) {
      filter.view = v;
    } else if (['region', 'status', 'genre', 'source', 'sort', 'q', 'layout'].some((k) => p.has(k))) {
      // 兼容旧版筛选书签（无 view 参数但含过滤条件）
      filter.view = 'releases';
    }
    const r = p.get('region');
    if (['all', 'global', 'sinophone'].includes(r)) filter.region = r;
    const st = p.get('status');
    if (['all', 'new', 'since', 'playable', 'consensus', 'rated'].includes(st)) filter.status = st;
    if (p.get('genre')) filter.genre = p.get('genre');
    if (p.get('source')) filter.source = p.get('source');
    const so = p.get('sort');
    if (['new', 'date', 'playable', 'score'].includes(so)) filter.sort = so;
    if (p.get('q')) filter.q = p.get('q').trim();
    const lm = p.get('layout');
    if (lm === 'grid' || lm === 'list') userState.layoutMode = lm;
  }

  function writeFilterToHash() {
    if (filter.view === 'featured') {
      const bare = location.pathname + location.search;
      if (location.hash) history.replaceState(null, '', bare);
      return;
    }
    const p = new URLSearchParams();
    if (filter.region !== 'all') p.set('region', filter.region);
    if (filter.status !== 'all') p.set('status', filter.status);
    if (filter.genre !== 'all') p.set('genre', filter.genre);
    if (filter.source) p.set('source', filter.source);
    if (filter.sort !== 'new') p.set('sort', filter.sort);
    if (filter.q) p.set('q', filter.q);
    if (userState.layoutMode === 'list') p.set('layout', 'list');

    let nextHash;
    if (p.toString()) {
      const full = new URLSearchParams();
      full.set('view', filter.view);
      for (const [k, v] of p.entries()) full.set(k, v);
      nextHash = `#${full}`;
    } else {
      nextHash = `#${filter.view}`;
    }
    history.replaceState(null, '', nextHash);
  }

  /* ------------------------------------------------------------------ *
   * 数据合并与筛选
   * ------------------------------------------------------------------ */

  function getCrateEntries() {
    return Object.entries(userState.saved)
      .sort((a, b) => String(b[1]?.savedAt || '').localeCompare(String(a[1]?.savedAt || '')))
      .map(([id, rec]) => {
        const live = entryMap.get(id) || featuredEntryMap.get(id);
        if (live) return live;
        const snap = rec?.snapshot;
        if (!snap) return null;
        return {
          ...snap,
          id,
          archived: true,
          genres: snap.genres || [],
          sources: snap.sources || [],
          hasMusicAudio: Boolean(snap.audioSrc || (snap.embedId && snap.embedKind === 'music')),
          hasAnyPlayable: Boolean(snap.audioSrc || snap.embedId)
        };
      })
      .filter(Boolean);
  }

  function resolveFeaturedData(raw) {
    featuredConfig = raw && typeof raw === 'object' ? raw : null;
    featuredRows = [];
    featuredEntries = [];
    featuredEntryMap = new Map();
    if (!featuredConfig || !Array.isArray(featuredConfig.rows)) return;

    let itemOrder = 0;
    featuredConfig.rows.forEach((row, rowIdx) => {
      if (!row || !Array.isArray(row.items) || !row.items.length) return;
      const layout = VALID_FEATURED_LAYOUTS.has(row.layout) ? row.layout : 'diptych-centered';
      const defaultAspect = '1 / 1';

      const resolvedItems = row.items
        .map((item, colIdx) => {
          if (!item || typeof item !== 'object') return null;
          const base = item.entryId ? entryMap.get(item.entryId) : null;
          const id = base ? base.id : String(item.id || item.entryId || `feat-${rowIdx}-${colIdx}`);
          const coverCandidate = item.coverOverride || item.cover || (Array.isArray(item.images) && item.images[0]) || base?.coverArt || '';
          const coverArt = safeAssetUrl(coverCandidate);
          const rawImages = Array.isArray(item.images) && item.images.length
            ? item.images.map(safeAssetUrl).filter(Boolean)
            : (coverArt ? [coverArt] : []);

          const audioSrc = item.audioSrc || base?.audioSrc || '';
          const embedId = item.embedId || base?.embedId || '';
          const embedKind = item.embedId ? 'music' : (base?.embedKind || (embedId ? 'music' : undefined));
          const title = item.title || base?.title || 'Untitled';
          const artist = item.artist ?? base?.artist ?? '';
          const year = item.year ? String(item.year) : (base?.releaseDate ? String(base.releaseDate).slice(0, 4) : '');
          const releaseDate = item.releaseDate || base?.releaseDate || (item.year ? String(item.year) : '');
          const genres = Array.isArray(item.genres) && item.genres.length ? item.genres : (base?.genres || []);
          const originalUrl = item.url || base?.originalUrl || '';

          const resolved = {
            ...(base || {}),
            id,
            title,
            artist,
            year,
            releaseDate,
            genres,
            label: item.label || base?.label || '',
            kicker: item.kicker || '',
            note: item.note || '',
            aspect: safeAspect(item.aspect, defaultAspect),
            coverArt: rawImages[0] || coverArt,
            images: rawImages,
            audioSrc,
            previewTrack: item.previewTrack || base?.previewTrack || '',
            embedId,
            embedKind,
            originalUrl,
            itemType: base?.itemType || 'release',
            itemTypeLabel: base?.itemTypeLabel || 'FEATURED',
            hasMusicAudio: Boolean(audioSrc || (embedId && embedKind === 'music')),
            hasAnyPlayable: Boolean(audioSrc || embedId),
            featuredIdx: itemOrder++
          };

          featuredEntries.push(resolved);
          featuredEntryMap.set(resolved.id, resolved);
          return resolved;
        })
        .filter(Boolean);

      if (resolvedItems.length) {
        featuredRows.push({ layout, items: resolvedItems });
      }
    });
  }

  function isNewSinceLastVisit(entry) {
    if (!Number.isFinite(prevVisitMs)) return false;
    const t = Date.parse(entry.firstSeenAt || '');
    return Number.isFinite(t) && t > prevVisitMs;
  }

  function computeFiltered() {
    if (!payload) return [];
    let list;
    if (filter.view === 'crate') list = getCrateEntries();
    else if (filter.view === 'releases') list = payload.entries.filter((e) => e.itemType === 'release');
    else if (filter.view === 'live') list = payload.entries.filter((e) => e.itemType === 'live');
    else list = payload.entries.filter((e) => e.itemType !== 'release' && e.itemType !== 'live');

    const qLower = filter.q.trim().toLowerCase();

    list = list.filter((e) => {
      if (filter.region !== 'all' && e.region !== filter.region) return false;
      if (filter.source && !(e.sources || []).some((s) => s.sourceId === filter.source)) return false;
      if (filter.genre !== 'all' && !(e.genres || []).some((g) => g.toLowerCase() === filter.genre.toLowerCase())) {
        return false;
      }
      if (userState.hideListened && filter.view !== 'crate' && userState.listened[e.id]) return false;

      if (filter.status === 'new' && !e.isNew) return false;
      if (filter.status === 'since' && !isNewSinceLastVisit(e)) return false;
      if (filter.status === 'playable' && !e.hasMusicAudio) return false;
      if (filter.status === 'consensus' && (e.sourceCount || 1) <= 1) return false;
      if (filter.status === 'rated' && !e.scores) return false;

      if (qLower) {
        const hay = searchCache.get(e.id) || `${e.title} ${e.artist} ${e.label || ''} ${e.summary || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (filter.view === 'crate' && filter.sort === 'new') return sorted;

    sorted.sort((a, b) => {
      if (filter.sort === 'date') return String(b.releaseDate || '').localeCompare(String(a.releaseDate || ''));
      if (filter.sort === 'playable') {
        return (
          (b.hasMusicAudio ? 1 : 0) - (a.hasMusicAudio ? 1 : 0) ||
          String(b.releaseDate || '').localeCompare(String(a.releaseDate || ''))
        );
      }
      if (filter.sort === 'score') {
        return (
          scoreSortValue(b) - scoreSortValue(a) ||
          String(b.releaseDate || '').localeCompare(String(a.releaseDate || ''))
        );
      }
      return (
        (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) ||
        String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) ||
        String(b.firstSeenAt || '').localeCompare(String(a.firstSeenAt || ''))
      );
    });
    return sorted;
  }

  /* ------------------------------------------------------------------ *
   * 卡片渲染：Grid（FREOCAST 细线标头）& List（Space Between People 纯蓝编目）
   * ------------------------------------------------------------------ */

  function getPrefPlatform() {
    return PLATFORMS.find((p) => p.id === userState.prefPlatform) || PLATFORMS[0];
  }

  function getPlayMeta(entry) {
    if (entry.audioSrc) return { action: 'play-primary', label: entry.itemType === 'live' ? 'AUDIO' : '30S' };
    if (entry.embedId && entry.embedKind === 'music') {
      return { action: 'play-primary', label: entry.itemType === 'live' ? 'LIVE' : 'MV' };
    }
    if (entry.embedId && entry.embedKind === 'review') return { action: 'play-review', label: 'REVIEW' };
    return { action: '', label: '' };
  }

  function renderScoresInline(entry) {
    if (!entry.scores) return '';
    const parts = [];
    if (entry.scores.pitchfork?.label) {
      parts.push(`<span class="badge-score">P4K ${esc(entry.scores.pitchfork.label)}</span>`);
      if (entry.scores.pitchfork.bnm) parts.push('<span class="score-bnm">BNM</span>');
    }
    if (entry.scores.fantano?.label) {
      parts.push(`<span class="badge-score">TND ${esc(entry.scores.fantano.label)}</span>`);
    }
    return parts.join(' ');
  }

  function renderMoreMenu(entry, q, pref) {
    if (openMenuCardId !== entry.id) return '';
    const hasSeparateReviewVideo = Boolean(entry.audioSrc && entry.embedId && entry.embedKind === 'review');
    return (
      `<div class="more-menu" role="menu">` +
      (hasSeparateReviewVideo ? `<button type="button" data-action="play-review">▶ 看 Fantano 乐评视频</button>` : '') +
      PLATFORMS.filter((p) => p.id !== pref.id)
        .map((p) => `<a href="${esc(safeUrl(p.url(q, entry)))}" target="_blank" rel="noopener noreferrer">${esc(p.name)} ↗</a>`)
        .join('') +
      `</div>`
    );
  }

  function renderGridCard(entry, idx) {
    const isSaved = Boolean(userState.saved[entry.id]);
    const isListened = Boolean(userState.listened[entry.id]);
    const isPlaying = player.entryId === entry.id && player.playing;
    const isCurrent = player.entryId === entry.id;
    const isFocused = idx === focusedIndex;

    const q = encodeURIComponent(`${entry.artist || ''} ${entry.title || ''}`.trim());
    const pref = getPrefPlatform();
    const prefHref = safeUrl(pref.url(q, entry));
    const origHref = safeUrl(entry.originalUrl);
    const { action: playAction, label: playLabel } = getPlayMeta(entry);

    const coverBg = entry.coverGradient ? ` style="background:${esc(entry.coverGradient)}"` : '';
    const coverSrc = safeAssetUrl(entry.coverArt);
    const coverImg = coverSrc
      ? `<img src="${esc(coverSrc)}" alt="${esc(entry.title)}" class="cover-img" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
      : '';

    const primarySrc = (entry.sources || [])[0];
    const srcBlock = primarySrc
      ? `<button type="button" class="source-block${entry.region === 'sinophone' ? ' sinophone' : ''}" data-action="filter-source" data-source-id="${esc(primarySrc.sourceId)}" title="只看 ${esc(primarySrc.name)}">${esc(primarySrc.badge)}</button>`
      : '';

    // 发行/现场画廊保持绝对干净；仅专栏视图展示 2 行摘要
    const summaryHtml =
      filter.view === 'editorial' && entry.summary
        ? `<p class="card-summary">${esc(entry.summary)}</p>`
        : '';

    const noteHtml =
      filter.view === 'crate'
        ? `<input type="text" class="card-note-input" data-action="edit-note" data-id="${esc(entry.id)}" value="${esc(userState.saved[entry.id]?.note || '')}" placeholder="写一句听感笔记…">`
        : '';

    const cardCls = [
      'release-card',
      isCurrent ? 'is-playing' : '',
      isFocused ? 'is-focused' : '',
      isListened ? 'is-listened' : ''
    ].filter(Boolean).join(' ');

    return `
<article class="${cardCls}" data-id="${esc(entry.id)}" data-idx="${idx}">
  <div class="cover-wrap${playAction ? ' is-playable' : ''}"${playAction ? ` data-action="${playAction}"` : ''}${coverBg}>
    ${coverImg}
    <span class="cover-fallback" aria-hidden="true">${esc(initials(entry.artist || entry.title))}</span>
    ${playAction ? `<button type="button" class="cover-play-btn" data-action="${playAction}" aria-label="${isPlaying ? '暂停' : '试听'} ${esc(entry.title)}">${isPlaying ? '❚❚ ON AIR' : '▶ ' + playLabel}</button>` : ''}
  </div>

  <div class="card-meta-bar">
    <div class="card-meta-left">
      ${srcBlock}
      ${entry.isNew ? '<span class="mark-new">NEW</span>' : ''}
      ${(entry.sourceCount || 1) > 1 ? `<span class="mark-consensus">${entry.sourceCount}×</span>` : ''}
    </div>
    <div class="card-meta-right">
      ${renderScoresInline(entry)}
      <span>${esc(fmtDate(entry.releaseDate))}</span>
    </div>
  </div>

  <div class="card-body">
    <h3 class="card-title" title="${esc(entry.title)}">
      <a href="${esc(origHref)}" target="_blank" rel="noopener noreferrer">${esc(entry.title)}</a>
    </h3>
    ${entry.artist ? `<div class="card-artist">${esc(entry.artist)}${entry.label ? ` <span class="card-label">— ${esc(entry.label)}</span>` : ''}</div>` : ''}
    ${summaryHtml}
    ${noteHtml}
  </div>

  <div class="card-footer">
    <div class="card-wf-btns">
      ${playAction ? `<button type="button" class="wf-btn is-play-txt" data-action="${playAction}">${isPlaying ? '❚❚ 暂停' : '▶ 试听'}</button>` : ''}
      <button type="button" class="wf-btn${isSaved ? ' is-saved' : ''}" data-action="toggle-save" aria-pressed="${isSaved}">${isSaved ? '★ 已收' : '收藏'}</button>
      <button type="button" class="wf-btn${isListened ? ' is-listened' : ''}" data-action="toggle-listened" aria-pressed="${isListened}">已听</button>
    </div>
    <div class="card-links">
      <a href="${esc(prefHref)}" target="_blank" rel="noopener noreferrer">${esc(pref.name)}↗</a>
      <button type="button" class="more-links-btn" data-action="toggle-menu" aria-label="更多平台">···</button>
      ${renderMoreMenu(entry, q, pref)}
    </div>
  </div>
</article>`;
  }

  function renderListRow(entry, idx) {
    const isSaved = Boolean(userState.saved[entry.id]);
    const isListened = Boolean(userState.listened[entry.id]);
    const isPlaying = player.entryId === entry.id && player.playing;
    const isCurrent = player.entryId === entry.id;
    const isFocused = idx === focusedIndex;

    const q = encodeURIComponent(`${entry.artist || ''} ${entry.title || ''}`.trim());
    const pref = getPrefPlatform();
    const prefHref = safeUrl(pref.url(q, entry));
    const origHref = safeUrl(entry.originalUrl);
    const { action: playAction } = getPlayMeta(entry);
    const primarySrc = (entry.sources || [])[0];

    const noteHtml =
      filter.view === 'crate'
        ? `<input type="text" class="card-note-input" data-action="edit-note" data-id="${esc(entry.id)}" value="${esc(userState.saved[entry.id]?.note || '')}" placeholder="写一句听感笔记…">`
        : '';

    const rowCls = [
      'release-card',
      isCurrent ? 'is-playing' : '',
      isFocused ? 'is-focused' : '',
      isListened ? 'is-listened' : ''
    ].filter(Boolean).join(' ');

    return `
<article class="${rowCls}" data-id="${esc(entry.id)}" data-idx="${idx}" data-cover="${esc(safeAssetUrl(entry.coverArt || '') || '#')}">
  <div>
    ${playAction
      ? `<button type="button" class="list-play-btn" data-action="${playAction}" aria-label="${isPlaying ? '暂停' : '试听'} ${esc(entry.title)}">${isPlaying ? '❚❚' : '▶'}</button>`
      : `<span class="list-play-btn disabled">—</span>`}
  </div>

  <div class="list-date">${esc(fmtDate(entry.releaseDate))}</div>

  <div class="list-main">
    <div class="list-title-row">
      <a href="${esc(origHref)}" target="_blank" rel="noopener noreferrer" class="list-title">${esc(entry.title)}</a>
      ${entry.artist ? `<span class="list-artist">${esc(entry.artist)}</span>` : ''}
      ${entry.isNew ? '<span class="mark-new">NEW</span>' : ''}
    </div>
    ${noteHtml}
  </div>

  <div class="list-source-col">
    ${primarySrc ? `<button type="button" class="source-plain" data-action="filter-source" data-source-id="${esc(primarySrc.sourceId)}">${esc(primarySrc.name)}</button>` : ''}
    ${renderScoresInline(entry)}
  </div>

  <div class="list-actions-col">
    <button type="button" class="wf-btn${isSaved ? ' is-saved' : ''}" data-action="toggle-save">${isSaved ? '★' : '收藏'}</button>
    <button type="button" class="wf-btn${isListened ? ' is-listened' : ''}" data-action="toggle-listened">已听</button>
    <a href="${esc(prefHref)}" target="_blank" rel="noopener noreferrer" class="wf-btn">${esc(pref.name)}↗</a>
    <button type="button" class="more-links-btn" data-action="toggle-menu" aria-label="更多平台">···</button>
    ${renderMoreMenu(entry, q, pref)}
  </div>
</article>`;
  }

  /* ------------------------------------------------------------------ *
   * 页面同步渲染
   * ------------------------------------------------------------------ */

  function renderHeaderAndCounts() {
    if (!payload) return;
    const c = payload.meta.counts;
    $('#count-releases').textContent = c.releases;
    $('#count-live').textContent = c.live;
    $('#count-editorial').textContent = c.editorial;
    const savedTotal = Object.keys(userState.saved).length;
    $('#count-crate').textContent = savedTotal;
    $('#rail-crate-count').textContent = savedTotal;

    const okCount = payload.sources.filter((s) => s.ok === true).length;
    const mini = $('#header-health-mini');
    if (mini) mini.textContent = `${okCount}/${payload.sources.length}`;

    const stamp = $('#sync-stamp');
    if (stamp && payload.meta.updatedAt) {
      stamp.textContent = `SNAPSHOT ${payload.meta.updatedAt.slice(0, 16).replace('T', ' ')} (${fmtRelAge(payload.meta.updatedAt)})`;
    }

    const sinceCount = Number.isFinite(prevVisitMs) ? payload.entries.filter(isNewSinceLastVisit).length : 0;
    const sinceBtn = $('#since-visit-btn');
    if (sinceBtn) {
      sinceBtn.hidden = sinceCount === 0;
      $('#since-visit-count').textContent = sinceCount;
      sinceBtn.classList.toggle('active', filter.status === 'since');
    }

    const degraded = (payload.sources || []).filter((s) => s.ok === false);
    const railRight = $('#drawer-toggle-btn');
    if (railRight) railRight.classList.toggle('has-alert', degraded.length > 0);
    const banner = $('#degrade-banner');
    if (banner) {
      if (filter.view !== 'featured' && degraded.length >= 3) {
        banner.hidden = false;
        banner.innerHTML =
          `<strong>信源告警</strong>` +
          `<span>${degraded.map((s) => `${esc(s.name)}（${esc(s.error || '拉取失败')}，沿用 ${s.itemCount} 条快照）`).join('；')}</span>`;
      } else {
        banner.hidden = true;
      }
    }
  }

  function renderGenres() {
    const wrap = $('#genre-pills');
    if (!wrap || !payload) return;
    const items = [
      `<button type="button" class="fp-chip${filter.genre === 'all' ? ' active' : ''}" data-genre="all" aria-pressed="${filter.genre === 'all'}">ALL GENRES</button>`,
      ...(payload.genres || []).map((g) => {
        const active = filter.genre.toLowerCase() === g.name.toLowerCase();
        return `<button type="button" class="fp-chip${active ? ' active' : ''}" data-genre="${esc(g.name)}" aria-pressed="${active}">${esc(g.name.toUpperCase())}<span class="fp-count">${g.count}</span></button>`;
      })
    ];
    wrap.innerHTML = items.join('');
  }

  function renderDrawerContent() {
    if (!payload) return;

    const crateList = $('#rail-crate-list');
    const savedItems = getCrateEntries();
    if (crateList) {
      if (!savedItems.length) {
        crateList.innerHTML = '<p class="drawer-empty">点击「收藏」或按 S 键收入待听箱。</p>';
      } else {
        crateList.innerHTML = savedItems
          .slice(0, 8)
          .map(
            (e) =>
              `<div class="rail-crate-item">` +
              `<div class="rail-crate-text"><div class="rail-crate-title" title="${esc(e.title)}">${esc(e.title)}</div>` +
              `<div class="rail-crate-artist">${esc(e.artist || e.itemTypeLabel || '')}</div></div>` +
              (e.hasAnyPlayable ? `<button type="button" class="rail-crate-play" data-rail-play="${esc(e.id)}" title="试听">▶</button>` : '') +
              `</div>`
          )
          .join('');
      }
    }

    const okCount = payload.sources.filter((s) => s.ok === true).length;
    $('#rail-health-summary').textContent = `${okCount}/${payload.sources.length} OK`;

    const sourceList = $('#source-list');
    if (sourceList) {
      sourceList.innerHTML = payload.sources
        .map((s) => {
          const state = s.ok === true ? 'ok' : 'degraded';
          const active = filter.source === s.id ? ' active' : '';
          const stat = s.ok === true ? `${s.itemCount} · 可听 ${s.playableCount}` : `受限 · ${s.itemCount}`;
          return (
            `<button type="button" class="source-row${active}" data-state="${state}" data-pick-source="${esc(s.id)}" title="${esc(s.tier)}">` +
            `<span class="source-dot"></span>` +
            `<span class="source-row-name">${esc(s.name)}</span>` +
            `<span class="source-row-stat">${esc(stat)}</span>` +
            `</button>`
          );
        })
        .join('');
    }

    const prefWrap = $('#pref-platforms');
    if (prefWrap) {
      prefWrap.innerHTML = PLATFORMS.map(
        (p) =>
          `<button type="button" class="pref-btn${userState.prefPlatform === p.id ? ' active' : ''}" data-pref-platform="${p.id}" aria-pressed="${userState.prefPlatform === p.id}">${esc(p.name)}</button>`
      ).join('');
    }

    const bmWrap = $('#bookmark-list');
    if (bmWrap && payload.bookmarks) {
      bmWrap.innerHTML = payload.bookmarks
        .map(
          (b) =>
            `<a href="${esc(safeUrl(b.url))}" target="_blank" rel="noopener noreferrer" class="bookmark-link">` +
            `<strong>${esc(b.name)} ↗</strong><span>${esc(b.desc)}</span></a>`
        )
        .join('');
    }
  }

  function syncToolbarState() {
    const isFeatured = filter.view === 'featured';
    document.body.dataset.view = filter.view;

    const headSub = $('#head-sub');
    if (headSub) headSub.hidden = isFeatured;
    if (isFeatured) setFilterPanelOpen(false);

    $$('.view-tab').forEach((b) => {
      const on = b.dataset.view === filter.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $$('[data-region]').forEach((b) => {
      const on = b.dataset.region === filter.region;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const quickSino = $('[data-region-quick="sinophone"]');
    if (quickSino) {
      const on = filter.region === 'sinophone';
      quickSino.classList.toggle('active', on);
      quickSino.setAttribute('aria-pressed', String(on));
    }
    $$('[data-status]').forEach((b) => {
      const on = b.dataset.status === filter.status;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $$('.mode-btn').forEach((b) => {
      const on = b.dataset.layout === userState.layoutMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });

    const sortSel = $('#sort-select');
    if (sortSel) sortSel.value = filter.sort;
    const hideCheck = $('#hide-listened-toggle');
    if (hideCheck) hideCheck.checked = userState.hideListened;
    const searchInput = $('#search-input');
    if (searchInput && document.activeElement !== searchInput) searchInput.value = filter.q;

    const srcChip = $('#active-source-chip');
    if (srcChip) {
      if (filter.source) {
        const s = payload?.sources?.find((x) => x.id === filter.source);
        $('#active-source-name').textContent = s ? s.name : filter.source;
        srcChip.hidden = false;
      } else {
        srcChip.hidden = true;
      }
    }

    const crateBar = $('#crate-toolbar');
    if (crateBar) {
      crateBar.hidden = filter.view !== 'crate';
      const n = Object.keys(userState.saved).length;
      const playableCrate = getCrateEntries().filter((e) => e.hasAnyPlayable).length;
      $('#crate-summary').textContent = `${n} 张唱片保存在本地浏览器 · ${playableCrate} 张可直听`;
    }

    const isFiltered =
      filter.region !== 'all' ||
      filter.status !== 'all' ||
      filter.genre !== 'all' ||
      Boolean(filter.source) ||
      Boolean(filter.q);
    const clearBtn = $('#clear-filters');
    if (clearBtn) clearBtn.hidden = !isFiltered;

    renderGenres();
    renderHeaderAndCounts();
  }

  /* ------------------------------------------------------------------ *
   * Polytechnic 式大画幅手动策展首页渲染
   * ------------------------------------------------------------------ */

  function renderFeaturedPlate(item) {
    const isSaved = Boolean(userState.saved[item.id]);
    const isPlaying = player.entryId === item.id && player.playing;
    const { action: playAction } = getPlayMeta(item);
    const images = item.images || [];
    const totalFrames = images.length;
    const frameIdx = totalFrames > 0 ? ((frameIndexMap.get(item.id) || 0) % totalFrames + totalFrames) % totalFrames : 0;
    const activeSrc = images[frameIdx] || '';
    const origHref = safeUrl(item.originalUrl);
    const hasLink = origHref !== '#';

    const imgHtml = activeSrc
      ? `<img src="${esc(activeSrc)}" alt="${esc(item.title)}" class="featured-img" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
      : '';

    const frameControls = totalFrames > 1
      ? `<span class="featured-frame-counter">${frameIdx + 1} / ${totalFrames}</span>` +
        `<button type="button" class="featured-frame-btn prev" data-feat-action="prev-frame" aria-label="上一张图">‹</button>` +
        `<button type="button" class="featured-frame-btn next" data-feat-action="next-frame" aria-label="下一张图">›</button>`
      : '';

    const actionsHtml =
      `<div class="featured-plate-actions">` +
      (playAction ? `<button type="button" class="fp-act-btn is-play" data-feat-action="${playAction}">${isPlaying ? '❚❚ 暂停' : '▶ 试听'}</button>` : '') +
      `<button type="button" class="fp-act-btn${isSaved ? ' is-saved' : ''}" data-feat-action="toggle-save" aria-pressed="${isSaved}">${isSaved ? '★ 已收' : '+ 待听箱'}</button>` +
      (hasLink ? `<a href="${esc(origHref)}" target="_blank" rel="noopener noreferrer" class="fp-act-btn">↗ 原页</a>` : '') +
      `</div>`;

    return `
  <div class="featured-plate${playAction ? ' is-playable' : ''}" style="--aspect:${esc(item.aspect)}"${playAction ? ` data-feat-action="${playAction}"` : ''}>
    ${imgHtml}
    <span class="featured-fallback" aria-hidden="true">${esc(initials(item.artist || item.title))}</span>
    ${frameControls}
    ${actionsHtml}
  </div>`;
  }

  function renderFeaturedItem(item, rowLayout) {
    const isSaved = Boolean(userState.saved[item.id]);
    const isPlaying = player.entryId === item.id && player.playing;
    const isCurrent = player.entryId === item.id;
    const isFocused = item.featuredIdx === focusedIndex;
    const { action: playAction } = getPlayMeta(item);
    const origHref = safeUrl(item.originalUrl);
    const hasLink = origHref !== '#';
    const metaTags = [...(item.genres || []).slice(0, 2), item.year].filter(Boolean).join(' · ');

    const cls = [
      'featured-item',
      isCurrent ? 'is-playing' : '',
      isFocused ? 'is-focused' : ''
    ].filter(Boolean).join(' ');

    if (rowLayout === 'solo-editorial') {
      return `
<article class="${cls}" data-id="${esc(item.id)}" data-idx="${item.featuredIdx}">
  <div class="featured-visual">
    ${renderFeaturedPlate(item)}
  </div>
  <div class="featured-editorial-panel">
    <div class="featured-ed-kicker">
      <span>${esc(item.kicker || '策展特写')}</span>
      ${metaTags ? `<span>${esc(metaTags)}</span>` : ''}
    </div>
    <h2 class="featured-ed-title">
      ${hasLink ? `<a href="${esc(origHref)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>` : esc(item.title)}
    </h2>
    ${item.artist ? `<div class="featured-ed-artist">${esc(item.artist)}</div>` : ''}
    ${item.note ? `<p class="featured-ed-note">${esc(item.note)}</p>` : ''}
    <div class="featured-ed-actions">
      ${playAction ? `<button type="button" class="featured-ed-btn is-play" data-feat-action="${playAction}">${isPlaying ? '❚❚ 暂停' : '▶ 试听'}</button>` : ''}
      <button type="button" class="featured-ed-btn${isSaved ? ' is-saved' : ''}" data-feat-action="toggle-save" aria-pressed="${isSaved}">${isSaved ? '★ 已在待听箱' : '+ 加入待听箱'}</button>
      ${hasLink ? `<a href="${esc(origHref)}" target="_blank" rel="noopener noreferrer" class="featured-ed-btn">原页 ↗</a>` : ''}
    </div>
  </div>
</article>`;
    }

    const titleInner = hasLink
      ? `<a href="${esc(origHref)}" target="_blank" rel="noopener noreferrer" class="featured-title">${esc(item.title)}</a>`
      : `<span class="featured-title">${esc(item.title)}</span>`;

    return `
<article class="${cls}" data-id="${esc(item.id)}" data-idx="${item.featuredIdx}">
  ${renderFeaturedPlate(item)}
  <div class="featured-caption">
    <div class="featured-title-line">
      ${titleInner}
      ${item.artist ? `<span class="featured-artist">${esc(item.artist)}</span>` : ''}
    </div>
    ${item.note || metaTags ? `
    <div class="featured-meta-line">
      <span class="featured-note" title="${esc(item.note || '')}">${esc(item.note || '')}</span>
      ${metaTags ? `<span class="featured-tags">${esc(metaTags)}</span>` : ''}
    </div>` : ''}
  </div>
</article>`;
  }

  function renderFeatured() {
    const canvas = $('#featured-canvas');
    if (!canvas) return;
    if (!featuredRows.length) {
      canvas.innerHTML =
        `<div class="empty-state">尚未配置 data/featured.json 策展内容，点击顶部「发行」进入完整档案。</div>`;
      return;
    }

    const total = payload?.meta?.totalEntries || 0;
    const playableTotal = payload?.meta?.counts?.playable || 0;

    const editionHtml = (featuredConfig?.edition || featuredConfig?.intro)
      ? `<div class="featured-edition">` +
        (featuredConfig.edition ? `<span class="featured-edition-tag">${esc(featuredConfig.edition)}</span>` : '') +
        (featuredConfig.intro ? `<p class="featured-edition-intro">${esc(featuredConfig.intro)}</p>` : '') +
        `</div>`
      : '';

    const spreadsHtml = featuredRows
      .map(
        (row) =>
          `<div class="featured-row" data-row-layout="${esc(row.layout)}">` +
          row.items.map((item) => renderFeaturedItem(item, row.layout)).join('') +
          `</div>`
      )
      .join('');

    const ctaHtml = `
<div class="featured-archive-cta">
  <button type="button" class="featured-archive-btn" id="enter-archive-btn">
    <span class="featured-archive-label">进入完整雷达档案 (${total}+) →</span>
    <span class="featured-archive-sub">RELEASES · LIVE · EDITORIAL · ${playableTotal} PLAYABLE</span>
  </button>
</div>`;

    canvas.innerHTML = `${editionHtml}<div class="featured-spreads">${spreadsHtml}</div>${ctaHtml}`;
  }

  function renderGrid({ resetPage = false } = {}) {
    if (resetPage) {
      renderedCount = PAGE_SIZE;
      focusedIndex = -1;
    }
    syncToolbarState();
    writeFilterToHash();

    const featuredCanvas = $('#featured-canvas');
    const grid = $('#release-grid');
    const empty = $('#empty-state');
    const loadWrap = $('#load-more-wrap');
    const resCount = $('#result-count');
    const hoverPrev = $('#list-hover-preview');
    if (hoverPrev) hoverPrev.hidden = true;

    if (filter.view === 'featured') {
      if (featuredCanvas) featuredCanvas.hidden = false;
      if (grid) grid.hidden = true;
      if (empty) empty.hidden = true;
      if (loadWrap) loadWrap.hidden = true;
      renderFeatured();
      return;
    }

    if (featuredCanvas) featuredCanvas.hidden = true;
    if (grid) grid.hidden = false;

    visibleEntries = computeFiltered();

    const isList = userState.layoutMode === 'list';
    grid.dataset.layout = userState.layoutMode;
    if (resCount) resCount.textContent = `${visibleEntries.length}`;

    if (!visibleEntries.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      empty.textContent =
        filter.view === 'crate'
          ? '待听箱还是空的——浏览发行时点「收藏」或按 S 键即可收入这里。'
          : '没有匹配记录，请尝试放宽筛选或重置检索词。';
      loadWrap.hidden = true;
      return;
    }

    empty.hidden = true;
    const slice = visibleEntries.slice(0, renderedCount);
    grid.innerHTML = slice.map((e, i) => (isList ? renderListRow(e, i) : renderGridCard(e, i))).join('');

    const remaining = visibleEntries.length - slice.length;
    if (remaining > 0) {
      loadWrap.hidden = false;
      $('#load-more-btn').textContent = `载入更多（余 ${remaining} 条）`;
    } else {
      loadWrap.hidden = true;
    }
  }

  /* ------------------------------------------------------------------ *
   * 工作流操作：收藏 / 已听 / 导出
   * ------------------------------------------------------------------ */

  function findEntryById(id) {
    return entryMap.get(id) || featuredEntryMap.get(id) || getCrateEntries().find((e) => e.id === id) || null;
  }

  function toggleSave(id) {
    const entry = findEntryById(id);
    if (!entry) return;
    if (userState.saved[id]) {
      delete userState.saved[id];
      showToast(`已移出待听箱：${entry.title}`);
    } else {
      userState.saved[id] = {
        savedAt: new Date().toISOString(),
        note: '',
        snapshot: {
          id: entry.id,
          title: entry.title,
          artist: entry.artist,
          label: entry.label,
          releaseDate: entry.releaseDate,
          region: entry.region,
          itemType: entry.itemType,
          itemTypeLabel: entry.itemTypeLabel,
          genres: entry.genres,
          summary: entry.summary,
          coverArt: entry.coverArt,
          coverGradient: entry.coverGradient,
          audioSrc: entry.audioSrc,
          previewTrack: entry.previewTrack,
          embedId: entry.embedId,
          embedKind: entry.embedKind,
          appleUrl: entry.appleUrl,
          scores: entry.scores,
          originalUrl: entry.originalUrl,
          sources: entry.sources
        }
      };
      showToast(`已收入待听箱：${entry.title}`);
    }
    persistUserState();
    renderDrawerContent();
    renderGrid();
    syncDockButtons();
  }

  function toggleListened(id) {
    const entry = findEntryById(id);
    if (!entry) return;
    if (userState.listened[id]) {
      delete userState.listened[id];
      showToast(`取消已听：${entry.title}`);
    } else {
      userState.listened[id] = Date.now();
      showToast(`已标为已听：${entry.title}`);
    }
    persistUserState();
    renderGrid();
    syncDockButtons();
  }

  function exportCrateJson() {
    const data = {
      exportedAt: new Date().toISOString(),
      version: 2,
      saved: userState.saved,
      listened: userState.listened
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sonic-radar-crate-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('已导出待听箱 JSON');
  }

  async function copyCrateMarkdown() {
    const items = getCrateEntries();
    if (!items.length) return showToast('待听箱为空');
    const lines = items.map((e) => {
      const note = userState.saved[e.id]?.note;
      const artist = e.artist ? `**${e.artist}** — ` : '';
      return `- ${artist}${e.title} (${e.releaseDate || ''}) ${e.originalUrl || ''}${note ? `  // ${note}` : ''}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast(`已复制 ${items.length} 条待听清单`);
    } catch {
      showToast('剪贴板不可用，请使用导出 JSON');
    }
  }

  /* ------------------------------------------------------------------ *
   * FREOCAST 式顶部广播播放器
   * ------------------------------------------------------------------ */

  function getPlayableQueue() {
    const list = filter.view === 'featured' ? featuredEntries : visibleEntries;
    return list.filter((e) => e.hasAnyPlayable);
  }

  function syncDockButtons() {
    const id = player.entryId;
    const saveBtn = $('#dock-save');
    const listBtn = $('#dock-listened');
    if (!saveBtn || !listBtn) return;
    if (!id) {
      saveBtn.hidden = true;
      listBtn.hidden = true;
      return;
    }
    saveBtn.hidden = false;
    listBtn.hidden = false;
    const saved = Boolean(userState.saved[id]);
    const listened = Boolean(userState.listened[id]);
    saveBtn.classList.toggle('is-saved', saved);
    saveBtn.textContent = saved ? '★ 已收' : '收藏';
    listBtn.classList.toggle('is-listened', listened);
    listBtn.textContent = '已听';
  }

  function setDockPlayingState(on) {
    player.playing = on;
    const bar = $('#player-dock');
    if (bar) bar.dataset.state = on ? 'playing' : 'idle';
    const label = $('#bc-status-label');
    if (label) label.textContent = on ? 'ON AIR' : 'LISTENING ROOM';
    const btn = $('#dock-play');
    if (btn) btn.textContent = on ? '❚❚' : '▶';

    $$('.release-card').forEach((card) => {
      const isMe = card.dataset.id === player.entryId;
      card.classList.toggle('is-playing', isMe);
      const entry = findEntryById(card.dataset.id);
      if (!entry) return;
      const { label: playLbl } = getPlayMeta(entry);
      const coverBtn = card.querySelector('.cover-play-btn');
      if (coverBtn) coverBtn.textContent = isMe && on ? '❚❚ ON AIR' : '▶ ' + playLbl;
      const txtBtn = card.querySelector('.is-play-txt');
      if (txtBtn) txtBtn.textContent = isMe && on ? '❚❚ 暂停' : '▶ 试听';
      const listBtn = card.querySelector('.list-play-btn:not(.disabled)');
      if (listBtn) listBtn.textContent = isMe && on ? '❚❚' : '▶';
    });

    $$('.featured-item').forEach((itemEl) => {
      const isMe = itemEl.dataset.id === player.entryId;
      itemEl.classList.toggle('is-playing', isMe);
      itemEl.querySelectorAll('.is-play').forEach((pBtn) => {
        pBtn.textContent = isMe && on ? '❚❚ 暂停' : '▶ 试听';
      });
    });
  }

  function setScrubberPct(pct) {
    const clamped = Math.max(0, Math.min(100, pct));
    $('#dock-seek').value = String(clamped);
    const fill = $('#dock-scrubber-fill');
    if (fill) fill.style.width = `${clamped}%`;
  }

  function clearAudioAndStage() {
    audioEl.pause();
    try { audioEl.currentTime = 0; } catch { /* ignore */ }
    audioEl.removeAttribute('src');
    const stage = $('#dock-stage');
    const mon = $('#video-monitor');
    if (stage) stage.innerHTML = '';
    if (mon) mon.hidden = true;
    setScrubberPct(0);
    $('#dock-cur').textContent = '0:00';
    $('#dock-dur').textContent = '0:30';
    setDockPlayingState(false);
  }

  function mountYoutubeStage(embedId, title) {
    const stage = $('#dock-stage');
    const mon = $('#video-monitor');
    if (!stage || !mon || !embedId) return;
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(embedId)}?autoplay=1&rel=0`;
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.loading = 'lazy';
    iframe.title = title || 'YouTube embed';
    stage.innerHTML = '';
    stage.appendChild(iframe);
    $('#vm-title').textContent = title || 'LIVE MONITOR';
    mon.hidden = false;
    setDockPlayingState(true);
  }

  function playEntry(id, { preferReviewVideo = false } = {}) {
    const entry = findEntryById(id);
    if (!entry) return;

    if (!preferReviewVideo && player.entryId === id && player.mode === 'audio') {
      if (audioEl.paused) audioEl.play().then(() => setDockPlayingState(true)).catch(() => {});
      else audioEl.pause();
      return;
    }

    player.entryId = id;
    $('#dock-title').textContent = entry.artist ? `${entry.artist} — ${entry.title}` : entry.title;
    $('#dock-sub').textContent = entry.previewTrack ? `♪ ${entry.previewTrack}` : entry.itemTypeLabel || 'Now Playing';

    const q = encodeURIComponent(`${entry.artist || ''} ${entry.title || ''}`.trim());
    const pref = getPrefPlatform();
    const linksWrap = $('#dock-links');
    if (linksWrap) {
      linksWrap.innerHTML = '';
      const addLink = (href, label) => {
        const a = document.createElement('a');
        a.href = safeUrl(href);
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = label;
        linksWrap.appendChild(a);
      };
      if (entry.originalUrl) addLink(entry.originalUrl, '原文↗');
      addLink(pref.url(q, entry), `${pref.name}↗`);
    }

    syncDockButtons();
    clearAudioAndStage();

    const progressRow = $('#dock-progress-row');
    const timerEl = $('#dock-timer');

    if (!preferReviewVideo && entry.audioSrc) {
      player.mode = 'audio';
      player.embedId = '';
      if (progressRow) progressRow.hidden = false;
      if (timerEl) timerEl.hidden = false;
      audioEl.src = entry.audioSrc;
      audioEl.play().then(() => setDockPlayingState(true)).catch(() => {
        setDockPlayingState(false);
        showToast('请点击 ▶ 开始播放');
      });
      return;
    }

    if (entry.embedId) {
      player.mode = 'embed';
      player.embedId = entry.embedId;
      if (progressRow) progressRow.hidden = true;
      if (timerEl) timerEl.hidden = true;
      mountYoutubeStage(entry.embedId, entry.title);
      return;
    }

    player.mode = 'none';
    showToast('该条目暂无直听音源');
  }

  function stepQueue(delta) {
    const queue = getPlayableQueue();
    if (!queue.length) return showToast('当前列表无直听曲目');
    const idx = queue.findIndex((e) => e.id === player.entryId);
    const nextIdx = idx === -1 ? 0 : (idx + delta + queue.length) % queue.length;
    playEntry(queue[nextIdx].id);
  }

  audioEl.addEventListener('play', () => { if (player.mode === 'audio') setDockPlayingState(true); });
  audioEl.addEventListener('pause', () => { if (player.mode === 'audio') setDockPlayingState(false); });
  audioEl.addEventListener('loadedmetadata', () => {
    $('#dock-dur').textContent = fmtTime(audioEl.duration);
  });
  audioEl.addEventListener('timeupdate', () => {
    if (!Number.isFinite(audioEl.duration) || audioEl.duration <= 0) return;
    $('#dock-cur').textContent = fmtTime(audioEl.currentTime);
    setScrubberPct((audioEl.currentTime / audioEl.duration) * 100);
  });
  audioEl.addEventListener('ended', () => {
    setDockPlayingState(false);
    if (userState.autoplayNext) stepQueue(1);
  });

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */

  function bindEvents() {
    $$('.view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        filter.view = btn.dataset.view;
        openMenuCardId = null;
        renderGrid({ resetPage: true });
      });
    });

    $('#brand-reset')?.addEventListener('click', (e) => {
      e.preventDefault();
      const homeView = featuredRows.length ? 'featured' : 'releases';
      Object.assign(filter, { view: homeView, region: 'all', status: 'all', genre: 'all', source: '', sort: 'new', q: '' });
      renderDrawerContent();
      renderGrid({ resetPage: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    $('#rail-top-btn')?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    $('#since-visit-btn')?.addEventListener('click', () => {
      if (filter.view === 'featured') filter.view = 'releases';
      filter.status = filter.status === 'since' ? 'all' : 'since';
      renderGrid({ resetPage: true });
    });

    // 大画幅策展首页委托（点击试听 / 收藏 / 多图翻页 / 底部进档案）
    $('#featured-canvas')?.addEventListener('click', (e) => {
      if (e.target.closest('#enter-archive-btn')) {
        filter.view = 'releases';
        openMenuCardId = null;
        renderGrid({ resetPage: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const actionEl = e.target.closest('[data-feat-action]');
      const itemEl = e.target.closest('.featured-item');
      if (!itemEl || !actionEl) return;
      // 避免点击动作条内的外链触发底下的画幅播放
      if (e.target.closest('a')) return;

      const id = itemEl.dataset.id;
      const act = actionEl.dataset.featAction;

      if (act === 'prev-frame' || act === 'next-frame') {
        e.stopPropagation();
        const item = featuredEntryMap.get(id);
        if (!item || !item.images || item.images.length < 2) return;
        const total = item.images.length;
        const cur = frameIndexMap.get(id) || 0;
        const next = (cur + (act === 'next-frame' ? 1 : -1) + total) % total;
        frameIndexMap.set(id, next);
        const plate = itemEl.querySelector('.featured-plate');
        if (plate) {
          let img = plate.querySelector('.featured-img');
          if (!img) {
            img = document.createElement('img');
            img.className = 'featured-img';
            img.alt = item.title;
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            img.onerror = () => img.remove();
            plate.prepend(img);
          }
          img.src = item.images[next];
          const counter = plate.querySelector('.featured-frame-counter');
          if (counter) counter.textContent = `${next + 1} / ${total}`;
        }
      } else if (act === 'play-primary') {
        e.stopPropagation();
        playEntry(id);
      } else if (act === 'play-review') {
        e.stopPropagation();
        playEntry(id, { preferReviewVideo: true });
      } else if (act === 'toggle-save') {
        e.stopPropagation();
        toggleSave(id);
      }
    });

    window.addEventListener('hashchange', () => {
      readHashIntoFilter();
      renderGrid({ resetPage: true });
    });

    // 抽屉开关（右垂直边栏 + 移动端顶栏）
    $('#drawer-toggle-btn')?.addEventListener('click', () => setDrawerOpen($('#index-drawer')?.hidden));
    $('#drawer-mobile-btn')?.addEventListener('click', () => setDrawerOpen($('#index-drawer')?.hidden));
    $('#drawer-close-btn')?.addEventListener('click', () => setDrawerOpen(false));
    $('#drawer-backdrop')?.addEventListener('click', () => setDrawerOpen(false));

    // FREOCAST 式折叠筛选面板
    $('#filter-drawer-toggle')?.addEventListener('click', () => setFilterPanelOpen($('#filter-panel')?.hidden));

    // 画廊 / 蓝线目录切换
    $$('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        userState.layoutMode = btn.dataset.layout === 'list' ? 'list' : 'grid';
        persistUserState();
        renderGrid();
      });
    });

    // 快捷华语切换
    $('[data-region-quick="sinophone"]')?.addEventListener('click', () => {
      filter.region = filter.region === 'sinophone' ? 'all' : 'sinophone';
      renderGrid({ resetPage: true });
    });

    $$('[data-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filter.region = btn.dataset.region;
        renderGrid({ resetPage: true });
      });
    });

    $$('[data-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filter.status = btn.dataset.status;
        renderGrid({ resetPage: true });
      });
    });

    $('#genre-pills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-genre]');
      if (!btn) return;
      filter.genre = btn.dataset.genre;
      renderGrid({ resetPage: true });
    });

    $('#hide-listened-toggle')?.addEventListener('change', (e) => {
      userState.hideListened = e.target.checked;
      persistUserState();
      renderGrid({ resetPage: true });
    });

    $('#sort-select')?.addEventListener('change', (e) => {
      filter.sort = e.target.value;
      renderGrid({ resetPage: true });
    });

    let searchTimer = null;
    $('#search-input')?.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        filter.q = e.target.value.trim();
        renderGrid({ resetPage: true });
      }, 140);
    });

    $('#clear-source-btn')?.addEventListener('click', () => {
      filter.source = '';
      renderDrawerContent();
      renderGrid({ resetPage: true });
    });

    $('#clear-filters')?.addEventListener('click', () => {
      Object.assign(filter, { region: 'all', status: 'all', genre: 'all', source: '', q: '' });
      const si = $('#search-input');
      if (si) si.value = '';
      renderDrawerContent();
      renderGrid({ resetPage: true });
    });

    $('#load-more-btn')?.addEventListener('click', () => {
      renderedCount += PAGE_SIZE;
      renderGrid();
    });

    // 列表委托（含 List 模式悬停封面预览）
    const gridEl = $('#release-grid');
    const hoverBox = $('#list-hover-preview');
    const hoverImg = $('#list-hover-img');

    gridEl?.addEventListener('mouseover', (e) => {
      if (userState.layoutMode !== 'list' || !hoverBox || !hoverImg) return;
      const row = e.target.closest('.release-card');
      const cov = row?.dataset.cover;
      if (cov && cov !== '#') {
        if (hoverImg.src !== cov) hoverImg.src = cov;
        hoverBox.hidden = false;
      } else {
        hoverBox.hidden = true;
      }
    });
    gridEl?.addEventListener('mouseleave', () => {
      if (hoverBox) hoverBox.hidden = true;
    });

    gridEl?.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      const card = e.target.closest('.release-card');
      if (!card || !actionEl) return;
      const id = card.dataset.id;
      const act = actionEl.dataset.action;

      if (act === 'play-primary') {
        e.stopPropagation();
        playEntry(id);
      } else if (act === 'play-review') {
        e.stopPropagation();
        openMenuCardId = null;
        playEntry(id, { preferReviewVideo: true });
      } else if (act === 'toggle-save') {
        e.stopPropagation();
        toggleSave(id);
      } else if (act === 'toggle-listened') {
        e.stopPropagation();
        toggleListened(id);
      } else if (act === 'filter-source') {
        e.stopPropagation();
        const sid = actionEl.dataset.sourceId;
        filter.source = filter.source === sid ? '' : sid;
        renderDrawerContent();
        renderGrid({ resetPage: true });
      } else if (act === 'toggle-menu') {
        e.stopPropagation();
        openMenuCardId = openMenuCardId === id ? null : id;
        renderGrid();
      }
    });

    gridEl?.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-action="edit-note"]');
      if (!inp) return;
      const id = inp.dataset.id;
      if (userState.saved[id]) {
        userState.saved[id].note = inp.value;
        persistUserState();
      }
    });

    document.addEventListener('click', (e) => {
      if (openMenuCardId && !e.target.closest('.card-links') && !e.target.closest('.list-actions-col')) {
        openMenuCardId = null;
        renderGrid();
      }
    });

    // 抽屉内委托
    $('#index-drawer')?.addEventListener('click', (e) => {
      const playBtn = e.target.closest('[data-rail-play]');
      if (playBtn) {
        playEntry(playBtn.dataset.railPlay);
        return;
      }
      const srcBtn = e.target.closest('[data-pick-source]');
      if (srcBtn) {
        const sid = srcBtn.dataset.pickSource;
        filter.source = filter.source === sid ? '' : sid;
        if (filter.view === 'featured') filter.view = 'releases';
        renderDrawerContent();
        renderGrid({ resetPage: true });
        if (filter.source && visibleEntries.length === 0) {
          for (const v of ['releases', 'live', 'editorial']) {
            filter.view = v;
            if (computeFiltered().length > 0) break;
          }
          renderGrid({ resetPage: true });
        }
        setDrawerOpen(false);
        return;
      }
      const prefBtn = e.target.closest('[data-pref-platform]');
      if (prefBtn) {
        userState.prefPlatform = prefBtn.dataset.prefPlatform;
        persistUserState();
        renderDrawerContent();
        renderGrid();
        showToast(`首选平台：${getPrefPlatform().name}`);
      }
    });

    $('#open-crate-view-btn')?.addEventListener('click', () => {
      filter.view = 'crate';
      setDrawerOpen(false);
      renderGrid({ resetPage: true });
    });

    $('#mark-all-read-btn')?.addEventListener('click', () => {
      stampCurrentVisit();
      const sinceBtn = $('#since-visit-btn');
      if (sinceBtn) sinceBtn.hidden = true;
      if (filter.status === 'since') {
        filter.status = 'all';
        renderGrid({ resetPage: true });
      }
      showToast('已更新上次访问时间基准');
    });

    // 待听箱按钮
    $('#crate-play-all')?.addEventListener('click', () => {
      const q = getPlayableQueue();
      if (!q.length) return showToast('待听箱暂无可直听条目');
      playEntry(q[0].id);
    });
    $('#crate-copy-md')?.addEventListener('click', copyCrateMarkdown);
    $('#crate-export')?.addEventListener('click', exportCrateJson);
    $('#crate-import-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (parsed.saved && typeof parsed.saved === 'object') Object.assign(userState.saved, parsed.saved);
        if (parsed.listened && typeof parsed.listened === 'object') Object.assign(userState.listened, parsed.listened);
        persistUserState();
        renderDrawerContent();
        renderGrid({ resetPage: true });
        showToast('已导入待听箱备份');
      } catch {
        showToast('JSON 无效');
      }
      e.target.value = '';
    });

    // 顶部广播条控制
    const togglePlayCurrentOrFirst = () => {
      if (!player.entryId) {
        const q = getPlayableQueue();
        if (q.length) playEntry(q[0].id);
        return;
      }
      if (player.mode === 'audio') {
        if (audioEl.paused) audioEl.play().then(() => setDockPlayingState(true)).catch(() => {});
        else audioEl.pause();
      } else if (player.mode === 'embed') {
        const mon = $('#video-monitor');
        const stage = $('#dock-stage');
        if (mon && !mon.hidden && stage?.querySelector('iframe')) {
          stage.innerHTML = '';
          mon.hidden = true;
          setDockPlayingState(false);
        } else if (player.embedId) {
          mountYoutubeStage(player.embedId, $('#dock-title')?.textContent);
        }
      }
    };

    $('#dock-play')?.addEventListener('click', togglePlayCurrentOrFirst);
    $('#bc-quick-play')?.addEventListener('click', togglePlayCurrentOrFirst);
    $('#dock-prev')?.addEventListener('click', () => stepQueue(-1));
    $('#dock-next')?.addEventListener('click', () => stepQueue(1));

    const autoBtn = $('#dock-autoplay');
    if (autoBtn) {
      const syncAuto = () => {
        autoBtn.classList.toggle('active', userState.autoplayNext);
        autoBtn.setAttribute('aria-pressed', String(userState.autoplayNext));
        autoBtn.textContent = userState.autoplayNext ? '连播 ON' : '连播 OFF';
      };
      syncAuto();
      autoBtn.addEventListener('click', () => {
        userState.autoplayNext = !userState.autoplayNext;
        persistUserState();
        syncAuto();
      });
    }

    $('#dock-seek')?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      setScrubberPct(pct);
      if (player.mode === 'audio' && Number.isFinite(audioEl.duration)) {
        audioEl.currentTime = (pct / 100) * audioEl.duration;
      }
    });

    $('#dock-save')?.addEventListener('click', () => { if (player.entryId) toggleSave(player.entryId); });
    $('#dock-listened')?.addEventListener('click', () => { if (player.entryId) toggleListened(player.entryId); });
    $('#dock-close')?.addEventListener('click', () => clearAudioAndStage());

    // 快捷键面板
    const pop = $('#shortcuts-popover');
    const popBtn = $('#shortcuts-btn');
    const togglePop = (force) => {
      if (!pop || !popBtn) return;
      const open = typeof force === 'boolean' ? force : pop.hidden;
      pop.hidden = !open;
      popBtn.setAttribute('aria-expanded', String(open));
    };
    popBtn?.addEventListener('click', () => togglePop());
    $('#shortcuts-close')?.addEventListener('click', () => togglePop(false));

    // 全局键盘挖歌流
    document.addEventListener('keydown', (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const inField = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Escape') {
        togglePop(false);
        setDrawerOpen(false);
        setFilterPanelOpen(false);
        if (openMenuCardId) { openMenuCardId = null; renderGrid(); }
        if (inField) e.target.blur();
        return;
      }
      if (inField || e.metaKey || e.ctrlKey || e.altKey) return;

      const activeList = filter.view === 'featured' ? featuredEntries : visibleEntries;

      if (e.key === '/') {
        e.preventDefault();
        if (filter.view === 'featured') {
          filter.view = 'releases';
          renderGrid({ resetPage: true });
        }
        $('#search-input')?.focus();
      } else if (e.key === '?') {
        e.preventDefault();
        togglePop();
      } else if (e.key === 'f' || e.key === 'F') {
        if (filter.view === 'featured') return;
        setFilterPanelOpen($('#filter-panel')?.hidden);
      } else if (e.key === 'v' || e.key === 'V') {
        if (filter.view === 'featured') return;
        userState.layoutMode = userState.layoutMode === 'grid' ? 'list' : 'grid';
        persistUserState();
        renderGrid();
      } else if (e.key === 'j' || e.key === 'J') {
        const limit = filter.view === 'featured' ? activeList.length : Math.min(renderedCount, activeList.length);
        if (!limit) return;
        focusedIndex = Math.min(limit - 1, focusedIndex + 1);
        highlightFocusedCard();
      } else if (e.key === 'k' || e.key === 'K') {
        if (focusedIndex <= 0) return;
        focusedIndex--;
        highlightFocusedCard();
      } else if (e.key === ' ') {
        e.preventDefault();
        const target = activeList[focusedIndex];
        if (target && target.id !== player.entryId && target.hasAnyPlayable) playEntry(target.id);
        else togglePlayCurrentOrFirst();
      } else if (e.key === 'n' || e.key === 'N') {
        stepQueue(1);
      } else if (e.key === 'p' || e.key === 'P') {
        stepQueue(-1);
      } else if (e.key === 's' || e.key === 'S') {
        const id = activeList[focusedIndex]?.id || player.entryId;
        if (id) toggleSave(id);
      } else if (e.key === 'x' || e.key === 'X') {
        const id = activeList[focusedIndex]?.id || player.entryId;
        if (id) toggleListened(id);
      }
    });
  }

  function highlightFocusedCard() {
    const sel = filter.view === 'featured' ? '.featured-item' : '.release-card';
    $$(sel).forEach((card) => {
      const on = Number(card.dataset.idx) === focusedIndex;
      card.classList.toggle('is-focused', on);
      if (on) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  async function boot() {
    readHashIntoFilter();
    bindEvents();

    const featHash = document.body.dataset.featuredHash || '';
    const featuredUrl = featHash ? `./data/featured.json?h=${encodeURIComponent(featHash)}` : './data/featured.json';

    const [radarRes, featuredRaw] = await Promise.all([
      fetch('./data/radar.json', { cache: 'no-cache' })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .catch((err) => ({ __error: err })),
      fetch(featuredUrl, { cache: 'no-cache' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    ]);

    if (radarRes?.__error) {
      const target = $('#featured-canvas') || $('#release-grid');
      if (target) {
        target.hidden = false;
        target.innerHTML = `<div class="empty-state">无法加载 data/radar.json（${esc(radarRes.__error.message)}）。请先运行 <code>node _build/serve.mjs</code>。</div>`;
      }
      return;
    }

    payload = radarRes;
    entryMap = new Map((payload.entries || []).map((e) => [e.id, e]));
    searchCache = new Map(
      (payload.entries || []).map((e) => [
        e.id,
        [
          e.title,
          e.artist,
          e.label,
          e.summary,
          (e.genres || []).join(' '),
          (e.sources || []).map((s) => `${s.name} ${s.badge}`).join(' ')
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
      ])
    );

    resolveFeaturedData(featuredRaw);
    if (filter.view === 'featured' && !featuredRows.length) {
      filter.view = 'releases';
    }

    renderHeaderAndCounts();
    renderDrawerContent();
    renderGrid({ resetPage: true });
    console.log(
      `⚡ Sonic Radar Studio 初始化完成：${payload.entries.length} 条 · 可直听 ${payload.meta.counts.playable} 条` +
      (featuredEntries.length ? ` · 首页策展 ${featuredEntries.length} 件` : '')
    );
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
