// Periodic Management Reporting — drawing primitives. Pure string builders (HTML + inline SVG); no DOM access, no data logic.
// Everything is escaped here. Charts show server figures as given: bar lengths are scale only, never a derived result.
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const TONES = Object.freeze({
  green: "#1d5c4d", leaf: "#2f8a73", amber: "#d58a14", rust: "#b3412a", blue: "#2f6fa3", violet: "#6f56a8", teal: "#1f8a91", grey: "#8b95a1", ink: "#14263b", gold: "#b8892b",
});
export const TONE_SOFT = Object.freeze({ green: "#dcefe7", leaf: "#e2f1ec", amber: "#fbeccb", rust: "#f6dcd4", blue: "#dbe8f3", violet: "#e8e2f4", teal: "#d6eef0", grey: "#eceff2", ink: "#e1e6ec", gold: "#f5ebd0" });

// Status chip: the reader label of a server status. Neutral for COMING_SOON.
export function chip(label, tone = "grey", title = "") {
  return `<span class="pr-chip pr-t-${esc(tone)}"${title ? ` title="${esc(title)}"` : ""}>${esc(label)}</span>`;
}

// Three-way comparison (current / previous / year ago). Missing values are "n/a", never a zero bar.
export function compare3(items, fmt, { labels = ["This period", "Previous", "Year ago"] } = {}) {
  const vals = items.map((v) => (v === null || v === undefined ? null : Number(v)));
  const max = Math.max(...vals.filter((v) => v !== null && v > 0), 0);
  return `<div class="pr-cmp3">${vals.map((v, i) => {
    const w = v === null || max === 0 ? 0 : Math.max(1.5, (Math.max(v, 0) / max) * 100);
    return `<div class="pr-cmp3-row pr-cmp3-${i}"><span class="pr-cmp3-l">${esc(labels[i])}</span><span class="pr-cmp3-bar"><i style="width:${w.toFixed(1)}%"></i></span><span class="pr-cmp3-v">${v === null ? '<em>n/a</em>' : esc(fmt(v))}</span></div>`;
  }).join("")}</div>`;
}

// Ranked horizontal bars. rows: [{ label, value, text, sub, chips, tone }]
export function rankBars(rows, { tone = "green", max } = {}) {
  const m = max ?? Math.max(...rows.map((r) => (r.value > 0 ? r.value : 0)), 0);
  return `<ol class="pr-rank">${rows.map((r, i) => `<li><span class="pr-rank-n">${i + 1}</span><span class="pr-rank-body"><span class="pr-rank-top"><b>${esc(r.label)}</b><span class="pr-rank-v">${esc(r.text)}</span></span><span class="pr-rank-bar"><i style="width:${m > 0 && r.value > 0 ? Math.max(1.5, (r.value / m) * 100).toFixed(1) : 0}%;background:${TONES[r.tone || tone] || tone}"></i></span>${r.sub || r.chips ? `<span class="pr-rank-sub">${r.sub ? esc(r.sub) : ""}${r.chips || ""}</span>` : ""}</span></li>`).join("")}</ol>`;
}

// Stacked proportional bar with a legend. segs: [{ label, value, text, tone, note }] — values must be additive counts supplied by the caller.
export function stackBar(segs, { total } = {}) {
  const t = total ?? segs.reduce((a, s) => a + (s.value > 0 ? s.value : 0), 0);
  return `<div class="pr-stack" role="img" aria-label="${esc(segs.map((s) => `${s.label} ${s.text ?? s.value}`).join(", "))}">${segs.filter((s) => s.value > 0 && t > 0).map((s) => `<i style="flex:${s.value};background:${TONES[s.tone] || s.tone}" title="${esc(s.label)}: ${esc(s.text ?? s.value)}"></i>`).join("")}</div>
  <ul class="pr-legend">${segs.map((s) => `<li><i style="background:${TONES[s.tone] || s.tone}"></i><span class="pr-lg-l">${esc(s.label)}</span><b class="pr-lg-v">${esc(s.text ?? s.value)}</b>${s.note ? `<span class="pr-lg-n">${esc(s.note)}</span>` : ""}</li>`).join("")}</ul>`;
}

// Gauge ring. pct 0–100 is the server's figure; an unavailable pct draws an empty dashed ring.
export function ring(pct, { size = 132, label = "", sub = "", tone = "green" } = {}) {
  const r = 52, c = 2 * Math.PI * r, has = pct !== null && pct !== undefined && !Number.isNaN(Number(pct));
  const p = has ? Math.min(Math.max(Number(pct), 0), 100) : 0;
  return `<svg class="pr-ring" viewBox="0 0 132 132" width="${size}" height="${size}" role="img" aria-label="${esc(label)} ${has ? esc(String(pct)) + ' percent' : 'not available'}">
    <circle cx="66" cy="66" r="${r}" fill="none" stroke="#e9e4d8" stroke-width="13" ${has ? "" : 'stroke-dasharray="3 6"'}/>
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
    <line x1="${pad - 6}" x2="${w - pad + 6}" y1="${base}" y2="${base}" stroke="#d9d2c3"/>
    ${series.map((s, i) => {
      const x = pad + i * ((w - pad * 2) / series.length) + 4;
      if (s.value === null) return `<g><rect x="${x}" y="${base - 10}" width="${bw}" height="10" rx="2" fill="none" stroke="#b7ae9a" stroke-dasharray="2 3"/><text x="${x + bw / 2}" y="${height - 6}" text-anchor="middle" class="pr-ax">${esc(s.label)}</text></g>`;
      const h = max > 0 ? Math.max(2, (s.value / max) * (base - 18)) : 2;
      return `<g><rect x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="3" fill="${s.hl ? TONES.amber : TONES[tone] || tone}"/><text x="${x + bw / 2}" y="${base - h - 4}" text-anchor="middle" class="pr-val">${esc(fmt(s.value))}</text><text x="${x + bw / 2}" y="${height - 6}" text-anchor="middle" class="pr-ax">${esc(s.label)}</text></g>`;
    }).join("")}
  </svg>`;
}

// Bullet bar for a yield-like percentage: tick at 100 % (the server's standard finished output).
export function bullet(pct, { scaleMax = 120 } = {}) {
  if (pct === null || pct === undefined) return `<span class="pr-bullet pr-bullet-na" aria-label="not available"></span>`;
  const p = Math.min(Math.max(Number(pct), 0), scaleMax);
  return `<span class="pr-bullet" role="img" aria-label="${esc(String(pct))} percent"><i style="width:${((p / scaleMax) * 100).toFixed(1)}%"></i><b style="left:${((100 / scaleMax) * 100).toFixed(1)}%"></b></span>`;
}

// Heat cell table helper: value -> 0..1 intensity from a caller-supplied max (scale only).
export const heat = (v, max, tone = "rust") => (v > 0 && max > 0 ? `background:${TONES[tone]}${Math.round(18 + 70 * Math.min(v / max, 1)).toString(16).padStart(2, "0")}` : "");

// Compact decorative botanical motif used in mastheads (pure SVG, no data).
export const MOTIF = `<svg class="pr-motif" viewBox="0 0 220 220" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M110 210V70"/><path d="M110 150c-30-4-50-24-52-52 30 2 50 22 52 52Z"/><path d="M110 120c28-6 46-26 46-52-28 4-44 24-46 52Z"/><path d="M110 92c-18-8-30-24-30-44 20 6 30 22 30 44Z"/><path d="M110 70c14-10 20-24 18-42-14 10-20 24-18 42Z"/><circle cx="110" cy="210" r="3"/></g></svg>`;
