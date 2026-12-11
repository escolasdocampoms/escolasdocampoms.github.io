// Testes do cadastro de conteúdo com dados fictícios. Rode: node backend/tests/teste-fluxo.js
const assert = require('assert');
const { criarAmbiente } = require('./gas-mock');
let falhas = 0;
function caso(n, f) { try { f(); console.log('ok  ', n); } catch (e) { falhas++; console.log('FALHOU', n, '\n   ', e.message); } }
const A = criarAmbiente(); const { post, ctx, enviados } = A;
ctx.setup();
const entrar = (email) => { const n = enviados.length; post({ acao: 'login_pedir', email }); const c = enviados[n].subject.match(/(\d{6})$/)[1]; return post({ acao: 'login_validar', email, codigo: c }).token; };
let adm, ag, idP;
caso('coordenação entra', () => { adm = entrar('admin@teste.br'); assert(adm); assert.strictEqual(post({ acao: 'eu', token: adm }).papel, 'coordenacao'); });
caso('pedido de acesso fica pendente e não entra', () => {
  assert(post({ acao: 'pedir_acesso', email: 'Agente@x.br', nome: 'Ana', territorio: 'CRE 05 - Dourados', funcao: 'Agente territorial' }).ok);
  const n = enviados.length; post({ acao: 'login_pedir', email: 'agente@x.br' }); assert.strictEqual(enviados.length, n);
});
caso('coordenação libera o agente', () => { assert(post({ acao: 'equipe_salvar', token: adm, email: 'agente@x.br', ativo: 'sim', papel: 'agente' }).ok); ag = entrar('agente@x.br'); assert(ag); });
caso('agente não acessa funções da coordenação', () => { assert(!post({ acao: 'pendentes', token: ag }).ok); });
caso('envio incompleto é recusado', () => { const r = post({ acao: 'salvar', token: ag, tipo: 'pratica', dados: { titulo: 'X' } }); assert(!r.ok && /categoria/.test(r.erro)); });
caso('link inválido é recusado', () => { const r = post({ acao: 'salvar', token: ag, tipo: 'producao', dados: { tipo_prod: 'artigo', titulo: 'T', autores: 'A', ano: '2024', instituicao: 'UFMS', tema: 'X', link: 'javascript:alert(1)' } }); assert(!r.ok); });
caso('agente envia prática → pendente, não pública', () => {
  const r = post({ acao: 'salvar', token: ag, tipo: 'pratica', publicar: true, dados: { titulo: 'Horta <b>escolar</b>', categoria: 'Educação básica', municipio: 'Dourados', resumo: 'Horta com a comunidade', responsavel: 'Ana', autoriza: 'sim' } });
  assert(r.ok && r.status === 'pendente'); idP = r.id;
  assert.strictEqual(post({ acao: 'publicos' }).itens.length, 0);
  assert.strictEqual(post({ acao: 'meus', token: ag }).itens[0].dados.titulo, 'Horta bescolar/b');
});
caso('recusar exige motivo; recusa volta ao agente', () => {
  assert(!post({ acao: 'revisar', token: adm, id: idP, decisao: 'recusar' }).ok);
  assert(post({ acao: 'revisar', token: adm, id: idP, decisao: 'recusar', motivo: 'Inclua a escola' }).ok);
  assert.strictEqual(post({ acao: 'meus', token: ag }).itens[0].status, 'recusado');
});
caso('agente corrige → pendente; coordenação publica → aparece no site', () => {
  const r = post({ acao: 'salvar', token: ag, id: idP, tipo: 'pratica', dados: { titulo: 'Horta escolar', categoria: 'Educação básica', municipio: 'Dourados', escola: 'EM Teste', resumo: 'Horta', responsavel: 'Ana', autoriza: 'sim' } });
  assert.strictEqual(r.status, 'pendente');
  assert(post({ acao: 'revisar', token: adm, id: idP, decisao: 'publicar' }).ok);
  const p = post({ acao: 'publicos' }); assert.strictEqual(p.itens.length, 1); assert(!('autoriza' in p.itens[0].dados)); assert(!p.itens[0].autor_email);
});
caso('agente não exclui registro publicado; coordenação sim', () => {
  assert(!post({ acao: 'excluir', token: ag, id: idP }).ok);
  assert(post({ acao: 'excluir', token: adm, id: idP }).ok); assert.strictEqual(post({ acao: 'publicos' }).itens.length, 0);
});
caso('perfil de agente exige consentimento', () => {
  assert(!post({ acao: 'salvar', token: ag, tipo: 'agente', dados: { nome: 'Ana', funcao: 'Agente territorial', territorio: 'Dourados' } }).ok);
  assert(post({ acao: 'salvar', token: ag, tipo: 'agente', dados: { nome: 'Ana', funcao: 'Agente territorial', territorio: 'Dourados', consentimento: 'sim' } }).ok);
});
caso('coordenação publica ação direto', () => {
  const r = post({ acao: 'salvar', token: adm, tipo: 'acao', publicar: true, dados: { titulo: 'Reunião', categoria: 'Reuniões', data_inicio: '2026-12-10', municipio: 'Campo Grande', resumo: 'Planejamento' } });
  assert.strictEqual(r.status, 'publicado'); assert.strictEqual(post({ acao: 'publicos' }).itens.length, 1);
});
caso('foto válida é aceita e publicada; inválida é recusada', () => {
  const ok = 'data:image/jpeg;base64,' + 'A'.repeat(2000);
  assert(!post({ acao: 'salvar', token: adm, tipo: 'agente', dados: { nome: 'Bia', funcao: 'Agente territorial', territorio: 'X', consentimento: 'sim', foto: 'javascript:alert(1)' } }).ok);
  assert(!post({ acao: 'salvar', token: adm, tipo: 'agente', dados: { nome: 'Bia', funcao: 'Agente territorial', territorio: 'X', consentimento: 'sim', foto: 'data:image/jpeg;base64,' + 'A'.repeat(50000) } }).ok);
  const r = post({ acao: 'salvar', token: adm, tipo: 'agente', publicar: true, dados: { nome: 'Bia', funcao: 'Agente territorial', territorio: 'X', consentimento: 'sim', foto: ok } });
  assert(r.ok); assert(post({ acao: 'publicos' }).itens.some((i) => i.dados.foto === ok));
});
caso('sair invalida a sessão', () => { post({ acao: 'sair', token: ag }); assert(!post({ acao: 'eu', token: ag }).ok); });
console.log(falhas ? falhas + ' falha(s)' : 'todos os testes passaram'); process.exit(falhas ? 1 : 0);
