const JSZip = require('jszip');
const { redis, isAuthed, readBody } = require('./_lib');

// Material de apoio por tópico (aulas antigas, teoria existente): o arquivo vai ao Blob pelo navegador e este endpoint
// baixa, extrai o texto e guarda no Redis (ttpa:apoio:<aula>), para a IA usar como base do sumário e da teoria.
const MAX_CHARS = 120000;

function limpar(t) {
  return String(t || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+$/g, ''))
    .filter((l) => !/^\s*(Todos os direitos reservados\.?|Prof\.? Ramon Souza)\s*$/i.test(l))
    .join('\n')
    .replace(/[ \t]{3,}/g, '  ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function paginasPdf(buf) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return (Array.isArray(text) ? text : [String(text || '')]).map((p) => limpar(p));
}
async function extrairPdf(buf) {
  return (await paginasPdf(buf)).map((t, i) => (t ? `[página ${i + 1}]\n${t}` : '')).filter(Boolean).join('\n\n');
}

// ---------- arquivos com sumário (aula completa): acha as seções e recorta a do tópico ----------
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const STOP = new Set(['para', 'com', 'das', 'dos', 'uma', 'que', 'nas', 'nos']);
const stems = (x) => norm(x).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => w.slice(0, 6));
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Lê as linhas do sumário ("1.3.6  Criptografia ........ 60") e localiza cada título no corpo do texto.
function secoesDoDocumento(paginas) {
  const sumarioTxt = paginas.slice(0, 6).join('\n');
  const entradas = [];
  const re = /^[ \t]*(\d+(?:\.\d+)*)\.?[ \t]+(.+?)[ \t]*\.{3,}[ \t]*(\d+)[ \t]*$/gm;
  let m;
  while ((m = re.exec(sumarioTxt))) entradas.push({ num: m[1], titulo: m[2].replace(/\s+/g, ' ').trim(), pag: Number(m[3]) });
  if (entradas.length < 5) return null;
  const corpo = paginas.map((t, i) => `\n[página ${i + 1}]\n${t}`).join('');
  let cursor = 0;
  // o corpo começa depois das páginas do sumário (a primeira página cujo número lógico bate com a 1ª entrada)
  const pagInicial = Math.max(1, entradas[0].pag);
  const offPag = (n) => { const k = corpo.indexOf(`\n[página ${n}]\n`); return k < 0 ? 0 : k; };
  cursor = offPag(pagInicial);
  entradas.forEach((e) => {
    const tit = e.titulo.split(/\s+/).slice(0, 4).map(esc).join('\\s+');
    const rx = new RegExp(`(^|\\n)[ \\t]*${esc(e.num)}\\.?[ \\t]+${tit}`, 'i');
    const sub = corpo.slice(cursor);
    const mm = rx.exec(sub);
    if (mm) { e.pos = cursor + mm.index + (mm[1] ? mm[1].length : 0); cursor = e.pos + 1; }
    else e.pos = null;
    e.nivel = e.num.split('.').length;
  });
  const achadas = entradas.filter((e) => e.pos != null);
  if (achadas.length < 5) return null;
  const pagDe = (pos) => { const k = corpo.lastIndexOf('[página ', pos); const mm = /\[página (\d+)\]/.exec(corpo.slice(k, k + 20)); return mm ? Number(mm[1]) : null; };
  achadas.forEach((e, i) => {
    const fim = (achadas.slice(i + 1).find((x) => x.nivel <= e.nivel) || {}).pos;
    e.texto = limpar(corpo.slice(e.pos, fim != null ? fim : corpo.length).replace(/\[página \d+\]/g, ''));
    e.pagIni = pagDe(e.pos); e.pagFim = pagDe(fim != null ? fim - 1 : corpo.length - 1);
  });
  return achadas;
}
function acharSecao(secoes, topicoNome) {
  const tt = stems(topicoNome); if (!tt.length) return null;
  let melhor = null, bs = 0;
  secoes.forEach((e) => {
    const st = stems(e.titulo); if (!st.length) return;
    const hit = tt.filter((w) => st.includes(w)).length;
    const sc = hit / Math.max(tt.length, st.length);
    if (sc > bs || (sc === bs && melhor && e.nivel > melhor.nivel)) { bs = sc; melhor = e; }
  });
  return bs >= 0.6 ? melhor : null;
}
function acharTopicoPorNome(nomeArquivo, topicos) {
  const fw = stems(String(nomeArquivo).replace(/\.[^.]+$/, ''));
  let best = null, bs = 0;
  topicos.forEach((t) => { const sc = stems(t.nome).filter((w) => fw.includes(w)).length; if (sc > bs) { bs = sc; best = t; } });
  return best;
}

async function extrairDocx(buf) {
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file('word/document.xml').async('string');
  const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const paras = xml.split(/<\/w:p>/).map((p) => dec((p.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>/g) || []).map((x) => (x === '<w:tab/>' ? ' ' : x.replace(/<[^>]+>/g, ''))).join('')));
  return limpar(paras.join('\n'));
}

