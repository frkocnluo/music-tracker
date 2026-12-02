/**
 * CI 同步报告：汇总信源健康度、真实试听覆盖率、Pitchfork 评分精修与产物体积
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readCache, getRadarData } from './data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export function buildReport() {
  const cache = readCache();
  const { entries, sources } = getRadarData(cache);
  const ok = sources.filter((s) => s.ok === true);
  const releases = entries.filter((e) => e.itemType === 'release');
  const playableMusic = entries.filter((e) => e.hasMusicAudio);
  const playableReleases = releases.filter((e) => e.hasMusicAudio);
  const new48h = entries.filter((e) => e.isNew);
  const rated = entries.filter((e) => Boolean(e.scores));
  const sinophone = entries.filter((e) => e.region === 'sinophone');

  const sizeInfo = (rel) => {
    try {
      const buf = fs.readFileSync(path.join(ROOT, rel));
      const gz = zlib.gzipSync(buf).length;
      return `${(buf.length / 1024).toFixed(1)} KB (gzip ${(gz / 1024).toFixed(1)} KB)`;
    } catch {
      return '（未构建）';
    }
  };

  const rows = sources
    .map((s) => {
      const icon = s.ok === true ? '✅' : '⚠️';
      const detail =
        s.ok === true
          ? `${s.itemCount} 条（可直听 ${s.playableCount}） · ${s.ms ?? '-'}ms`
          : `${s.error || '失败'} · 沿用 ${s.itemCount} 条旧快照`;
      return `| ${icon} | ${s.region === 'sinophone' ? '华语' : '全球'} | ${s.name} | ${detail} |`;
    })
    .join('\n');

  const previewCached = Object.values(cache.previewCache || {}).filter((v) => v && !v.miss).length;

  return [
    '## 📡 Sonic Radar v2 同步报告',
    '',
    `- 快照时间：\`${cache.meta?.updatedAt || 'unknown'}\``,
    `- 信源在线：**${ok.length}/${sources.length}**`,
    `- 条目总数：**${entries.length}**（发行 ${releases.length} · 华语 ${sinophone.length} · 新上榜 48h ${new48h.length}）`,
    `- 真实可直听音乐：**${playableMusic.length}** 条（发行直听覆盖率 **${releases.length ? Math.round((playableReleases.length / releases.length) * 100) : 0}%**，iTunes 30s 缓存命中 ${previewCached} 张）`,
    `- 真实评分条目：**${rated.length}** 条（Pitchfork 详情缓存 ${Object.keys(cache.enrichment || {}).length} 条）`,
    `- 产物：\`index.html\` ${sizeInfo('index.html')} · \`data/radar.json\` ${sizeInfo('data/radar.json')}`,
    '',
    '| 状态 | 区域 | 信源 | 详情 |',
    '| --- | --- | --- | --- |',
    rows,
    '',
    '> `⚠️` 表示本轮抓取受限或失败，已自动保留上次成功快照。'
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(buildReport());
}
