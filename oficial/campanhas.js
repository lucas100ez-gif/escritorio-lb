// Resultados reais das campanhas da Meta, nas abas do portal, no Jornal e em Integrações.
// Os números chegam pela função "campanhas" do Supabase, que só devolve a empresa de quem está logado.
(() => {
  if (!window.LB_NUVEM) return;
  const {sb, idEmpresa, avisar} = window.LB_NUVEM;
  const VALIDADE = 5 * 60000;
  const TIPOS = {
    mensagens: {nome: 'Mensagens', res: 'conversas iniciadas'}, conversao: {nome: 'Leads', res: 'leads'}, vendas: {nome: 'Vendas', res: 'compras'},
    trafego: {nome: 'Tráfego', res: 'cliques no link'}, perfil: {nome: 'Crescimento de perfil', res: 'visitas ao perfil'}, video: {nome: 'Vídeo', res: 'visualizações'},
    reconhecimento: {nome: 'Reconhecimento', res: 'pessoas alcançadas', porMil: true}, outros: {nome: 'Outros objetivos', res: 'resultados'}
  };
  const SITUACAO = {ACTIVE: ['ok', 'Ativa'], PAUSED: ['neu', 'Pausada'], CAMPAIGN_PAUSED: ['neu', 'Pausada'], ADSET_PAUSED: ['neu', 'Pausada'], IN_PROCESS: ['warn', 'Em processamento'], PENDING_REVIEW: ['warn', 'Em análise'], WITH_ISSUES: ['bad', 'Com problema'], DISAPPROVED: ['bad', 'Reprovado'], ARCHIVED: ['neu', 'Arquivada'], DELETED: ['neu', 'Excluída']};
  const pilula = s => { const [k, t] = SITUACAO[s] || ['neu', 'Sem informação']; return `<span class="pill ${k}">${t}</span>`; };
  const cartao = (t, txt) => `<div class="card"><h3>${t}</h3><div class="muted">${txt}</div></div>`;

  // ===== Busca, com uma cópia na memória que morre junto com a sessão =====
  let dono = null, copia = new Map(), aviso = '';
  function limparSeTrocou() { if (dono !== S) { dono = S; copia = new Map(); aviso = ''; } }
  async function chamar(corpo) {
    const {data, error} = await sb.functions.invoke('campanhas', {body: corpo});
    if (error) throw new Error((await error.context?.json?.().catch(() => null))?.erro || 'Não foi possível buscar os números agora. Tente de novo em alguns minutos.');
    return data;
  }
  // Devolve o que já existe e, se estiver velho, busca de novo; a tela é redesenhada quando chegar.
  function buscar(chave, corpo, forcar) {
    limparSeTrocou();
    const x = copia.get(chave) || {d: null, erro: '', em: 0, indo: false};
    copia.set(chave, x);
    if (x.indo || (!forcar && Date.now() - x.em < (x.erro ? 60000 : VALIDADE))) return x;
    const sessao = S, primeira = !x.d;
    x.indo = true;
    chamar(forcar ? {...corpo, atualizar: true} : corpo).then(d => { x.d = d; x.erro = ''; }, e => { x.erro = e.message; }).finally(() => {
      x.indo = false; x.em = Date.now();
      if (S !== sessao || !S.sessao) return;
      // Uma atualização automática não pode apagar o que a pessoa está digitando.
      if (primeira || forcar || !document.activeElement?.matches('#view input, #view textarea, #view select')) render();
    });
    return x;
  }
  const doCliente = (c, forcar) => buscar(['resultados', c.id, S.periodo].join('|'), {acao: 'resultados', empresa: idEmpresa(c.id), periodo: S.periodo}, forcar);
  const detalhe = (tipo, c, camp, forcar) => buscar([tipo, c.id, S.periodo, camp].join('|'), {acao: tipo, empresa: idEmpresa(c.id), periodo: S.periodo, campanha: camp}, forcar);
  const escolhida = d => d?.campanhas?.find(x => x.id === S.campanha) || null;

  // ===== Contas =====
  const freq = m => m.alc ? m.imp / m.alc : null, ctr = m => m.imp ? m.cliq / m.imp * 100 : null;
  const custo = (inv, res, tipo) => res ? (TIPOS[tipo].porMil ? inv / res * 1000 : inv / res) : null;
  function grupos(d) {
    return Object.keys(TIPOS).map(tipo => {
      const cs = d.campanhas.filter(x => x.tipo === tipo); if (!cs.length) return null;
      const somar = q => {
        const inv = cs.reduce((s, x) => s + x[q].inv, 0);
        // Pessoas alcançadas não se somam entre campanhas: a mesma pessoa pode estar em duas.
        const res = TIPOS[tipo].porMil && cs.length > 1 || cs.some(x => x[q].res == null) ? null : cs.reduce((s, x) => s + x[q].res, 0);
        return {inv, res, custo: custo(inv, res, tipo)};
      };
      return {tipo, cs, atual: somar('atual'), anterior: somar('anterior')};
    }).filter(Boolean);
  }
  const dm = iso => iso.slice(8) + '/' + iso.slice(5, 7), faixa = j => j.since === j.until ? dm(j.since) : dm(j.since) + ' a ' + dm(j.until);

  // ===== Abas do cliente =====
  function rodape(d, x) {
    const h = new Date(d.buscadoEm).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
    return `<div class="between" style="margin:-4px 0 10px"><span class="muted">Período: ${faixa(d.janela.atual)}${S.periodo === 'ontem' ? '' : ', com o dia de hoje ainda em andamento'}. Comparação: ${faixa(d.janela.anterior)}.</span>
      <span class="muted" data-campanhas-hora>${d.atrasado || x.erro ? 'A Meta não respondeu agora. Números de ' : 'Atualizado em '}${h}${ehCliente() ? '' : ` <button class="sec" data-campanhas="atualizar" ${x.indo ? 'disabled' : ''}>${x.indo ? 'Atualizando…' : 'Atualizar agora'}</button>`}</span></div>`;
  }
  function vVisao(c, d, x) {
    const sel = escolhida(d), m = sel ? sel.atual : d.total, a = sel ? sel.anterior : d.totalAnterior, gs = grupos(d);
    // O custo usa só o dinheiro das campanhas daquele objetivo: dividir tudo pelos leads daria um número enganoso.
    const custoDe = (tipo, q) => sel ? (sel.tipo === tipo ? custo(sel[q].inv, sel[q].res, tipo) : null) : gs.find(g => g.tipo === tipo)?.[q].custo ?? null;
    const alvo = custoDe('conversao', 'atual') == null && custoDe('mensagens', 'atual') != null ? 'mensagens' : 'conversao';
    const nomeCusto = alvo === 'mensagens' ? 'Custo por conversa' : 'Custo por lead';
    const k = (t, v, va, melhor, f, vazio) => `<div class="card kpi"><span>${t}</span><b>${v == null ? '—' : f(v)}</b>${v == null ? `<span class="muted">${vazio}</span>` : htmlVar(v, va, melhor)}</div>`;
    const porDia = d.dias.map(q => sel ? q.inv[sel.id] || 0 : Object.values(q.inv).reduce((s, v) => s + v, 0));
    const tot = d.campanhas.reduce((s, q) => s + q.atual.inv, 0);
    return rodape(d, x) + `<div class="kpis">
      ${k('Investimento', m.inv, a.inv, 'neutro', BRL)}${k('Alcance único', m.alc, a.alc, 'sobe', NUM)}${k('Mensagens', m.msg, a.msg, 'sobe', NUM)}
      ${k('Leads', m.leads, a.leads, 'sobe', NUM)}${k(nomeCusto, custoDe(alvo, 'atual'), custoDe(alvo, 'anterior'), 'desce', DEC, 'sem campanhas de leads com resultado')}${k('CTR do link', ctr(m), ctr(a), 'sobe', PCT, 'sem impressões no período')}
    </div>
    <div class="card" style="margin-top:14px;overflow-x:auto"><h3>Resultados por objetivo de campanha</h3>${!gs.length ? '<div class="muted">Nenhuma campanha com veiculação neste período.</div>' : `
      <table><thead><tr><th>Objetivo</th><th>Campanhas</th><th>Investimento</th><th>Resultado principal</th><th>Variação do resultado</th><th>Custo por resultado</th><th>Variação do custo</th></tr></thead><tbody>
      ${gs.map(g => `<tr${sel && g.cs.includes(sel) ? ' style="background:var(--sel)"' : ''}><td><b>${TIPOS[g.tipo].nome}</b></td><td>${g.cs.map(q => esc(q.nome)).join(', ')}</td><td class="num">${BRL(g.atual.inv)}</td>
        <td class="num">${g.atual.res == null ? 'Indisponível' : NUM(g.atual.res)} <span class="muted">${TIPOS[g.tipo].res}</span></td><td>${htmlVar(g.atual.res, g.anterior.res)}</td>
        <td class="num">${g.atual.custo == null ? '—' : DEC(g.atual.custo)}${TIPOS[g.tipo].porMil ? ' <span class="muted">por mil pessoas</span>' : ''}</td><td>${htmlVar(g.atual.custo, g.anterior.custo, 'desce')}</td></tr>`).join('')}
      <tr><td><b>Total</b></td><td class="muted">${d.campanhas.length} ${d.campanhas.length === 1 ? 'campanha' : 'campanhas'}</td><td class="num"><b>${BRL(tot)}</b></td><td class="muted" colspan="4">Resultados de objetivos diferentes não são somados.</td></tr>
      </tbody></table>`}</div>
    <div class="grid2" style="margin-top:14px">
      <div class="card"><h3>Investimento por dia</h3>${barras(porDia, d.dias.map(q => dm(q.dia)), c.cor, 160, ' R$')}<div class="muted" style="margin-top:6px">Soma dos dias: ${BRL(porDia.reduce((s, v) => s + v, 0))}.</div></div>
      <div class="card"><h3>O que esses números significam</h3>${!m.imp ? '<div class="muted">Nenhum anúncio foi exibido neste período.</div>' : `<ul style="margin:0;padding-left:18px">
        <li>Foram investidos <b>${BRL(m.inv)}</b>, com <b>${NUM(m.imp)}</b> impressões para cerca de <b>${NUM(m.alc)}</b> pessoas.</li>
        ${freq(m) ? `<li>Em média, cada pessoa viu os anúncios <b>${freq(m).toFixed(1).replace('.', ',')}</b> vezes.</li>` : ''}
        ${custoDe('conversao', 'atual') != null ? `<li>Nas campanhas de leads, cada lead custou em média <b>${DEC(custoDe('conversao', 'atual'))}</b>.</li>` : ''}${custoDe('mensagens', 'atual') != null ? `<li>Nas campanhas de mensagens, cada conversa iniciada custou em média <b>${DEC(custoDe('mensagens', 'atual'))}</b>.</li>` : ''}</ul>`}
        <div class="muted" style="margin-top:8px">Fonte: Meta (Facebook e Instagram). A Meta atualiza os números a cada 15 minutos, em média, e pode corrigir os dias mais recentes.</div></div>
    </div>`;
  }
  function vCampanhas(c, d, x) {
    const sel = escolhida(d), l = sel ? [sel] : d.campanhas;
    return rodape(d, x) + `<div class="card" style="overflow-x:auto"><h3>Campanhas</h3>${!l.length ? '<div class="muted">Nenhuma campanha com veiculação neste período nem no anterior.</div>' : `<table><thead><tr><th>Campanha</th><th>Objetivo</th><th>Investimento</th><th>Resultado principal</th><th>Custo por resultado</th><th>Variação do custo</th><th>Situação</th></tr></thead><tbody>
      ${l.map(q => { const cu = custo(q.atual.inv, q.atual.res, q.tipo); return `<tr><td>${esc(q.nome)}</td><td>${TIPOS[q.tipo].nome}</td><td class="num">${BRL(q.atual.inv)}</td><td class="num">${q.atual.res == null ? 'Indisponível' : NUM(q.atual.res)} <span class="muted">${TIPOS[q.tipo].res}</span></td>
        <td class="num">${cu == null ? '—' : DEC(cu)}${TIPOS[q.tipo].porMil ? ' <span class="muted">por mil</span>' : ''}</td><td>${htmlVar(cu, custo(q.anterior.inv, q.anterior.res, q.tipo), 'desce')}</td><td>${pilula(q.situacao)}</td></tr>`; }).join('')}
      </tbody></table>`}</div>`;
  }
  const FORMATO = {VIDEO: 'Vídeo', PHOTO: 'Imagem', SHARE: 'Imagem ou carrossel', STATUS: 'Publicação'};
  function vCriativos(c, d, x) {
    if (!d.anuncios.length) return rodape(d, x) + cartao('Saúde dos criativos', 'Nenhum anúncio com veiculação neste período.');
    return rodape(d, x) + `<div class="info">Os ${d.anuncios.length === 1 ? 'dados são do anúncio' : d.anuncios.length + ' anúncios'} com maior investimento no período.</div><div class="grid2">${d.anuncios.map(q => {
      const m = q.atual, f = freq(m), ct = ctr(m), ca = ctr(q.anterior), caiu = ca != null && ct != null && ct < ca, cansado = f > 2.4 && caiu;
      const st = m.imp < 1000 ? ['neu', 'Poucos dados'] : cansado ? ['warn', 'Sinais de fadiga'] : ct > 1.2 ? ['ok', 'Bom desempenho'] : ['neu', 'Em observação'];
      const nota = m.imp < 1000 ? 'Menos de mil impressões: ainda é cedo para avaliar.' : cansado ? 'Frequência acima de 2,4 e CTR menor que no período anterior. Vale trocar o criativo ou ampliar o público.' : ct > 1.2 ? 'CTR do link acima de 1,2%.' : 'CTR do link até 1,2%, sem sinais de fadiga.';
      return `<div class="card">${q.img ? `<img src="${esc(q.img)}" alt="Miniatura do anúncio ${esc(q.nome)}" referrerpolicy="no-referrer" loading="lazy" style="width:100%;max-height:320px;object-fit:contain;border-radius:10px;background:var(--line)">` : `<div class="thumb" style="--c:${c.cor}">Miniatura indisponível</div>`}
        <div class="between" style="margin-top:8px"><b>${esc(q.nome)}</b><span class="pill ${st[0]}">${st[1]}</span></div>
        <div class="muted">${FORMATO[q.formato] ? FORMATO[q.formato] + ' · ' : ''}${esc(q.campanha)}</div>
        <div class="muted num" style="margin-top:6px">Investimento ${BRL(m.inv)} · Impressões ${NUM(m.imp)} · CTR ${ct == null ? '—' : PCT(ct)} · CPC ${m.cliq ? DEC(m.inv / m.cliq) : '—'} · Frequência ${f ? f.toFixed(2).replace('.', ',') : '—'}${m.leads ? ' · Leads ' + NUM(m.leads) : ''}${m.msg ? ' · Conversas ' + NUM(m.msg) : ''}</div>
        <div class="muted" style="margin-top:6px">${nota}</div></div>`; }).join('')}</div>`;
  }
  const GENERO = {female: 'Feminino', male: 'Masculino', unknown: 'Não informado'};
  function vPublico(c, d, x) {
    const bloco = (titulo, lista, nome, porTamanho) => {
      if (!lista) return cartao(titulo, 'A Meta não liberou esta divisão agora.');
      const l = lista.filter(q => q.alc).sort((a, b) => porTamanho ? b.alc - a.alc : a.v.localeCompare(b.v)), tot = l.reduce((s, q) => s + q.alc, 0);
      if (!tot) return cartao(titulo, 'Sem dados neste período.');
      const vis = l.slice(0, 8), resto = l.slice(8).reduce((s, q) => s + q.alc, 0);
      return `<div class="card"><h3>${titulo}</h3>${[...vis.map(q => [nome(q.v), q.alc]), ...(resto ? [['Demais', resto]] : [])].map(([r, v]) => `<div style="display:grid;grid-template-columns:minmax(110px,1.2fr) 3fr minmax(92px,auto);gap:10px;align-items:center;margin:8px 0">
        <span>${esc(r)}</span><div role="img" aria-label="${esc(r)}: ${NUM(v)} pessoas, ${PCT(v / tot * 100)}" style="background:var(--line);border-radius:4px;height:12px;overflow:hidden"><div style="width:${v / tot * 100}%;height:100%;background:${c.cor};border-radius:4px"></div></div>
        <span class="num" style="text-align:right">${NUM(v)} · ${PCT(v / tot * 100)}</span></div>`).join('')}</div>`;
    };
    return rodape(d, x) + `<div class="info">Pessoas alcançadas pelos anúncios no período, em estimativa da Meta. A localização é por estado: a Meta não informa a cidade.</div>
      <div class="grid2">${bloco('Gênero', d.gender, v => GENERO[v] || v, true)}${bloco('Localização', d.region, v => v === 'Unknown' ? 'Não informado' : v === 'Federal District' ? 'Distrito Federal' : v.replace(/ \(state\)$/, ''), true)}</div>${bloco('Faixa etária', d.age, v => v === 'Unknown' ? 'Não informado' : v.replace('-', '–'))}`;
  }
  function vPlanejamento(c, d) {
    return `<div class="card"><h3>Planejamento de ${esc(new Date().toLocaleDateString('pt-BR', {month: 'long'}))}</h3><table><thead><tr><th>Meta</th><th>Planejado</th><th>Realizado no mês</th></tr></thead><tbody>
      <tr><td>Investimento</td><td class="num">${c.orc ? BRL(c.orc) : 'Não definido'}</td><td class="num">${BRL(d.mes.inv)}</td></tr>
      <tr><td>Leads</td><td class="muted">Não definido</td><td class="num">${NUM(d.mes.leads)}</td></tr></tbody></table></div>`;
  }
  const vLeads = (c, d, x) => { const m = (escolhida(d) || {atual: d.total}).atual; return rodape(d, x) + `<div class="card"><h3>Qualificação de leads</h3><table><tbody><tr><td>Leads registrados pela Meta</td><td class="num">${NUM(m.leads)}</td></tr><tr><td>Leads avaliados</td><td class="muted">Sem dados ainda</td></tr></tbody></table><div class="muted" style="margin-top:8px">Conversas iniciadas não são contadas como leads. A avaliação depende do retorno do atendimento e ainda não é registrada aqui.</div></div>`; };
  const ABAS = {visao: vVisao, campanhas: vCampanhas, criativos: vCriativos, publico: vPublico, planejamento: vPlanejamento, leads: vLeads};
  function entradaDaAba(aba, c, forcar) {
    const x = doCliente(c, forcar && aba !== 'criativos' && aba !== 'publico');
    if ((aba === 'criativos' || aba === 'publico') && x.d?.conectada) return detalhe(aba, c, escolhida(x.d)?.id || '', forcar);
    return x;
  }
  const semDadosBase = semDadosCliente;
  semDadosCliente = function (aba, c) {
    if (!ABAS[aba]) return semDadosBase(aba, c);
    const x = entradaDaAba(aba, c);
    if (x.d) return x.d.conectada ? ABAS[aba](c, x.d, x) : semDadosBase(aba, c);
    const titulo = PORTAL.find(p => p[0] === aba)[1];
    return x.erro ? `<div class="card" role="alert"><h3>${titulo}</h3><div class="muted">${esc(x.erro)}</div><div class="row" style="margin-top:10px"><button class="sec" data-campanhas="atualizar">Tentar de novo</button></div></div>` : cartao(titulo, 'Buscando os números na Meta…');
  };
  CAMPANHAS_REAIS.opcoes = c => {
    const d = copia.get(['resultados', c.id, S.periodo].join('|'))?.d;
    if (dono !== S || !d?.conectada) return '';
    return d.campanhas.map(q => `<option value="${esc(q.id)}" ${S.campanha === q.id ? 'selected' : ''}>${esc(q.nome)}</option>`).join('');
  };

  // ===== Jornal (administração) =====
  const resumo = () => S.perfil === 'admin' ? buscar('resumo', {acao: 'resumo'}) : {d: null};
  CAMPANHAS_REAIS.jornal = c => {
    const q = resumo().d?.itens.find(i => i.empresa === idEmpresa(c.id));
    if (!q) return null;
    if (q.erro) return {erro: q.erro};
    return {inv: q.semana.inv, leads: q.semana.leads, cpl: q.semana.cpl ?? null, saldo: c.orc ? Math.max(0, c.orc - q.mes.inv) : null};
  };
  CAMPANHAS_REAIS.total = k => {
    const l = (resumo().d?.itens || []).filter(q => !q.erro && ativos().some(c => idEmpresa(c.id) === q.empresa));
    return l.length ? l.reduce((s, q) => s + q.semana[k], 0) : null;
  };

  // ===== Integrações: qual conta é de qual cliente =====
  function vContas() {
    const x = buscar('contas', {acao: 'contas'}), d = x.d, t = '<h3>Meta Ads: conta de anúncios de cada cliente</h3>';
    if (!d) return `<div class="card">${t}<div class="muted">${x.erro ? esc(x.erro) : 'Consultando a Meta…'}</div>${x.erro ? '<div class="row" style="margin-top:10px"><button class="sec" data-campanhas="contas">Tentar de novo</button></div>' : ''}</div>`;
    if (!d.ligada) return `<div class="card">${t}<div class="muted">Falta o código de acesso da Meta, só de leitura. Ele fica guardado no Supabase, em um segredo por cliente com nome começado por Meta_, e nunca aparece no site.</div></div>`;
    const de = new Map(d.vinculos.map(v => [v.client_id, v])), dona = new Map(d.vinculos.map(v => [v.conta_id, v.client_id]));
    return `<div class="card" style="overflow-x:auto">${t}<div class="muted">Escolha a conta de cada cliente. Ele passa a ver no portal os números dessa conta, e só dela.</div>
      ${aviso ? `<div class="info" role="status" style="margin-top:10px">${esc(aviso)}</div>` : ''}${x.erro ? `<div class="banner" role="alert" style="margin-top:10px">${esc(x.erro)}</div>` : ''}
      ${(d.falhas || []).map(f => `<div class="banner" role="alert" style="margin-top:10px">${esc(f)}</div>`).join('')}
      ${!d.contas.length && !d.falhas?.length ? '<div class="muted" style="margin-top:10px">O usuário do sistema ainda não tem nenhuma conta de anúncios atribuída na Meta.</div>' : ''}
      <table style="margin-top:10px"><thead><tr><th>Cliente</th><th>Conta de anúncios</th></tr></thead><tbody>${ativos().map(c => {
        const u = idEmpresa(c.id), v = de.get(u), some = v && !d.contas.some(q => q.id === v.conta_id);
        return `<tr><td>${esc(c.nome)}</td><td><select data-campanhas-conta="${esc(c.id)}" aria-label="Conta de anúncios de ${esc(c.nome)}"><option value="">Nenhuma</option>${some ? `<option value="${esc(v.conta_id)}" selected>${esc(v.nome)} (sem acesso)</option>` : ''}${d.contas.map(q => {
          const outra = dona.has(q.id) && dona.get(q.id) !== u;
          return `<option value="${esc(q.id)}" ${v?.conta_id === q.id ? 'selected' : ''} ${outra ? 'disabled' : ''}>${esc(q.nome)} (${esc(q.id)})${outra ? ', já ligada' : q.ativa ? '' : ', inativa'}</option>`; }).join('')}</select></td></tr>`; }).join('') || '<tr><td colspan="2" class="muted">Nenhum cliente ativo cadastrado.</td></tr>'}</tbody></table>
      <div class="row" style="margin-top:10px"><button class="sec" data-campanhas="contas">Atualizar lista</button></div></div>`;
  }
  const integBase = VIEWS.integracoes;
  VIEWS.integracoes = () => {
    const contas = vContas(), n = copia.get('contas')?.d?.vinculos.length;
    let h = integBase();
    if (copia.get('contas')?.d?.ligada && n) h = h
      .replace('<td>Meta Ads</td><td><span class="pill neu">Não conectada</span></td><td class="muted">Nunca</td><td class="muted">Nenhuma concedida</td>', `<td>Meta Ads</td><td><span class="pill ok">Conectada</span></td><td class="muted">A cada consulta</td><td class="muted">Leitura do desempenho de ${n} ${n === 1 ? 'conta' : 'contas'}</td>`)
      .replace('Nenhuma integração está conectada. Conexões reais exigem', 'As outras integrações ainda não estão conectadas: exigem');
    return contas + h;
  };
  document.addEventListener('change', async e => {
    const id = e.target.dataset?.campanhasConta; if (id === undefined) return;
    const conta = e.target.value, sessao = S;
    e.target.disabled = true; aviso = '';
    try {
      const r = await chamar({acao: conta ? 'ligar' : 'desligar', empresa: idEmpresa(id), conta});
      if (S !== sessao) return;
      copia = new Map(); aviso = `${S.clientes.find(c => c.id === id)?.nome}: ${r.mensagem.toLowerCase()}`;
      render();
    } catch (err) { if (S === sessao) { render(); avisar(err.message); } }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-campanhas]'); if (!b) return;
    if (b.dataset.campanhas === 'contas') { aviso = ''; buscar('contas', {acao: 'contas'}, true); }
    else { const c = S.clientes.find(q => q.id === S.cli); if (c) entradaDaAba(S.aba || 'visao', c, true); }
    render();
  });

  // ===== Zirí: respostas automáticas com os números que a tela já tem =====
  const PERGUNTA = /campanh|investimento|gasto|lead/;
  const ziCliente = respostaZiriCliente, ziAdmin = respostaZiri;
  respostaZiriCliente = q => {
    const d = copia.get(['resultados', S.cli, S.periodo].join('|'))?.d;
    if (dono !== S || !d?.conectada || !PERGUNTA.test(q.toLowerCase())) return ziCliente(q);
    return `De ${faixa(d.janela.atual)}: investimento de ${BRL(d.total.inv)}, ${NUM(d.total.leads)} leads e ${NUM(d.total.msg)} conversas iniciadas.`;
  };
  respostaZiri = q => {
    const l = PERGUNTA.test(q.toLowerCase()) ? ativos().map(c => [c, CAMPANHAS_REAIS.jornal(c)]).filter(([, m]) => m && !m.erro) : [];
    return l.length ? 'Últimos 7 dias:\n' + l.map(([c, m]) => `${c.nome}: investimento de ${BRL(m.inv)}, ${NUM(m.leads)} leads`).join('\n') : ziAdmin(q);
  };

  // Com a página aberta, os números se renovam sozinhos.
  setInterval(() => {
    if (!S.sessao || document.hidden) return;
    if (rota() === 'cliente') { const c = S.clientes.find(q => q.id === S.cli); if (c && ABAS[S.aba || 'visao']) entradaDaAba(S.aba || 'visao', c); }
    else if (rota() === 'jornal') resumo();
  }, 60000);
})();
