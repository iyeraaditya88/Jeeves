/* Alfred diagrams and charts.
   The model writes ```mermaid (diagrams) or ```chart (JSON) blocks; md.js turns them into
   <div class="dg-slot" data-kind="mermaid|chart" data-spec="…"> and this file draws them.
   Libraries load from the CDN only the first time a diagram or chart appears. */
(() => {
  const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.esm.min.mjs';
  const CHART_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.6.2/dist/chart.umd.min.js';
  const PALETTE = ['#4f6ef7', '#1D9E75', '#D85A30', '#BA7517', '#7F77DD', '#D4537E', '#378ADD', '#888780'];
  const ICON = {
    code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const isDark = () => document.documentElement.dataset.theme === 'dark';
  let seq = 0, mermaidP = null, chartP = null;

  function loadMermaid() {
    return mermaidP ||= import(MERMAID_URL).then(m => m.default).catch(e => { mermaidP = null; throw e; });
  }
  function loadChart() {
    return chartP ||= new Promise((ok, bad) => {
      if (window.Chart) return ok(window.Chart);
      const s = document.createElement('script'); s.src = CHART_URL; s.async = true;
      s.onload = () => ok(window.Chart); s.onerror = () => { chartP = null; s.remove(); bad(new Error('Could not load the chart library')); };
      document.head.appendChild(s);
    });
  }

  /* ---------- mermaid ---------- */
  function mermaidTheme() {
    const font = css('--font') || 'system-ui, sans-serif';
    return {
      startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: font,
      htmlLabels: false, flowchart: { htmlLabels: false, curve: 'basis', padding: 12 },
      themeVariables: {
        darkMode: isDark(), fontFamily: font, fontSize: '14px',
        background: css('--panel'), primaryColor: css('--accent-soft'), primaryTextColor: css('--text'),
        primaryBorderColor: css('--accent'), secondaryColor: css('--bg2'), tertiaryColor: css('--panel'),
        lineColor: css('--muted'), textColor: css('--text'), mainBkg: css('--accent-soft'), nodeBorder: css('--accent'),
        clusterBkg: css('--bg2'), clusterBorder: css('--line2'), edgeLabelBackground: css('--panel'),
        noteBkgColor: css('--bg2'), noteTextColor: css('--text'), noteBorderColor: css('--line2'),
        actorBkg: css('--accent-soft'), actorBorder: css('--accent'), actorTextColor: css('--text'), signalColor: css('--muted'), signalTextColor: css('--text'),
        pie1: PALETTE[0], pie2: PALETTE[1], pie3: PALETTE[2], pie4: PALETTE[3], pie5: PALETTE[4], pie6: PALETTE[5], pie7: PALETTE[6], pie8: PALETTE[7],
        pieTitleTextColor: css('--text'), pieSectionTextColor: '#fff', pieLegendTextColor: css('--text'), pieStrokeColor: css('--panel'),
      },
    };
  }
  // Small models often forget to quote labels that contain punctuation; quote them for flowcharts.
  function repair(code) {
    let c = code.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/^\s*```\s*mermaid\s*$/gm, '').trim();
    if (/^\s*(flowchart|graph)\b/i.test(c)) {
      const q = s => s.replace(/"/g, '#quot;');
      c = c.replace(/(\b[\w-]+)\[(?!["[(])([^\]\n]*?[()/:;&#,'?!.%+=<>][^\]\n]*?)\]/g, (m, id, l) => `${id}["${q(l)}"]`)
           .replace(/(\b[\w-]+)\{(?!["{])([^}\n]*?[()/:;&#,'?!.%+=<>][^}\n]*?)\}/g, (m, id, l) => `${id}{"${q(l)}"}`)
           .replace(/(\b[\w-]+)\((?![("[])([^)\n]*?[/:;&#,'?!.%+=<>][^)\n]*?)\)(?!\))/g, (m, id, l) => `${id}("${q(l)}")`);
    }
    return c;
  }
  async function drawMermaid(stage, code) {
    const mermaid = await loadMermaid();
    mermaid.initialize(mermaidTheme());
    let src = code.trim(), err = null;
    for (const attempt of [src, repair(src)]) {
      try { await mermaid.parse(attempt); src = attempt; err = null; break; } catch (e) { err = err || e; }
    }
    if (err) throw err;
    const id = 'alfred-dg-' + (++seq);
    try {
      const { svg } = await mermaid.render(id, src);
      stage.innerHTML = svg;
      const el = stage.querySelector('svg');
      if (el) {   // natural size on wide screens; on phones keep text readable and let it scroll sideways
        const natural = parseFloat(el.style.maxWidth) || el.viewBox?.baseVal?.width || 800;
        el.removeAttribute('height'); el.setAttribute('role', 'img');
        el.style.maxWidth = natural + 'px'; el.style.minWidth = Math.min(natural, Math.round(natural * 0.8), 900) + 'px';
      }
    } finally {   // mermaid leaves a scratch element in <body> (also on errors); remove it, never the drawn diagram
      for (const el of [document.getElementById('d' + id), document.getElementById(id)]) if (el && !stage.contains(el)) el.remove();
    }
  }

  /* ---------- charts ---------- */
  function normalizeChart(raw) {
    let j = typeof raw === 'string' ? JSON.parse(raw.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1')) : raw;
    if (j.data && !Array.isArray(j.data) && j.data.labels) {   // Chart.js-style input
      j = { type: j.type, title: j.title || j.options?.plugins?.title?.text, labels: j.data.labels, series: (j.data.datasets || []).map(d => ({ name: d.label, data: d.data })) };
    }
    if (Array.isArray(j.data) && !j.series) {                     // [{label, value}] input
      j = { ...j, labels: j.data.map(d => d.label ?? d.name ?? d.x), series: [{ name: j.name || '', data: j.data.map(d => d.value ?? d.y) }] };
    }
    if (!j.series && Array.isArray(j.values)) j.series = [{ name: '', data: j.values }];
    const type = String(j.type || 'bar').toLowerCase();
    const series = (j.series || []).filter(s => s && Array.isArray(s.data)).map(s => ({ name: String(s.name || ''), data: s.data.map(v => typeof v === 'object' && v ? { x: +v.x, y: +v.y } : +v) }));
    if (!series.length) throw new Error('The chart has no data series.');
    const labels = Array.isArray(j.labels) ? j.labels.map(String) : series[0].data.map((_, i) => String(i + 1));
    return { type, title: j.title ? String(j.title) : '', labels, series, x: j.x || j.xLabel || '', y: j.y || j.yLabel || '', stacked: !!j.stacked };
  }
  async function drawChart(stage, spec) {
    const Chart = await loadChart();
    const s = normalizeChart(spec);
    const round = ['pie', 'doughnut'].includes(s.type);
    const base = { bar: 'bar', hbar: 'bar', column: 'bar', line: 'line', area: 'line', pie: 'pie', doughnut: 'doughnut', donut: 'doughnut', scatter: 'scatter' }[s.type] || 'bar';
    const text = css('--text'), muted = css('--muted'), grid = css('--line');
    const datasets = s.series.map((ser, i) => {
      const col = PALETTE[i % PALETTE.length];
      if (round) return { label: ser.name, data: ser.data, backgroundColor: ser.data.map((_, k) => PALETTE[k % PALETTE.length]), borderColor: css('--panel'), borderWidth: 2 };
      return { label: ser.name, data: ser.data, backgroundColor: s.type === 'area' ? col + '33' : col, borderColor: col, borderWidth: base === 'line' ? 2.5 : 0,
        borderRadius: base === 'bar' ? 5 : 0, fill: s.type === 'area', tension: 0.3, pointRadius: base === 'line' && ser.data.length > 30 ? 0 : 3, maxBarThickness: 48 };
    });
    const axis = title => ({ ticks: { color: muted, font: { size: 12 } }, grid: { color: grid }, border: { display: false }, stacked: s.stacked, title: { display: !!title, text: title, color: muted, font: { size: 12 } } });
    stage.innerHTML = `<div class="dg-canvas" style="height:${round ? 260 : 290}px"><canvas role="img" aria-label="${esc(s.title || 'Chart')}"></canvas></div>`;
    const chart = new Chart(stage.querySelector('canvas'), {
      type: base,
      data: { labels: s.labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: s.type === 'hbar' ? 'y' : 'x', animation: { duration: 500 },
        plugins: {
          title: { display: !!s.title, text: s.title, color: text, font: { size: 14, weight: '600' }, padding: { bottom: 10 } },
          legend: { display: round || datasets.length > 1, position: round ? 'right' : 'bottom', labels: { color: text, boxWidth: 12, boxHeight: 12, usePointStyle: true } },
          tooltip: { mode: round ? 'point' : 'index', intersect: false },
        },
        scales: round ? {} : { x: axis(s.type === 'hbar' ? s.y : s.x), y: { ...axis(s.type === 'hbar' ? s.x : s.y), beginAtZero: true } },
      },
    });
    stage._chart = chart;
  }

  /* ---------- export ---------- */
  function download(name, url) { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  async function exportPng(slot) {
    const bg = css('--panel') || '#fff', kind = slot.dataset.kind;
    if (kind === 'chart') {
      const c = slot.querySelector('canvas'); if (!c) return;
      const out = document.createElement('canvas'); out.width = c.width; out.height = c.height;
      const g = out.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, out.width, out.height); g.drawImage(c, 0, 0);
      return download('alfred-chart.png', out.toDataURL('image/png'));
    }
    const svg = slot.querySelector('.dg-stage svg'); if (!svg) return;
    const vb = svg.viewBox.baseVal, w = vb?.width || svg.getBoundingClientRect().width, h = vb?.height || svg.getBoundingClientRect().height;
    const clone = svg.cloneNode(true); clone.setAttribute('width', w); clone.setAttribute('height', h); clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(3, 2400 / Math.max(w, h)) || 2, out = document.createElement('canvas');
      out.width = Math.round(w * k); out.height = Math.round(h * k);
      const g = out.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, out.width, out.height); g.drawImage(img, 0, 0, out.width, out.height);
      download('alfred-diagram.png', out.toDataURL('image/png'));
    } catch { download('alfred-diagram.svg', url); return; }
    URL.revokeObjectURL(url);
  }

  /* ---------- mounting ---------- */
  async function draw(slot) {
    const kind = slot.dataset.kind, spec = slot.dataset.spec || '';
    const stage = slot.querySelector('.dg-stage');
    slot.classList.remove('dg-error'); slot.querySelector('.dg-err')?.remove();
    stage._chart?.destroy(); stage._chart = null;
    try {
      if (kind === 'chart') await drawChart(stage, spec); else await drawMermaid(stage, spec);
      slot.classList.add('dg-ok');
    } catch (e) {
      slot.classList.remove('dg-ok'); slot.classList.add('dg-error', 'show-code');
      stage.innerHTML = '';
      const offline = /load|fetch|import|network/i.test(String(e?.message || e)) && !String(e?.message || '').includes('Parse');
      const msg = offline ? 'Couldn’t load the drawing library. Check your connection.' : `This ${kind === 'chart' ? 'chart' : 'diagram'} has a mistake, so it can’t be drawn.`;
      const detail = String(e?.message || e || '').split('\n').filter(Boolean).slice(0, 3).join(' ').slice(0, 220);
      const fix = !offline && slot._opts?.fix
        ? `<button type="button" class="dg-fix" data-act="fu" data-prompt="${esc(`The ${kind === 'chart' ? 'chart' : 'diagram'} you sent didn't render. Error: ${detail}. Please send a corrected version.`)}">🔧 Fix ${kind === 'chart' ? 'chart' : 'diagram'}</button>`
        : offline ? '<button type="button" class="dg-retry">Try again</button>' : '';
      slot.querySelector('.dg-bar').insertAdjacentHTML('afterend', `<div class="dg-err"><span>${msg}</span>${fix}</div>`);
      slot.querySelector('.dg-retry')?.addEventListener('click', () => draw(slot));
    }
  }
  function mount(root, opts = {}) {
    (root || document).querySelectorAll('.dg-slot:not([data-mounted])').forEach(slot => {
      slot.dataset.mounted = '1'; slot._opts = opts;
      const kind = slot.dataset.kind, label = kind === 'chart' ? '📊 Chart' : '🧭 Diagram';
      slot.innerHTML = `<div class="dg-bar"><span>${label}</span><span class="dg-tools">
          <button type="button" class="act dg-code" aria-label="Show code" title="Show code">${ICON.code}<span class="lbl">Code</span></button>
          <button type="button" class="act dg-copy" aria-label="Copy code" title="Copy code">${ICON.copy}</button>
          <button type="button" class="act dg-png" aria-label="Download image" title="Download PNG">${ICON.down}<span class="lbl">PNG</span></button></span></div>
        <div class="dg-stage"><div class="dg-loading">Drawing…</div></div>
        <pre class="dg-src"><code>${esc(slot.dataset.spec || '')}</code></pre>`;
      slot.querySelector('.dg-code').onclick = () => slot.classList.toggle('show-code');
      slot.querySelector('.dg-copy').onclick = async e => { try { await navigator.clipboard.writeText(slot.dataset.spec || ''); const b = e.currentTarget; b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200); } catch {} };
      slot.querySelector('.dg-png').onclick = () => exportPng(slot);
      draw(slot);
    });
  }
  function rerender(root) { (root || document).querySelectorAll('.dg-slot.dg-ok').forEach(draw); }

  // Redraw in the new colours when the theme changes.
  new MutationObserver(() => rerender(document)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  window.AlfredViz = { mount, rerender, normalizeChart, repair };
})();
