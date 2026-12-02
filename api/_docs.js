// Text extraction (PDF / DOCX / PPTX / plain text) and Markdown -> DOCX export.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

export const MAX_DOC_CHARS = parseInt(process.env.LMS_MAX_DOC_CHARS || '30000', 10);

export class UserError extends Error {}

const decodeXml = s => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

function unzip(buf) {
  try { return unzipSync(new Uint8Array(buf)); } catch { throw new UserError('This file looks damaged or is not a real Office file.'); }
}

// ---------- DOCX ----------
function docxParaText(xml) {
  let out = '';
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>/g;
  let m;
  while ((m = re.exec(xml))) out += m[1] !== undefined ? decodeXml(m[1]) : m[0].startsWith('<w:tab') ? '\t' : '\n';
  return out;
}
function docxText(buf) {
  const files = unzip(buf);
  if (!files['word/document.xml']) throw new UserError('No document body found in this .docx.');
  let xml = strFromU8(files['word/document.xml']);
  // Tables -> "cell | cell" lines, then paragraphs in order.
  xml = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, tbl => {
    const rows = (tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map(tr =>
      (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map(tc =>
        (tc.match(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g) || []).map(docxParaText).join(' ').trim()).join(' | '));
    return rows.map(r => `<w:p><w:r><w:t>${r.replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;'))}</w:t></w:r></w:p>`).join('') + '<w:p/>';
  });
  const paras = (xml.match(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g) || []).map(docxParaText);
  return paras.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- PPTX ----------
function pptxText(buf) {
  const files = unzip(buf);
  const num = n => +(n.match(/(\d+)\.xml$/) || [0, 0])[1];
  const slides = Object.keys(files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  if (!slides.length) throw new UserError('No slides found in this .pptx.');
  const blocks = slides.map((name, i) => {
    const xml = strFromU8(files[name]);
    const paras = (xml.match(/<a:p>[\s\S]*?<\/a:p>/g) || [])
      .map(p => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => decodeXml(m[1])).join('').trim())
      .filter(Boolean);
    let block = `[Slide ${i + 1}]\n${paras.length ? paras.join('\n') : '(no text)'}`;
    const notesXml = files[`ppt/notesSlides/notesSlide${num(name)}.xml`];
    if (notesXml) {
      const notes = [...strFromU8(notesXml).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => decodeXml(m[1]))
        .filter(t => !/^\d+$/.test(t)).join(' ').trim();
      if (notes) block += `\nSpeaker notes: ${notes}`;
    }
    return block;
  });
  return { text: blocks.join('\n\n'), count: slides.length };
}

// ---------- PDF ----------
async function pdfText(buf) {
  const { getDocumentProxy, extractText } = await import('unpdf');
  let pdf;
  try { pdf = await getDocumentProxy(new Uint8Array(buf)); }
  catch (e) {
    if (/password/i.test(String(e && e.message))) throw new UserError('This PDF is password-protected.');
    throw new UserError('Could not open this PDF.');
  }
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = (Array.isArray(text) ? text : [text]).map((t, i) => `[Page ${i + 1}]\n${(t || '').trim() || '(no text on this page)'}`);
  const joined = pages.join('\n\n');
  if (!/\w{3,}/.test(joined.replace(/\[Page \d+\]|\(no text on this page\)/g, ''))) {
    throw new UserError('No selectable text found. It may be a scanned PDF; try sending page screenshots as photos.');
  }
  return { text: joined, count: totalPages };
}

export async function extractDocument(name, buf) {
  const ext = (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
  let text, count = null, unit = null;
  if (ext === 'docx') text = docxText(buf);
  else if (ext === 'pptx') ({ text, count } = pptxText(buf)), (unit = 'slides');
  else if (ext === 'pdf') ({ text, count } = await pdfText(buf)), (unit = 'pages');
  else if (['txt', 'md', 'csv', 'json', 'log'].includes(ext)) text = new TextDecoder().decode(buf);
  else if (ext === 'doc' || ext === 'ppt') throw new UserError(`Old .${ext} format isn't supported. Save it as .${ext}x and try again.`);
  else throw new UserError(`Unsupported file type: .${ext}`);
  if (!text || !text.trim()) throw new UserError('No text found in this file.');
  const chars = text.length;
  const truncated = chars > MAX_DOC_CHARS;
  return { text: truncated ? text.slice(0, MAX_DOC_CHARS) : text, count, unit, chars, truncated };
}

// ---------- Markdown -> DOCX ----------
const xesc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
const FONT = 'Calibri';
const style = (id, name, size, bold, before, after, color) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
  `<w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="${after}"/></w:pPr><w:rPr>${bold ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${size}"/></w:rPr></w:style>`;
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>` +
  '<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  style('Title', 'Title', 40, true, 0, 80, '1F2937') +
  style('Heading1', 'heading 1', 30, true, 240, 80, '1F3A5F') +
  style('Heading2', 'heading 2', 26, true, 200, 60, '1F3A5F') +
  style('Heading3', 'heading 3', 23, true, 160, 40, '374151') +
  '<w:style w:type="table" w:styleId="Grid"><w:name w:val="Grid"/><w:tblPr><w:tblBorders>' +
  ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(e => `<w:${e} w:val="single" w:sz="4" w:color="BFBFBF"/>`).join('') +
  '</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
  '</w:styles>';

function runs(text) {
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
    const bare = url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    const l = label.replace(/\/$/, '');
    return l === url || l === bare || bare.startsWith(l) ? label : `${label} (${url})`;
  });
  const toks = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|(?<![\w*])\*[^*\s][^*]*\*(?!\w)|(?<![\w_])_[^_\s][^_]*_(?!\w))/);
  return toks.filter(Boolean).map(tok => {
    let rpr = '';
    if ((tok.startsWith('**') && tok.endsWith('**')) || (tok.startsWith('__') && tok.endsWith('__'))) { tok = tok.slice(2, -2); rpr = '<w:b/>'; }
    else if (tok.startsWith('`') && tok.endsWith('`')) { tok = tok.slice(1, -1); rpr = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'; }
    else if (tok.length > 2 && '*_'.includes(tok[0]) && tok.at(-1) === tok[0]) { tok = tok.slice(1, -1); rpr = '<w:i/>'; }
    return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${xesc(tok)}</w:t></w:r>`;
  }).join('');
}
const p = (inner, styleId, extra = '') => {
  const ppr = (styleId ? `<w:pStyle w:val="${styleId}"/>` : '') + extra;
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
};

