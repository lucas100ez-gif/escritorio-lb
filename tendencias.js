// Assuntos em alta no Google por nicho, na aba Inteligência de mercado. Carregado depois de nuvem.js.
// A busca é feita no servidor (função "tendencias"); aqui só se lê o resultado guardado no banco.
(() => {
  if (!window.LB_NUVEM) return;
  const {sb, idEmpresa} = window.LB_NUVEM, SEMANA = 7 * 864e5;
  const UFS = {AC:'Acre',AL:'Alagoas',AP:'Amapá',AM:'Amazonas',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',ES:'Espírito Santo',GO:'Goiás',MA:'Maranhão',MT:'Mato Grosso',MS:'Mato Grosso do Sul',MG:'Minas Gerais',PA:'Pará',PB:'Paraíba',PR:'Paraná',PE:'Pernambuco',PI:'Piauí',RJ:'Rio de Janeiro',RN:'Rio Grande do Norte',RS:'Rio Grande do Sul',RO:'Rondônia',RR:'Roraima',SC:'Santa Catarina',SP:'São Paulo',SE:'Sergipe',TO:'Tocantins'};
  // Ponto de partida para o administrador; nada é pesquisado antes de ele salvar.
  const SUGESTOES = {
    'Imobiliária de alto padrão': 'apartamento à venda, casa à venda, financiamento imobiliário',
    'Loja de veículos': 'carros usados, seminovos, financiamento de veículos',
    'Farmácia de manipulação': 'farmácia de manipulação, suplemento, skincare',
    'Barbearia e salão': 'barbearia, corte de cabelo masculino, corte de cabelo feminino',
    'Clínica de saúde': 'clínica médica, exames, consulta médica'
  };
  let sessao = null, porEmpresa = {}; // id da empresa: {pronto, nicho, res, buscando, erro}

  const naTela = c => S.area === 'cliente' && S.cli === c.id && S.aba === 'mercado';
  function redesenhar(c, s) { if (sessao === s && S === s && naTela(c)) render(); }

  async function ler(c, e) {
    const id = idEmpresa(c.id), admin = S.perfil === 'admin';
    const [t, n] = await Promise.all([
      sb.from('tendencias').select('dados,buscado_em').eq('client_id', id).maybeSingle(),
      admin ? sb.from('nichos').select('termos,uf').eq('client_id', id).maybeSingle() : {data: null}
    ]);
    if (t.error || n.error) throw t.error || n.error;
    e.res = t.data; e.nicho = n.data; e.pronto = true;
  }
  async function buscar(c, e, s, forcar) {
    e.buscando = true; e.erro = ''; redesenhar(c, s);
    const {error} = await sb.functions.invoke('tendencias', {body: {empresa: idEmpresa(c.id), forcar}});
    const msg = error ? (await error.context?.json?.().catch(() => null))?.erro || 'Não foi possível buscar agora. Tente novamente.' : '';
    if (S !== s) return;
    if (!error) await ler(c, e);
    e.erro = msg; e.buscando = false; redesenhar(c, s);
  }
  function abrir(c) {
    const s = S;
    if (sessao !== s) { sessao = s; porEmpresa = {}; }
    if (porEmpresa[c.id]) return porEmpresa[c.id];
    const e = porEmpresa[c.id] = {};
    (async () => {
      await ler(c, e);
      if (S !== s) return;
      const vencido = !e.res?.buscado_em || Date.now() - Date.parse(e.res.buscado_em) > SEMANA;
      // O resultado antigo continua na tela enquanto o novo é buscado.
      if (vencido && (e.nicho || e.res)) await buscar(c, e, s, false); else redesenhar(c, s);
    })().catch(x => { console.error('tendências', x.code, x.message); e.pronto = true; e.buscando = false; e.erro = 'Não foi possível carregar agora. Tente novamente.'; redesenhar(c, s); });
    return e;
  }

  const lista = (titulo, itens) => `<div style="flex:1;min-width:220px"><b>${titulo}</b>${itens}</div>`;
  const linha = (t, v) => `<div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(t)}</span>${v}</div>`;
  // Acima de 5.000% o Google não informa o número: chama de aumento repentino.
  const alta = v => `<span class="pill ok">${/%/.test(v) ? esc(v) : 'Aumento repentino'}</span>`;
  function cartao(i) {
    const onde = i.local === 'BR' ? 'Brasil' : UFS[i.local] || i.local;
    return `<div class="card" data-termo="${esc(i.termo)}"><div class="between"><h3>${esc(i.termo)}</h3><span class="pill neu">${esc(onde)}</span></div>
      ${!i.alta.length && !i.mais.length ? '<div class="muted">O Google não registrou buscas suficientes nos últimos 30 dias.</div>' : `<div class="row" style="align-items:flex-start;gap:20px">
      ${lista('Em alta', i.alta.length ? i.alta.map(x => linha(x.t, alta(x.v))).join('') : '<div class="muted">Nada em alta no período.</div>')}
      ${i.mais.length ? lista('Mais buscados', i.mais.slice(0, 5).map(x => linha(x.t, '')).join('')) : ''}</div>`}</div>`;
  }
  function formulario(c, e) {
    const uf = e.nicho ? e.nicho.uf || '' : (c.cidade.match(/[-/,]\s*([a-z]{2})\s*$/i)?.[1] || '').toUpperCase();
    return `<form class="card" data-tendencias="${esc(c.id)}" style="display:grid;gap:10px"><h3>Palavras do nicho</h3>
      <div class="muted">Só você vê esta parte. Escolha de 1 a 5 palavras que o público de ${esc(c.nome)} digita no Google, separadas por vírgula. O resultado se renova a cada 7 dias, quando alguém abre esta aba.</div>
      <label>Palavras <input name="termos" maxlength="400" required value="${esc(e.nicho ? e.nicho.termos.join(', ') : SUGESTOES[c.seg] || '')}"></label>
      <label>Estado <select name="uf"><option value="">Brasil inteiro</option>${Object.entries(UFS).map(([k, n]) => `<option value="${k}" ${k === uf ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <div class="row"><button type="submit" ${e.buscando ? 'disabled' : ''}>${e.buscando ? 'Buscando…' : 'Salvar e buscar'}</button></div></form>`;
  }
  function vMercado(c) {
    const e = abrir(c), admin = S.perfil === 'admin' && !S.apres, dados = e.res?.buscado_em ? e.res.dados : null;
    const quando = dados && new Date(e.res.buscado_em).toLocaleDateString('pt-BR');
    return `<div class="card"><h3>Assuntos em alta no Google</h3><div class="muted">${!e.pronto ? 'Carregando…' : dados ? `O que mais cresceu nas buscas ligadas ao seu nicho, nos últimos 30 dias em relação aos 30 anteriores. Atualizado em ${quando}. Fonte: Google Trends.` : e.buscando ? 'Buscando no Google Trends. Pode levar um minuto.' : 'Nenhuma pesquisa registrada ainda.'}</div>
      ${dados && e.buscando ? '<div class="muted" style="margin-top:6px">Atualizando… O resultado anterior continua abaixo.</div>' : ''}</div>
      ${admin && e.erro ? `<div class="banner" role="alert">${esc(e.erro)}</div>` : ''}
      ${dados ? dados.map(i => cartao(i)).join('') : ''}
      ${admin && e.pronto ? formulario(c, e) : ''}`;
  }
  const semDadosBase = semDadosCliente;
  semDadosCliente = (aba, c) => aba === 'mercado' ? vMercado(c) : semDadosBase(aba, c);

  document.addEventListener('submit', ev => {
    const f = ev.target.closest('[data-tendencias]');
    if (!f) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const c = S.clientes.find(x => x.id === f.dataset.tendencias), e = porEmpresa[c.id], s = S, campo = f.elements.termos;
    const termos = [...new Set(campo.value.split(',').map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean))];
    if (termos.length < 1 || termos.length > 5) {
      campo.setCustomValidity('Escreva de 1 a 5 palavras, separadas por vírgula.'); campo.reportValidity();
      campo.addEventListener('input', () => campo.setCustomValidity(''), {once: true});
      return;
    }
    const nicho = {termos, uf: f.elements.uf.value || null};
    f.querySelector('button').disabled = true;
    (async () => {
      const r = await sb.from('nichos').upsert({client_id: idEmpresa(c.id), ...nicho, atualizado_em: new Date().toISOString()});
      if (r.error) throw r.error;
      e.nicho = nicho;
      await buscar(c, e, s, true);
    })().catch(x => { console.error('tendências', x.code, x.message); e.buscando = false; e.erro = 'Não foi possível salvar as palavras. Tente novamente.'; redesenhar(c, s); });
  }, true);
})();
