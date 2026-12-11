/**
 * Centro de Referência em Educação do Campo de MS – cadastro de conteúdo do site
 * (Práticas educativas, Produção científica, Ações no estado e Agentes do Novo Pronacampo).
 *
 * Backend em Google Apps Script + Google Planilha. O site (GitHub Pages) chama este script por POST.
 * Instalação: veja backend/INSTALACAO.md
 *
 * Fluxo: o agente entra com e-mail + código, envia um registro (fica "pendente"),
 * a coordenação revisa e publica. Só registros "publicado" aparecem no site.
 */

var CFG = {
  CODIGO_LOGIN_MIN: 10,
  SESSAO_DIAS: 60,
  CACHE_PUBLICOS_SEG: 300,
  NOME: 'Centro de Referência em Educação do Campo de MS',
  SITE: 'https://escolasdocampoms.github.io'
};

var ABAS = {
  Itens:   ['id', 'tipo', 'status', 'titulo', 'municipio', 'data_ref', 'dados', 'autor_email', 'autor_nome', 'criado_em', 'atualizado_em', 'revisado_por', 'observacao'],
  Equipe:  ['email', 'nome', 'papel', 'territorio', 'ativo', 'pedido_em', 'observacao'],
  Sessoes: ['token_hash', 'email', 'expira_em', 'criado_em'],
  Log:     ['data_hora', 'email', 'acao', 'detalhe']
};

// Campos aceitos em cada tipo de registro: [nome, tamanho máximo, obrigatório]
var CAMPOS = {
  pratica: [['titulo', 200, 1], ['categoria', 80, 1], ['municipio', 80, 1], ['escola', 200, 0], ['inep', 12, 0], ['etapa', 120, 0],
    ['periodo', 80, 0], ['resumo', 3000, 1], ['responsavel', 200, 1], ['contato', 200, 0], ['link', 500, 0], ['autoriza', 3, 1]],
  producao: [['tipo_prod', 40, 1], ['titulo', 400, 1], ['autores', 400, 1], ['ano', 4, 1], ['instituicao', 120, 1], ['programa', 200, 0],
    ['tema', 80, 1], ['link', 500, 0], ['resumo', 3000, 0]],
  acao: [['titulo', 200, 1], ['categoria', 80, 1], ['data_inicio', 10, 1], ['data_fim', 10, 0], ['municipio', 80, 1], ['local', 200, 0],
    ['resumo', 3000, 1], ['participantes', 6, 0], ['link', 500, 0]],
  agente: [['nome', 120, 1], ['funcao', 80, 1], ['territorio', 120, 1], ['municipios', 400, 0], ['instituicao', 120, 0], ['bio', 1000, 0], ['foto', 40000, 0],
    ['contato', 200, 0], ['consentimento', 3, 1]]
};
var NOME_TIPO = { pratica: 'Prática educativa', producao: 'Produção científica', acao: 'Ação no estado', agente: 'Agente do Novo Pronacampo' };