export function markdownToDocx(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const body = []; let i = 0, firstHeading = true;
  const isList = l => /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/.exec(l);
  while (i < lines.length) {
    const line = lines[i], s = line.trim();
    if (!s) { i++; continue; }
    if (s.startsWith('```')) {
      i++; const code = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++;
      for (const c of code) body.push(p(`<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${xesc(c)}</w:t></w:r>`,
        null, '<w:spacing w:after="0"/><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>'));
      continue;
    }
    let m = /^(#{1,6})\s+(.*)$/.exec(s);
    if (m) {
      const lvl = m[1].length, txt = m[2].replace(/#+\s*$/, '').trim();
      const st = lvl === 1 && firstHeading ? 'Title' : `Heading${Math.min(3, lvl)}`;
      firstHeading = false; body.push(p(runs(txt), st)); i++; continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(s)) {
      body.push(p('', null, '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr>')); i++; continue;
    }
    if (s.startsWith('|') && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        if (!/^\|?[\s:|-]+$/.test(lines[i].trim())) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
        i++;
      }
      const ncol = Math.max(...rows.map(r => r.length));
      let tbl = `<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(ncol)}</w:tblGrid>`;
      rows.forEach((r, ri) => {
        tbl += '<w:tr>';
        for (const c of [...r, ...Array(ncol - r.length).fill('')]) {
          tbl += `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${p(runs(ri === 0 && c ? `**${c}**` : c), null, '<w:spacing w:after="40"/>')}</w:tc>`;
        }
        tbl += '</w:tr>';
      });
      body.push(tbl + '</w:tbl>', p('')); continue;
    }
    m = isList(line);
    if (m) {
      const indent = Math.floor(m[1].replace(/\t/g, '    ').length / 2);
      const bullet = /\d/.test(m[2]) ? m[2] : indent === 0 ? '•' : '◦';
      const left = 360 + 360 * indent;
      body.push(p(`<w:r><w:t xml:space="preserve">${xesc(bullet)}</w:t></w:r><w:r><w:tab/></w:r>${runs(m[3])}`, null,
        `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs><w:spacing w:after="40"/><w:ind w:left="${left}" w:hanging="300"/>`));
      i++; continue;
    }
    const para = [s]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\||(\s*)([-*+•]|\d+[.)])\s|-{3,}$)/.test(lines[i].trim())) para.push(lines[i++].trim());
    body.push(p(runs(para.join(' '))));
  }
  const sect = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1008" w:right="1080" w:bottom="1008" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
  const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('') || p('')}${sect}</w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(CT),
    '_rels/.rels': strToU8(RELS),
    'word/_rels/document.xml.rels': strToU8(DOC_RELS),
    'word/document.xml': strToU8(doc),
    'word/styles.xml': strToU8(STYLES),
  });
}