async function extrair(nome, buf) {
  const ext = (String(nome).split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return extrairPdf(buf);
  if (ext === 'docx') return limpar(await extrairDocx(buf));
  if (ext === 'txt' || ext === 'md') return limpar(buf.toString('utf8'));
  throw new Error('Formato não suportado (use PDF, Word .docx ou .txt).');
}

module.exports = async (req, res) => {
  if (!isAuthed(req)) return res.status(401).json({ error: 'Não autenticado' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    const key = (aula) => 'ttpa:apoio:' + String(aula || '').replace(/[^\w-]/g, '');
    if (req.method === 'GET') {
      const raw = (await redis(['HGETALL', key(req.query.aula)])) || [];
      const files = [];
      for (let i = 1; i < raw.length; i += 2) {
        try {
          const o = JSON.parse(raw[i]);
          if (req.query.topico && o.topicoId !== req.query.topico) continue;
          files.push({ id: o.id, nome: o.nome, topicoId: o.topicoId, secao: o.secao || '', chars: (o.texto || '').length, ts: o.ts, url: o.url });
        } catch (e) { /* ignora registro inválido */ }
      }
      return res.status(200).json({ files });
    }
    if (req.method === 'DELETE') {
      await redis(['HDEL', key(req.query.aula), String(req.query.id || '')]);
      return res.status(200).json({ ok: true });
    }
    if (req.method !== 'POST') return res.status(405).end();
    const b = await readBody(req);
    if (!b || !b.aulaId || !b.nome || !b.url || (!b.topicoId && !(b.topicos || []).length)) return res.status(400).json({ error: 'Pedido inválido' });
    let u;
    try { u = new URL(b.url); } catch (e) { return res.status(400).json({ error: 'Endereço do arquivo inválido' }); }
    if (!/\.blob\.vercel-storage\.com$/.test(u.hostname)) return res.status(400).json({ error: 'O arquivo precisa estar no armazenamento do sistema.' });
    const r = await fetch(u.href);
    if (!r.ok) return res.status(502).json({ error: 'Não consegui ler o arquivo enviado (' + r.status + ').' });
    const buf = Buffer.from(await r.arrayBuffer());
    const ext = (String(b.nome).split('.').pop() || '').toLowerCase();
    const topicos = (b.topicos || []).map((t) => ({ id: String(t.id), nome: String(t.nome) }));
    const guardar = async (topicoId, secao, texto) => {
      let t = texto, cortado = false;
      if (t.length > MAX_CHARS) { t = t.slice(0, MAX_CHARS); cortado = true; }
      const id = 'ap' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const reg = { id, topicoId: String(topicoId), nome: String(b.nome), secao: secao || '', url: u.href, texto: t, ts: Date.now() };
      await redis(['HSET', key(b.aulaId), id, JSON.stringify(reg)]);
      return { id, nome: reg.nome, topicoId: reg.topicoId, secao: reg.secao, chars: t.length, ts: reg.ts, url: reg.url, cortado };
    };
    // PDF com sumário (aula completa): recorta a seção de cada tópico
    let secoes = null, paginas = null;
    if (ext === 'pdf') { paginas = await paginasPdf(buf); secoes = secoesDoDocumento(paginas); }
    if (secoes) {
      const alvo = b.topicoId ? topicos.filter((t) => t.id === String(b.topicoId)) : topicos;
      const lista = alvo.length ? alvo : [{ id: String(b.topicoId), nome: String(b.topicoNome || '') }];
      const out = [], semSecao = [];
      for (const t of lista) {
        const sec = acharSecao(secoes, t.nome);
        if (!sec || sec.texto.length < 50) { semSecao.push(t.nome); continue; }
        out.push(await guardar(t.id, `${sec.num} ${sec.titulo} (págs. ${sec.pagIni}–${sec.pagFim})`, sec.texto));
      }
      return res.status(200).json({ ok: true, estrutura: true, secoesNoArquivo: secoes.length, files: out, semSecao });
    }
    // arquivo de um tópico só (sem sumário): vai inteiro para o tópico indicado ou reconhecido pelo nome do arquivo
    let texto = ext === 'pdf' ? paginas.map((t, i) => (t ? `[página ${i + 1}]\n${t}` : '')).filter(Boolean).join('\n\n') : await extrair(b.nome, buf);
    if (texto.length < 50) return res.status(422).json({ error: 'Não encontrei texto neste arquivo (se for PDF de imagens escaneadas, não consigo ler).' });
    let alvoId = b.topicoId ? String(b.topicoId) : null;
    if (!alvoId) { const t = acharTopicoPorNome(b.nome, topicos); if (t) alvoId = t.id; }
    if (!alvoId) return res.status(200).json({ ok: true, estrutura: false, precisaTopico: true, files: [] });
    return res.status(200).json({ ok: true, estrutura: false, files: [await guardar(alvoId, '', texto)] });
  } catch (e) {
    res.status(500).json({ error: (e && e.message) || 'Erro ao processar o arquivo' });
  }
};
