// TI TOTAL — criação dos cadernos no TEC Concursos (etapa 1.3).
// Roda no console da aba do TEC (logada). A configuração vem em window.__TTPA_CFG (gerada pelo sistema).
// Baseado no runbook do handoff (SI02/FD07): bancas FCC=3, CEBRASPE=4, FGV=5, VUNESP=6; filtros de pasta-favoritas;
// criação via view-model da página /questoes/filtrar; mover com /cadernos/multiple-set; total pelo gabarito; link /s/CODIGO.
(async function () {
  const CFG = window.__TTPA_CFG;
  const L = (...a) => console.log('%c[TI TOTAL]', 'color:#0E57C4;font-weight:bold', ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  if (!CFG || !CFG.codigo) { L('Configuração ausente. Copie o script de novo pelo sistema.'); return; }
  const BANCAS = {
    4: { id: 4, nome: 'CEBRASPE (CESPE)', sigla: 'CEBRASPE (CESPE)', url: 'cebraspe', rot: 'CEBRASPE' },
    3: { id: 3, nome: 'FCC', sigla: 'FCC', url: 'fcc', rot: 'FCC' },
    5: { id: 5, nome: 'FGV', sigla: 'FGV', url: 'fgv', rot: 'FGV' },
    6: { id: 6, nome: 'VUNESP', sigla: 'VUNESP', url: 'vunesp', rot: 'VUNESP' },
    7: { id: 7, nome: 'CESGRANRIO', sigla: 'CESGRANRIO', url: 'cesgranrio', rot: 'CESGRANRIO' }, // id real resolvido abaixo
  };
  const MODO = CFG.modo === 'criar' ? 'criar' : CFG.modo === 'verificar' ? 'verificar' : 'simular';
  const KEY = 'ttpa_tec_' + CFG.codigo;
  const salvo = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const grava = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} };

  // ---- requisições (com espera automática no limite 429 do TEC) ----
  async function req(method, path, body, form) {
    for (let t = 0; t < 4; t++) {
      const opt = { method, credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } };
      if (body !== undefined) {
        if (form) { opt.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'; opt.body = body; }
        else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
      }
      const r = await fetch(path, opt);
      if (r.status === 429) { L('Limite do TEC (429). Aguardando 70 segundos…'); await sleep(70000); continue; }
      let d = null; try { d = await r.json(); } catch (e) {}
      return { ok: r.ok, status: r.status, d };
    }
    return { ok: false, status: 429, d: null };
  }
  // conta questões (uma página de até ~100 ids: serve para saber se a banca tem questão)
  async function CNT(filtros) {
    const pairs = [['formato', 'OBJETIVA'], ['universo', ''], ['pagina', '']];
    filtros.forEach((f, i) => { pairs.push(['filtros[' + i + '].id', f.id], ['filtros[' + i + '].tipo', f.tipo]); });
    const body = pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    const r = await req('POST', '/api/questoes/filtros', body, true);
    await sleep(1200);
    return r.ok && r.d && r.d.questoes ? r.d.questoes.length : -1;
  }

  // total EXATO de questões de um filtro (pagina até acabar). Devolve null se a paginação do TEC não for confiável.
  async function CNTX(filtros) {
    const pairs0 = [['formato', 'OBJETIVA'], ['universo', '']];
    filtros.forEach((f, i) => { pairs0.push(['filtros[' + i + '].id', f.id], ['filtros[' + i + '].tipo', f.tipo]); });
    const pagina = async (pg) => {
      const pairs = pairs0.concat([['pagina', pg]]);
      const body = pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
      const r1 = await req('POST', '/api/questoes/filtros', body, true); await sleep(1200);
      return r1.ok && r1.d && Array.isArray(r1.d.questoes) ? r1.d.questoes : null;
    };
    const p1 = await pagina(''); if (!p1) return null;
    if (p1.length < 100) return p1.length;
    let total = p1.length; const vistos = new Set(p1.map((q) => JSON.stringify(q)));
    for (let pg = 2; pg <= 40; pg++) {
      const pp = await pagina(String(pg)); if (!pp) return null;
      if (!pp.length) return total;
      if (pp.every((q) => vistos.has(JSON.stringify(q)))) return null;   // paginação não funcionou
      pp.forEach((q) => vistos.add(JSON.stringify(q))); total += pp.length;
    }
    return null;
  }

  // ---- cadernos que JÁ existem no TEC (nunca criar de novo) ----
  const nn = (s) => norm(s).replace(/[–—]/g, '-').replace(/\s+/g, ' ');
  // chave do caderno: tópico (nº) ou geral/integradas + banca. Assim o nome do tópico pode estar abreviado no TEC.
  function chave(nome) {
    const n = nn(nome).replace(new RegExp('^ti total - ' + nn(CFG.codigo) + ' - '), '');
    const b = /\((cebraspe(?: \(cespe\))?|fcc|fgv|vunesp|cesgranrio)\)\s*$/.exec(n); const banca = b ? b[1].replace(/ \(cespe\)/, '') : '';
    const na = nn(CFG.nomeAula || 'geral da aula');
    if (n.startsWith(na) && !/^\d+\s*-/.test(n)) return 'geral|' + banca;
    if (/^geral da aula/.test(n)) return 'geral|' + banca;
    if (/^questoes integradas/.test(n)) return 'integradas|' + banca;
    const m = /^(\d+)\s*-/.exec(n); return m ? 't' + m[1] + '|' + banca : 'outro|' + n;
  }
  async function listaExistentes() {
    const out = new Map(); const pref = nn('TI TOTAL - ' + CFG.codigo + ' - ');
    const dest = String(CFG.pastaDestino || '').replace(/\D/g, '') || ((/\/questoes\/pastas\/(\d+)/.exec(location.pathname) || [])[1] || '');
    const add = (id, nome) => { if (id != null && String(id) !== dest && typeof nome === 'string' && nn(nome).startsWith(pref)) out.set(nn(nome), { id: String(id), nome: nome.trim() }); };   // a própria pasta não é caderno
    // cadernos que o sistema já conhece (resultado importado): valem só se o TEC não os mostrou agora (nunca sobrepõem o que foi lido do TEC)
    const conhecidos = (CFG.jaExistem || []).filter((c) => c && c.id != null && String(c.id) !== dest);
    const varre = (o, d, vistos) => {
      if (!o || typeof o !== 'object' || d > 6 || vistos.has(o)) return; vistos.add(o);
      if (!Array.isArray(o)) { const nome = o.nome || o.titulo || o.nomeCaderno; if (o.id != null && nome) add(o.id, nome); }
      for (const k of Object.keys(o)) varre(o[k], d + 1, vistos);
    };
    const urls = [];
    if (dest) urls.push('/api/pastas/' + dest + '/cadernos', '/api/pastas/' + dest, '/api/cadernos?pasta=' + dest, '/api/pastas/' + dest + '/conteudo');
    urls.push('/api/cadernos', '/api/pastas-cadernos', '/api/cadernos/recentes');
    for (const u of urls) { try { const r1 = await req('GET', u); if (r1.ok && r1.d) varre(r1.d, 0, new Set()); } catch (e) {} await sleep(300); }
    const doms = [];
    if (/\/questoes\/pastas\//.test(location.pathname)) doms.push(document);
    if (dest) { try { const h = await fetch('/questoes/pastas/' + dest, { credentials: 'include' }); if (h.ok) doms.push(new DOMParser().parseFromString(await h.text(), 'text/html')); } catch (e) {} }
    for (const dm of doms) dm.querySelectorAll('a[href*="/questoes/cadernos/"]').forEach((a) => { const m = /\/questoes\/cadernos\/(\d+)/.exec(a.getAttribute('href') || ''); if (m && m[1] !== dest) add(m[1], a.textContent); });
    conhecidos.forEach((c) => { const k = nn(c.nome); if (!out.has(k) && typeof c.nome === 'string' && nn(c.nome).startsWith(pref)) out.set(k, { id: String(c.id), nome: String(c.nome).trim() }); });
    return out;
  }

  try {
    L('Modo:', MODO === 'criar' ? 'CRIAÇÃO' : MODO === 'verificar' ? 'VERIFICAÇÃO (só lê, não cria)' : 'SIMULAÇÃO (não cria nada)', '· aula', CFG.codigo);
    // ---- 1) pastas-favoritas de cada tópico ----
    const pr = await req('GET', '/api/pastas-favoritas');
    const pastas = (pr.d && pr.d.pastas) || [];
    if (!pastas.length) { L('Não consegui listar as pastas de favoritas. Confirme que está logada no TEC.'); return; }
    const reCod = new RegExp('^\\s*' + CFG.codigo + '\\D*?(\\d+)', 'i');
    const topicos = CFG.topicos.map((t) => {
      let p = CFG.pastasFav && CFG.pastasFav[t.n] ? pastas.find((x) => String(x.id) === String(CFG.pastasFav[t.n])) : null;
      if (!p) p = pastas.find((x) => { const m = reCod.exec(x.nome || ''); return m && Number(m[1]) === t.n; });
      if (!p) p = pastas.find((x) => norm(x.nome).includes(norm(t.nome).slice(0, 14)));
      if (!p && CFG.topicos.length === 1) {   // aula de um tópico só: a pasta de favoritas é a que começa com o código da aula (ex.: "FD10 - DTL")
        const doCod = pastas.filter((x) => new RegExp('^\\s*' + CFG.codigo + '(\\b|\\D)', 'i').test(x.nome || '') && !/integrad/i.test(x.nome || ''));
        if (doCod.length === 1) p = doCod[0]; else if (doCod.length > 1) L('Mais de uma pasta de favoritas começa com', CFG.codigo, ':', doCod.map((x) => x.nome + ' (' + x.id + ')').join(' | '), '→ informe o ID da certa no sistema.');
      }
      return { ...t, pasta: p || null };
    });
    console.table(topicos.map((t) => ({ tópico: t.n + ' ' + t.nome, pasta: t.pasta ? t.pasta.nome + ' (' + t.pasta.id + ')' : '— NÃO ENCONTRADA —' })));
    if (topicos.some((t) => !t.pasta)) { L('Alguma pasta de favoritas não foi encontrada. No sistema, informe o ID dela e copie o script de novo.'); return; }
    const favIds = topicos.map((t) => String(t.pasta.id));
    let bancas = (CFG.bancas || [4, 3, 5]).filter((b) => BANCAS[b]);
    if (bancas.includes(7)) {
      // CESGRANRIO: id informado no sistema ou detectado na página do TEC
      let idc = String(CFG.idCesgranrio || '').replace(/\D/g, '');
      if (!idc) {
        // 1) varre o estado da página (qualquer campo de texto que seja CESGRANRIO, com um id numérico ao lado)
        try {
          const raizes = [];
          document.querySelectorAll('.ng-scope, [ng-controller], [ng-app]').forEach((n) => { try { const sc = angular.element(n).scope(); if (sc) raizes.push(sc); } catch (e) {} });
          const vistos = new Set();
          const ehCes = (v) => typeof v === 'string' && /^\s*cesgranrio\s*$/i.test(v.replace(/\(.*\)/, ''));
          const busca = (o, d) => {
            if (!o || typeof o !== 'object' || d > 6 || vistos.has(o)) return null; vistos.add(o);
            if (!Array.isArray(o)) {
              const temNome = Object.keys(o).some((k) => k[0] !== '$' && ehCes(o[k]));
              if (temNome) { const idk = ['id', 'idBanca', 'codigo', 'valor', 'value'].find((k) => o[k] != null && /^\d+$/.test(String(o[k]))); if (idk) return o[idk]; }
            }
            for (const k of Object.keys(o)) { if (k[0] === '$') continue; let r; try { r = busca(o[k], d + 1); } catch (e) { r = null; } if (r != null) return r; }
            return null;
          };
          for (const r0 of raizes) { const f = busca(r0, 0); if (f != null) { idc = String(f); break; } }
        } catch (e) {}
      }
      if (!idc) {
        // 2) varre a página (opções/itens com o texto CESGRANRIO e um número em value, id ou data-*)
        try {
          const els = Array.from(document.querySelectorAll('option, label, li, a, span, div')).filter((n) => n.children.length < 3 && /^\s*cesgranrio\s*$/i.test(n.textContent || ''));
          for (const n of els) {
            for (let x = n, i = 0; x && i < 3 && !idc; x = x.parentElement, i++) {
              const cand = [x.value, x.getAttribute && x.getAttribute('data-id'), x.getAttribute && x.getAttribute('data-value'), x.getAttribute && x.getAttribute('value'), x.id].concat(Array.from((x.querySelector && x.querySelector('input')) ? [x.querySelector('input').value] : []));
              const ok = cand.find((v) => v != null && /^\d{1,4}$/.test(String(v)));
              if (ok) idc = String(ok);
            }
            if (idc) break;
          }
        } catch (e) {}
      }
      if (idc) { BANCAS[idc] = Object.assign({}, BANCAS[7], { id: Number(idc) }); bancas = bancas.map((b) => (b === 7 ? Number(idc) : b)); L('CESGRANRIO = banca', idc); }
      else { bancas = bancas.filter((b) => b !== 7); L('⚠️ CESGRANRIO IGNORADA: não achei o código da banca no TEC. As questões dela ficam fora dos cadernos por banca. Informe o número no campo CESGRANRIO do sistema e copie o script de novo.'); try { alert('ATENÇÃO: não achei o código da CESGRANRIO no TEC.\nOs cadernos dessa banca NÃO serão criados.\nInforme o número no campo CESGRANRIO do sistema, copie o script de novo e rode.'); } catch (e) {} }
    }

    // ---- 2) plano (só bancas com questões) ----
    const plano = [];
    const mk = (nome, fav, banca, rotulo) => ({ nome, favIds: fav, bancaId: banca, rotulo });
    const LIMPEZA = CFG.limpeza === false ? [] : [{ id: 'REMOVER_ANULADAS', nome: 'Remover questões anuladas' }, { id: 'REMOVER_DESATUALIZADAS', nome: 'Remover questões desatualizadas' }];
    const filtroDe = (fav, banca) => fav.map((id) => ({ id, tipo: 'PASTA_FAVORITAS' })).concat(banca ? [{ id: String(banca), tipo: 'BANCA' }] : []).concat(LIMPEZA.map((f) => ({ id: f.id, tipo: 'FILTRO_QUESTAO' })));
    // Aula de UM tópico só: o caderno do tópico seria igual ao geral da aula, então só o geral (e por banca) é criado.
    // Conta só os tópicos que TÊM questões no TEC (um tópico vazio/sobrando no cadastro não pode mudar o resultado).
    const comQuestoes = [];
    for (const t of topicos) { try { if ((await CNT(filtroDe([String(t.pasta.id)], null))) > 0) comQuestoes.push(t); } catch (e) { comQuestoes.push(t); } }
    const soGeral = comQuestoes.length <= 1;
    if (soGeral) L('Aula com um único tópico (com questões):', comQuestoes[0] ? comQuestoes[0].nome : '-', '→ crio só o caderno GERAL da aula e os por banca (sem caderno separado do tópico).');
    for (const t of (soGeral ? [] : topicos)) {
      const fav = [String(t.pasta.id)];
      const base = 'TI TOTAL - ' + CFG.codigo + ' - ' + t.n + ' - ' + t.nome;
      const tot = await CNT(filtroDe(fav, null));
      if (tot === 0) { L('Tópico sem questões, ignorado:', t.nome); continue; }
      plano.push({ ...mk(base, fav, null, t.n + ' ' + t.nome + ' · geral'), qtd: tot });
      for (const b of bancas) {
        const c = await CNT(filtroDe(fav, b));
        if (c > 0) plano.push({ ...mk(base + ' (' + BANCAS[b].rot + ')', fav, b, t.n + ' ' + t.nome + ' · ' + BANCAS[b].rot), qtd: c });
        else L('Sem questões', BANCAS[b].rot, 'em', t.nome, '→ ignorado');
      }
    }
    const baseAula = 'TI TOTAL - ' + CFG.codigo + ' - ' + (CFG.nomeAula || 'Geral da aula');   // padrão SI02: o caderno geral leva o nome da aula
    const totAula = await CNT(filtroDe(favIds, null));
    plano.push({ ...mk(baseAula, favIds, null, 'Geral da aula'), qtd: totAula });
    let somaBancas = 0;
    for (const b of bancas) {
      const c = await CNT(filtroDe(favIds, b));
      if (c > 0) { somaBancas += c; plano.push({ ...mk(baseAula + ' (' + BANCAS[b].rot + ')', favIds, b, 'Geral da aula · ' + BANCAS[b].rot), qtd: c }); }
    }
    if (totAula != null && somaBancas !== totAula) L('CONFERÊNCIA: o geral tem', totAula, 'questões e a soma dos cadernos por banca é', somaBancas, '→', totAula - somaBancas, 'questão(ões) são de bancas fora da lista marcada (ex.: IBFC, outras). Elas ficam só no caderno GERAL.');
    if (CFG.integradas) {
      const pi = pastas.find((x) => norm(x.nome).includes('integrad') && norm(x.nome).includes(norm(CFG.codigo)));
      if (!pi) L('Pasta de favoritas "integradas" da aula não encontrada: cadernos de integradas ignorados.');
      else for (const b of [null].concat(bancas)) {   // integradas: geral + por banca
        const c = await CNT(filtroDe([String(pi.id)], b));
        if (c > 0) plano.push({ ...mk('TI TOTAL - ' + CFG.codigo + ' - Questões integradas' + (b ? ' (' + BANCAS[b].rot + ')' : ''), [String(pi.id)], b, 'Integradas · ' + (b ? BANCAS[b].rot : 'geral')), qtd: c });
      }
    }
    // ---- 2b) o que já existe no TEC ----
    const existentes = await listaExistentes();
    const porChave = new Map(); existentes.forEach((v) => { const k = chave(v.nome); if (!porChave.has(k)) porChave.set(k, []); porChave.get(k).push(v); });
    plano.forEach((p) => { const e = porChave.get(chave(p.nome)); if (e && e.length) { p.existe = e[0].id; p.existeNome = e[0].nome; } });
    const chavesPlano = new Set(plano.map((p) => chave(p.nome)));
    const sobrando = [];
    porChave.forEach((arr, k) => { if (!chavesPlano.has(k)) arr.forEach((v) => sobrando.push(v.nome + ' (fora do plano)')); else arr.slice(1).forEach((v) => sobrando.push(v.nome + ' (DUPLICADO)')); });
    const novos = plano.filter((p) => !p.existe);
    if (MODO !== 'simular') {
      L('Conferindo o total exato de cada caderno que já existe (pode levar alguns minutos)…');
      for (const p of plano) { if (!p.existe) continue; try { p.esperadoExato = await CNTX(filtroDe(p.favIds, p.bancaId)); } catch (e) { p.esperadoExato = null; } }
    }
    console.table(plano.map((p) => ({ caderno: p.nome, 'questões (1ª página)': p.qtd == null ? '—' : p.qtd, 'já existe no TEC': p.existe ? 'SIM · ' + p.existeNome : 'não' })));
    L('Já existem no TEC:', plano.length - novos.length, '· faltam criar:', novos.length, '· do plano:', plano.length);
    if (sobrando.length) L('Sobrando no TEC (confira, pode ser duplicado ou teste):', sobrando.join(' | '));
    if (!existentes.size) L('ATENÇÃO: não consegui ver nenhum caderno existente de', CFG.codigo, '. Se já criou cadernos, abra a pasta da aula (tecconcursos.com.br/questoes/pastas/ID) e rode o script nela.');
    if (MODO === 'simular') { L('SIMULAÇÃO concluída. Nada foi criado. Para criar só o que falta, copie o script de CRIAÇÃO no sistema.'); return; }
    const jaReg = salvo().itens || {};
    const pendentes = novos.filter((p) => !jaReg[p.nome]);
    if (novos.length - pendentes.length) L('Já criados em rodadas anteriores (registro do navegador):', novos.length - pendentes.length);
    if (MODO === 'criar' && pendentes.length) {
      if (!existentes.size && !confirm('ATENÇÃO: não consegui ver os cadernos que já existem de ' + CFG.codigo + '.\nSe você já criou cadernos desta aula no TEC, CANCELE (abra a pasta da aula e rode o script lá).\nContinuar mesmo assim e criar tudo?')) { L('Cancelado por segurança (não consegui verificar os existentes).'); return; }
      if (!confirm('Já existem ' + (plano.length - pendentes.length) + ' cadernos. Criar os ' + pendentes.length + ' que faltam no TEC para ' + CFG.codigo + '?\n' + pendentes.map((p) => '• ' + p.nome).join('\n') + '\nPode levar alguns minutos. Não feche esta aba.')) { L('Cancelado.'); return; }
    } else if (MODO === 'criar') L('Todos os cadernos do plano já existem. Nada a criar; só vou conferir e gerar o resultado.');

    // ---- 3) criação: envia o mesmo formulário do TEC (POST /questoes/filtrar) por trás dos panos, sem trocar de página ----
    async function criaPorForm(p) {
      const pairs = [['caderno', ''], ['universo', ''], ['formato', 'OBJETIVA'], ['formaEscolherQuestoes', 'ALEATORIA']];
      filtroDe(p.favIds, p.bancaId).forEach((f, i) => pairs.push(['filtros[' + i + '].tipo', f.tipo], ['filtros[' + i + '].id', f.id]));
      pairs.push(['nomeCaderno', p.nome], ['pastaDestino', String(CFG.pastaDestino || '0')], ['abrirEmModoCurso', 'false'], ['totalQuestoes', '']);
      const body = pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
      for (let t = 0; t < 3; t++) {
        const r1 = await fetch('/questoes/filtrar', { method: 'POST', credentials: 'include', redirect: 'follow', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
        if (r1.status === 429) { L('Limite do TEC (429). Aguardando 70 segundos…'); await sleep(70000); continue; }
        const m = /\/questoes\/cadernos\/(\d+)/.exec(r1.url || ''); return m ? m[1] : null;
      }
      return null;
    }
    const progresso = salvo(); progresso.itens = progresso.itens || {};
    if (MODO === 'verificar') progresso.itens = {};
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i];
      if (p.existe) { if (!progresso.itens[p.nome]) progresso.itens[p.nome] = { id: p.existe, rotulo: p.rotulo, existente: true }; grava(progresso); continue; }
      if (MODO === 'verificar') continue;
      if (progresso.itens[p.nome]) { L('Já criado, pulando:', p.nome); continue; }
      const id = await criaPorForm(p);
      if (!id) { L('Não consegui confirmar a criação de', p.nome, '. Parei. Confira no TEC e rode de novo (ele pula o que já foi criado).'); return; }
      progresso.itens[p.nome] = { id, rotulo: p.rotulo, naPasta: !!CFG.pastaDestino }; grava(progresso);
      L('Criado (' + (i + 1) + '/' + plano.length + '):', p.nome, '→', id);
      await sleep(6500);   // o TEC descarta criações muito rápidas
    }

    // ---- 4) mover para a pasta da aula ----
    const ids = Object.values(progresso.itens).filter((x) => !x.existente && !x.naPasta).map((x) => Number(x.id));
    if (MODO === 'verificar' || !ids.length) L('Nenhum caderno novo para mover.');
    else if (CFG.pastaDestino) {
      try {
        const TEC = angular.element(document.querySelector('.ng-scope')).injector().get('tec');
        for (let i = 0; i < ids.length; i += 20) { await TEC.apiPost('/cadernos/multiple-set', { cadernos: ids.slice(i, i + 20), pastaDestino: Number(CFG.pastaDestino), subpastaDestino: null }); await sleep(1500); }
        L('Cadernos movidos para a pasta', CFG.pastaDestino);
      } catch (e) { L('Não consegui mover', ids.length, 'caderno(s) criados antes: mova-os à mão para a pasta', CFG.pastaDestino, '(ids:', ids.join(', ') + ')'); }
    } else L('Sem ID de pasta de destino: os cadernos ficaram em "Sem classificação".');

    // ---- 5) total exato (gabarito) e link de compartilhamento ----
    const resultados = [];
    for (const p of plano) {
      const it = progresso.itens[p.nome]; if (!it) continue;
      const g = await req('GET', '/api/cadernos/' + it.id + '/gabarito?pagina=1'); await sleep(1000);
      const s = await req('POST', '/api/cadernos/' + it.id + '/compartilhamento', {}); await sleep(1000);
      const link = s.d && s.d.links && s.d.links[0] ? s.d.links[0] : '';
      const total = g.d ? g.d.resultCount : null;
      const esperado = p.esperadoExato != null ? p.esperadoExato : (p.qtd != null && p.qtd < 100 ? p.qtd : null);   // exato quando a paginação do TEC funciona; senão só até 100
      resultados.push({ nome: p.nome, rotulo: p.rotulo, id: it.id, total, esperado, confere: esperado == null || total == null ? null : total === esperado, link });
    }
    console.table(resultados);
    const difere = resultados.filter((r) => r.confere === false);
    if (difere.length) {
      L('ATENÇÃO: ' + difere.length + ' caderno(s) com quantidade DIFERENTE do que o TEC devolve hoje para a mesma pasta e banca (provavelmente desatualizados):');
      difere.forEach((r) => L(' •', r.nome, '→ está com', r.total, 'mas o esperado é', r.esperado, '(id', r.id + ')'));
      L('Para corrigir: apague esses cadernos no TEC e rode o script de CRIAÇÃO (ele só cria o que faltar).');
    } else L('Nenhum caderno com quantidade diferente do esperado.');
    const semComp = resultados.filter((r) => r.confere == null).length;
    if (semComp) L(semComp, 'caderno(s) sem como comparar (sem total esperado).');
    if (MODO === 'verificar') L('VERIFICAÇÃO: existem', plano.length - novos.length, 'de', plano.length, 'cadernos do plano.', novos.length ? 'FALTAM: ' + novos.map((p) => p.nome).join(' | ') : 'Nenhum falta.');
    const out = JSON.stringify({ ttpa: 1, codigo: CFG.codigo, geradoEm: Date.now(), cadernos: resultados, conferencia: { totAula, somaBancas } });
    try { if (typeof copy === 'function') copy(out); } catch (e) {}
    L('PRONTO. O resultado foi copiado. Cole na etapa 1.3 do sistema ("Colar resultado do TEC"). Se não copiou, rode: copy(window.__TTPA_RESULTADO)');
    window.__TTPA_RESULTADO = out;
  } catch (e) { L('ERRO:', e && e.message ? e.message : e); }
})();
