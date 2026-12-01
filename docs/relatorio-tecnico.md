# Relatório técnico: Cicerone

- **Autor:** Paulo Cesar Alves da Silva Junior
- **Modalidade:** B (projeto prático) · 30/11/2026
- **Repositório:** https://github.com/PauloCesar1218/Cicerone
- **IA usada no desenvolvimento:** Claude Code (modelos Claude Fable 5.2 e Claude Opus 5.5)
- **Evidência completa:** [`docs/registro-ia.md`](https://github.com/PauloCesar1218/Cicerone/blob/main/docs/registro-ia.md). Este relatório foi redigido com auxílio do Claude Code a partir desse registro.

## 1. O projeto

O Cicerone é uma ferramenta local e somente leitura que responde perguntas sobre um repositório de código, em português, citando caminho e linhas, e se abstém quando não há evidência.

- Um **agente** (Claude Opus 5.5) decide o que consultar, usando quatro ferramentas somente leitura (busca BM25, `grep`, leitura e listagem), servidas por um **servidor MCP** em outro processo.
- Depois da resposta, **código, e não outro modelo**, confere cada citação contra as linhas realmente entregues ao modelo: verificada, não lida ou inválida.
- Inclui página local (só em `127.0.0.1`), linha de comando, uma **linha de base RAG** para comparação, um **gabarito** de avaliação e um **modo offline** sem modelo.

## 2. Como conduzi a IA

Usei o mesmo ciclo do Prompt 1 ao 5. O Prompt 6 entrou sem a revisão individual, por falta de tempo (seção 8).

1. Eu escrevo o prompt, com os requisitos que não negocio.
2. A IA implementa e lista, numeradas, as escolhas que fez por conta própria.
3. Eu reviso cada escolha: aprovo, mudo ou recuso. A partir do Prompt 4, revisei o **diff**, e não só o resumo.
4. Só há commit depois da minha aprovação.
5. Tudo vai para o registro: o prompt literal, as minhas decisões nas minhas palavras, as correções e os problemas.

Para não depender do relato da IA, exigi **testes determinísticos** e uma **verificação de quebra**: o código é alterado de propósito, regra por regra, e os testes precisam falhar.

## 3. Os prompts

1. > Implemente em TypeScript estrito, ESM e Node 22 uma ferramenta local para entender repositórios. A resposta deve ser em português, citar caminhos relativos e linhas, e se abster quando não houver evidência. Mantenha o escopo em análise somente leitura.

   Decisões de arquitetura (seção 4), esqueleto e confinamento de caminhos.

2. > Use BM25 lexical, sem embeddings nem serviço externo. Indexe arquivos de texto em trechos numerados por linha, limite tamanho e quantidade de arquivos, e armazene o cache fora do repositório analisado. Exponha `index` e `search` sem API de modelo.

   Índice e busca BM25, com o cache fora do repositório.

3. > Separe o agente do servidor MCP por stdio. Implemente ferramentas de busca BM25, `grep`, leitura e listagem, todas somente leitura. Faça o modelo decidir as consultas; limite passos, chamadas paralelas e caracteres por rodada. Use um laço próprio para manter o harness explícito e testável.

   Servidor MCP, laço do agente com limites e adaptador da API.

4. > Mantenha um livro de evidências com os intervalos realmente entregues ao modelo. Após a resposta, valide arquivo e linhas no disco e só marque como verificada a citação com pelo menos 80% de cobertura lida. Separe estados verificada, não lida e inválida; não use outro modelo como juiz.

   Livro de evidências e os três estados de citação.

5. > Centralize acesso a arquivos no `Workspace`: rejeite caminhos fora da raiz e escapes por link simbólico, bloqueie credenciais, aplique `.ciceroneignore` e mascare tokens conhecidos. Crie CLI e web sem framework, vinculada apenas a `127.0.0.1`, com citações e etapas visíveis.

   `Workspace` como único acesso a arquivos, máscara de tokens, linha de comando e página web.

6. > Inclua RAG clássico como baseline, gabarito com perguntas respondíveis e armadilhas de abstenção, avaliação lexical sem modelo e avaliação de respostas por métricas de código. Cubra o harness com testes determinísticos, ofereça demo offline e documente limites e verificações pendentes.

   Linha de base RAG, gabarito, avaliações, modo offline e documentação de limites.

## 4. Minhas decisões

| Etapa | Decisão | Motivo ou efeito |
|---|---|---|
| Prompt 1 | Responder perguntas **e** gerar visão geral (a IA recomendou só perguntas) | Escopo mais amplo, para demonstrar mais domínio das ferramentas |
| Prompt 1 | Página web local (a IA recomendou linha de comando) | Mais fácil e menos abstrata de apresentar |
| Prompt 1 | API em nuvem, agente com ferramentas, Claude Opus 5.5, citação conferida em código, laço próprio | Segui a recomendação da IA depois de ver as alternativas e os custos |
| Prompt 1 | Aprovei 8 padrões de segurança, depois de pedir a lista completa com motivo e alternativa de cada um | Ex.: só `127.0.0.1`, somente leitura, segredos invisíveis ao modelo |
| Prompt 2 | BM25 serve a ferramenta de busca do agente **e** a linha de base RAG | Permitiu comparar as duas estratégias depois |
| Etapa 1 | Corrigir e testar o vazamento por link simbólico agora | A IA tinha recomendado adiar |
| Prompt 3 | Manter o SDK oficial de MCP; **remover** o recurso beta que a IA ativou | Não queríamos recursos beta nem algo que não dava para testar |
| Prompt 3 | Reaproveitar o índice validado; ler o `.env` só da pasta do Cicerone | O `.env` de um repositório analisado poderia trocar a chave de API |
| Nome | "Cicerone"; `.env` lido só se a raiz for exatamente a pasta do Cicerone, e só a configuração da API | Nunca indexado nem exposto às ferramentas |
| Prompt 4 | Recusei aprovar só pelo resumo | Eu não via o trabalho onde estava olhando; exigi ver o código |
| Prompt 4 | Caminho ilegível descrito como **não verificável**, e não inexistente; a regra de entrada na resposta descrita como **filtro**, e não prova | Evita afirmar o que o código não sabe |
| Prompt 4 | Manter visíveis os limites: até 20% das linhas não lidas, edições não detectadas, modelo real não testado | Honestidade dos resultados |
| Prompts 4 e 5 | Commit só depois de revisar o diff | Achei defeitos que o resumo escondia (seção 5) |
| Final | Rodar com a API real, com a chave que eu mesmo configurei | A IA nunca viu a chave |
| Final | Prompts 5 e 6 em um único commit, por falta de tempo | Registrado: o diff do Prompt 6 não foi revisado individualmente |

## 5. Onde corrigi a IA

| O que a IA fez | O que eu fiz |
|---|---|
| Ativou um recurso beta da API sem pedir | Mandei remover |
| Lia o `.env` da pasta atual, que podia ser a do repositório analisado | Restringi à pasta do Cicerone |
| Recomendou adiar a correção de um vazamento por link simbólico | Exigi a correção, com teste |
| Relatou commits e arquivos que eu não conseguia ver | Recusei aprovar até ver o trabalho |
| Gravou `deliveredLines: 0` em toda citação inválida, mesmo com linhas entregues, e escreveu um teste que fixava esse erro | Achei lendo o diff do Prompt 4; a IA corrigiu e trocou o teste |
| Classificou como "baixo risco" a brecha entre conferir e abrir um arquivo, e só documentou | Exigi a correção: a leitura agora abre e depois confere o arquivo aberto |
| Fez a página **reler** o arquivo para mostrar as linhas citadas, que podiam não ser as que o modelo viu | Achei no diff do Prompt 5; a página agora mostra as linhas como o modelo as recebeu |

Erros que a própria IA encontrou e registrou: testes que gravaram cache na minha pasta pessoal, um limite descrito de forma estreita demais, a execução acidental da verificação de quebra, e a contagem de tokens de entrada subestimada (ainda não corrigida).

## 6. Verificação e resultados

- **467 testes** determinísticos, sem rede nem chave de API. O servidor MCP, o harness e o servidor web usados são os reais; só o modelo é falso.
- **Verificação de quebra:** na última rodada completa (Prompt 6), **202 de 202** alterações foram detectadas pelos testes. A rodada das correções do Prompt 5 foi interrompida em 26 alterações, todas detectadas, e precisa ser repetida.
- **Busca (avaliação lexical, sem modelo):** evidência no 1º trecho em 12 de 14 perguntas; MRR 0,929.
- **Modelo real:** 6 perguntas manuais sobre o repositório de exemplo, todas respondidas com citações verificadas, em 7 a 40 segundos. Na armadilha "prazo de DVDs", o modelo não inventou: disse que o repositório não define esse prazo.

## 7. Análise crítica

- **A IA acelera, mas decide sozinha.** Ela ativou um recurso que eu não pedi e escolheu caminhos sem avisar. O ciclo "listar as escolhas e esperar a revisão" foi o que manteve as decisões comigo.
- **Revisar o resumo não basta.** Os dois defeitos mais sérios que encontrei só apareceram lendo o diff.
- **Teste pode confirmar o erro.** O teste do `deliveredLines` passava porque fixava o valor errado. Testes verificam o que o código faz, não o que ele deveria fazer.
- **"Verificada" não quer dizer verdadeira.** A conferência prova que as linhas existem e foram lidas, não que sustentam a afirmação. Isso é uma consequência aceita de não usar outro modelo como juiz.
- **A métrica também erra.** Na armadilha dos DVDs, a resposta correta ("não existe") contaria como erro, porque a avaliação só aceita abstenção.

## 8. Limites e pendências

- Avaliação com o gabarito usando o modelo real: não feita. Por isso, a comparação entre agente e RAG ainda é qualitativa.
- O total de tokens de entrada mostrado está errado: não soma os tokens do cache.
- Diffs do Prompt 6 e das correções do Prompt 5: não revisados individualmente.
- Um link físico (hard link) para fora do repositório ainda passa pela conferência. Windows não foi testado.

Lista completa: [`docs/limites-e-pendencias.md`](https://github.com/PauloCesar1218/Cicerone/blob/main/docs/limites-e-pendencias.md).
