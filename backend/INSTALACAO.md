# Instalação do cadastro de conteúdo (Área do agente)

O site é estático (GitHub Pages). Os registros de práticas, produções, ações e perfis de agentes ficam numa
Google Planilha da coordenação, e um Google Apps Script faz a ponte entre o site e a planilha.
Ninguém precisa abrir a planilha para usar o site: agentes e coordenação usam a **Área do agente**.

## 1. Criar a planilha e o script (uma vez, ~10 minutos)
1. Na conta Google da coordenação, crie uma planilha nova: **"CRECAF-MS – cadastro do site"**.
2. Menu **Extensões → Apps Script**. Apague o conteúdo e cole todo o arquivo `backend/Code.gs`. Salve.
3. Selecione a função **setup** e clique em **Executar**. Autorize as permissões (planilha e envio de e-mail).
   Ela cria as abas Itens, Equipe, Sessoes e Log e coloca você como **coordenação**.
4. **Implantar → Nova implantação → Tipo: App da Web**.
   - Executar como: **eu**
   - Quem pode acessar: **Qualquer pessoa**
5. Copie o endereço que termina em `/exec` e envie para quem mantém o site. Ele entra em `API_URL`
   (arquivo `conteudo.js` do site) e o site passa a ler e gravar na planilha.

Se a conta institucional não permitir "Qualquer pessoa", faça a instalação numa conta Gmail do projeto.

## 2. Uso
- **Coordenação** (aba Equipe, papel `coordenacao`): revisa e publica envios, libera agentes, pode publicar direto.
- **Agentes** (papel `agente`): pedem acesso pelo site ou são cadastrados pela coordenação; entram com e-mail + código
  de 6 números (sem senha); enviam registros, que ficam "Aguardando revisão" até a coordenação publicar.
- A coordenação recebe e-mail a cada envio e a cada pedido de acesso; o autor recebe e-mail quando o registro
  é publicado ou volta para ajuste.
- Para corrigir algo direto na planilha, edite a aba Itens (coluna `status`: pendente, publicado, recusado, excluido).
  O site atualiza em até 5 minutos.

## 3. Proteção de dados
- O site público mostra só registros publicados e nunca mostra e-mail de quem enviou.
- Perfis de agentes só são publicados com a autorização marcada pela própria pessoa.
- Práticas exigem a declaração de que há autorização da escola e das pessoas para publicar.
- Os formulários pedem para não incluir dados pessoais de alunos.

## 4. Testes
`node backend/tests/teste-fluxo.js` roda o fluxo completo num simulador do Apps Script.
