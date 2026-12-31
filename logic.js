/* Сравнение ответов и QR-код */
const norm = s => String(s).toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
function lev(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
/* номер ответа на табло или -1; побеждает самое длинное совпадение */
function matchAnswer(question, text) {
  const t = norm(text), words = t.split(" ");
  let best = -1, top = 0;
  const offer = (i, s) => { if (s > top) { top = s; best = i; } };
  if (!t) return -1;
  question.a.forEach(([label, , keys], i) => {
    if (norm(label) === t) offer(i, 999);
    for (const raw of keys.split(",")) {
      const exact = raw[0] === "=", k = norm(raw);
      if (k.includes(" ")) { if ((" " + t).includes(" " + k)) offer(i, k.length); continue; }
      for (const w of words) {
        if (exact ? w === k : w.startsWith(k)) offer(i, k.length);
        else if (!exact && k.length >= 5 && w.length >= 4) {
          const max = k.length >= 8 ? 2 : 1;
          const d = Math.min(...[-1, 0, 1].map(x => lev(w.slice(0, k.length + x), k)));
          if (d <= max) offer(i, k.length - d * 1.5);
        }
      }
    }
  });
  return best;
}

/* QR, версии 1–5, коррекция L, маска 0. Возвращает матрицу true/false */
function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = [17, 32, 53, 78, 106].findIndex(c => bytes.length <= c) + 1;
  if (!v) throw new Error("слишком длинный адрес для QR");
  const dataLen = [19, 34, 55, 80, 108][v - 1], eccLen = [7, 10, 15, 20, 26][v - 1], n = 17 + 4 * v;
  let bits = "0100" + bytes.length.toString(2).padStart(8, "0") + bytes.map(b => b.toString(2).padStart(8, "0")).join("");
  bits += "0".repeat(Math.min(4, dataLen * 8 - bits.length));
  while (bits.length % 8) bits += "0";
  const data = bits.match(/.{8}/g).map(b => parseInt(b, 2));
  for (let p = 0xEC; data.length < dataLen; p ^= 0xEC ^ 0x11) data.push(p);
  const mul = (a, b) => { let r = 0; for (; b; b >>= 1) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= 0x11D; } return r; };
  let gen = [1];
  for (let i = 0, root = 1; i < eccLen; i++, root = mul(root, 2)) {
    const g = Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => { g[j] ^= c; g[j + 1] ^= mul(c, root); });
    gen = g;
  }
  const rem = [...data, ...Array(eccLen).fill(0)];
  for (let i = 0; i < dataLen; i++) { const f = rem[i]; if (f) gen.forEach((c, j) => { rem[i + j] ^= mul(c, f); }); }
  const stream = [...data, ...rem.slice(dataLen)].map(b => b.toString(2).padStart(8, "0")).join("");

  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const put = (r, c, on) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = on; };
  for (const [R, C] of [[0, 0], [0, n - 7], [n - 7, 0]])
    for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) {
      const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); put(R + r, C + c, d < 2 || d === 3);
    }
  if (v > 1) for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) put(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  m[n - 8][8] = true;
  const F = [..."111011111000100"].map(x => x === "1");
  for (let i = 0; i < 15; i++) {
    if (i < 6) m[8][i] = F[i]; else if (i < 8) m[8][i + 1] = F[i]; else if (i === 8) m[7][8] = F[i]; else m[14 - i][8] = F[i];
    if (i < 7) m[n - 1 - i][8] = F[i]; else m[8][n - 15 + i] = F[i];
  }
  let k = 0;
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let s = 0; s < n; s++) for (const c of [right, right - 1]) {
      const r = up ? n - 1 - s : s;
      if (m[r][c] === null) m[r][c] = (stream[k++] === "1") !== ((r + c) % 2 === 0);
    }
  }
  return m;
}
function qrSvg(text) {
  const m = qrMatrix(text), n = m.length; let d = "";
  m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c} ${r}h1v1h-1z`; }));
  return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR-код для входа"><path fill="#fff" d="M-2-2h${n + 4}v${n + 4}h-${n + 4}z"/><path fill="#161616" d="${d}"/></svg>`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
