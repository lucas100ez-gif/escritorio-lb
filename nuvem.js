// Ligação do Escritório Virtual com o Supabase: login, dados e "Gerenciar acesso ao portal".
// O painel (index.html) continua igual: ele lê e altera o estado S e chama save().
// Aqui S é carregado do banco, e save() grava só o que mudou. Quem decide o que cada
// pessoa pode ler ou gravar é o banco (RLS), não esta tela.
(() => {
  const CFG = window.LB_CONFIG;
  if (!CFG) return;
  // Links no formato padrão do Supabase trazem a sessão depois do #; lidos antes que o cliente os consuma.
  const doLink = new URLSearchParams(location.hash.slice(1));
  // Cada endereço (admin/ e cliente/) guarda a própria sessão, então dá para usar os dois no mesmo navegador.
  const PORTA = window.LB_PORTA, chaveSessao = p => 'lb-sessao-' + (CFG.ambiente === 'producao' ? 'producao-' : '') + p; // staging e produção dividem o domínio
  const sb = supabase.createClient(CFG.url, CFG.chave, PORTA ? {auth: {storageKey: chaveSessao(PORTA)}} : {});
  const agora = () => new Date().toISOString();

  // ===== Leitura e gravação =====
  const EST = {novo:'Novo contato', diagnostico:'Diagnóstico', reuniao:'Reunião agendada', proposta:'Proposta enviada', negociacao:'Negociação', fechado:'Contrato fechado', onboarding:'Onboarding', ativo:'Cliente ativo', nao_convertido:'Oportunidade perdida'};
  const EST_DB = Object.fromEntries(Object.entries(EST).map(([k, v]) => [v, k]));
  let porApp = new Map(), porBanco = new Map(); // empresa: id usado no painel <-> id do banco
  const idEmpresa = app => porApp.get(app)?.uuid ?? null;
  const idPorNome = nome => { const c = S.clientes.find(x => x.nome === nome); return c ? idEmpresa(c.id) : null; };
  const nomeEmpresa = id => porBanco.get(id)?.nome ?? '';
  const ok = r => { if (r.error) throw r.error; return r.data; };

  async function ler(tabela, colunas, ordem = 'id') {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const p = ok(await sb.from(tabela).select(colunas).order(ordem).range(i, i + 999));
      out.push(...p);
      if (p.length < 1000) return out;
    }
  }

  const COLS_CLI = 'id,codigo,nome,status,segmento,cidade,cor,orcamento_midia,inadimplente,arquivado_em,whatsapp';
  const daSolic = x => ({id: x.id, cli: porBanco.get(x.client_id)?.app, t: x.texto, st: x.status});
  async function carregarDados(admin) {
    const nada = Promise.resolve([]);
    const [cli, mens, reun, sol, tar, opp, ctr] = await Promise.all([
      ler('clients', COLS_CLI), ler('financeiro_contratos', admin ? 'client_id,valor_mensal,dia_vencimento' : 'client_id,dia_vencimento', 'client_id'),
      ler('agenda_eventos', 'id,client_id,inicio,pauta,status'), ler('solicitacoes', 'id,client_id,texto,status,criado_em', 'criado_em'),
      admin ? ler('agenda_tarefas', 'id,titulo,client_id,responsavel,prioridade,prazo,status,origem') : nada,
      admin ? ler('crm_oportunidades', 'id,titulo,nome_empresa,valor_potencial,estagio,criado_em', 'criado_em') : nada,
      admin ? ler('contratos', 'id,client_id,numero,contratante,valor_mensal,inicio,fim,status,assinatura,criado_em,contratos_versoes(numero,dados,data_emissao,criado_em)', 'criado_em') : nada
    ]);
    const valor = new Map(mens.map(m => [m.client_id, Number(m.valor_mensal)])), dia = new Map(mens.map(m => [m.client_id, m.dia_vencimento]));
    porApp = new Map(); porBanco = new Map();
    S.clientes = cli.map(c => {
      const id = c.codigo || c.id, ref = {uuid: c.id, app: id, nome: c.nome};
      porApp.set(id, ref); porBanco.set(c.id, ref);
      return {id, nome: c.nome, seg: c.segmento || '', cidade: c.cidade || '—', cor: /^#[0-9a-f]{3,8}$/i.test(c.cor) ? c.cor : '#467BB4', mens: valor.get(c.id) || 0, orc: Number(c.orcamento_midia), diaVenc: dia.get(c.id) || undefined, whats: c.whatsapp || undefined, status: c.status === 'ativo' && !c.arquivado_em ? 'ativo' : 'inativo', inad: c.inadimplente};
    });
    S.reunioes = reun.filter(r => r.status !== 'cancelado').map(r => ({id: r.id, data: r.inicio.slice(0, 10), hora: r.inicio.slice(11, 16), cli: nomeEmpresa(r.client_id), pauta: r.pauta || ''}));
    S.solic = sol.map(daSolic);
    S.tarefas = tar.map(t => ({id: t.id, t: t.titulo, cli: nomeEmpresa(t.client_id), resp: t.responsavel || '', pri: t.prioridade === 'media' ? 'média' : t.prioridade, prazo: t.prazo, feita: t.status === 'concluida', origem: t.origem === 'manual' ? 'Manual' : t.origem}));
    S.opps = opp.map(o => ({id: o.id, nome: o.titulo || o.nome_empresa, cli: o.nome_empresa, valor: Number(o.valor_potencial), etapa: EST[o.estagio]}));
    S.contratos = ctr.filter(c => c.status === 'assinado').map(c => ({id: c.id, cli: nomeEmpresa(c.client_id) || c.contratante, modelo: 'Gestão de tráfego pago', status: 'Ativo', inicio: c.inicio, fim: c.fim, valor: Number(c.valor_mensal)}));
    S.docs = ctr.filter(c => c.numero).map(c => ({id: c.id, numero: c.numero, cliId: porBanco.get(c.client_id)?.app || '', status: 'Aguardando assinatura', assinatura: c.assinatura,
      versoes: c.contratos_versoes.sort((a, b) => a.numero - b.numero).map(v => ({n: v.numero, dados: v.dados, dataEmissao: v.data_emissao, emitidoEm: v.criado_em}))}));
    fotografar();
  }

  // Um gravador por coleção: recebe o item e a versão anterior (null = item novo).
  const GRAVAR = {
    async clientes(c, antes) {
      const linha = {nome: c.nome, segmento: c.seg, cidade: c.cidade, cor: c.cor, orcamento_midia: c.orc, inadimplente: c.inad, whatsapp: c.whats ?? null};
      if (!antes) {
        const uuid = crypto.randomUUID();
        ok(await sb.from('clients').insert({...linha, id: uuid, codigo: c.id, status: 'ativo'}));
        const ref = {uuid, app: c.id, nome: c.nome}; porApp.set(c.id, ref); porBanco.set(uuid, ref);
      } else ok(await sb.from('clients').update({...linha, atualizado_em: agora()}).eq('id', idEmpresa(c.id)));
      if (!antes || antes.mens !== c.mens || antes.diaVenc !== c.diaVenc) ok(await sb.from('financeiro_contratos').upsert({client_id: idEmpresa(c.id), valor_mensal: c.mens, dia_vencimento: c.diaVenc ?? null, atualizado_em: agora()}));
    },
    async reunioes(r, antes) {
      const l = {client_id: idPorNome(r.cli), inicio: `${r.data}T${r.hora}:00`, pauta: r.pauta};
      ok(antes ? await sb.from('agenda_eventos').update(l).eq('id', r.id) : await sb.from('agenda_eventos').insert({...l, id: r.id, tipo: 'individual', titulo: 'Reunião', duracao_min: 60}));
    },
    async solic(x, antes) {
      ok(antes ? await sb.from('solicitacoes').update({texto: x.t, status: x.st}).eq('id', x.id) : await sb.from('solicitacoes').insert({id: x.id, client_id: idEmpresa(x.cli), texto: x.t, status: x.st}));
    },
    async tarefas(t, antes) {
      const l = {titulo: t.t, client_id: idPorNome(t.cli), responsavel: t.resp, prioridade: t.pri === 'média' ? 'media' : t.pri, prazo: t.prazo, status: t.feita ? 'concluida' : 'pendente', origem: t.origem};
      ok(antes ? await sb.from('agenda_tarefas').update(l).eq('id', t.id) : await sb.from('agenda_tarefas').insert({...l, id: t.id}));
    },
    async opps(o, antes) {
      const l = {titulo: o.nome, nome_empresa: o.cli, valor_potencial: o.valor, estagio: EST_DB[o.etapa], client_id: idPorNome(o.cli), atualizado_em: agora()};
      ok(antes ? await sb.from('crm_oportunidades').update(l).eq('id', o.id) : await sb.from('crm_oportunidades').insert({...l, id: o.id}));
    },
    async docs(d, antes) {
      const v = d.versoes[d.versoes.length - 1], x = v.dados;
      const l = {client_id: idEmpresa(d.cliId), contratante: x.razao, valor_mensal: x.valorMensal, dia_vencimento: x.diaVenc, prazo_meses: x.prazoMeses, inicio: x.inicio, fim: addMeses(x.inicio, Number(x.prazoMeses)), cidade: x.cidade, comarca: x.comarca, status: d.assinatura ? 'assinado' : 'enviado', assinatura: d.assinatura, atualizado_em: agora()};
      ok(antes ? await sb.from('contratos').update(l).eq('id', d.id) : await sb.from('contratos').insert({...l, id: d.id, numero: d.numero, modelo_id: 'gestao-trafego'}));
      for (const n of d.versoes.slice(antes ? antes.versoes.length : 0)) {
        const el = document.createElement('div'); el.innerHTML = docHTML(n.dados, n.dataEmissao);
        ok(await sb.from('contratos_versoes').insert({contrato_id: d.id, numero: n.n, texto: el.textContent, dados: n.dados, data_emissao: n.dataEmissao, criado_em: n.emitidoEm}));
      }
    }
  };
  // Só reuniões têm botão de remover no painel. Nada mais é apagado do banco por aqui.
  const APAGAR = {reunioes: id => sb.from('agenda_eventos').delete().eq('id', id)};

  let foto = {}, fila = Promise.resolve(), pendentes = 0;
  function fotografar() { foto = {}; for (const k in GRAVAR) foto[k] = new Map((S[k] || []).map(x => [x.id, JSON.stringify(x)])); }
  function enfileirar(fn) {
    pendentes++;
    const sessao = S;
    fila = fila.then(async () => { if (S === sessao) await fn(); }).catch(async e => {
      if (S !== sessao) return;
      console.error('gravação', e.code, e.message);
      // O que não foi aceito pelo banco não fica na tela como se estivesse salvo.
      await carregarDados(S.perfil === 'admin').catch(() => {});
      render();
      avisar(e.code === '23505' ? 'Não foi salvo: já existe um registro com este nome ou número.' : 'A última alteração não foi salva. Confira sua conexão e tente de novo.');
    }).finally(() => { pendentes--; });
  }
  // Com o Jornal aberto, os pedidos dos clientes chegam sem recarregar a página.
  setInterval(async () => {
    if (!S.sessao || S.perfil !== 'admin' || document.hidden || pendentes || rota() !== 'jornal') return;
    const sessao = S, sol = await ler('solicitacoes', 'id,client_id,texto,status,criado_em', 'criado_em').catch(() => null);
    if (!sol || S !== sessao || pendentes || sol.length === S.solic.length) return;
    S.solic = sol.map(daSolic); foto.solic = new Map(S.solic.map(x => [x.id, JSON.stringify(x)]));
    if (rota() === 'jornal') render();
  }, 60000);
  const PREFS = ['tema', 'recolhido', 'periodo', 'visao', 'iaZiri'];
  save = function () {
    // Neste aparelho ficam só preferências de tela; dados de clientes, nunca.
    try { localStorage.setItem('lb-prefs', JSON.stringify(Object.fromEntries(PREFS.map(k => [k, S[k]])))); } catch (e) {}
    if (!S.sessao) return;
    for (const k in GRAVAR) {
      const atual = new Set();
      for (const x of S[k] || []) {
        atual.add(x.id);
        const j = JSON.stringify(x), a = foto[k].get(x.id);
        if (a === j) continue;
        foto[k].set(x.id, j);
        const item = JSON.parse(j), antes = a ? JSON.parse(a) : null;
        enfileirar(() => GRAVAR[k](item, antes));
      }
      if (APAGAR[k]) for (const id of [...foto[k].keys()]) if (!atual.has(id)) { foto[k].delete(id); enfileirar(async () => ok(await APAGAR[k](id))); }
    }
  };
  uid = () => crypto.randomUUID();
  window.addEventListener('beforeunload', e => { if (pendentes || S.docDraft) e.preventDefault(); });

  // ===== Sessão =====
  function estadoVazio() {
    const n = seedState();
    for (const k of ['clientes', 'solic', 'tarefas', 'opps', 'contratos', 'reunioes']) n[k] = [];
    n.docs = []; n.cli = '';
    try { const p = JSON.parse(localStorage.getItem('lb-prefs')) || {}; for (const k of PREFS) if (p[k] !== undefined) n[k] = p[k]; } catch (e) {}
    return n;
  }
  S = estadoVazio();
  fotografar();
  let nomeUsuario = '';
  const erroLogin = t => { $('#l-erro').textContent = t; };
  const avisoLogin = t => { $('#l-aviso').textContent = t; };

  // O perfil e a empresa vêm do banco. O endereço da página e a aba escolhida não influenciam.
  async function abrirSessao() {
    const p = ok(await sb.rpc('iniciar_acesso'));
    if (!p || !p.perfil) {
      await sb.auth.signOut();
      erroLogin('Seu acesso ao portal não está ativo. Fale com a LB.');
      return;
    }
    const admin = p.perfil === 'admin', certa = admin ? 'admin' : 'cliente';
    if (PORTA && PORTA !== certa) {
      // Entrou pelo endereço da outra área: a sessão segue junto para o endereço certo.
      localStorage.setItem(chaveSessao(certa), localStorage.getItem(chaveSessao(PORTA)));
      localStorage.removeItem(chaveSessao(PORTA));
      location.replace('../' + certa + '/');
      return;
    }
    S = estadoVazio();
    S.perfil = admin ? 'admin' : 'cliente';
    nomeUsuario = p.nome;
    await carregarDados(admin);
    if (admin) S.cli = S.clientes[0]?.id || '';
    else { S.cli = S.perfilCli = porBanco.get(p.empresa).app; }
    S.sessao = true;
    $('#l-senha').value = ''; erroLogin(''); avisoLogin('');
    if (!admin) location.hash = '#cliente';
    else if (location.hash === '#cliente' || !location.hash) location.hash = '#jornal';
    render();
    if (admin) carregarIAs();
  }
  function encerrarTela() {
    const cliente = ehCliente();
    S = estadoVazio(); ias = null; iaErro = false; fotografar(); porApp.clear(); porBanco.clear(); nomeUsuario = '';
    fechar(); $('#view').innerHTML = ''; $('#nav').innerHTML = ''; $('#chat').innerHTML = ''; $('#titulo').textContent = ''; $('#sub').textContent = ''; $('#prof-txt').innerHTML = '';
    location.hash = cliente ? '#cliente' : '#jornal';
    render();
  }
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && S.sessao) setTimeout(encerrarTela); });

  async function entrarComSenha(email, senha) {
    if (!email || !senha) { erroLogin('Informe e-mail e senha.'); return; }
    erroLogin(''); avisoLogin('Entrando…');
    const {error} = await sb.auth.signInWithPassword({email: email.trim(), password: senha});
    avisoLogin('');
    if (error) {
      erroLogin(error.code === 'user_banned' ? 'Seu acesso ao portal não está ativo. Fale com a LB.' : error.code === 'invalid_credentials' ? 'E-mail ou senha inválidos.' : 'Não foi possível entrar agora. Tente novamente em instantes.');
      return;
    }
    await abrirSessao();
  }
  async function recuperar() {
    const email = $('#l-email').value.trim();
    erroLogin('');
    if (!email) { erroLogin('Digite seu e-mail e clique em "Recuperar senha".'); return; }
    const {error} = await sb.auth.resetPasswordForEmail(email);
    // A resposta não revela se o e-mail existe.
    if (error && error.status !== 429 && error.status < 500) console.error('recuperação', error.code);
    if (error && (error.status === 429 || !error.status || error.status >= 500)) erroLogin('Não foi possível enviar agora. Aguarde alguns minutos e tente de novo.');
    else avisoLogin('Se este e-mail tiver acesso, você receberá um link para criar uma nova senha.');
  }

  // ===== Convite e nova senha =====
  // O código do e-mail só é usado quando a pessoa envia o formulário, para que
  // verificadores automáticos de links não gastem o convite antes dela.
  let link = null;
  function telaNovaSenha() {
    const convite = link.tipo === 'invite';
    abrirModal(`<b>${convite ? 'Defina sua senha' : 'Crie uma nova senha'}</b>
      <div class="muted">${convite ? 'Este é o seu primeiro acesso ao portal.' : 'A nova senha substitui a anterior.'} Use pelo menos 8 caracteres, com letras e números.</div>
      <form data-nuvem-form="senha" style="display:grid;gap:10px">
        <label>Nova senha <input name="senha" type="password" autocomplete="new-password" minlength="8" required></label>
        <label>Repita a senha <input name="repete" type="password" autocomplete="new-password" minlength="8" required></label>
        <div id="ns-erro" style="color:var(--bad)" role="alert"></div>
        <div class="row"><button type="submit">Salvar e entrar</button></div>
      </form>`);
  }
  async function salvarSenha(d) {
    const erro = t => { $('#ns-erro').textContent = t; };
    if (d.senha !== d.repete) return erro('As senhas não são iguais.');
    if (d.senha.length < 8 || !/[a-z]/i.test(d.senha) || !/\d/.test(d.senha)) return erro('Use pelo menos 8 caracteres, com letras e números.');
    if (!link.usado) {
      const r = await sb.auth.verifyOtp({token_hash: link.token, type: link.tipo});
      if (r.error) return erro('Este link expirou ou já foi usado. Peça um novo convite à LB ou use "Recuperar senha".');
      link.usado = true;
    }
    const {error} = await sb.auth.updateUser({password: d.senha});
    if (error && error.code !== 'same_password') return erro(error.code === 'weak_password' ? 'Esta senha é fraca. Escolha outra.' : 'Não foi possível salvar a senha. Tente novamente.');
    link = null; fechar();
    await abrirSessao();
  }

  // ===== Gerenciar acesso ao portal =====
  const dataHora = iso => new Date(iso).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'});
  let acesso = null; // {id: empresa no painel, lista, aviso, erro, confirma}
  async function abrirAcesso(id) {
    acesso = {id, lista: null}; desenharAcesso();
    await atualizarAcessos();
  }
  async function atualizarAcessos() {
    const alvo = acesso;
    const r = await sb.from('acessos_portal').select('id,nome,email,ativo,user_id,convite_enviado_em,ultimo_acesso_em').eq('client_id', idEmpresa(alvo.id)).order('criado_em');
    if (acesso !== alvo) return;
    if (r.error) alvo.erro = 'Não foi possível carregar os usuários.'; else alvo.lista = r.data;
    desenharAcesso();
  }
  function desenharAcesso() {
    const c = S.clientes.find(x => x.id === acesso.id); if (!c) return;
    const b = (acao, t, a) => `<button type="button" class="sec" data-nuvem="acao" data-acao="${acao}" data-id="${a.id}">${t}</button>`;
    const linha = a => {
      const st = !a.ativo ? ['bad', 'Desativado'] : a.ultimo_acesso_em ? ['ok', 'Ativo'] : a.convite_enviado_em ? ['warn', 'Convite enviado'] : ['neu', 'Sem convite'];
      return `<div style="padding:10px 0;border-bottom:1px solid var(--line)" data-usuario="${esc(a.email)}">
        <div class="between"><b>${esc(a.nome)}</b><span class="pill ${st[0]}">${st[1]}</span></div>
        <div class="muted">${esc(a.email)}</div>
        <div class="muted">Último acesso: ${a.ultimo_acesso_em ? dataHora(a.ultimo_acesso_em) : 'nunca'}${a.convite_enviado_em ? ' · Convite em ' + dataHora(a.convite_enviado_em) : ''}</div>
        <div class="row" style="margin-top:6px">
          ${!a.ativo ? '' : a.ultimo_acesso_em ? b('redefinir', 'Enviar redefinição de senha', a) : b('convidar', a.convite_enviado_em ? 'Reenviar convite' : 'Enviar convite', a)}
          ${b(a.ativo ? 'desativar' : 'ativar', a.ativo ? 'Desativar acesso' : 'Ativar acesso', a)}
          ${b('remover', acesso.confirma === a.id ? 'Confirmar remoção' : 'Remover', a)}
        </div></div>`;
    };
    // A lista chega do banco depois de a janela abrir: o que já foi digitado não pode sumir no redesenho.
    const campos = () => [...$('#modal').querySelectorAll('[data-nuvem-form] input')];
    const digitado = acesso.aviso ? [] : campos().map(x => x.value), foco = campos().indexOf(document.activeElement);
    abrirModal(`<div class="between"><b>${esc(c.nome)}</b><button class="sec" data-act="fechar">Fechar</button></div>
      <div class="muted">${esc(c.seg)} · ${esc(c.cidade)} · Mensalidade ${BRL(c.mens)} · ${c.status === 'ativo' ? 'Cliente ativo' : 'Cliente inativo'}</div>
      <form data-nuvem-form="cadastro" style="display:grid;gap:10px">
        <label>WhatsApp principal <input name="whats" type="tel" maxlength="25" placeholder="(86) 99999-8888" value="${esc(mostrarWhats(c.whats))}"></label>
        <label>Dia do pagamento da mensalidade <input name="diaVenc" type="number" min="1" max="28" step="1" placeholder="1 a 28" value="${c.diaVenc || ''}"></label>
        <label>Orçamento de mídia mensal (R$) <input name="orc" type="number" min="0" step="0.01" value="${c.orc || ''}"></label>
        <div class="row"><button type="submit">Salvar cadastro</button></div>
      </form>
      <h3 style="margin:6px 0 0">Gerenciar acesso ao portal</h3>
      <div class="muted">Cada pessoa entra com o próprio e-mail e senha e vê somente os dados desta empresa.</div>
      ${acesso.erro ? `<div class="banner" role="alert">${esc(acesso.erro)}</div>` : ''}${acesso.aviso ? `<div class="info" role="status">${esc(acesso.aviso)}</div>` : ''}
      <div>${!acesso.lista ? '<div class="muted">Carregando…</div>' : acesso.lista.length ? acesso.lista.map(linha).join('') : '<div class="muted">Nenhum usuário vinculado a esta empresa.</div>'}</div>
      <form data-nuvem-form="acesso" style="display:grid;gap:10px">
        <label>Nome do usuário <input name="nome" maxlength="120" required></label>
        <label>E-mail de acesso <input name="email" type="email" maxlength="254" required></label>
        <div class="row"><button type="submit">Cadastrar e-mail</button></div>
      </form>`);
    campos().forEach((x, n) => { if (digitado[n]) x.value = digitado[n]; if (n === foco) x.focus(); });
  }
  async function chamarAcesso(corpo) {
    const alvo = acesso;
    $('#modal').querySelectorAll('button').forEach(x => { x.disabled = true; });
    alvo.erro = alvo.aviso = ''; alvo.confirma = null;
    const {data, error} = await sb.functions.invoke('gerenciar-acesso', {body: corpo});
    if (error) alvo.erro = (await error.context?.json?.().catch(() => null))?.erro || 'Não foi possível concluir. Tente novamente.';
    else alvo.aviso = data.mensagem;
    if (acesso === alvo && $('#fundo')) await atualizarAcessos();
  }

  function avisar(t) {
    $('#nuvem-aviso')?.remove();
    $('#view').insertAdjacentHTML('afterbegin', `<div class="banner" id="nuvem-aviso" role="alert">${esc(t)}</div>`);
  }

  // ===== Ajustes das telas que falavam em demonstração =====
  const renderLoginBase = renderLogin, renderBase = render;
  renderLogin = function () {
    renderLoginBase();
    for (const s of ['#l-demo', '#l-cli-box', '#login .banner']) $(s).hidden = true;
    $('#l-desc').textContent = $('#l-desc').textContent.replace(' Dados fictícios.', '') + (CFG.ambiente === 'producao' ? '' : ' Ambiente de testes (staging).');
  };
  render = function () {
    renderBase();
    if (!S.sessao) return;
    const cli = S.clientes.find(c => c.id === S.perfilCli);
    $('#prof-txt').innerHTML = ehCliente() ? `${esc(cli?.nome)}<br><small>${esc(nomeUsuario)}</small>` : `${esc(nomeUsuario)}<br><small>Administrador geral</small>`;
  };
  const semDemo = [
    ['Administrador (demonstrativo)', 'Administrador geral'],
    ['Dados desta pré-visualização', 'Dados do escritório'],
    ['Clientes, tarefas, oportunidades e contratos ficam salvos apenas neste navegador. Dados fictícios.', 'Clientes, tarefas, oportunidades e contratos ficam salvos no banco de dados da LB.'],
    ['Sem autenticação real. Perfis, permissões e histórico de atividades estão no backend em desenvolvimento.', 'Login individual por e-mail e senha. Cada cliente acessa somente os dados da própria empresa.'],
    ['Exportação não está disponível nesta pré-visualização.', 'A exportação ainda não está disponível.'],
    ['Nenhuma inteligência artificial está conectada. Status, consumo e custos abaixo são campos de demonstração.', 'Nenhuma inteligência artificial está conectada ainda.'],
    ['(fluxo demonstrativo)', '(fluxo planejado)'],
    ['e não são feitas por esta pré-visualização.', 'e ainda não foram configuradas.'],
    ['Assinaturas aqui são registros manuais demonstrativos, não assinaturas eletrônicas.', 'Assinaturas aqui são registros manuais, não assinaturas eletrônicas.'],
    ['Nenhum contrato emitido nesta prévia.', 'Nenhum contrato emitido ainda.'],
    ['Dados fixos do contratado (nome, documento, endereço e Pix) ficam na área protegida da aplicação definitiva e não aparecem nesta prévia pública.', 'Os dados do contratado (nome, documento, endereço e Pix) ainda não foram cadastrados e saem como [protegido] no contrato.'],
    ['Download em PDF não está disponível nesta prévia. A emissão', 'A emissão']
  ];
  for (const k of Object.keys(VIEWS)) {
    const base = VIEWS[k];
    VIEWS[k] = () => semDemo.reduce((h, [a, b]) => h.replaceAll(a, b), base()).replace(/<div class="row"[^>]*><button class="sec" data-act="restaurar">.*?<\/button><\/div>/, '');
  }
  // ===== Inteligências artificiais (só na administração) =====
  // As chaves ficam no servidor (função "ia"). Sem nenhuma chave, o Zirí segue com as respostas automáticas.
  const IA = {
    chatgpt: {n: 'ChatGPT', conta: 'https://platform.openai.com/api-keys', integ: 'OpenAI'},
    claude: {n: 'Claude', conta: 'https://platform.claude.com/settings/keys', integ: 'Anthropic'},
    muse: {n: 'Muse', conta: 'https://dev.meta.ai/'},
    gemini: {n: 'Gemini', conta: 'https://aistudio.google.com/apikey', integ: 'Gemini'},
    antigravity: {n: 'Google Antigravity', conta: 'https://aistudio.google.com/apikey'}
  };
  let ias = null, iaErro = false; // resposta de "situacao": {gasto, limite, ias: [...]}
  const infoIA = id => ias?.ias.find(x => x.id === id);
  const iaAtual = () => infoIA(S.iaZiri)?.chave ? S.iaZiri : ['claude', 'chatgpt', 'gemini', 'muse'].find(id => infoIA(id)?.chave) || '';
  const US = v => 'US$ ' + Number(v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  async function chamarIA(corpo) {
    const {data, error} = await sb.functions.invoke('ia', {body: corpo});
    if (error) throw new Error((await error.context?.json?.().catch(() => null))?.erro || 'Não foi possível falar com a IA agora. Tente novamente.');
    return data;
  }
  async function carregarIAs() {
    const sessao = S;
    try { const r = await chamarIA({acao: 'situacao'}); if (S !== sessao) return; ias = r; iaErro = false; } catch (e) { if (S !== sessao) return; iaErro = true; }
    if (location.hash === '#ia' || location.hash === '#integracoes') render(); else marcarIA();
  }
  function marcarIA() {
    const tag = $('#zi-painel .zi-tag'), id = S.perfil === 'admin' ? iaAtual() : '';
    if (!id) { tag.textContent = 'Respostas automáticas com os dados cadastrados'; return; }
    tag.innerHTML = `<label>Responde com <select data-nuvem-ia>${Object.keys(IA).filter(k => infoIA(k)?.chave).map(k => `<option value="${k}" ${k === id ? 'selected' : ''}>${IA[k].n}</option>`).join('')}</select></label>`;
  }
  const enviarZiriBase = enviarZiri;
  enviarZiri = function (texto) {
    const id = S.perfil === 'admin' ? iaAtual() : '';
    if (!id) return enviarZiriBase(texto);
    const t = (texto || '').trim(), chat = chatAtual(), sessao = S;
    if (!t || chat.some(m => m.espera)) return;
    chat.push({de: 'eu', t: t.slice(0, 8000)});
    const mensagens = chat.filter(m => !m.erro).map(m => ({de: m.de, t: m.t}));
    const r = {de: 'zi', ia: IA[id].n, espera: true, t: id === 'antigravity' ? 'Trabalhando no pedido. Pode levar alguns minutos; deixe esta página aberta.' : 'Pensando…'};
    chat.push(r); renderChat(); travarZiri();
    (async () => {
      let d = await chamarIA({acao: 'perguntar', ia: id, mensagens, empresa: S.area === 'cliente' ? idEmpresa(S.cli) : null});
      for (let n = 0, pedido = d.id; d.andamento; n++) {
        if (S !== sessao) return;
        if (n >= 120) throw new Error('O pedido passou de 10 minutos. Tente dividi-lo em partes menores.');
        await new Promise(ok => setTimeout(ok, CFG.esperaIA || 5000));
        d = await chamarIA({acao: 'consultar', id: pedido});
      }
      r.t = d.texto;
    })().catch(e => { r.t = e.message; r.erro = true; }).finally(() => {
      r.espera = false;
      if (S !== sessao) return;
      renderChat(); travarZiri(); carregarIAs().then(() => { $('#chat').scrollTop = $('#chat').scrollHeight; });
    });
  };
  function travarZiri() {
    const espera = chatAtual().some(m => m.espera);
    $('#zi-painel form').querySelectorAll('input,button').forEach(x => { x.disabled = espera; });
  }
  function vIAReal() {
    const algum = ias.ias.some(x => x.chave);
    return `<div class="${algum ? 'info' : 'banner'}">${algum ? 'As IAs conectadas respondem pelo Zirí, só na administração. O portal dos clientes continua com as respostas automáticas.' : 'Nenhuma IA conectada ainda. Cada uma precisa de uma chave de API da sua conta no fornecedor.'}</div>
    <div class="grid2">${IAS.map(i => {
      const id = Object.keys(IA).find(k => IA[k].n === i.n), x = infoIA(id), st = !x.chave ? ['neu', 'Não conectada'] : x.testada ? ['ok', 'Conectada'] : ['warn', 'Pronta para testar'];
      return `<div class="card" data-ia="${id}"><div class="between"><b>${i.n}</b><span class="pill ${st[0]}">${st[1]}</span></div>
      <div class="muted">${i.f}</div>
      <div class="muted" style="margin-top:8px">Neste mês: ${x.perguntas} ${x.perguntas === 1 ? 'pergunta' : 'perguntas'} · ${US(x.custo)} (estimativa)</div>
      <div class="muted">${id === 'antigravity' ? 'Usa a mesma chave do Gemini. Recebe só a sua pergunta, sem os dados do escritório.' : 'Modelo: ' + esc(x.modelo)}</div>
      <div class="row" style="margin-top:10px">${x.chave ? `<button class="sec" data-nuvem="ia" data-v="${id}">Conversar</button>` : `<a href="${IA[id].conta}" target="_blank" rel="noopener">Abrir a página de chaves</a>`}</div></div>`;
    }).join('')}</div>
    <div class="card"><h3>Gasto do mês</h3><div class="between"><span>${US(ias.gasto)} de ${US(ias.limite)}</span><span class="pill ${ias.gasto >= ias.limite ? 'bad' : 'neu'}">${ias.gasto >= ias.limite ? 'Limite atingido' : 'Dentro do limite'}</span></div>
      <div class="muted" style="margin-top:8px">Ao chegar no limite, as IAs param até o mês seguinte. O valor é uma estimativa pelos preços de tabela; a cobrança é feita por cada fornecedor.</div></div>
    <div class="card"><h3>O que é enviado para a IA</h3><div class="muted">A pergunta, a conversa aberta e os cadastros do escritório: clientes, mensalidades, reuniões, tarefas, solicitações e oportunidades. Contratos, documentos, e-mails e senhas não são enviados. O escritório não grava as conversas.</div></div>`;
  }
  const vIABase = VIEWS.ia, vIntegBase = VIEWS.integracoes;
  VIEWS.ia = () => ias ? vIAReal() : (iaErro ? '' : '<div class="muted">Consultando as IAs…</div>') + vIABase();
  VIEWS.integracoes = () => {
    if (!ias?.ias.some(x => x.chave)) return vIntegBase();
    return Object.entries(IA).reduce((h, [id, i]) => i.integ && infoIA(id).chave ? h.replace(`<td>${i.integ}</td><td><span class="pill neu">Não conectada</span></td><td class="muted">Nunca</td><td class="muted">Nenhuma concedida</td>`, `<td>${i.integ}</td><td><span class="pill ${infoIA(id).testada ? 'ok">Conectada' : 'warn">Pronta para testar'}</span></td><td class="muted">Sob demanda</td><td class="muted">Leitura dos cadastros, a cada pergunta</td>`) : h, vIntegBase())
      .replace('Nenhuma integração está conectada. Conexões reais exigem', 'As IAs são ligadas na Central de IAs. As outras integrações ainda não estão conectadas: exigem');
  };
  const renderComIA = render;
  render = function () { renderComIA(); if (S.sessao) { marcarIA(); travarZiri(); } };
  document.addEventListener('change', e => { if (e.target.matches('[data-nuvem-ia]')) { S.iaZiri = e.target.value; save(); } });

  // Usado pelos arquivos de cada integração (campanhas.js, biblioteca.js...), carregados depois deste.
  window.LB_NUVEM = {sb, idEmpresa, avisar};

  // ===== Eventos: chegam aqui antes do painel =====
  const falhou = e => { console.error(e); if (S.sessao) avisar('Não foi possível concluir. Tente novamente.'); else { avisoLogin(''); erroLogin('Não foi possível conectar. Tente novamente.'); } };
  document.addEventListener('click', e => {
    if (e.target.id === 'fundo' && link) { e.stopImmediatePropagation(); return; }
    const n = e.target.closest('[data-nuvem]');
    if (n) {
      e.stopImmediatePropagation();
      if (n.dataset.nuvem === 'ia') { S.iaZiri = n.dataset.v; S.zi = true; save(); render(); $('#zi-painel form input').focus(); }
      else if (n.dataset.nuvem === 'acesso') abrirAcesso(n.dataset.v).catch(falhou);
      else if (n.dataset.acao === 'remover' && acesso.confirma !== n.dataset.id) { acesso.confirma = n.dataset.id; desenharAcesso(); }
      else chamarAcesso({acao: n.dataset.acao, id: n.dataset.id}).catch(falhou);
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'demo' || act === 'restaurar') e.stopImmediatePropagation();
    if (act === 'recuperar') { e.stopImmediatePropagation(); recuperar().catch(falhou); }
    if (act === 'sair') { e.stopImmediatePropagation(); fila.then(() => sb.auth.signOut({scope: 'local'})).then(() => { if (S.sessao) encerrarTela(); }).catch(falhou); }
  }, true);
  document.addEventListener('submit', e => {
    const f = e.target, k = f.dataset.nuvemForm || (f.dataset.form === 'login' ? 'login' : '');
    if (f.dataset.form === 'novo-cli') {
      const nome = f.elements.nome.value.trim().toLowerCase();
      if (S.clientes.some(c => c.nome.trim().toLowerCase() === nome)) {
        e.preventDefault(); e.stopImmediatePropagation();
        f.elements.nome.setCustomValidity('Já existe um cliente com este nome.'); f.elements.nome.reportValidity();
        f.elements.nome.addEventListener('input', x => x.target.setCustomValidity(''), {once: true});
      }
      return;
    }
    if (!k) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const d = Object.fromEntries(new FormData(f).entries()), bt = f.querySelector('[type=submit]');
    if (k === 'cadastro') {
      const c = S.clientes.find(x => x.id === acesso.id), alvo = acesso;
      const w = numeroWhats(d.whats);
      if (d.whats.trim() && !w) { alvo.aviso = ''; alvo.erro = 'Confira o WhatsApp: use o DDD e o número, como (86) 99999-8888.'; desenharAcesso(); return; }
      c.whats = w || undefined; c.diaVenc = Number(d.diaVenc) || undefined; c.orc = Number(d.orc) || 0;
      bt.disabled = true; alvo.erro = alvo.aviso = ''; save();
      fila.then(() => {
        if (acesso !== alvo) return;
        const s = S.clientes.find(x => x.id === alvo.id);
        // Se o banco recusou, os dados foram lidos de novo e o valor antigo voltou.
        if (s?.diaVenc === c.diaVenc && s?.orc === c.orc && s?.whats === c.whats) alvo.aviso = 'Cadastro salvo.'; else alvo.erro = 'Não foi salvo. Confira os valores e tente de novo.';
        render(); if ($('#fundo')) desenharAcesso();
      });
      return;
    }
    const p = k === 'login' ? entrarComSenha(d.email, d.senha) : k === 'senha' ? salvarSenha(d) : chamarAcesso({acao: 'cadastrar', empresa: idEmpresa(acesso.id), nome: d.nome, email: d.email});
    bt.disabled = true;
    p.catch(falhou).finally(() => { bt.disabled = false; });
  }, true);

  // ===== Início =====
  (async () => {
    const q = new URLSearchParams(location.search), tipo = {convite: 'invite', recuperacao: 'recovery'}[q.get('acesso')];
    if (tipo && q.get('token')) {
      link = {tipo, token: q.get('token'), usado: false};
      // Tira o código do endereço e encerra qualquer outra sessão aberta neste navegador.
      history.replaceState(null, '', location.pathname + '#cliente');
      await sb.auth.signOut({scope: 'local'});
      render(); telaNovaSenha();
      return;
    }
    const {data: {session}} = await sb.auth.getSession();
    if (session && doLink.get('access_token') && ['invite', 'recovery'].includes(doLink.get('type'))) {
      link = {tipo: doLink.get('type'), usado: true};
      history.replaceState(null, '', location.pathname + '#cliente');
      render(); telaNovaSenha();
      return;
    }
    if (session) await abrirSessao();
    if (!S.sessao) render();
    if (doLink.get('error_code')) erroLogin('Este link expirou ou já foi usado. Peça um novo convite à LB ou use "Recuperar senha".');
  })().catch(e => { render(); falhou(e); });
})();
