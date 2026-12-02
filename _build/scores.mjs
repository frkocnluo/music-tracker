/**
 * 真实评分解析引擎（Zero-Fabrication Score Engine）
 *
 * 原则：
 *  1. 只展示有真实来源的评分：Pitchfork 评论页抓取的真实分/BNM/BNR，以及 Fantano 简介中的真实打分。
 *  2. 彻底移除硬编码经典专辑表、恒为 "-" 的 RYM/AOTY 占位位，以及无信息量的 "P4K Review" 空徽章。
 *  3. 若无任何可核验评分，返回 null，前端不渲染评分行。
 */

/**
 * 从 Fantano 视频简介或标题中解析评分
 */
export function extractFantanoScoreFromText(text = '') {
  if (!text) return '';
  const slashMatch = text.match(/\b(10|[0-9])\/10\b/i);
  if (slashMatch) return slashMatch[0];

  const prefixMatch = text.match(/\b(Strong|Decent|Light)\s+(10|[0-9])\b/i);
  if (prefixMatch) return `${prefixMatch[1]} ${prefixMatch[2]}`;

  if (/\bNOT GOOD\b/i.test(text)) return 'NOT GOOD';
  if (/\bCLASSIC\b/i.test(text)) return 'CLASSIC';

  return '';
}

/**
 * 汇总某条发行记录的可核验评分；无真实评分时返回 null
 */
export function getScoresForRelease({
  title = '',
  sourceId = '',
  description = '',
  itemType = 'release',
  p4kMeta = null
}) {
  if (itemType !== 'release') return null;

  const out = {};

  if (p4kMeta && p4kMeta.score != null && Number.isFinite(Number(p4kMeta.score))) {
    const scoreStr = Number(p4kMeta.score).toFixed(1);
    out.pitchfork = {
      score: Number(p4kMeta.score),
      label: scoreStr,
      bnm: Boolean(p4kMeta.bnm),
      bnr: Boolean(p4kMeta.bnr)
    };
  }

  let parsedFantano = '';
  if (sourceId === 'fantano' || (description && /\/10\b/i.test(description))) {
    parsedFantano = extractFantanoScoreFromText(description) || extractFantanoScoreFromText(title);
  }
  if (parsedFantano) {
    out.fantano = { label: parsedFantano };
  }

  return Object.keys(out).length ? out : null;
}

/** 合并两条跨源记录的评分（保留各自已核验的平台分数） */
export function mergeScores(a, b) {
  if (!a) return b || null;
  if (!b) return a || null;
  const merged = { ...a, ...b };
  if (a.pitchfork && (!b.pitchfork || a.pitchfork.score != null)) merged.pitchfork = a.pitchfork;
  if (a.fantano && !b.fantano) merged.fantano = a.fantano;
  return Object.keys(merged).length ? merged : null;
}
