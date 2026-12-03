// Markdown → HTML used by the app and the public share page.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MD_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>';

/* ---------------- markdown ---------------- */
function fmt(t) { // t is already HTML-escaped
  return t
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)(.+?)(?<=\S)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)(.+?)(?<=\S)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?=\S)(.+?)(?<=\S)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '<del>$1</del>');
}
function inlineText(t) {
  const links = [];
  t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, l, u) => { links.push([l, u]); return `\u0001${links.length - 1}\u0001`; });
  t = esc(t);
  t = t.replace(/(^|[\s(>])(https?:\/\/[^\s<)"]*[^\s<)".,;:!?'])/g, (_, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https?:\/\/(www\.)?/, '')}</a>`);
  t = fmt(t);
  return t.replace(/\u0001(\d+)\u0001/g, (_, i) => { const [l, u] = links[i]; return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${fmt(esc(l))}</a>`; });
}
function inline(s) {
  return String(s).split(/(`[^`\n]+`)/).map((p, i) => i % 2 ? `<code>${esc(p.slice(1, -1))}</code>` : inlineText(p)).join('');
}
function md(src) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const out = []; let i = 0;
  const listRe = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
  const isBreak = l => /^(#{1,6}\s|```|~~~|>|\s*([-*+•]|\d+[.)])\s|\|)/.test(l.trim() ? l : '') || /^(-{3,}|\*{3,}|_{3,})$/.test(l.trim());
  while (i < lines.length) {
    const line = lines[i], t = line.trim();
    if (!t) { i++; continue; }
    let m;
    if ((m = t.match(/^(```|~~~)\s*([\w+#.-]*)/))) {
      const fence = m[1], lang = m[2] || ''; const code = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) code.push(lines[i++]);
      i++;
      if (lang === 'memory') { out.push(`<div class="mem-slot" data-spec="${esc(code.join('\n'))}"></div>`); continue; }
      if (lang === 'mermaid' || lang === 'chart') { out.push(`<div class="dg-slot" data-kind="${lang}" data-spec="${esc(code.join('\n'))}"></div>`); continue; }
      if (lang === 'photo-edit') { out.push(`<div class="pe-slot" data-spec="${esc(code.join('\n'))}"></div>`); continue; }
      out.push(`<div class="code"><div class="bar"><span>${esc(lang || 'code')}</span><button class="act copy-code" type="button" aria-label="Copy code">${MD_COPY}<span class="lbl">Copy</span></button><button class="act open-code" type="button" aria-label="Open in side panel" title="Open in side panel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button></div><pre><code>${esc(code.join('\n'))}</code></pre></div>`);
      continue;
    }
    if ((m = t.match(/^(#{1,6})\s+(.*?)\s*#*$/))) { const n = Math.min(4, m[1].length); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { out.push('<hr>'); i++; continue; }
    if (t.startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''));
      out.push(`<blockquote>${md(q.join('\n'))}</blockquote>`); continue;
    }
    if (t.startsWith('|') && /^\|?\s*:?-{2,}/.test((lines[i + 1] || '').trim())) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const r = lines[i].trim();
        if (!/^\|?[\s:|-]+$/.test(r)) rows.push(r.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
        i++;
      }
      const [head, ...body] = rows;
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${head.map((_, j) => `<td>${inline(r[j] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (listRe.test(line)) {
      const stack = []; let html = '';
      while (i < lines.length) {
        const l = lines[i];
        if (!l.trim()) { // blank line: list continues only if the next line is a list item or indented
          const nx = lines[i + 1] || '';
          if (listRe.test(nx) || (/^\s{2,}\S/.test(nx) && stack.length)) { i++; continue; }
          break;
        }
        const lm = l.match(listRe);
        if (!lm) {
          if (/^\s{2,}\S/.test(l) && stack.length) { html += '<br>' + inline(l.trim()); i++; continue; }
          break;
        }
        const ind = lm[1].replace(/\t/g, '    ').length, ordered = /\d/.test(lm[2]), type = ordered ? 'ol' : 'ul';
        while (stack.length && ind < stack[stack.length - 1].ind) html += `</li></${stack.pop().type}>`;
        if (!stack.length || ind > stack[stack.length - 1].ind) {
          const start = ordered && parseInt(lm[2], 10) !== 1 ? ` start="${parseInt(lm[2], 10)}"` : '';
          html += `<${type}${start}>`; stack.push({ ind, type });
        } else html += '</li>';
        let item = lm[3], cls = '';
        const task = item.match(/^\[( |x|X)\]\s+(.*)$/);
        if (task) { cls = ' class="task"'; item = (task[1].trim() ? '☑︎ ' : '☐ ') + task[2]; }
        html += `<li${cls}>` + inline(item); i++;
      }
      while (stack.length) html += `</li></${stack.pop().type}>`;
      out.push(html); continue;
    }
    const para = [t]; i++;
    while (i < lines.length && lines[i].trim() && !isBreak(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}