// ===================== INSTALAÇÃO =====================
/** Rode UMA vez pelo editor (Executar → setup). Cria as abas e coloca você como coordenação. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(ABAS).forEach(function (nome) {
    var sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
    if (sh.getLastRow() === 0) {
      sh.appendRow(ABAS[nome]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, ABAS[nome].length).setFontWeight('bold');
    }
  });
  var eu = Session.getEffectiveUser().getEmail();
  if (eu && !membro_(eu)) aba_('Equipe').appendRow([eu.toLowerCase(), 'Administrador', 'coordenacao', 'Mato Grosso do Sul', 'sim', new Date(), 'criado pelo setup']);
  var padrao = ss.getSheetByName('Sheet1') || ss.getSheetByName('Página1') || ss.getSheetByName('Planilha1');
  if (padrao && ss.getSheets().length > 1 && padrao.getLastRow() === 0) ss.deleteSheet(padrao);
  return 'Pronto. Agora implante como App da Web (Executar como: eu; Quem pode acessar: qualquer pessoa).';
}

// ===================== ENTRADA HTTP =====================
function doGet() { return json_({ ok: true, servico: 'crecaf-ms-conteudo', hora: new Date().toISOString() }); }

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, erro: 'Requisição inválida.' }); }
  try {
    var acao = String(req.acao || '');
    var publicas = { publicos: publicos_, login_pedir: loginPedir_, login_validar: loginValidar_, pedir_acesso: pedirAcesso_ };
    if (publicas[acao]) return json_(publicas[acao](req));
    var u = sessao_(req.token);
    if (!u) return json_({ ok: false, erro: 'Sessão expirada. Entre novamente.', sessao: false });
    var privadas = {
      eu: function () { return { ok: true, email: u.email, nome: u.nome, papel: u.papel, territorio: u.territorio }; },
      sair: sair_, meus: meus_, salvar: salvar_, excluir: excluir_
    };
    var coord = { pendentes: pendentes_, revisar: revisar_, equipe: equipe_, equipe_salvar: equipeSalvar_ };
    if (privadas[acao]) return json_(privadas[acao](req, u));
    if (coord[acao]) {
      if (u.papel !== 'coordenacao') return json_({ ok: false, erro: 'Só a coordenação pode fazer isso.' });
      return json_(coord[acao](req, u));
    }
    return json_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, erro: 'Erro no servidor: ' + (err && err.message ? err.message : err) });
  }
}

// ===================== PÚBLICO =====================
function publicos_() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('publicos');
  if (c) return JSON.parse(c);
  var itens = dados_('Itens').filter(function (i) { return i.status === 'publicado'; }).map(publico_);
  var r = { ok: true, itens: itens, gerado_em: new Date().toISOString() };
  try { cache.put('publicos', JSON.stringify(r), CFG.CACHE_PUBLICOS_SEG); } catch (e) {}
  return r;
}
function publico_(i) {
  var d = {}; try { d = JSON.parse(i.dados || '{}'); } catch (e) {}
  if (i.tipo === 'pratica' || i.tipo === 'agente') delete d.autoriza;
  delete d.consentimento;
  return { id: i.id, tipo: i.tipo, dados: d, atualizado_em: i.atualizado_em };
}

/** Pedido de acesso de um novo agente: entra na aba Equipe como "pendente" e a coordenação aprova. */
function pedirAcesso_(req) {
  var email = limpaEmail_(req.email);
  var nome = texto_(req.nome, 120), territorio = texto_(req.territorio, 120), funcao = texto_(req.funcao, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, erro: 'Informe um e-mail válido.' };
  if (!nome || !territorio) return { ok: false, erro: 'Informe nome e território.' };
  var cache = CacheService.getScriptCache();
  if (cache.get('acesso_' + email)) return { ok: true, mensagem: 'Pedido já recebido. A coordenação vai avaliar.' };
  cache.put('acesso_' + email, '1', 3600);
  if (!linhaEquipe_(email)) {
    aba_('Equipe').appendRow([email, nome, 'agente', territorio, 'pendente', new Date(), funcao]);
    avisarCoordenacao_('Pedido de acesso de ' + nome, nome + ' (' + email + '), ' + (funcao || 'agente') + ' – ' + territorio + ', pediu acesso à Área do agente.');
    log_(email, 'pedir_acesso', territorio);
  }
  return { ok: true, mensagem: 'Pedido enviado. Você receberá um aviso quando a coordenação liberar o acesso.' };
}

// ===================== LOGIN =====================
function loginPedir_(req) {
  var email = limpaEmail_(req.email);
  var m = membro_(email);
  var resposta = { ok: true, mensagem: 'Se este e-mail estiver cadastrado, você receberá um código em instantes.' };
  if (!m) { log_(email, 'login_negado', ''); return resposta; }
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('envios_' + email) || 0);
  if (n >= 5) return { ok: false, erro: 'Muitos pedidos de código. Aguarde alguns minutos.' };
  cache.put('envios_' + email, String(n + 1), 900);
  var codigo = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('login_' + email, JSON.stringify({ codigo: codigo, erros: 0 }), CFG.CODIGO_LOGIN_MIN * 60);
  MailApp.sendEmail({
    to: email,
    subject: 'Código de acesso – Área do agente: ' + codigo,
    htmlBody: '<p>Olá' + (m.nome ? ', ' + m.nome : '') + '.</p><p>Seu código de acesso à Área do agente do ' + CFG.NOME + ' é:</p>' +
      '<p style="font-size:28px;font-weight:bold;letter-spacing:4px">' + codigo + '</p><p>Ele vale por ' + CFG.CODIGO_LOGIN_MIN +
      ' minutos. Se você não pediu este código, ignore esta mensagem.</p>'
  });
  log_(email, 'login_codigo', '');
  return resposta;
}

