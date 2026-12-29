// Biblioteca de Anúncios da Meta: tela da administração e referências no portal do cliente.
// A API oficial da Meta não entrega anúncios comuns veiculados só no Brasil, e a Meta proíbe a
// coleta automática fora da API. Por isso a busca abre na página oficial, a pessoa copia o
// resultado e cola aqui. Este arquivo nunca acessa a Meta sozinho.
(() => {
  // Lê o texto copiado da página de resultados (português ou inglês), na ordem em que aparece.
  const MES = {jan:1, fev:2, feb:2, mar:3, abr:4, apr:4, mai:5, may:5, jun:6, jul:7, ago:8, aug:8, set:9, sep:9, out:10, oct:10, nov:11, dez:12, dec:12};
  function lerData(t) {
    const br = t.match(/(\d{1,2})\s*(?:de\s+)?([a-zç]{3,9})\.?,?\s*(?:de\s+)?(\d{4})/i), en = t.match(/([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/i);
    const [d, m, a] = br ? [br[1], br[2], br[3]] : en ? [en[2], en[1], en[3]] : [];
    const mes = m && MES[m.slice(0, 3).toLowerCase()];
    if (!mes || +d < 1 || +d > new Date(+a, mes, 0).getDate()) return null;
    return `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  function lerColagem(bruto) {
    const partes = String(bruto).replace(/[\u200b-\u200f\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ')
      .split(/(?:Identificação da biblioteca|ID da biblioteca|Library ID)\s*:?\s*(\d{5,25})/i);
    const vistos = new Set(), out = [];
    for (let i = 1; i < partes.length; i += 2) {
      const id = partes[i], linhas = partes[i + 1].split('\n').map(x => x.trim()).filter(Boolean), bloco = linhas.join('\n');
      if (vistos.has(id)) continue;
      vistos.add(id);
      const ini = linhas.find(x => /veiculação iniciada|começou a ser veiculad|started running/i.test(x));
      const n = bloco.match(/(\d[\d.,]*)\s+(?:anúncios usam|ads use)/i);
      const p = linhas.findIndex(x => /^(patrocinado|sponsored)$/i.test(x));
      const texto = p < 0 ? [] : linhas.slice(p + 1);
      const fim = texto.findIndex(x => /^(ativo|inativo|active|inactive)$/i.test(x)); // início do próximo anúncio
      out.push({anuncio_id: id, anunciante: (p > 0 ? linhas[p - 1] : '').slice(0, 200), inicio: ini ? lerData(ini) : null,
        variacoes: n ? Math.max(1, Number(n[1].replace(/\D/g, ''))) : 1, texto: (fim < 0 ? texto : texto.slice(0, fim)).join(' ').slice(0, 280),
        poucas: /(contagem baixa de|baixa contagem de|poucas|baixo número de) impressões|low impression count/i.test(bloco), posicao: out.length + 1});
    }
    return out;
  }
  const dias = a => a.inicio ? Math.max(0, Math.round((Date.parse(a.conferido_em) - Date.parse(a.inicio)) / 864e5)) : null;
  // Três sinais indiretos. Nenhum deles é resultado: a Meta não mostra vendas, gasto nem impressões.
  function sinais(a) {
    const d = dias(a);
    return [[a.posicao && a.posicao <= 10, `${a.posicao}º lugar na busca por impressões`], [d !== null && d >= 30, `no ar há ${d} dias`], [a.variacoes >= 3, `${a.variacoes} anúncios com o mesmo criativo`]].filter(x => x[0]).map(x => x[1]);
  }
  window.LB_BIBLIOTECA = {lerColagem, sinais, dias};
  if (!window.LB_CONFIG || !window.LB_NUVEM) return;

  const {sb, idEmpresa} = window.LB_NUVEM;
  const ok = r => { if (r.error) throw r.error; return r.data; };
  const novo = () => ({chave: null, carregando: null, buscas: [], anuncios: [], termos: [], achados: null, busca: '', erro: '', aviso: ''});
  let B = novo();
  const hoje = () => hojeISO();
  const url = q => 'https://www.facebook.com/ads/library/?' + new URLSearchParams({active_status: 'active', ad_type: 'all', country: 'BR', is_targeted_country: 'false', media_type: 'all', q: q.termo,
    search_type: q.tipo === 'concorrente' ? 'keyword_exact_phrase' : 'keyword_unordered', 'sort_data[direction]': 'desc', 'sort_data[mode]': 'total_impressions'});
  const urlAnuncio = id => 'https://www.facebook.com/ads/library/?id=' + encodeURIComponent(id);
  const naTela = () => S.sessao && (S.area === 'cliente' ? S.aba === 'mercado' : location.hash === '#biblioteca');
  const redesenhar = () => { if (naTela()) render(); };

  // Os dados pertencem a uma sessão e a uma empresa. Trocar qualquer uma descarta o que estava na memória.
  function garantir(cli) {
    if (B.sessao !== S || B.cli !== cli) B = {...novo(), sessao: S, cli};
    if (B.carregando || !cli) return;
    const alvo = B, empresa = idEmpresa(cli), admin = S.perfil === 'admin';
    B.carregando = (async () => {
      const [a, q, n] = await Promise.all([
        sb.from('biblioteca_anuncios').select('id,anuncio_id,anunciante,texto,busca,inicio,variacoes,posicao,conferido_em,nota,no_portal').eq('client_id', empresa).limit(1000),
        admin ? sb.from('biblioteca_buscas').select('id,tipo,termo').eq('client_id', empresa).order('criado_em') : {data: []},
        admin ? sb.from('nichos').select('termos').eq('client_id', empresa).maybeSingle() : {data: null} // palavras já cadastradas em "assuntos em alta"
      ]);
      alvo.anuncios = ok(a); alvo.buscas = ok(q); alvo.termos = n.data?.termos || [];
      alvo.pronto = true; alvo.erro = '';
    })().catch(e => { console.error('biblioteca', e.code, e.message); alvo.erro = 'Não foi possível carregar a Biblioteca. Recarregue a página.'; }).finally(() => { if (B === alvo) redesenhar(); });
  }
  async function gravar(fn, aviso = '') {
    const alvo = B;
    alvo.erro = alvo.aviso = '';
    try { await fn(alvo); alvo.aviso = aviso; } catch (e) {
      console.error('biblioteca', e.code, e.message);
      alvo.erro = e.code === '23505' ? 'Isso já está cadastrado para este cliente.' : 'Não foi salvo. Confira sua conexão e tente de novo.';
    }
    if (B === alvo) redesenhar();
  }

  const forca = a => { const n = sinais(a).length; return n === 3 ? ['ok', 'Sinal forte'] : n === 2 ? ['ok', 'Bom sinal'] : n === 1 ? ['warn', 'Sinal fraco'] : ['neu', 'Sem sinal']; };
  const ordenar = l => [...l].sort((a, b) => sinais(b).length - sinais(a).length || (dias(b) ?? -1) - (dias(a) ?? -1));
  const cartao = (a, admin) => {
    const [k, t] = forca(a), s = sinais(a);
    return `<div class="card" data-anuncio="${esc(a.anuncio_id)}"><div class="between"><b>${esc(a.anunciante)}</b><span class="pill ${k}">${t}</span></div>
      ${a.texto ? `<div style="margin-top:6px;overflow-wrap:anywhere">${esc(a.texto)}</div>` : ''}
      <div class="muted" style="margin-top:6px">${s.length ? esc(s.join(' · ')) : 'Nenhum dos três sinais apareceu.'}</div>
      <div class="muted">${a.inicio ? 'Início em ' + dataBR(a.inicio) + ' · ' : ''}Conferido em ${dataBR(a.conferido_em)}${admin && a.busca ? ' · Busca: ' + esc(a.busca) : ''}</div>
      ${admin ? `<label style="display:grid;gap:4px;margin-top:8px">O que aproveitar (o cliente lê, se estiver no portal)<textarea data-bib-nota="${a.id}" rows="2" maxlength="500">${esc(a.nota)}</textarea></label>` : a.nota ? `<div style="margin-top:8px"><b>O que aproveitar:</b> ${esc(a.nota)}</div>` : ''}
      <div class="row" style="margin-top:10px;align-items:center"><a href="${urlAnuncio(a.anuncio_id)}" target="_blank" rel="noopener">Ver o anúncio na Meta</a>
      ${admin ? `<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-bib-portal="${a.id}" ${a.no_portal ? 'checked' : ''}> Mostrar no portal</label><button class="sec" data-bib="tirar" data-v="${a.id}">Remover</button>` : ''}</div></div>`;
  };
  const AVISO = 'A Meta não mostra vendas, gasto nem número de impressões de anúncios comuns no Brasil. Os sinais são indiretos: lugar na busca por impressões, tempo no ar e quantos anúncios repetem o criativo.';

  function vBiblioteca() {
    const lista = ativos();
    if (!lista.length) return '<div class="card muted">Cadastre um cliente na Central de clientes para começar.</div>';
    if (!lista.some(c => c.id === S.cli)) S.cli = lista[0].id;
    garantir(S.cli);
    const c = lista.find(x => x.id === S.cli);
    const termos = [...B.buscas, ...B.termos.filter(t => !B.buscas.some(b => b.tipo === 'nicho' && b.termo.toLowerCase() === t.toLowerCase())).map(termo => ({tipo: 'nicho', termo}))];
    const linha = q => `<div class="between" style="padding:8px 0;border-bottom:1px solid var(--line)"><span>${esc(q.termo)} <span class="muted">${q.tipo === 'nicho' ? 'nicho' : 'concorrente'}</span></span>
      <span class="row" style="align-items:center"><a href="${esc(url(q))}" target="_blank" rel="noopener" data-bib-abrir="${esc(q.termo)}">Abrir na Biblioteca</a>${q.id ? `<button class="sec" data-bib="apagar-busca" data-v="${q.id}">Remover</button>` : ''}</span></div>`;
    const achados = B.achados && `<form data-bib-form="guardar"><div class="muted">${B.achados.length} anúncio(s) encontrado(s) no texto, na ordem da busca. Marque os que quer guardar.</div>
      <div style="max-height:360px;overflow:auto;margin:8px 0">${B.achados.map((a, i) => `<label style="display:flex;gap:8px;padding:8px 0;border-bottom:1px solid var(--line)"><input type="checkbox" name="a" value="${i}" ${i < 10 && !a.poucas ? 'checked' : ''}>
        <span><b>${a.posicao}º ${esc(a.anunciante || 'Anunciante não identificado')}</b>${a.poucas ? ' <span class="pill warn">Poucas impressões</span>' : ''}<br><span class="muted">${esc(sinais(a).slice(a.posicao <= 10 ? 1 : 0).join(' · ') || (a.inicio ? 'Início em ' + dataBR(a.inicio) : 'Data de início não encontrada'))}</span></span></label>`).join('')}</div>
      <div class="row"><button type="submit">Guardar marcados</button><button type="button" class="sec" data-bib="descartar">Descartar</button></div></form>`;
    return `<div class="row"><label>Cliente <select data-bib-cli>${lista.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label><span class="muted">${esc(c.seg)} · ${esc(c.cidade)}</span></div>
    ${B.erro ? `<div class="banner" role="alert">${esc(B.erro)}</div>` : ''}${B.aviso ? `<div class="info" role="status">${esc(B.aviso)}</div>` : ''}
    <div class="info">${AVISO}</div>
    <div class="grid2">
      <div class="card"><h3>1. Buscar na Meta</h3><div class="muted">Abre a página oficial já no Brasil, só com anúncios ativos e ordenada por impressões.</div>
        ${termos.map(linha).join('') || `<div class="muted" style="margin-top:8px">${B.pronto ? 'Nenhuma busca ainda.' : B.erro ? '' : 'Carregando…'}</div>`}
        <form data-bib-form="busca" class="row" style="margin-top:10px"><label>Palavra ou nome <input name="termo" minlength="2" maxlength="100" required></label>
          <label>Tipo <select name="tipo"><option value="nicho">Nicho</option><option value="concorrente">Concorrente</option></select></label><button type="submit">Adicionar</button></form></div>
      <div class="card"><h3>2. Trazer os anúncios</h3>${achados || `<div class="muted">Na página da Meta, role até onde quiser, selecione tudo (Ctrl+A), copie (Ctrl+C) e cole aqui.</div>
        <form data-bib-form="ler" style="display:grid;gap:8px;margin-top:8px"><label style="display:grid;gap:4px">Busca usada <input name="busca" maxlength="100" list="bib-termos" value="${esc(B.busca)}"></label><datalist id="bib-termos">${termos.map(t => `<option value="${esc(t.termo)}">`).join('')}</datalist>
        <label style="display:grid;gap:4px">Texto copiado <textarea name="texto" rows="5" required></textarea></label><div class="row"><button type="submit">Ler anúncios</button></div></form>`}</div>
    </div>
    <div class="sec-title"><h3>Anúncios guardados</h3><span class="muted">${B.anuncios.length} · do sinal mais forte para o mais fraco</span></div>
    ${B.anuncios.length ? `<div class="grid2">${ordenar(B.anuncios).map(a => cartao(a, true)).join('')}</div>` : `<div class="card muted">${B.pronto ? 'Nenhum anúncio guardado para este cliente.' : B.erro ? '' : 'Carregando…'}</div>`}`;
  }

  NAV.find(g => g[0] === 'Inteligência')[2].push(['biblioteca', 'Biblioteca de anúncios']);
  TITULOS.biblioteca = 'Biblioteca de anúncios';
  VIEWS.biblioteca = vBiblioteca;
  // Portal do cliente: aparece em Inteligência de mercado só quando a LB liberou algum anúncio.
  const vClienteBase = VIEWS.cliente;
  VIEWS.cliente = () => {
    const html = vClienteBase();
    if (S.aba !== 'mercado') return html;
    garantir(S.cli);
    const l = ordenar(B.anuncios.filter(a => a.no_portal));
    return l.length ? html + `<div class="sec-title" style="margin-top:14px"><h3>Anúncios de referência do seu mercado</h3></div><div class="info" style="margin-bottom:10px">${AVISO}</div><div class="grid2">${l.map(a => cartao(a, false)).join('')}</div>` : html;
  };

  document.addEventListener('click', e => {
    const abrir = e.target.closest('[data-bib-abrir]');
    if (abrir) { B.busca = abrir.dataset.bibAbrir; const i = document.querySelector('[data-bib-form=ler] [name=busca]'); if (i) i.value = B.busca; return; }
    const el = e.target.closest('[data-bib]'); if (!el) return;
    const id = el.dataset.v;
    if (el.dataset.bib === 'descartar') { B.achados = null; render(); }
    if (el.dataset.bib === 'apagar-busca') gravar(async b => { ok(await sb.from('biblioteca_buscas').delete().eq('id', id)); b.buscas = b.buscas.filter(x => x.id !== id); });
    if (el.dataset.bib === 'tirar') {
      if (el.dataset.certeza) gravar(async b => { ok(await sb.from('biblioteca_anuncios').delete().eq('id', id)); b.anuncios = b.anuncios.filter(x => x.id !== id); }, 'Anúncio removido.');
      else { el.dataset.certeza = '1'; el.textContent = 'Confirmar remoção'; }
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-bib-cli]')) { S.cli = t.value; render(); }
    const id = t.dataset.bibPortal || t.dataset.bibNota; if (!id) return;
    const muda = t.dataset.bibPortal ? {no_portal: t.checked} : {nota: t.value.trim()};
    gravar(async b => { ok(await sb.from('biblioteca_anuncios').update(muda).eq('id', id)); Object.assign(b.anuncios.find(x => x.id === id), muda); }, muda.nota !== undefined ? 'Anotação salva.' : muda.no_portal ? 'O cliente já vê este anúncio no portal.' : 'O anúncio saiu do portal do cliente.');
  });
  document.addEventListener('submit', e => {
    const f = e.target, k = f.dataset.bibForm; if (!k) return;
    e.preventDefault();
    const d = new FormData(f), client_id = idEmpresa(B.cli);
    if (k === 'busca') gravar(async b => { b.buscas.push(ok(await sb.from('biblioteca_buscas').insert({client_id, tipo: d.get('tipo'), termo: d.get('termo').trim()}).select('id,tipo,termo').single())); });
    if (k === 'ler') {
      B.busca = d.get('busca').trim(); B.aviso = B.erro = '';
      const l = lerColagem(d.get('texto')).map(a => ({...a, conferido_em: hoje()}));
      if (l.length) { B.achados = l; render(); } else { B.erro = 'Não encontrei anúncios nesse texto. Copie a página de resultados inteira, com as linhas "Identificação da biblioteca".'; render(); }
    }
    if (k === 'guardar') {
      const l = d.getAll('a').map(i => B.achados[i]);
      if (!l.length) { B.erro = 'Marque pelo menos um anúncio.'; render(); return; }
      gravar(async b => {
        // Anúncio já guardado é atualizado; a anotação e a escolha do portal ficam como estavam.
        ok(await sb.from('biblioteca_anuncios').upsert(l.map(({poucas, ...a}) => ({...a, anunciante: a.anunciante || 'Anunciante não identificado', posicao: poucas ? null : a.posicao, busca: b.busca, client_id})), {onConflict: 'client_id,anuncio_id'}));
        b.achados = null; b.carregando = null; garantir(b.cli); await b.carregando;
      }, `${l.length} anúncio(s) guardado(s).`);
    }
  });
})();
