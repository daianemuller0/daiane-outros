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

async function extrairPdf(buf) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  const paginas = Array.isArray(text) ? text : [String(text || '')];
  return paginas.map((p, i) => ({ n: i + 1, t: limpar(p) })).filter((p) => p.t).map((p) => `[página ${p.n}]\n${p.t}`).join('\n\n');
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
          files.push({ id: o.id, nome: o.nome, topicoId: o.topicoId, chars: (o.texto || '').length, ts: o.ts, url: o.url });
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
    if (!b || !b.aulaId || !b.topicoId || !b.nome || !b.url) return res.status(400).json({ error: 'Pedido inválido' });
    let u;
    try { u = new URL(b.url); } catch (e) { return res.status(400).json({ error: 'Endereço do arquivo inválido' }); }
    if (!/\.blob\.vercel-storage\.com$/.test(u.hostname)) return res.status(400).json({ error: 'O arquivo precisa estar no armazenamento do sistema.' });
    const r = await fetch(u.href);
    if (!r.ok) return res.status(502).json({ error: 'Não consegui ler o arquivo enviado (' + r.status + ').' });
    const buf = Buffer.from(await r.arrayBuffer());
    let texto = await extrair(b.nome, buf);
    if (texto.length < 50) return res.status(422).json({ error: 'Não encontrei texto neste arquivo (se for PDF de imagens escaneadas, não consigo ler).' });
    let cortado = false;
    if (texto.length > MAX_CHARS) { texto = texto.slice(0, MAX_CHARS); cortado = true; }
    const id = 'ap' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const reg = { id, topicoId: String(b.topicoId), nome: String(b.nome), url: u.href, texto, ts: Date.now() };
    await redis(['HSET', key(b.aulaId), id, JSON.stringify(reg)]);
    return res.status(200).json({ ok: true, file: { id, nome: reg.nome, topicoId: reg.topicoId, chars: texto.length, ts: reg.ts, url: reg.url }, cortado });
  } catch (e) {
    res.status(500).json({ error: (e && e.message) || 'Erro ao processar o arquivo' });
  }
};
