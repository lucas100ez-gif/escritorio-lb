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
  // Em um ano inteiro são dezenas de campanhas: aparecem as de maior investimento, e a aba Campanhas mostra todas.
  const nomes = cs => cs.slice(0, 6).map(q => esc(q.nome)).join(', ') + (cs.length > 6 ? ` <span class="muted">e mais ${cs.length - 6}</span>` : '');
  // O orçamento é sempre o do mês atual, mesmo com um período antigo na tela.
  const nomeDoMes = () => new Date().toLocaleDateString('pt-BR', {month: 'long'});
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
  const dm = iso => iso.slice(8) + '/' + iso.slice(5, 7), dma = iso => dm(iso) + '/' + iso.slice(0, 4);
  // O ano só aparece quando o período não é todo deste ano.
  const faixa = j => { const f = j.since.slice(0, 4) === hojeISO().slice(0, 4) ? dm : dma; return j.since === j.until ? f(j.since) : f(j.since) + ' a ' + f(j.until); };

  // ===== Período personalizado =====
  let rascunho = null, erroPeriodo = '';
  const isoDe = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  // Mesmo limite da função: a Meta guarda 37 meses.
  function inicioDoHistorico() { const h = new Date(), m = new Date(h.getFullYear(), h.getMonth() - 37, 1), fim = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(); m.setDate(Math.min(h.getDate(), fim) + 1); return isoDe(m); }
  CAMPANHAS_REAIS.mesAtual = () => { rascunho = null; erroPeriodo = ''; return hojeISO().slice(0, 8) + '01_' + hojeISO(); };
  CAMPANHAS_REAIS.calendario = () => {
    const min = inicioDoHistorico(), max = hojeISO(), [de, ate] = S.periodo.split('_'), v = rascunho || {de, ate}, h = new Date();
    const corta = (a, b) => (a < min ? min : a) + '_' + (b > max ? max : b);
    const op = (valor, texto) => `<option value="${valor}" ${valor === S.periodo ? 'selected' : ''}>${texto}</option>`;
    const meses = Array.from({length: 38}, (_, i) => new Date(h.getFullYear(), h.getMonth() - i, 1)).filter(m => isoDe(new Date(m.getFullYear(), m.getMonth() + 1, 0)) >= min)
      .map(m => op(corta(isoDe(m), isoDe(new Date(m.getFullYear(), m.getMonth() + 1, 0))), m.toLocaleDateString('pt-BR', {month: 'long'}) + ' de ' + m.getFullYear())).join('');
    const anos = []; for (let a = h.getFullYear(); a >= Number(min.slice(0, 4)); a--) anos.push(op(corta(a + '-01-01', a + '-12-31'), 'Ano de ' + a + (a + '-01-01' < min ? ` (desde ${dm(min)})` : '')));
    return `<form class="card" data-campanhas-periodo novalidate style="margin-bottom:14px"><div class="row" style="align-items:flex-end;gap:12px">
      <label>De <input type="date" name="de" min="${min}" max="${max}" value="${esc(v.de)}" required></label>
      <label>Até <input type="date" name="ate" min="${min}" max="${max}" value="${esc(v.ate)}" required></label>
      <button type="submit">Ver período</button>
      <label>Ou escolha um mês ou ano <select data-campanhas-atalho><option value="">Selecione</option><optgroup label="Meses">${meses}</optgroup><optgroup label="Anos">${anos.join('')}</optgroup></select></label></div>
      <div data-campanhas-periodo-erro role="alert" style="color:var(--bad);margin-top:8px" ${erroPeriodo ? '' : 'hidden'}>${esc(erroPeriodo)}</div>
      <div class="muted" style="margin-top:8px">Há números a partir de ${dma(min)}: a Meta guarda os últimos 37 meses.</div></form>`;
  };
  function irPara(periodo) { rascunho = null; erroPeriodo = ''; S.periodo = periodo; S.campanha = 'todas'; save(); render(); }
  document.addEventListener('change', e => {
    if (e.target.matches('[data-campanhas-atalho]')) { if (e.target.value) irPara(e.target.value); return; }
    const f = e.target.closest('[data-campanhas-periodo]'); if (f) rascunho = {de: f.elements.de.value, ate: f.elements.ate.value};
  });
  document.addEventListener('submit', e => {
    const f = e.target; if (!f.matches('[data-campanhas-periodo]')) return;
    e.preventDefault();
    const de = f.elements.de.value, ate = f.elements.ate.value, min = inicioDoHistorico();
    const erro = !de || !ate ? 'Preencha as duas datas.' : de > ate ? 'A data de início precisa vir antes da data de fim.' : ate > hojeISO() ? 'A data de fim não pode passar de hoje.' : de < min ? `Essa data é antiga demais. A Meta só guarda os últimos 37 meses: escolha a partir de ${dma(min)}.` : '';
    // Fica guardado porque a tela pode ser redesenhada quando os números chegam.
    if (erro) { rascunho = {de, ate}; erroPeriodo = erro; render(); } else irPara(de + '_' + ate);
  });

  // ===== Orçamento, verba e saúde =====
  const POUCA_VERBA = 100;
  const caixa = (k, titulo, itens, extra = '') => `<div class="card" role="${k === 'bad' ? 'alert' : 'status'}" style="border:1px solid var(--${k});border-left:5px solid var(--${k});background:color-mix(in srgb,var(--${k}) 9%,var(--card));margin-bottom:14px"><h3 style="color:var(--${k})">${titulo}</h3>${itens.length ? `<ul style="margin:0;padding-left:18px">${itens.map(t => `<li style="margin:4px 0">${t}</li>`).join('')}</ul>` : ''}${extra}</div>`;
  const CONTA = {2: 'A conta de anúncios está desativada na Meta.', 3: 'Há um pagamento pendente na conta de anúncios da Meta.', 7: 'A Meta está analisando a conta de anúncios por risco.', 8: 'Há um pagamento em processamento na conta de anúncios.', 9: 'A conta está em período de tolerância por falta de pagamento.', 100: 'A conta de anúncios está sendo encerrada.', 101: 'A conta de anúncios foi encerrada na Meta.'};
  const verbaBaixa = v => v != null && v <= POUCA_VERBA;
  const textoVerba = v => v < 1 ? 'A verba dos anúncios acabou. Os anúncios param até entrar mais verba.' : `O orçamento está acabando: restam ${BRL(v)} de verba para os anúncios. Quando acabar, eles param.`;
  function alertasDeOrcamento(c, d) {
    const l = [];
    if (CONTA[d.conta?.situacao]) l.push(CONTA[d.conta.situacao]);
    if (verbaBaixa(d.conta?.verba)) l.push(textoVerba(d.conta.verba));
    if (c.orc) {
      const falta = c.orc - d.mes.inv;
      if (falta < 0) l.push(`O gasto do mês passou ${BRL(-falta)} do orçamento combinado.`);
      else if (falta <= POUCA_VERBA) l.push(`Restam só ${BRL(falta)} do orçamento combinado para o mês.`);
    }
    return l;
  }
  // ===== Pedido de mais verba: a resposta vira uma solicitação do portal =====
  const VERBA = 'Verba dos anúncios: ';
  // A verba real na Meta manda; sem ela, vale o orçamento combinado para o mês.
  const restaDe = (c, d) => d.conta?.verba ?? (c.orc ? c.orc - d.mes.inv : null);
  const linkWhats = (numero, acabou) => {
    const h = new Date().getHours(), oi = h < 12 ? 'bom dia' : h < 18 ? 'boa tarde' : 'boa noite';
    return `https://wa.me/${numero}?text=${encodeURIComponent(`Olá, ${oi}! Tudo bem? O nosso orçamento dos anúncios ${acabou ? 'acabou' : 'está acabando'}. Posso emitir um Pix para colocarmos mais?`)}`;
  };
  // A saudação segue a hora do clique, não a hora em que a tela abriu.
  document.addEventListener('click', e => { const a = e.target.closest('[data-whats]'); if (a) a.href = linkWhats(a.dataset.whats, !!a.dataset.acabou); }, true);
  // Abre o WhatsApp com o texto pronto. Quem envia é a pessoa: nada sai sozinho daqui.
  function botaoWhats(c, resta, classe) {
    if (!c.whats) return `<button type="button" class="${classe === 'link' ? 'link' : 'sec'}" data-nuvem="acesso" data-v="${esc(c.id)}">Cadastrar o WhatsApp do cliente</button>`;
    return `<a class="${classe}"${classe === 'link' ? '' : ' style="display:inline-block;background:var(--ok);color:var(--card);border-radius:8px;padding:8px 13px;text-decoration:none;font-weight:600"'} href="${linkWhats(c.whats, resta < 1)}" data-whats="${c.whats}" data-acabou="${resta < 1 ? 1 : ''}" target="_blank" rel="noopener noreferrer">Avisar pelo WhatsApp ↗</a>`;
  }
  function pedidoDeVerba(c, d) {
    const resta = restaDe(c, d);
    if (!verbaBaixa(resta)) return '';
    const enviada = S.solic.filter(x => x.cli === c.id && x.t.startsWith(VERBA) && x.st === 'Recebida').pop();
    const texto = resta < 1 ? 'O orçamento dos seus anúncios acabou.' : `O orçamento dos seus anúncios está acabando: restam ${BRL(resta)}.`;
    const corpo = enviada ? `<div style="margin-top:6px"><b>Resposta enviada.</b> ${esc(enviada.t.slice(VERBA.length))}</div><div class="muted">${ehCliente() ? 'Recebemos a sua resposta e vamos dar andamento.' : 'Depois de resolver, marque como atendida no Jornal da LB.'}</div>`
      : `<div style="margin-top:6px">Podemos colocar mais verba para os anúncios continuarem no ar?</div>${ehCliente() ? `
      <form data-campanhas-verba style="margin-top:10px"><label>Quanto adicionar (R$, opcional) <input name="valor" type="number" min="1" max="1000000" step="0.01" placeholder="Ex.: 500"></label>
        <div class="row" style="margin-top:10px"><button type="submit" value="sim">Sim, podem colocar mais</button><button type="submit" class="sec" value="nao" formnovalidate>Agora não</button></div></form>` : '<div class="muted" style="margin-top:6px">O cliente vê esta mensagem no portal, com os botões para responder. A resposta aparece no Jornal da LB.</div>'}`;
    const avisar = ehCliente() || enviada || S.apres ? '' : `<div style="margin-top:10px">${botaoWhats(c, resta, 'botao-link')}</div>`;
    return `<div class="card" data-pedido-verba style="border:1px solid var(--bad);margin-bottom:14px"><h3>${texto}</h3>${corpo}${avisar}</div>`;
  }
  document.addEventListener('submit', e => {
    if (!e.target.matches('[data-campanhas-verba]')) return;
    e.preventDefault();
    const c = S.clientes.find(q => q.id === S.cli), valor = Number(new FormData(e.target).get('valor')) || 0;
    if (!c || !ehCliente()) return;
    S.solic.push({id: uid(), cli: c.id, t: VERBA + (e.submitter?.value === 'nao' ? 'não colocar mais por enquanto.' : valor ? `pode colocar mais ${BRL(valor)}.` : 'pode colocar mais. Valor a combinar.'), st: 'Recebida'});
    save(); render();
  });
  function vOrcamento(c, d) {
    const falta = c.orc ? c.orc - d.mes.inv : null, usado = c.orc ? d.mes.inv / c.orc * 100 : 0, porDia = d.campanhas.reduce((s, q) => s + (q.orc?.dia || 0), 0), v = d.conta?.verba;
    const linha = (t, valor, nota = '', cor = '') => `<div class="kpi"><span>${t}</span><b style="${cor ? `color:var(--${cor})` : ''}">${valor}</b>${nota ? `<span class="muted">${nota}</span>` : ''}</div>`;
    return `<div class="card" style="margin-top:14px"><h3>Orçamento dos anúncios em ${nomeDoMes()}</h3><div class="kpis">
      ${linha('Verba disponível agora', v == null ? '—' : BRL(v), v == null ? 'a Meta não informa nesta conta' : d.conta.origem === 'saldo' ? 'saldo na conta da Meta' : 'até o limite de gastos da conta', verbaBaixa(v) ? 'bad' : '')}
      ${linha('Orçamento do mês', c.orc ? BRL(c.orc) : '—', c.orc ? '' : 'não definido no cadastro')}
      ${linha('Já gasto no mês', BRL(d.mes.inv), c.orc ? PCT(usado) + ' do orçamento' : '')}
      ${linha('Resta no mês', falta == null ? '—' : BRL(Math.max(0, falta)), falta < 0 ? 'orçamento ultrapassado' : '', falta != null && falta <= POUCA_VERBA ? 'bad' : '')}
      ${linha('Programado por dia', porDia ? BRL(porDia) : '—', 'soma das campanhas ativas')}</div>
      ${c.orc ? `<div role="img" aria-label="${PCT(usado)} do orçamento do mês usado" style="background:var(--line);border-radius:4px;height:10px;overflow:hidden;margin-top:10px"><div style="width:${Math.min(100, usado)}%;height:100%;background:${falta <= POUCA_VERBA ? 'var(--bad)' : c.cor}"></div></div>` : ''}</div>`;
  }
  const PARADO = /PAUSED|ARCHIVED|DELETED/;
  const ruins = d => d?.anuncios?.filter(q => q.saude?.k === 'bad' && !PARADO.test(q.situacao)) || [];
  const textoOrc = o => !o ? '—' : [o.dia ? `${BRL(o.dia)} por dia` : '', o.total ? `${BRL(o.total)} no total<div class="muted">restam ${BRL(o.resta)}</div>` : ''].filter(Boolean).join('<br>') || '—';
  const NOTA = {ABOVE_AVERAGE: ['ok', 'acima da média'], AVERAGE: ['neu', 'na média'], BELOW_AVERAGE_35: ['warn', 'abaixo da média'], BELOW_AVERAGE_20: ['bad', 'ruim'], BELOW_AVERAGE_10: ['bad', 'muito ruim']};
  const nota = (t, v) => { const [k, x] = NOTA[v] || ['neu', 'sem nota ainda']; return `<span class="pill ${k}">${t}: ${x}</span>`; };

  // ===== Abas do cliente =====
  function rodape(d, x) {
    const h = new Date(d.buscadoEm).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
    return `<div class="between" style="margin:-4px 0 10px"><span class="muted">Período: ${faixa(d.janela.atual)}${d.janela.atual.until < hojeISO() ? '' : ', com o dia de hoje ainda em andamento'}. ${d.janela.anterior ? `Comparação: ${faixa(d.janela.anterior)}.` : 'Sem comparação: o período anterior passa do que a Meta guarda.'}</span>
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
    const al = alertasDeOrcamento(c, d), cri = detalhe('criativos', c, sel?.id || ''), mal = ruins(cri.d);
    return rodape(d, x) + (al.length ? caixa('bad', `Atenção ao orçamento de ${nomeDoMes()}`, al) : '') + pedidoDeVerba(c, d)
      + (mal.length ? caixa('bad', mal.length === 1 ? '1 anúncio com desempenho ruim' : mal.length + ' anúncios com desempenho ruim', mal.map(q => `<b>${esc(q.nome)}</b> (${esc(q.campanha)}): ${esc(q.saude.obs[0])}`), '<div style="margin-top:8px"><button class="sec" data-act="aba" data-v="criativos">Ver a saúde dos anúncios</button></div>') : '') + `<div class="kpis">
      ${k('Investimento', m.inv, a.inv, 'neutro', BRL)}${k('Alcance único', m.alc, a.alc, 'sobe', NUM)}${k('Mensagens', m.msg, a.msg, 'sobe', NUM)}
      ${k('Leads', m.leads, a.leads, 'sobe', NUM)}${k(nomeCusto, custoDe(alvo, 'atual'), custoDe(alvo, 'anterior'), 'desce', DEC, 'sem campanhas de leads com resultado')}${k('CTR do link', ctr(m), ctr(a), 'sobe', PCT, 'sem impressões no período')}
    </div>${vOrcamento(c, d)}
    <div class="card" style="margin-top:14px;overflow-x:auto"><h3>Resultados por objetivo de campanha</h3>${!gs.length ? '<div class="muted">Nenhuma campanha com veiculação neste período.</div>' : `
      <table><thead><tr><th>Objetivo</th><th>Campanhas</th><th>Investimento</th><th>Resultado principal</th><th>Variação do resultado</th><th>Custo por resultado</th><th>Variação do custo</th></tr></thead><tbody>
      ${gs.map(g => `<tr${sel && g.cs.includes(sel) ? ' style="background:var(--sel)"' : ''}><td><b>${TIPOS[g.tipo].nome}</b></td><td>${nomes(g.cs)}</td><td class="num">${BRL(g.atual.inv)}</td>
        <td class="num">${g.atual.res == null ? 'Indisponível' : NUM(g.atual.res)} <span class="muted">${TIPOS[g.tipo].res}</span></td><td>${htmlVar(g.atual.res, g.anterior.res)}</td>
        <td class="num">${g.atual.custo == null ? '—' : DEC(g.atual.custo)}${TIPOS[g.tipo].porMil ? ' <span class="muted">por mil pessoas</span>' : ''}</td><td>${htmlVar(g.atual.custo, g.anterior.custo, 'desce')}</td></tr>`).join('')}
      <tr><td><b>Total</b></td><td class="muted">${d.campanhas.length} ${d.campanhas.length === 1 ? 'campanha' : 'campanhas'}</td><td class="num"><b>${BRL(tot)}</b></td><td class="muted" colspan="4">Resultados de objetivos diferentes não são somados.</td></tr>
      </tbody></table>`}</div>
    <div class="grid2" style="margin-top:14px">
      <div class="card"><h3>Investimento por ${d.porMes ? 'mês' : 'dia'}</h3>${barras(porDia, d.dias.map(q => d.porMes ? q.dia.slice(5, 7) + '/' + q.dia.slice(0, 4) : dm(q.dia)), c.cor, 160, ' R$')}<div class="muted" style="margin-top:6px">Soma dos ${d.porMes ? 'meses' : 'dias'}: ${BRL(porDia.reduce((s, v) => s + v, 0))}.</div></div>
      <div class="card"><h3>O que esses números significam</h3>${!m.imp ? '<div class="muted">Nenhum anúncio foi exibido neste período.</div>' : `<ul style="margin:0;padding-left:18px">
        <li>Foram investidos <b>${BRL(m.inv)}</b>, com <b>${NUM(m.imp)}</b> impressões para cerca de <b>${NUM(m.alc)}</b> pessoas.</li>
        ${freq(m) ? `<li>Em média, cada pessoa viu os anúncios <b>${freq(m).toFixed(1).replace('.', ',')}</b> vezes.</li>` : ''}
        ${custoDe('conversao', 'atual') != null ? `<li>Nas campanhas de leads, cada lead custou em média <b>${DEC(custoDe('conversao', 'atual'))}</b>.</li>` : ''}${custoDe('mensagens', 'atual') != null ? `<li>Nas campanhas de mensagens, cada conversa iniciada custou em média <b>${DEC(custoDe('mensagens', 'atual'))}</b>.</li>` : ''}</ul>`}
        <div class="muted" style="margin-top:8px">Fonte: Meta (Facebook e Instagram). A Meta atualiza os números a cada 15 minutos, em média, e pode corrigir os dias mais recentes.</div></div>
    </div>`;
  }
  function vCampanhas(c, d, x) {
    const sel = escolhida(d), l = sel ? [sel] : d.campanhas;
    return rodape(d, x) + `<div class="card" style="overflow-x:auto"><h3>Campanhas</h3>${!l.length ? '<div class="muted">Nenhuma campanha com veiculação neste período nem no anterior.</div>' : `<table><thead><tr><th>Campanha</th><th>Objetivo</th><th>Orçamento</th><th>Investimento</th><th>Resultado principal</th><th>Custo por resultado</th><th>Variação do custo</th><th>Situação</th></tr></thead><tbody>
      ${l.map(q => { const cu = custo(q.atual.inv, q.atual.res, q.tipo); return `<tr><td>${esc(q.nome)}</td><td>${TIPOS[q.tipo].nome}</td><td class="num">${textoOrc(q.orc)}</td><td class="num">${BRL(q.atual.inv)}</td><td class="num">${q.atual.res == null ? 'Indisponível' : NUM(q.atual.res)} <span class="muted">${TIPOS[q.tipo].res}</span></td>
        <td class="num">${cu == null ? '—' : DEC(cu)}${TIPOS[q.tipo].porMil ? ' <span class="muted">por mil</span>' : ''}</td><td>${htmlVar(cu, custo(q.anterior.inv, q.anterior.res, q.tipo), 'desce')}</td><td>${pilula(q.situacao)}</td></tr>`; }).join('')}
      </tbody></table>`}</div>`;
  }
  const FORMATO = {video: 'Vídeo', reels: 'Vídeo (Reels)', carrossel: 'Carrossel', catalogo: 'Catálogo de produtos', foto: 'Foto', card: 'Card (imagem com botão)', post: 'Post', misto: 'Vídeo e imagem (a Meta alterna)'};
  function vCriativos(c, d, x) {
    if (!d.anuncios.length) return rodape(d, x) + cartao('Saúde dos criativos', 'Nenhum anúncio com veiculação neste período.');
    const parado = q => PARADO.test(q.situacao), ORD = {bad: 0, warn: 1, ok: 2, neu: 3}, ordem = q => parado(q) ? 4 : ORD[q.saude.k];
    const l = [...d.anuncios].sort((a, b) => ordem(a) - ordem(b) || b.atual.inv - a.atual.inv), conta = n => l.filter(q => ordem(q) === n).length;
    const NOME = {bad: 'Ruim', warn: 'Atenção', ok: 'Bom', neu: 'Poucos dados'};
    return rodape(d, x) + `<div class="row" style="margin-bottom:10px">${[['bad', conta(0), 'ruim', 'ruins'], ['warn', conta(1), 'pede atenção', 'pedem atenção'], ['ok', conta(2), 'bom', 'bons'], ['neu', conta(3), 'com poucos dados', 'com poucos dados'], ['neu', conta(4), 'pausado', 'pausados']].filter(q => q[1]).map(([k, n, um, v]) => `<span class="pill ${k}">${n} ${n === 1 ? um : v}</span>`).join('')}</div>
    <div class="info" style="margin-bottom:14px">${l.length === 1 ? 'Anúncio com veiculação no período.' : `Os ${l.length} anúncios com maior investimento no período, com os piores primeiro.`} As notas comparam cada anúncio com outros que disputam o mesmo público e só aparecem a partir de 500 impressões.</div><div class="grid2">${l.map(q => {
      const m = q.atual, f = freq(m), ct = ctr(m), pa = parado(q), k = pa ? 'neu' : q.saude.k, grave = k === 'bad', obs = q.saude.obs.length ? q.saude.obs : [k === 'ok' ? 'Sem problemas no período.' : m.imp < 1000 ? 'Menos de mil impressões: ainda é cedo para avaliar.' : 'Sem problemas no período.'];
      return `<div class="card" data-saude="${k}"${grave ? ' style="border:2px solid var(--bad)"' : ''}>${q.img ? `<img src="${esc(q.img)}" alt="Miniatura do anúncio ${esc(q.nome)}" referrerpolicy="no-referrer" loading="lazy" style="width:100%;max-height:320px;object-fit:contain;border-radius:10px;background:var(--line)">` : `<div class="thumb" style="--c:${c.cor}">Miniatura indisponível</div>`}
        <div class="between" style="margin-top:8px"><b>${esc(q.nome)}</b><span class="pill ${k}">${pa ? 'Pausado' : NOME[k]}</span></div>
        <div class="muted">Formato: <b>${FORMATO[q.formato] || 'não informado pela Meta'}</b></div>
        <div class="muted">Campanha: ${esc(q.campanha)}</div>${/^https:\/\//.test(q.link || '') ? `
        <div style="margin-top:6px"><a href="${esc(q.link)}" target="_blank" rel="noopener noreferrer" style="color:var(--pri,inherit);font-weight:600">${/video|reels/.test(q.formato) ? 'Assistir ao anúncio' : 'Abrir o anúncio'} ↗</a></div>` : ''}
        <div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:color-mix(in srgb,var(--${k}) 10%,var(--card));${grave ? 'color:var(--bad);' : ''}"><b>Observação:</b> ${obs.map(esc).join(' ')}</div>
        <div class="row" style="margin-top:8px;gap:6px">${nota('Qualidade', q.notas.qualidade)}${nota('Engajamento', q.notas.engajamento)}${nota('Conversão', q.notas.conversao)}</div>
        <div class="muted num" style="margin-top:8px">Investimento ${BRL(m.inv)} · Impressões ${NUM(m.imp)} · CTR ${ct == null ? '—' : PCT(ct)} · CPC ${m.cliq ? DEC(m.inv / m.cliq) : '—'} · Frequência ${f ? f.toFixed(2).replace('.', ',') : '—'}${m.leads ? ' · Leads ' + NUM(m.leads) : ''}${m.msg ? ' · Conversas ' + NUM(m.msg) : ''}</div></div>`; }).join('')}</div>`;
  }
  const GENERO = {female: 'Feminino', male: 'Masculino', unknown: 'Não informado'};
  function vPublico(c, d, x) {
    if (d.desde) return rodape(d, x) + cartao('Raio X do público', `Este período é antigo demais para esta tela. A Meta só guarda o perfil do público dos últimos 13 meses: escolha uma data a partir de ${dma(d.desde)}. As outras abas mostram este período normalmente.`);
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
  // Saúde do cliente: verba, conta na Meta, orçamento do mês e anúncios no ar nos últimos 7 dias.
  function saudeDe(q, c) {
    const a = q.anuncios || {bad: 0, warn: 0, ok: 0, neu: 0}, muita = c ? alertasDeOrcamento(c, q) : [], n = (v, um, varios) => v === 1 ? '1 ' + um : v + ' ' + varios;
    if (a.bad) muita.push(n(a.bad, 'anúncio com desempenho ruim', 'anúncios com desempenho ruim') + '.');
    if (muita.length) return {k: 'bad', t: 'Muita atenção', ord: 0, motivo: muita.join(' ')};
    if (a.warn) return {k: 'warn', t: 'Atenção', ord: 1, motivo: n(a.warn, 'anúncio pede atenção', 'anúncios pedem atenção') + '.'};
    return a.ok ? {k: 'ok', t: 'Saudável', ord: 2} : null;
  }
  CAMPANHAS_REAIS.saude = c => {
    const q = S.sessao && resumo().d?.itens.find(i => i.empresa === idEmpresa(c.id));
    return q && !q.erro ? saudeDe(q, c) : null;
  };
  CAMPANHAS_REAIS.avisar = c => {
    const q = resumo().d?.itens.find(i => i.empresa === idEmpresa(c.id)), resta = q && !q.erro ? restaDe(c, q) : null;
    return verbaBaixa(resta) ? `<span style="margin-left:10px">${botaoWhats(c, resta, 'link')}</span>` : '';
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
