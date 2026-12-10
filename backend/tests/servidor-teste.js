// Servidor local que roda o Code.gs no simulador, para testar o site sem a planilha real.
const http = require('http');
const { criarAmbiente } = require('./gas-mock');
const A = criarAmbiente(); A.ctx.setup();
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url.startsWith('/codigos')) { res.end(JSON.stringify(A.enviados.map((m) => ({to: m.to, subject: m.subject})))); return; }
  let b = ''; req.on('data', (c) => b += c); req.on('end', () => {
    if (req.method !== 'POST') { res.end('{"ok":true}'); return; }
    res.end(A.ctx.doPost({postData: {contents: b}}).texto);
  });
}).listen(8788, () => console.log('ouvindo 8788'));
