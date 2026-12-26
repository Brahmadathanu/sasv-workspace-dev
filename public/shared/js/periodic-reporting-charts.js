// Periodic Management Reporting — drawing primitives. Pure string builders (HTML + inline SVG); no DOM access, no data logic.
// Everything is escaped here. Charts show server figures as given: bar lengths are scale only, never a derived result.
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const TONES = Object.freeze({
  green: "#147a6c", leaf: "#3aa897", amber: "#b45309", rust: "#b91c1c", blue: "#0369a1", violet: "#6f56a8", teal: "#1f8f7e", grey: "#9aa9ad", ink: "#152528", gold: "#7a5c14",
  stPlan: "#d5dde0", stNot: "#9aa9ad", stWip: "#b7791f", stFg: "#0f766e", stBot: "#1e3a8a", stMix: "#6f56a8", stTr: "#147a6c",
});

// Status chip: the reader label of a server status. Neutral for COMING_SOON.
export function chip(label, tone = "grey", title = "") {
  return `<span class="pr-chip pr-t-${esc(tone)}"${title ? ` title="${esc(title)}"` : ""}>${esc(label)}</span>`;
}




// Gauge ring. pct 0–100 is the server's figure; an unavailable pct draws an empty dashed ring.
export function ring(pct, { size = 132, label = "", sub = "", tone = "green" } = {}) {
  const r = 52, c = 2 * Math.PI * r, has = pct !== null && pct !== undefined && !Number.isNaN(Number(pct));
  const p = has ? Math.min(Math.max(Number(pct), 0), 100) : 0;
  return `<svg class="pr-ring" viewBox="0 0 132 132" width="${size}" height="${size}" role="img" aria-label="${esc(label)} ${has ? esc(String(pct)) + ' percent' : 'not available'}">
    <circle cx="66" cy="66" r="${r}" fill="none" stroke="#e1e8e9" stroke-width="13" ${has ? "" : 'stroke-dasharray="3 6"'}/>
    ${has ? `<circle cx="66" cy="66" r="${r}" fill="none" stroke="${TONES[tone] || tone}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${((p / 100) * c).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 66 66)"/>` : ""}
    <text x="66" y="68" text-anchor="middle" class="pr-ring-v">${has ? esc(label) : "n/a"}</text>
    ${sub ? `<text x="66" y="87" text-anchor="middle" class="pr-ring-s">${esc(sub)}</text>` : ""}
  </svg>`;
}

// Column chart for a short ordered series (seven daily rows). Missing observations draw a hollow marker, not a zero column.
export function columns(series, { height = 120, fmt = String, tone = "green" } = {}) {
  const w = 336, pad = 22, bw = Math.floor((w - pad * 2) / series.length) - 8;
  const max = Math.max(...series.map((s) => (s.value > 0 ? s.value : 0)), 0);
  const base = height - 22;
  return `<svg class="pr-cols" viewBox="0 0 ${w} ${height}" role="img" aria-label="${esc(series.map((s) => `${s.label} ${s.value === null ? 'not available' : fmt(s.value)}`).join(", "))}">
    <line x1="${pad - 6}" x2="${w - pad + 6}" y1="${base}" y2="${base}" stroke="#d3dcde"/>
    ${series.map((s, i) => {
      const x = pad + i * ((w - pad * 2) / series.length) + 4;
      if (s.value === null) return `<g><rect x="${x}" y="${base - 10}" width="${bw}" height="10" rx="2" fill="none" stroke="#9aa9ad" stroke-dasharray="2 3"/><text x="${x + bw / 2}" y="${height - 6}" text-anchor="middle" class="pr-ax">${esc(s.label)}</text></g>`;
      const h = max > 0 ? Math.max(2, (s.value / max) * (base - 18)) : 2;
      return `<g><rect x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="3" fill="${s.hl ? TONES.amber : TONES[tone] || tone}"/><text x="${x + bw / 2}" y="${base - h - 4}" text-anchor="middle" class="pr-val">${esc(fmt(s.value))}</text><text x="${x + bw / 2}" y="${height - 6}" text-anchor="middle" class="pr-ax">${esc(s.label)}</text></g>`;
    }).join("")}
  </svg>`;
}


// Heat cell table helper: value -> 0..1 intensity from a caller-supplied max (scale only).
export const heat = (v, max, tone = "rust") => (v > 0 && max > 0 ? `background:${TONES[tone]}${Math.round(18 + 70 * Math.min(v / max, 1)).toString(16).padStart(2, "0")}` : "");


// Dumbbell: values on one axis, the first in focus. Position is scale only; every figure is printed from the server's value in the key.
export function dumbbell(points, { fmt = String } = {}) {
  const vs = points.filter((p) => p.value !== null && p.value !== undefined).map((p) => Number(p.value));
  const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo, pad = span > 0 ? span * 0.18 : 1;
  const x = (v) => (span > 0 ? 18 + ((v - (lo - pad)) / (span + pad * 2)) * 264 : 150);
  const dots = points.map((p, i) => (p.value === null || p.value === undefined ? "" : `<circle cx="${x(Number(p.value)).toFixed(1)}" cy="16" r="${i === 0 ? 9 : 6}" fill="${TONES[p.tone] || p.tone}" stroke="#fff" stroke-width="2"/>`)).join("");
  const line = vs.length > 1 ? `<line x1="${x(lo).toFixed(1)}" x2="${x(hi).toFixed(1)}" y1="16" y2="16" stroke="#d3dcde" stroke-width="3" stroke-linecap="round"/>` : "";
  return `<figure class="pr-dumb"><svg viewBox="0 0 300 32" role="img" aria-label="${esc(points.map((p) => `${p.label} ${p.value === null ? "not available" : fmt(p.value)}`).join(", "))}">${line}${dots}</svg><ul class="pr-dumb-lg">${points.map((p) => `<li><i style="background:${TONES[p.tone] || p.tone}"></i><span>${esc(p.label)}</span><b>${p.value === null || p.value === undefined ? "<em>n/a</em>" : esc(fmt(p.value))}</b></li>`).join("")}</ul></figure>`;
}

// Process flow: ordered stages joined by arrows. nodes: [{ label, value (html), sub (html), tone }]
export function flow(nodes) {
  return `<ol class="pr-flow">${nodes.map((n) => `<li class="pr-flow-n pr-flow-${esc(n.tone || "green")}"><span class="pr-flow-l">${esc(n.label)}</span><div class="pr-flow-v">${n.value}</div>${n.sub ? `<span class="pr-flow-s">${n.sub}</span>` : ""}</li>`).join('<li class="pr-flow-arrow" aria-hidden="true"></li>')}</ol>`;
}