function loginValidar_(req) {
  var email = limpaEmail_(req.email);
  var cache = CacheService.getScriptCache();
  var raw = cache.get('login_' + email);
  if (!raw) return { ok: false, erro: 'Código expirado ou não solicitado. Peça um novo código.' };
  var d = JSON.parse(raw);
  if (String(req.codigo || '').trim() !== d.codigo) {
    d.erros++;
    if (d.erros >= 5) { cache.remove('login_' + email); return { ok: false, erro: 'Código incorreto várias vezes. Peça um novo código.' }; }
    cache.put('login_' + email, JSON.stringify(d), CFG.CODIGO_LOGIN_MIN * 60);
    return { ok: false, erro: 'Código incorreto.' };
  }
  cache.remove('login_' + email);
  var m = membro_(email);
  if (!m) return { ok: false, erro: 'E-mail não autorizado.' };
  var token = Utilities.getUuid() + '-' + Utilities.getUuid();
  var expira = new Date(Date.now() + CFG.SESSAO_DIAS * 86400000);
  aba_('Sessoes').appendRow([sha256_(token), email, expira, new Date()]);
  log_(email, 'login', '');
  return { ok: true, token: token, email: email, nome: m.nome, papel: m.papel, territorio: m.territorio };
}

function sessao_(token) {
  if (!token) return null;
  var h = sha256_(token);
  var cache = CacheService.getScriptCache();
  var c = cache.get('sess_' + h);
  var email = c || null;
  if (!email) {
    var l = dados_('Sessoes');
    for (var i = 0; i < l.length; i++) if (l[i].token_hash === h && new Date(l[i].expira_em) > new Date()) { email = l[i].email; break; }
    if (email) cache.put('sess_' + h, email, 600);
  }
  if (!email) return null;
  var m = membro_(email);
  return m ? { email: m.email, nome: m.nome, papel: m.papel, territorio: m.territorio } : null;
}

function sair_(req) {
  var sh = aba_('Sessoes'); var h = sha256_(req.token); var v = sh.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (v[i][0] === h) sh.deleteRow(i + 1);
  CacheService.getScriptCache().remove('sess_' + h);
  return { ok: true };
}

// ===================== REGISTROS =====================
function meus_(req, u) {
  var l = dados_('Itens').filter(function (i) { return i.autor_email === u.email && i.status !== 'excluido'; });
  return { ok: true, itens: l.map(interno_) };
}
function pendentes_() {
  var l = dados_('Itens').filter(function (i) { return i.status !== 'excluido'; });
  return { ok: true, itens: l.map(interno_) };
}
function interno_(i) {
  var d = {}; try { d = JSON.parse(i.dados || '{}'); } catch (e) {}
  return { id: i.id, tipo: i.tipo, status: i.status, dados: d, autor_email: i.autor_email, autor_nome: i.autor_nome,
    criado_em: i.criado_em, atualizado_em: i.atualizado_em, revisado_por: i.revisado_por, observacao: i.observacao };
}

