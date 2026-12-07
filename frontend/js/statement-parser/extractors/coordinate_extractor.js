/**
 * CoinSight — Coordinate-Based PDF Visual Row Clustering
 *
 * Uses adaptive font-height Y-tolerance instead of a hardcoded 3.8pt constant,
 * preserving full token coordinates (x, xEnd, y, width, height, ocrConfidence).
 */

export function computeMedianFontHeight(tokens) {
  if (!tokens || tokens.length === 0) return 9;
  const heights = tokens
    .map(t => t.height)
    .filter(h => Number.isFinite(h) && h > 2 && h < 48)
    .sort((a, b) => a - b);
  if (heights.length === 0) return 9;
  return heights[Math.floor(heights.length / 2)];
}

/**
 * Groups page tokens into top-to-bottom visual lines with left-to-right token order.
 */
export function clusterPageTokensIntoRows(page) {
  const tokens = (page?.tokens || []).filter(t => t && t.str && t.str.trim().length > 0);
  if (tokens.length === 0) return [];

  const medianH = computeMedianFontHeight(tokens);
  const yTol = Math.min(6.0, Math.max(2.5, medianH * 0.45));

  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  let currentTokens = [];
  let currentY = null;

  for (const tok of sorted) {
    if (currentY === null || Math.abs(tok.y - currentY) <= yTol) {
      currentTokens.push(tok);
      if (currentY === null) currentY = tok.y;
    } else {
      currentTokens.sort((a, b) => a.x - b.x);
      rows.push(buildVisualRow(currentTokens, currentY, page.pageNumber, rows.length + 1));
      currentTokens = [tok];
      currentY = tok.y;
    }
  }

  if (currentTokens.length > 0) {
    currentTokens.sort((a, b) => a.x - b.x);
    rows.push(buildVisualRow(currentTokens, currentY, page.pageNumber, rows.length + 1));
  }

  return rows;
}

function buildVisualRow(tokens, y, pageNumber, rowNumber) {
  // Join adjacent tokens while preserving smart spacing
  let text = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (i === 0) {
      text = t.str;
    } else {
      const prev = tokens[i - 1];
      const gap = t.x - (prev.xEnd ?? prev.x + (prev.width || 0));
      text += gap < 0.8 ? t.str : ' ' + t.str;
    }
  }

  return {
    pageNumber,
    rowNumber,
    y,
    text: text.replace(/\s+/g, ' ').trim(),
    tokens
  };
}