/** Cria ou altera um registro. Agente: sempre volta para "pendente". Coordenação: pode publicar direto. */
function salvar_(req, u) {
  var tipo = String(req.tipo || '');
  if (!CAMPOS[tipo]) return { ok: false, erro: 'Tipo de registro desconhecido.' };
  var entrada = req.dados || {}, d = {}, falta = [];
  CAMPOS[tipo].forEach(function (c) {
    if (c[0] === 'foto') {
      var f = String(entrada.foto || '');
      if (f && (f.length > c[1] || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(f))) { falta.push('foto (imagem inválida ou grande demais)'); return; }
      if (f) d.foto = f;
      return;
    }
    var v = texto_(entrada[c[0]], c[1]);
    if (c[0] === 'link' || (c[0] === 'contato' && /^https?:/i.test(v))) {
      if (v && !/^https?:\/\/[^\s]+$/i.test(v)) { falta.push('link (precisa começar com http:// ou https://)'); return; }
    }
    if (/^data_/.test(c[0]) && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { falta.push(c[0]); return; }
    if (c[0] === 'ano' && v && !/^(19|20)\d{2}$/.test(v)) { falta.push('ano'); return; }
    if (c[2] && !v) falta.push(c[0]);
    if (v) d[c[0]] = v;
  });
  if ((tipo === 'pratica' && d.autoriza !== 'sim') || (tipo === 'agente' && d.consentimento !== 'sim')) falta.push('autorização de publicação');
  if (falta.length) return { ok: false, erro: 'Confira os campos: ' + falta.join(', ') + '.' };
  var titulo = d.titulo || d.nome;
  var dataRef = d.data_inicio || d.ano || '';
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = aba_('Itens'), agora = new Date();
    var status = u.papel === 'coordenacao' && req.publicar ? 'publicado' : 'pendente';
    if (req.id) {
      var lin = linhaPorId_('Itens', req.id);
      if (!lin) return { ok: false, erro: 'Registro não encontrado.' };
      var atual = rowObj_('Itens', lin);
      if (atual.autor_email !== u.email && u.papel !== 'coordenacao') return { ok: false, erro: 'Você só pode alterar os seus registros.' };
      setRow_('Itens', lin, { tipo: tipo, status: status, titulo: titulo, municipio: d.municipio || d.territorio || '', data_ref: dataRef,
        dados: JSON.stringify(d), atualizado_em: agora, revisado_por: status === 'publicado' ? u.email : '', observacao: '' });
      log_(u.email, 'alterar', req.id);
      limpaCache_();
      return { ok: true, id: req.id, status: status };
    }
    var id = tipo.charAt(0) + '-' + Utilities.getUuid().slice(0, 8);
    sh.appendRow([id, tipo, status, titulo, d.municipio || d.territorio || '', dataRef, JSON.stringify(d), u.email, u.nome || '', agora, agora,
      status === 'publicado' ? u.email : '', '']);
    log_(u.email, 'enviar', id);
    if (status === 'pendente') avisarCoordenacao_('Novo envio para revisão: ' + NOME_TIPO[tipo], (u.nome || u.email) + ' enviou "' + titulo + '". Revise na Área do agente: ' + CFG.SITE + '/#area');
    limpaCache_();
    return { ok: true, id: id, status: status };
  } finally { lock.releaseLock(); }
}

function excluir_(req, u) {
  var lin = linhaPorId_('Itens', req.id);
  if (!lin) return { ok: false, erro: 'Registro não encontrado.' };
  var atual = rowObj_('Itens', lin);
  if (u.papel !== 'coordenacao' && (atual.autor_email !== u.email || atual.status === 'publicado')) {
    return { ok: false, erro: 'Registros publicados só podem ser retirados pela coordenação.' };
  }
  setRow_('Itens', lin, { status: 'excluido', atualizado_em: new Date(), revisado_por: u.email });
  log_(u.email, 'excluir', req.id);
  limpaCache_();
  return { ok: true };
}

/** Coordenação: publicar, recusar (com motivo) ou voltar a pendente. */
function revisar_(req, u) {
  var st = { publicar: 'publicado', recusar: 'recusado', pendente: 'pendente' }[req.decisao];
  if (!st) return { ok: false, erro: 'Decisão inválida.' };
  var lin = linhaPorId_('Itens', req.id);
  if (!lin) return { ok: false, erro: 'Registro não encontrado.' };
  var motivo = texto_(req.motivo, 500);
  if (st === 'recusado' && !motivo) return { ok: false, erro: 'Escreva o motivo, para o agente poder corrigir.' };
  setRow_('Itens', lin, { status: st, revisado_por: u.email, observacao: motivo, atualizado_em: new Date() });
  var it = rowObj_('Itens', lin);
  if (st !== 'pendente' && it.autor_email && it.autor_email !== u.email) {
    try {
      MailApp.sendEmail({ to: it.autor_email, subject: (st === 'publicado' ? 'Publicado: ' : 'Precisa de ajuste: ') + it.titulo,
        htmlBody: '<p>Seu registro "' + it.titulo + '" ' + (st === 'publicado' ? 'foi publicado no site do Centro de Referência.' : 'voltou para ajuste.<br>Motivo: ' + motivo) +
          '</p><p><a href="' + CFG.SITE + '/#area">Abrir a Área do agente</a></p>' });
    } catch (e) {}
  }
  log_(u.email, 'revisar_' + st, req.id);
  limpaCache_();
  return { ok: true, status: st };
}

// ===================== EQUIPE =====================
function equipe_() {
  return { ok: true, equipe: dados_('Equipe').map(function (m) {
    return { email: m.email, nome: m.nome, papel: m.papel, territorio: m.territorio, ativo: m.ativo, observacao: m.observacao };
  }) };
}
/** Coordenação: libera, bloqueia ou cadastra uma pessoa. */
function equipeSalvar_(req, u) {
  var email = limpaEmail_(req.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, erro: 'E-mail inválido.' };
  var papel = req.papel === 'coordenacao' ? 'coordenacao' : 'agente';
  var ativo = { sim: 'sim', nao: 'nao', pendente: 'pendente' }[req.ativo] || 'sim';
  var lin = linhaEquipe_(email);
  var antes = lin ? rowObj_('Equipe', lin) : null;
  var campos = { email: email, nome: texto_(req.nome, 120) || (antes && antes.nome) || '', papel: papel,
    territorio: texto_(req.territorio, 120) || (antes && antes.territorio) || '', ativo: ativo };
  if (lin) setRow_('Equipe', lin, campos);
  else aba_('Equipe').appendRow([email, campos.nome, papel, campos.territorio, ativo, new Date(), 'cadastrado por ' + u.email]);
  if (ativo === 'sim' && (!antes || antes.ativo !== 'sim')) {
    try {
      MailApp.sendEmail({ to: email, subject: 'Acesso liberado – Área do agente',
        htmlBody: '<p>Olá' + (campos.nome ? ', ' + campos.nome : '') + '. Seu acesso à Área do agente do ' + CFG.NOME + ' foi liberado.</p>' +
          '<p><a href="' + CFG.SITE + '/#area">Entrar</a> com este e-mail. Você receberá um código a cada acesso.</p>' });
    } catch (e) {}
  }
  log_(u.email, 'equipe', email + ' ' + ativo + ' ' + papel);
  return { ok: true };
}

// ===================== AUXILIARES =====================
function membro_(email) {
  email = limpaEmail_(email);
  if (!email) return null;
  var l = dados_('Equipe');
  for (var i = 0; i < l.length; i++) {
    if (limpaEmail_(l[i].email) === email && /^(sim|s|ativo|true|x)$/i.test(String(l[i].ativo).trim())) {
      l[i].email = email; l[i].papel = String(l[i].papel).trim() === 'coordenacao' ? 'coordenacao' : 'agente'; return l[i];
    }
  }
  return null;
}
function linhaEquipe_(email) {
  var v = aba_('Equipe').getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (limpaEmail_(v[i][0]) === email) return i + 1;
  return 0;
}
function avisarCoordenacao_(assunto, texto) {
  var para = dados_('Equipe').filter(function (m) { return m.papel === 'coordenacao' && /^(sim|s|ativo|true|x)$/i.test(String(m.ativo).trim()); })
    .map(function (m) { return m.email; });
  if (!para.length) return;
  try { MailApp.sendEmail({ to: para.join(','), subject: assunto, htmlBody: '<p>' + texto + '</p>' }); } catch (e) {}
}
function limpaCache_() { CacheService.getScriptCache().remove('publicos'); }
function limpaEmail_(e) { return String(e || '').trim().toLowerCase(); }
function texto_(v, max) { return String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\r/g, '').trim().slice(0, max); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function aba_(nome) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome); }
function dados_(nome) {
  var sh = aba_(nome); if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(); var cab = v[0];
  return v.slice(1).filter(function (r) { return r[0] !== '' && r[0] !== null; }).map(function (r) {
    var o = {}; cab.forEach(function (c, i) { o[c] = r[i] instanceof Date ? r[i].toISOString() : r[i]; }); return o;
  });
}
function linhaPorId_(nome, id) {
  if (!id) return 0;
  var sh = aba_(nome); var v = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 1).getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return i + 1;
  return 0;
}
function rowObj_(nome, lin) {
  var sh = aba_(nome); var cab = ABAS[nome]; var v = sh.getRange(lin, 1, 1, cab.length).getValues()[0];
  var o = {}; cab.forEach(function (c, i) { o[c] = v[i] instanceof Date ? v[i].toISOString() : v[i]; }); return o;
}
function setRow_(nome, lin, campos) {
  var sh = aba_(nome); var cab = ABAS[nome];
  Object.keys(campos).forEach(function (k) { var c = cab.indexOf(k); if (c >= 0) sh.getRange(lin, c + 1).setValue(campos[k]); });
}
function sha256_(s) { return 's:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s))); }
function log_(email, acao, detalhe) { try { aba_('Log').appendRow([new Date(), email || '', acao, detalhe || '']); } catch (e) {} }
