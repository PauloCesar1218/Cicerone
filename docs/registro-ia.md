# Registro de uso de IA

Evidências do uso de IA durante o desenvolvimento: prompts utilizados, respostas relevantes, decisões tomadas pelo desenvolvedor e correções feitas sobre sugestões da IA.

- **Ferramenta de IA:** Claude Code (modelo Claude Fable 5.2)
- **Convenção:** os prompts são transcritos literalmente. As respostas da IA são resumidas. Toda decisão registrada foi tomada pelo desenvolvedor.

## Prompt 1 (2026-11-30)

**Prompt (literal):**

> Implemente em TypeScript estrito, ESM e Node 22 uma ferramenta local para entender repositórios. A resposta deve ser em português, citar caminhos relativos e linhas, e se abster quando não houver evidência. Mantenha o escopo em análise somente leitura.

**Requisitos fixados pelo desenvolvedor no prompt:**

- TypeScript em modo estrito, módulos ESM, Node 22.
- Ferramenta local para entender repositórios.
- Respostas em português, citando caminhos relativos e linhas.
- Abstenção quando não houver evidência.
- Escopo restrito a análise somente leitura.

**Resposta relevante da IA:**

A IA não iniciou a implementação. Apontou que o prompt deixa em aberto decisões que mudam a arquitetura e pediu que o desenvolvedor as tomasse antes de qualquer código. Para cada decisão apresentou opções com vantagens e custos e indicou uma recomendação.

Ressalvas levantadas pela IA sobre as opções:

- **API em nuvem:** trechos do repositório saem da máquina (privacidade), exige chave de API e tem custo por pergunta.
- **Agente com ferramentas:** várias chamadas ao modelo por pergunta e comportamento menos previsível.
- **Página web:** a maior parte do trabalho extra é código de interface, sem relação com o problema central.
- **Perguntas e visão geral juntas:** mais para construir, testar e demonstrar.

**Decisões do desenvolvedor:**

| Decisão | Recomendação da IA | Escolha do desenvolvedor | Seguiu a IA? |
|---|---|---|---|
| O que a ferramenta faz | Apenas responder perguntas | Responder perguntas e gerar visão geral do repositório | Não |
| Onde roda o modelo | API em nuvem | API em nuvem | Sim |
| Interface | Linha de comando | Página web local | Não |
| Como encontra evidência | Agente com ferramentas somente leitura | Agente com ferramentas somente leitura | Sim |
| Provedor e modelo padrão | API da Anthropic, Claude Opus 5.5 (modelo configurável) | API da Anthropic, Claude Opus 5.5 | Sim |
| Garantia de citação e abstenção | Verificação em código | Verificação em código | Sim |
| Laço do agente | Laço escrito à mão, sem o auxiliar beta do SDK | Laço escrito à mão | Sim |
| Tecnologia da página | TypeScript puro, sem framework | TypeScript puro, sem framework | Sim |

Justificativa do desenvolvedor para as duas escolhas diferentes da recomendação (palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA):

- **Perguntas e visão geral:**
  > I chose Both because it's a wider scope to work with and present more dominion over tools

  Tradução: escolhi as duas porque é um escopo mais amplo para trabalhar e para demonstrar mais domínio sobre as ferramentas.

- **Página web:**
  > I chose a web page bacause it  looks better and it is easier and less abstract to present

  Tradução: escolhi uma página web porque tem aparência melhor e é mais fácil e menos abstrata de apresentar.

Limitação apontada pela IA sobre a verificação em código: ela prova que o caminho e as linhas citadas existem e foram lidos naquela execução, mas não prova que o trecho sustenta a afirmação.

**Verificações feitas pela IA no ambiente do desenvolvedor:**

- Node 22.18.0 e Git 2.50.1 instalados.
- O Node instalado executa arquivos TypeScript diretamente, sem etapa de build (testado com um arquivo de exemplo).
- pnpm e Ollama não estão instalados.

**Padrões menores propostos pela IA e aprovados pelo desenvolvedor sem alterações:**

| # | Padrão | Motivo apresentado pela IA |
|---|---|---|
| 1 | Repositório fixado na inicialização do servidor; a página não escolhe pastas. | Se a página escolhesse pastas, qualquer site aberto no navegador poderia pedir ao servidor a leitura do disco. |
| 2 | Servidor escuta apenas em 127.0.0.1. | A ferramenta lê arquivos locais e não deve ficar acessível pela rede. |
| 3 | Somente leitura por construção: o modelo recebe apenas listar arquivos, buscar texto e ler um intervalo de linhas; todo caminho fica confinado à raiz do repositório; o modelo não executa comandos de shell. | O prompt exige análise somente leitura, e isso passa a ser garantido em código. |
| 4 | Segredos invisíveis para o modelo: arquivos `.env`, chaves, binários, arquivos grandes demais e arquivos ignorados pelo Git não são listados, lidos nem enviados à API. | Tudo o que o modelo lê sai da máquina. |
| 5 | A visão geral é uma pergunta predefinida que passa pelo mesmo agente e pelas mesmas verificações de citação. | Um único fluxo para construir, testar e explicar. |
| 6 | Limites por pergunta: teto de passos de ferramenta e de bytes por leitura, com uso de tokens exibido em cada resposta. | Um agente pode entrar em laço ou ler demais, e cada passo tem custo. |
| 7 | Conteúdo do repositório tratado como não confiável: o prompt de sistema diz que o conteúdo dos arquivos é dado, nunca instrução. | Um arquivo pode conter texto como "ignore suas instruções". A IA ressalvou que isso reduz o risco, mas não o elimina. |
| 8 | Ferramentas: npm, executor de testes e servidor HTTP nativos do Node, e o SDK da Anthropic como única dependência de execução. O desenvolvedor cria o `.env` com a chave de API; a IA não manipula a chave. | Menos dependências para explicar e para quebrar. |

O desenvolvedor pediu para ver a lista completa, com o motivo e a alternativa de cada padrão, antes de decidir. Decisão (palavras literais, em inglês, seguidas de tradução feita pela IA):

> It's all too simple and don't require any changes from me (make sure to document this decision)

Tradução: é tudo muito simples e não exige nenhuma mudança da minha parte (documente esta decisão).

**Correções sobre sugestões da IA:** nenhuma até o momento.

### Etapa 1: esqueleto do projeto e confinamento de caminhos (2026-11-30)

**O que a IA produziu:**

- `package.json`, `tsconfig.json` (modo estrito e opções adicionais de rigor) e `.gitignore`.
- `src/repo/confinement.ts`: converte um caminho pedido pelo modelo em um caminho seguro dentro da raiz do repositório, ou devolve o motivo da recusa. Faz duas verificações: uma só com o texto do caminho e outra depois de resolver links simbólicos.
- `test/confinement.test.ts`: 21 testes.

**Escolhas feitas pela IA nesta etapa, pendentes de revisão do desenvolvedor:**

- Nome provisório do projeto: `entende-repo`.
- Identificadores e nomes de arquivo em inglês; comentários, nomes de teste e mensagens em português.
- TypeScript 7.0.2 e `@types/node` 22 como dependências de desenvolvimento, instalados com npm.
- Falhas de caminho devolvidas como valor (`{ ok: false, reason }`), e não como exceção.
- Um link simbólico interno é citado pelo caminho real do arquivo de destino.

**Verificação feita pela IA:**

- Verificação de tipos sem erros e 21 testes aprovados.
- Teste de mutação manual: a IA removeu, uma de cada vez, as três verificações de segurança do módulo e conferiu se algum teste falhava. Depois restaurou o arquivo original.

**Problema encontrado:**

O primeiro conjunto de testes escrito pela IA, com 20 testes, continuava passando com a verificação textual removida. A falha era dos testes, não do código: faltava um caso que só essa verificação resolve. Sem ela, um caminho como `../arquivo` devolveria "não encontrado" quando o arquivo não existe e "fora da raiz" quando existe, o que permitiria descobrir quais arquivos existem fora do repositório. A IA adicionou o teste que faltava e confirmou que ele falha quando a verificação é removida.

**Limitações conhecidas:**

- O mesmo tipo de vazamento ainda existe quando o repositório contém um link simbólico para um diretório externo: caminhos através desse link devolvem motivos diferentes conforme o arquivo exista ou não. O conteúdo nunca é lido. Tratamento pendente de decisão do desenvolvedor.
- Entre a verificação do caminho e a leitura do arquivo, um link simbólico poderia ser trocado por outro processo na mesma máquina. A IA considera o risco aceitável para uma ferramenta local.

**Revisão do desenvolvedor:** aprovada em 2026-11-30, depois do Prompt 2. Palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA:

> I approve Step 1. Fix and test the symlink issue, then commit each approved step, no need to push yet.

Tradução: aprovo a Etapa 1. Corrija e teste o problema do link simbólico e depois faça um commit para cada etapa aprovada; ainda não é preciso enviar ao repositório remoto.

**Correção pedida pelo desenvolvedor sobre uma sugestão da IA:**

Para o vazamento por link simbólico, a IA havia apresentado três opções e recomendado a mais simples: adiar para a etapa seguinte e devolver ao modelo a mesma mensagem nos dois casos. O desenvolvedor não seguiu a recomendação e pediu a correção com testes. Como o pedido não dizia qual opção usar, a IA entendeu que a correção deveria ser feita na origem, no próprio módulo, e não na mensagem mostrada ao modelo. Essa interpretação é da IA.

O que mudou em `src/repo/confinement.ts`:

- Os links simbólicos passaram a ser resolvidos mesmo quando o caminho não existe (função `resolveLinks`): sobe-se até o ancestral mais próximo que existe, e um link quebrado é seguido pelo texto do seu destino.
- A verificação "está dentro da raiz?" passou a vir antes da resposta "existe ou não?". Um caminho que leva para fora recebe sempre `outside_root`, exista o destino ou não.

Testes: 7 novos, sendo 5 de vazamento, 1 de link quebrado que aponta para dentro e 1 de laço de links. Os 5 de vazamento falham no código anterior e passam no corrigido. O projeto ficou com 119 testes.

Observações da IA sobre a correção:

- A correção foi além do caso descrito ao desenvolvedor. Ao escrevê-la, a IA percebeu que um link quebrado que aponta para fora teria o mesmo vazamento, e cobriu também esse caso.
- Com a nova resolução, a primeira verificação, feita só com o texto, ficou redundante no resultado: removê-la não faz nenhum teste falhar. A IA a manteve como segunda barreira, para que um pedido óbvio de fuga nem chegue a consultar o sistema de arquivos, e explicou isso em comentário no código.
- O teste de mutação foi repetido com 27 regras: 26 detectadas e 1 sobrevivente, que é a verificação redundante descrita acima.
- A limitação do link trocado entre a verificação e a leitura continua existindo.

**Revisão do desenvolvedor sobre esta correção:** pendente.

## Prompt 2 (2026-11-30)

**Prompt (literal):**

> Use BM25 lexical, sem embeddings nem serviço externo. Indexe arquivos de texto em trechos numerados por linha, limite tamanho e quantidade de arquivos, e armazene o cache fora do repositório analisado. Exponha `index` e `search` sem API de modelo.

**Requisitos fixados pelo desenvolvedor no prompt:**

- Busca lexical com BM25, sem embeddings e sem serviço externo.
- Indexação de arquivos de texto em trechos numerados por linha.
- Limite de tamanho e de quantidade de arquivos.
- Cache armazenado fora do repositório analisado.
- Operações `index` e `search` que funcionam sem API de modelo.

**Resposta relevante da IA:**

A IA implementou o pedido sem fazer perguntas antes e registrou abaixo, para revisão, as escolhas que fez sozinha.

A IA também apontou uma relação com uma decisão anterior. No Prompt 1 o desenvolvedor escolheu o agente com ferramentas, e não a busca por palavras-chave em uma única chamada. A IA entendeu que as duas coisas convivem, porque a busca BM25 pode ser a ferramenta de busca do agente. Por isso construiu `index` e `search` independentes do modelo e deixou essa ligação para quando o modelo entrar no projeto. Essa interpretação é da IA e ainda não foi confirmada pelo desenvolvedor.

**O que a IA produziu:**

- `src/repo/files.ts` e `src/repo/sensitive.ts`: listam os arquivos candidatos e retiram os que têm nome de arquivo de segredo.
- `src/index/tokenize.ts`: transforma texto em termos de busca.
- `src/index/text.ts`: decodifica arquivos, divide em linhas e em trechos numerados por linha.
- `src/index/bm25.ts`: monta o índice e calcula a pontuação BM25.
- `src/index/settings.ts`: limites e seus valores padrão.
- `src/index/cache.ts`: decide o local do cache, grava e lê o índice.
- `src/index/indexer.ts` e `src/index/search.ts`: as operações `index` e `search`.
- `src/cli.ts` e `src/cli/run.ts`: comandos de terminal `index` e `search`.
- Oito arquivos de teste, com 112 testes no total do projeto.

**Escolhas feitas pela IA nesta etapa, pendentes de revisão do desenvolvedor:**

1. `index` e `search` foram expostos de duas formas: como funções (`buildIndex` e `searchIndex`) e como comandos de terminal. A interface escolhida no Prompt 1 foi a página web; os comandos de terminal são um acréscimo da IA.
2. Limites padrão: 512 KiB por arquivo e 5.000 arquivos. A IA acrescentou um terceiro limite, que o prompt não pediu: 64 MiB de conteúdo no total. Quando um limite interrompe a indexação, o relatório avisa que o índice está incompleto.
3. Trechos de 40 linhas, sem sobreposição.
4. Local padrão do cache: `$XDG_CACHE_HOME/entende-repo` ou `~/.cache/entende-repo`, com uma subpasta por repositório. Pode ser trocado por `--cache-dir` ou pela variável `ENTENDE_REPO_CACHE_DIR`. Qualquer destino dentro do repositório analisado é recusado antes de qualquer escrita.
5. O cache guarda termos, posições e o hash de cada arquivo, mas não o texto dos arquivos. Na busca, o texto é lido do repositório e só é devolvido se o hash ainda confere, para que os números de linha sempre correspondam ao arquivo atual.
6. Arquivos ignorados: quando a raiz é um repositório Git, a lista vem de `git ls-files`, que respeita o `.gitignore`. Sem Git, vem de uma varredura própria com uma lista fixa de pastas ignoradas.
7. Tokenização: minúsculas, sem acentos, identificadores quebrados em partes e também mantidos inteiros. Sem radicalização e sem lista de palavras vazias.
8. Parâmetros do BM25: k1 = 1,2 e b = 0,75, os valores usuais.
9. O índice é refeito por inteiro a cada `index`, sem atualização incremental.

**Verificação feita pela IA:**

- Verificação de tipos sem erros e 112 testes aprovados.
- Teste de mutação com script: 21 regras quebradas de propósito, uma por vez; as 21 foram detectadas por pelo menos um teste. O código foi restaurado e os 112 testes voltaram a passar.
- Execução real dos comandos sobre este próprio projeto, com o cache em pasta temporária: a busca devolveu caminhos relativos e intervalos de linhas corretos, a pasta do projeto ficou inalterada e a tentativa de pôr o cache dentro do repositório foi recusada.
- Nenhum arquivo em `src/` importa rede ou SDK de modelo.

**Problemas encontrados:**

- Os 111 testes iniciais passaram na primeira execução, o que não prova que verificam alguma coisa. Por isso a IA fez o teste de mutação descrito acima.
- Ao preparar as mutações, a IA encontrou em seu próprio código uma verificação redundante na busca, sem teste que a justificasse, e a removeu. Encontrou também uma propriedade de segurança sem teste: um cache adulterado poderia apontar para um arquivo fora do repositório. O código já impedia a leitura, mas nada o comprovava; a IA adicionou o teste.
- Qualidade da ordenação observada na execução real: para "calcular pontuação bm25", o arquivo de teste ficou acima da implementação; para "confinar caminho fora da raiz", um teste e este registro ficaram acima da implementação. A busca lexical não distingue código, teste e documentação, e "confinar" não casa com "confinement".

**Limitações conhecidas:**

- Sem radicalização, "indexar" não encontra "indexação".
- Trechos de tamanho fixo podem cortar uma função ao meio.
- O filtro de segredos olha só o nome do arquivo; não encontra segredos escritos dentro de arquivos comuns.
- Sem Git, o `.gitignore` não é interpretado.
- A ferramenta executa `git` dentro do repositório analisado, com argumentos fixos e `core.fsmonitor` desligado. Outras configurações de Git do repositório não foram auditadas.
- Arquivos de texto que não são UTF-8 são ignorados.

**Revisão do desenvolvedor:** aprovada em 2026-11-30. Palavras literais do desenvolvedor, em inglês:

> Yes, I approve Prompt 2 as built.

**Decisão do desenvolvedor sobre a relação entre a busca BM25 e o agente:**

A IA apresentou duas opções: o agente usa a busca BM25 como ferramenta, que era a suposição da IA, ou a busca substitui o agente por uma única chamada ao modelo. O desenvolvedor escolheu uma terceira (palavras literais, em inglês, seguidas de tradução feita pela IA):

> Both: BM25 powers the agent’s search tool - one-shot RAG stays as the baseline.

Tradução: as duas coisas: a busca BM25 é a ferramenta de busca do agente, e o RAG de uma única chamada fica como linha de base.

Consequência registrada pela IA: o projeto passa a ter dois caminhos de resposta que usam a mesma busca e podem ser comparados, o agente e o RAG de chamada única. Nenhum dos dois foi construído ainda.

**Correções sobre sugestões da IA:** a decisão acima, em que o desenvolvedor não escolheu nenhuma das duas opções oferecidas pela IA.

## Controle de versão (2026-11-30)

**Decisão do desenvolvedor:** um commit para cada etapa aprovada, sem envio a repositório remoto por enquanto (`commit each approved step, no need to push yet`).

**O que a IA fez:**

A IA iniciou o repositório Git depois do Prompt 2 e criou os commits na ordem em que as etapas aconteceram, no ramo `main`:

1. Etapa 1: esqueleto do projeto e confinamento de caminhos.
2. Prompt 2: índice e busca BM25, sem API de modelo.
3. Correção do vazamento por link simbólico.
4. Este registro de uso de IA.

Como o repositório foi criado depois das duas primeiras etapas, os commits 1 e 2 foram montados com cópias dos arquivos guardadas pela IA no estado em que cada etapa foi aprovada. As datas dos commits são as do momento em que foram criados, e não as do momento em que o código foi escrito. Cada commit traz a linha `Co-Authored-By` que identifica a participação da IA.

O commit 3 contém uma correção pedida pelo desenvolvedor que ele ainda não revisou.

## Prompt 3 (2026-11-30)

**Prompt (literal):**

> Separe o agente do servidor MCP por stdio. Implemente ferramentas de busca BM25, `grep`, leitura e listagem, todas somente leitura. Faça o modelo decidir as consultas; limite passos, chamadas paralelas e caracteres por rodada. Use um laço próprio para manter o harness explícito e testável.

**Requisitos fixados pelo desenvolvedor no prompt:**

- Agente e servidor MCP separados, comunicando-se por stdio.
- Quatro ferramentas, todas somente leitura: busca BM25, `grep`, leitura e listagem.
- O modelo decide quais consultas fazer.
- Limites de passos, de chamadas paralelas e de caracteres por rodada.
- Laço do agente escrito à mão, para o harness ficar explícito e testável.

**Resposta relevante da IA:**

Antes de escrever código, a IA fez três verificações no ambiente e levou quatro decisões ao desenvolvedor.

Verificações:

- Uma busca pode rodar em uma thread separada e ser interrompida por tempo: um padrão que trava o motor de expressões regulares foi interrompido depois de meio segundo.
- Não há chave de API da Anthropic configurada na máquina.
- Versões atuais das bibliotecas: SDK de MCP 1.32.2, SDK da Anthropic 1.15.0, Zod 4.6.7.

**Decisões do desenvolvedor:**

| Decisão | Recomendação da IA | Escolha do desenvolvedor | Seguiu a IA? |
|---|---|---|---|
| Protocolo MCP | Biblioteca oficial, mesmo acrescentando dependências | Biblioteca oficial | Sim |
| Padrões do `grep` | Expressões regulares com limite de tempo | Expressões regulares com limite de tempo | Sim |
| Verificação de citações | Deixar para uma etapa posterior, para esta ficar menor | Incluir nesta etapa | Não |
| Verificação com o modelo real | Modelo falso roteirizado, por não haver chave | Modelo falso roteirizado | Sim |
| Ramo do Git | Novo ramo `prompt-3-agente-mcp` | Continuar no ramo `main` | Não |

Consequências apontadas pela IA:

- A biblioteca oficial de MCP muda um padrão aprovado no Prompt 1: o SDK da Anthropic deixa de ser a única dependência de execução.
- Com o modelo falso, o laço e os limites ficam totalmente testáveis, mas a conexão com o modelo real permanece sem verificação até existir uma chave.

**O que a IA produziu:**

- Servidor MCP (`src/mcp/server.ts` e `src/mcp/stdio.ts`) com quatro ferramentas marcadas como somente leitura: `search`, `grep`, `read` e `list`. As ferramentas ficam em `src/tools/`.
- Agente (`src/agent/`): o laço escrito à mão (`loop.ts`), os limites (`limits.ts`), as instruções ao modelo (`prompt.ts`), a ferramenta de resposta final e a conferência de citações (`answer.ts`), o registro do que foi mostrado ao modelo (`ledger.ts`), a ligação com o servidor por stdio (`mcp-host.ts`) e a ligação com a API da Anthropic (`anthropic.ts`).
- Contrato entre servidor e agente (`src/protocol/evidence.ts`): o servidor informa quais linhas mostrou em cada resultado.
- Comando `ask` na linha de comando e arquivo `.env.example`.
- Sete arquivos de teste novos. O projeto ficou com 210 testes.

Tamanho: o código-fonte passou de cerca de 1.050 para 2.599 linhas, em 31 arquivos, e os testes para 2.542 linhas.

**Como a separação funciona:**

- O agente inicia o servidor como outro processo e fala com ele só pelo protocolo MCP, por stdio. O agente não lê arquivos; o servidor não conhece o modelo.
- O agente descobre as ferramentas perguntando ao servidor. A única ferramenta que pertence ao agente é `responder`, com que o modelo entrega a resposta final.
- O processo do servidor recebe apenas as variáveis de ambiente básicas que o SDK de MCP repassa por padrão. A chave de API fica no agente.

**Escolhas feitas pela IA nesta etapa, pendentes de revisão do desenvolvedor:**

1. Limites padrão do agente: 8 rodadas por pergunta, 4 chamadas de ferramenta por rodada e 24.000 caracteres de resultados por rodada. Todos podem ser mudados na linha de comando.
2. Limites das ferramentas: 8.000 caracteres por resultado, 200 linhas por leitura, 200 linhas por busca com `grep` e 2 segundos por busca com `grep`.
3. O que acontece em cada limite: chamadas além do limite voltam ao modelo como não executadas; um resultado que não cabe na rodada é omitido inteiro, com aviso; ao fim das rodadas o resultado é uma abstenção; antes da última rodada o modelo recebe um aviso.
4. Um resultado entra inteiro ou não entra. Assim o registro de evidências nunca inclui linhas que o modelo não recebeu.
5. Uma citação só vale quando todas as suas linhas foram mostradas ao modelo naquela execução. Linhas de amostra da busca e linhas encontradas pelo `grep` contam como mostradas.
6. Citações inválidas são descartadas sem nova tentativa; afirmação sem citação válida é descartada; se nada sobra, o resultado é abstenção. Só a resposta com formato inválido volta ao modelo para correção.
7. Texto solto não é aceito como resposta: o modelo é lembrado de usar `responder`, e a insistência termina em abstenção.
8. Nomes das ferramentas em inglês e descrições em português.
9. Alterada por decisão do desenvolvedor (ver a revisão no fim desta seção). Como a IA havia construído: o servidor refazia o índice a cada início.
10. Caminho inexistente, de fora, ignorado ou com nome de segredo recebe a mesma mensagem, "Caminho indisponível".
11. Chamada ao modelo: Claude Opus 5.5, esforço `medium`, até 16.000 tokens de saída e cache de prompt ligado.
12. Removida por decisão do desenvolvedor (ver a revisão no fim desta seção). Como a IA havia construído: a chamada ao modelo usava um recurso em beta da API, em que a API tenta de novo em outro modelo se o primeiro recusar o pedido. A IA o ligou por ser a recomendação da documentação para este modelo. Isso contradizia em parte o que a IA havia dito no Prompt 1, quando listou "sem API em beta" como vantagem do laço escrito à mão.
13. O comando `ask` foi acrescentado como ponto de entrada do agente. A página web escolhida no Prompt 1 ainda não existe.
14. Alterada por decisão do desenvolvedor (ver a revisão no fim desta seção). Como a IA havia construído: a chave de API era lida de um arquivo `.env` na pasta atual, se existisse.

**Verificação feita pela IA:**

- Verificação de tipos sem erros e 210 testes aprovados.
- Teste de mutação com 60 regras quebradas de propósito, uma por vez: 58 detectadas pelos testes e 2 sobreviventes esperadas, que são verificações redundantes mantidas como segunda barreira. Esse teste foi feito antes da última alteração na ligação com a API, que tem testes próprios mas não passou por mutação.
- O pedido enviado à API do modelo está fixado por teste (modelo, limite de saída, cache e conversa), com a chamada de rede trocada por uma função falsa.
- Os comandos `index` e `search` continuam sem carregar o SDK do modelo; só o `ask` o carrega.
- Servidor real iniciado como outro processo: as quatro ferramentas responderam por stdio, e pedidos inválidos (caminho de fora, entrada fora do formato, ferramenta inexistente) voltaram como erro sem derrubar o servidor.
- Comando `ask` de ponta a ponta com o servidor real e o laço real; só o modelo era falso.
- Um padrão de `grep` que trava o motor de expressões regulares é interrompido por tempo, e a ferramenta continua funcionando depois.
- Nenhuma ferramenta altera o repositório analisado, nem a indexação feita ao iniciar o servidor.

**O que não foi verificado:**

- Nenhuma chamada ao modelo real foi feita, porque não há chave de API. O formato do pedido à API foi conferido apenas pelos tipos do SDK. A primeira execução real pode revelar problemas, em especial na aceitação dos esquemas das ferramentas.
- A afirmação de que a chave não chega ao servidor se apoia no comportamento padrão do SDK de MCP, lido no código da biblioteca, e não em um teste deste projeto.

**Problemas encontrados:**

- A verificação de tipos apontou três erros da IA no laço e na ligação com o servidor, corrigidos antes de qualquer execução.
- Um teste escrito pela IA supunha que o trecho de código ficaria acima da documentação na busca. O BM25 pôs a documentação primeiro, por ser um trecho mais curto. O código estava certo e o teste foi corrigido; é a mesma fraqueza de ordenação registrada no Prompt 2.
- Sem credencial, o SDK da Anthropic devolve uma mensagem técnica em inglês. A primeira correção da IA não funcionou: a IA supôs que o SDK usasse uma classe de erro própria para esse caso, e ele usa um erro comum. O problema passou pela verificação de tipos e pelos testes e só apareceu quando a IA executou o comando de verdade, sem chave. A IA passou a tratar a falha na fronteira com a API, com uma explicação em português que aponta para o `.env.example`, e adicionou testes.
- A biblioteca oficial de MCP traz consigo 17 dependências diretas, entre elas servidores HTTP que este projeto não usa. A pasta `node_modules` ficou com 108 pacotes e 91 MB.

**Limitações conhecidas:**

- A conferência prova que as linhas citadas foram mostradas ao modelo, não que sustentam a afirmação.
- A proteção contra instruções escritas dentro dos arquivos é só uma instrução ao modelo.
- Quando o `grep` é interrompido por tempo, os resultados parciais se perdem. Dois segundos podem ser pouco em repositórios grandes.
- Uma linha longa é mostrada cortada em 400 caracteres e mesmo assim conta como mostrada.
- O agente confia no que o servidor informa como evidência.
- Omitir um resultado inteiro pode desperdiçar uma chamada.

**Revisão do desenvolvedor (2026-11-30):** desenho central aprovado; a etapa não está totalmente aprovada. Palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA:

> I’d approve the core design, but not call Prompt 3 fully approved until the 14 pending choices are reviewed. Keep the official MCP SDK; remove the beta fallback for now, since we wanted no beta flags and can’t test it against the real API. The 210 tests are good evidence for the simulated path, but live API behavior is still unverified. Keep it uncommitted until review.

Tradução: eu aprovaria o desenho central, mas não considero o Prompt 3 totalmente aprovado até que as 14 escolhas pendentes sejam revisadas. Mantenha o SDK oficial de MCP; remova por enquanto a nova tentativa em beta, já que queríamos nenhuma marca beta e não podemos testá-la contra a API real. Os 210 testes são boa evidência para o caminho simulado, mas o comportamento com a API real continua sem verificação. Mantenha sem commit até a revisão.

Decisões do desenvolvedor nesta revisão:

| Assunto | Decisão |
|---|---|
| Desenho central do Prompt 3 | Aprovado |
| Prompt 3 como etapa | Não aprovado até a revisão das escolhas pendentes |
| SDK oficial de MCP | Mantido |
| Recurso em beta da API (escolha 12) | Removido |
| Commit | Só depois da revisão |

**Correção sobre uma sugestão da IA:**

A IA havia ligado o recurso em beta por conta própria e perguntado depois. O desenvolvedor mandou removê-lo, por dois motivos dele: o projeto não deveria ter marcas beta, e o recurso não pode ser testado sem a API real.

O que a IA mudou:

- O pedido ao modelo passou a usar só a API estável, sem nenhuma marca de recurso em beta. Os tipos usados pelo laço também passaram a ser os da API estável.
- Sem o recurso, uma recusa do modelo não é mais repetida em outro modelo: o laço encerra em abstenção com a causa "recusa". Esse comportamento já existia e já era testado.
- O teste que fixa o pedido enviado à API compara a lista exata de campos. A IA conferiu que ele falha se uma marca beta for recolocada.

Verificação depois da mudança: verificação de tipos sem erros, 210 testes aprovados e nenhuma referência a beta no código ou nos testes. Nada foi gravado no Git.

**Escolhas ainda pendentes de revisão:** 13 das 14, todas menos a de número 12.

**Revisão das 13 escolhas pelo desenvolvedor (2026-11-30):**

A IA apresentou as 13 escolhas em uma tabela, cada uma com a alternativa, e apontou as cinco em que tinha menos certeza: 1 e 2 (números escolhidos sem uma execução real), 6 (troca de qualidade da resposta por previsibilidade), 11 (decisão de custo) e 4 (pode desperdiçar uma chamada). Palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA:

> Change #9 to reuse the validated cache when the files haven’t changed. Change #14 so it reads `.env` from Cicerone’s own directory, never the repository being analyzed. I approve the rest as initial choices; revisit the limits and model settings after a real run.

Tradução: mude a nº 9 para reaproveitar o cache validado quando os arquivos não mudaram. Mude a nº 14 para que o `.env` seja lido da pasta do próprio Cicerone, nunca do repositório analisado. Aprovo as demais como escolhas iniciais; os limites e as configurações do modelo devem ser revistos depois de uma execução real.

| Escolha | Decisão do desenvolvedor |
|---|---|
| 1, 2, 3, 4, 5, 6, 7, 8, 10, 11 e 13 | Aprovadas como escolhas iniciais |
| 1, 2 e 11 (limites e configurações do modelo) | A rever depois de uma execução real |
| 9 (índice refeito a cada início) | Alterada: reaproveitar o cache validado |
| 14 (`.env` lido da pasta atual) | Alterada: ler só da pasta da ferramenta |

Observação da IA: o desenvolvedor chamou a ferramenta de "Cicerone". No código o nome do projeto é `entende-repo`, nome provisório escolhido pela IA na Etapa 1. A IA não renomeou nada e perguntou ao desenvolvedor se o projeto deve passar a se chamar Cicerone.

**Correções sobre sugestões da IA (escolhas 9 e 14):**

*Escolha 9, reaproveitamento do índice.* A IA havia feito o servidor refazer o índice a cada início. O desenvolvedor pediu o reaproveitamento do cache validado. A IA entendeu "validado" como comparação exata, e não como comparação de data e tamanho:

- O índice gravado só é reaproveitado se as configurações de indexação forem as mesmas e se a lista de arquivos escolhidos agora, com o hash do conteúdo de cada um, for idêntica à que foi indexada.
- A validação usa a mesma função que escolhe os arquivos na indexação, para as duas nunca divergirem.
- Qualquer diferença (arquivo alterado, criado, apagado ou renomeado, configuração diferente, cache corrompido ou de outra versão) faz o índice ser refeito.
- O comando `index` continua refazendo o índice sempre; a mudança vale para o início do servidor.

*Escolha 14, arquivo `.env`.* A IA havia feito a ferramenta ler o `.env` da pasta atual. O desenvolvedor apontou o problema: quem roda a ferramenta de dentro do repositório analisado carregaria o `.env` desse repositório, que poderia trocar a chave ou o endereço da API. A IA não tinha percebido esse risco.

- O `.env` passou a ser lido só da pasta onde a ferramenta está instalada, com o caminho obtido do local do código, e não da pasta atual.
- A IA aplicou o "nunca" ao pé da letra: se o `.env` da própria ferramenta ficar dentro do repositório analisado, o que acontece quando a ferramenta analisa a si mesma, ele não é lido e a pessoa recebe um aviso para definir a chave no ambiente. A conferência resolve links simbólicos. Essa leitura estrita é da IA e ainda não foi confirmada pelo desenvolvedor.

**Verificação feita pela IA depois das duas mudanças:**

- Verificação de tipos sem erros e 226 testes aprovados, em três execuções seguidas da suíte.
- Servidor real iniciado duas vezes sobre este projeto: o primeiro início recriou o índice e o segundo o reaproveitou.

**Problemas encontrados:**

- Um teste novo da IA falhou por erro do próprio teste: ao restaurar a data de um arquivo, a IA perdeu a precisão abaixo de um milissegundo, e a condição "mesma data" que o teste queria montar não se cumpria. O código estava certo; o teste foi corrigido para usar uma data em segundo inteiro.
- Ao preparar as mutações, a IA percebeu duas lacunas nos testes que acabara de escrever e as fechou: não havia teste para arquivo renomeado sem mudança de conteúdo, e o teste da pasta atual não distinguiria uma versão que lesse os dois arquivos `.env`.
- O ganho medido neste projeto é pequeno: o primeiro início levou 240 ms e o segundo, 201 ms. Com 53 arquivos, o tempo é dominado pelo início do processo. A validação ainda lê todos os arquivos para calcular os hashes; o que ela poupa é dividir o texto em termos e regravar o índice, o que pesa mais em repositórios maiores. A IA não mediu um repositório grande.

**Limitação nova:**

- Se a forma de dividir o texto em trechos ou em termos mudar no código sem que a versão do cache seja aumentada, um índice antigo seria reaproveitado indevidamente. A regra de aumentar a versão está em comentário no código, mas nada a impõe.

**Nome do produto e regra do `.env`: decisão do desenvolvedor (2026-11-30)**

A IA havia feito duas perguntas: se o projeto deveria se chamar Cicerone, e se a leitura estrita do "nunca" no arquivo `.env` era a desejada. Palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA:

> Use Cicerone as the product name and update the code to match. Allow `.env` only when the analyzed root is exactly Cicerone’s own folder, and use it only for the API configuration—never index or expose it. For other repositories, don’t read their `.env`. I’ll send Prompt 4 next; wait for the breakage check before editing.

Tradução: use Cicerone como nome do produto e atualize o código de acordo. Permita o `.env` só quando a raiz analisada for exatamente a pasta do próprio Cicerone, e use-o só para a configuração da API, sem nunca indexá-lo nem expô-lo. Para outros repositórios, não leia o `.env` deles. Vou enviar o Prompt 4 em seguida; espere o teste de mutação antes de editar.

*Nome.* O nome provisório `entende-repo`, escolhido pela IA na Etapa 1, foi trocado por Cicerone em todo o código: nome do pacote, nome anunciado pelo servidor MCP, pasta de cache (`~/.cache/cicerone`), mensagens e variáveis de ambiente, que passaram a começar com `CICERONE_`. As menções a `entende-repo` nas partes anteriores deste registro foram mantidas, por serem o histórico do que foi feito.

*Regra do `.env`.* O desenvolvedor corrigiu a leitura estrita da IA e acrescentou duas exigências que a IA não tinha considerado: usar o arquivo só para a configuração da API e nunca expô-lo. Como ficou:

- O único `.env` lido é o da pasta onde o Cicerone está instalado. O da pasta atual e o de um repositório analisado nunca são lidos.
- Do arquivo só são aproveitadas três variáveis: `ANTHROPIC_API_KEY`, `CICERONE_MODEL` e `CICERONE_EFFORT`. O arquivo é interpretado pelo próprio Cicerone, e não carregado inteiro no ambiente; qualquer outra linha é ignorada.
- Uma variável já definida no ambiente prevalece sobre a do arquivo, e uma chave deixada em branco não define nada.
- Quando o `.env` do Cicerone fica dentro do repositório analisado, ele só é lido se a raiz analisada for exatamente a pasta do Cicerone. Se o Cicerone estiver em uma subpasta do repositório analisado, ou se o seu `.env` for um link para o `.env` de outro repositório, o arquivo não é lido e a pessoa é avisada.
- Em nenhum caso as ferramentas listam, leem, buscam ou indexam o arquivo. Um teste faz o modelo tentar alcançá-lo pelas quatro ferramentas enquanto o Cicerone analisa a própria pasta, e confere que o valor da chave não aparece em nada do que o modelo recebe nem na saída do comando.

Interpretação da IA a confirmar: a IA entendeu "configuração da API" como chave, modelo e esforço. O endereço da API e a pasta de cache ficaram de fora do arquivo e só podem vir do ambiente ou da linha de comando.

**Verificação feita pela IA depois dessas mudanças:**

- Verificação de tipos sem erros e 229 testes aprovados.
- O teste de mutação anterior, com 71 regras, detectou 65. Das quatro restantes, uma era lacuna real nos testes da IA: o teste do local padrão do `.env` não distinguia a pasta do Cicerone da pasta atual, porque os testes rodam a partir da pasta do Cicerone. A IA passou a conferir o valor também em um processo iniciado em outra pasta. As outras três não chegaram a rodar: o roteiro de mutações da IA procurava trechos de código que a própria IA havia renomeado ao refatorar o indexador e o servidor. A IA corrigiu o roteiro.
- Teste de mutação final desta revisão, com 75 regras: 73 detectadas e 2 sobreviventes esperadas, que são as verificações redundantes já registradas. Depois do teste, todos os arquivos de código estavam idênticos byte a byte ao estado anterior, e os 229 testes passaram.

**Aprovação do Prompt 3 pelo desenvolvedor (2026-11-30):**

Depois de receber o resumo das quatro mudanças pedidas (remoção do recurso em beta, reaproveitamento do cache, regra do `.env` e troca de nome para Cicerone), o desenvolvedor aprovou a etapa. Palavras literais:

> I approve prompt 3

A aprovação veio quando o Prompt 4 já estava construído na mesma pasta de trabalho. Para o commit conter só o Prompt 3, a IA o montou a partir da cópia que havia guardado antes de começar o Prompt 4, sem alterar a pasta de trabalho. A IA conferiu que esse commit, sozinho, passa na verificação de tipos e nos seus 229 testes.

Commits criados, no ramo `main`, sem envio a repositório remoto:

5. Prompt 3: servidor MCP por stdio, agente com laço próprio e citações conferidas.
6. Este registro de uso de IA, até o fim do Prompt 3.

Pontos do Prompt 3 que continuam em aberto por decisão do desenvolvedor: os limites do agente e as configurações do modelo devem ser revistos depois de uma execução real, e a conexão com a API real nunca foi exercitada.

## Prompt 4 (2026-11-30)

**Prompt (literal):**

> Mantenha um livro de evidências com os intervalos realmente entregues ao modelo. Após a resposta, valide arquivo e linhas no disco e só marque como verificada a citação com pelo menos 80% de cobertura lida. Separe estados verificada, não lida e inválida; não use outro modelo como juiz.

**Requisitos fixados pelo desenvolvedor no prompt:**

- Um livro de evidências com os intervalos de linhas realmente entregues ao modelo.
- Depois da resposta, validação do arquivo e das linhas no disco.
- Uma citação só é marcada como verificada com pelo menos 80% de cobertura lida.
- Três estados separados: verificada, não lida e inválida.
- Nenhum outro modelo como juiz.

**Contexto:** o desenvolvedor enviou este prompt enquanto um teste de mutação da revisão do Prompt 3 ainda rodava, e pediu que a IA esperasse o fim do teste antes de editar o código. A IA registrou o prompt de imediato e só começou a editar depois.

**O que muda em relação ao que já existia:**

A conferência de citações feita no Prompt 3 exigia que todas as linhas citadas tivessem sido mostradas ao modelo, tinha só dois resultados (aceita ou descartada) e não olhava o disco. Este prompt troca a exigência de 100% por 80%, cria três estados e acrescenta a validação no disco.

**Resposta relevante da IA:**

A IA implementou o pedido sem perguntas prévias e registrou abaixo as escolhas que fez sozinha. Antes de começar, guardou uma cópia do estado final do Prompt 3, para que ele ainda possa ter o seu próprio commit depois da revisão.

**O que a IA produziu:**

- `src/agent/ledger.ts`: o livro de evidências passou a contar quantas linhas de um intervalo foram entregues ao modelo e a listar tudo o que foi entregue.
- `src/agent/answer.ts`: cada citação recebe um de três estados, decidido só por código.
- `src/protocol/file-check.ts` e `src/tools/file-check.ts`: conferência de um arquivo no disco, que diz se ele pode ser lido e quantas linhas tem agora.
- `src/mcp/server.ts`: a conferência é uma quinta ferramenta do servidor, marcada como de uso do harness.
- `src/agent/mcp-host.ts`: o agente não oferece essa ferramenta ao modelo e recusa qualquer ferramenta que não tenha sido oferecida.
- `src/agent/loop.ts` e `src/cli/run.ts`: a conferência roda depois da resposta, e a saída do `ask` mostra as citações separadas por estado e o tamanho do livro de evidências.

**Como os três estados são decididos:**

| Estado | Condição |
|---|---|
| inválida | O intervalo está invertido, o arquivo não existe ou não pode ser lido pelas ferramentas, ou as linhas passam do fim do arquivo no disco |
| não lida | O arquivo e as linhas existem no disco, mas menos de 80% das linhas citadas foram entregues ao modelo |
| verificada | O arquivo e as linhas existem no disco e pelo menos 80% das linhas citadas foram entregues ao modelo |

A validação no disco vem primeiro. Uma linha que consta no livro de evidências mas deixou de existir no disco torna a citação inválida.

**Escolhas feitas pela IA nesta etapa, pendentes de revisão do desenvolvedor:**

1. Quem olha o disco é o servidor MCP, por uma ferramenta nova (`line_count`) que o agente chama e o modelo não vê. A alternativa era o agente ler o disco diretamente, o que desfaria a separação pedida no Prompt 3.
2. Uma afirmação entra na resposta quando tem pelo menos uma citação verificada. As citações não lidas e inválidas dessa afirmação continuam à mostra, sob o seu estado. Afirmações sem nenhuma citação verificada saem da resposta e aparecem em uma lista à parte. Sem nenhuma afirmação com citação verificada, o resultado é abstenção. Essa regra mantém a decisão do Prompt 1.
3. A cobertura é a parte das linhas citadas que foi entregue ao modelo, contando linhas em branco. O limite é comparado com inteiros, sem arredondamento: 79 de 99 linhas (79,8%) não basta.
4. Uma citação de uma linha só exige que essa linha tenha sido entregue.
5. Se a conferência no disco falhar, a citação é inválida. Nunca é dada como verificada sem a conferência.
6. Um arquivo que a ferramenta de leitura recusaria (segredo, ignorado, binário, grande demais, de fora) é dado como inexistente na conferência, sem dizer o motivo.
7. A conferência devolve o caminho na forma usada pelas ferramentas de leitura, e é com ele que o livro de evidências é consultado.
8. O modelo não é informado da folga de 20%: as instruções continuam pedindo que cite só linhas que viu.
9. O agente passou a recusar qualquer ferramenta que não tenha sido oferecida ao modelo, mesmo que o modelo a peça pelo nome.

**Verificação feita pela IA:**

- Verificação de tipos sem erros e 253 testes aprovados.
- Testes de ponta a ponta com o servidor real e o laço real, só com o modelo falso: os três estados aparecem separados na saída; com 8 de 10 linhas lidas a citação é verificada e com 8 de 11 não é; e um arquivo encurtado entre a leitura e a resposta torna inválida uma citação cujas linhas constavam no livro de evidências.
- Nenhum modelo participa da conferência. Não há chamada à API do modelo no caminho da validação.
- Teste de mutação com 88 regras quebradas de propósito, uma por vez, 20 delas deste prompt: 86 detectadas pelos testes e 2 sobreviventes esperadas, que são as verificações redundantes já registradas. Depois do teste, todos os arquivos de código estavam idênticos byte a byte ao estado anterior, e os 253 testes passaram.

**O que não foi verificado:**

- Como no Prompt 3, nenhuma chamada ao modelo real foi feita. O comportamento do modelo real diante destas regras, por exemplo a frequência com que ele cita linhas não lidas, não foi medido.

**Limitações conhecidas:**

- A regra dos 80% permite marcar como verificada uma citação em que até um quinto das linhas nunca chegou ao modelo.
- A validação no disco confere que o arquivo e as linhas existem, e não que o conteúdo é o mesmo que o modelo leu. Se um arquivo for alterado sem mudar de tamanho entre a leitura e a resposta, a citação continua verificada.
- Continua valendo o limite registrado no Prompt 3: a conferência prova que as linhas citadas existem e foram entregues ao modelo, e não que sustentam a afirmação. Como o prompt proíbe usar outro modelo como juiz, esse limite é uma consequência aceita do desenho.

**Revisão do desenvolvedor (2026-11-30):** não aprovado por enquanto. Palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA:

> I can’t approve Prompt 4 yet. The shared workspace is still at 550867e; it doesn’t contain the reported commits, docs/registro-ia.md, or the 16-file changes. The citation design sounds reasonable, but I can’t review the implementation or the nine choices from this summary alone.

Tradução: ainda não posso aprovar o Prompt 4. O espaço de trabalho compartilhado continua em 550867e; ele não contém os commits relatados, o arquivo docs/registro-ia.md nem as mudanças em 16 arquivos. O desenho das citações parece razoável, mas não posso revisar a implementação nem as nove escolhas só a partir deste resumo.

**Problema de processo encontrado:**

O desenvolvedor recusou aprovar com base apenas no relato da IA, e tinha razão em recusar: ele não conseguia ver o trabalho onde estava olhando. A IA conferiu e confirmou os fatos:

- Todo o trabalho, inclusive os seis commits, está em um repositório Git que a IA criou na pasta desta sessão. Nenhum repositório remoto foi configurado e nada foi enviado, conforme a decisão anterior do desenvolvedor de não enviar ainda.
- O commit 550867e não existe nesse repositório. A IA não conhece o espaço de trabalho compartilhado a que o desenvolvedor se refere e nunca trabalhou nele.
- A IA havia avisado duas vezes que o repositório ficava na pasta da sessão, mas relatou commits e arquivos sem conferir se o desenvolvedor tinha como vê-los. Um relato de trabalho feito não substitui o acesso ao trabalho.

A IA mostrou ao desenvolvedor as mudanças do Prompt 4 ainda sem commit, apresentou as nove escolhas por extenso e perguntou onde fica o espaço de trabalho compartilhado, para levar o trabalho até lá. Nada foi alterado fora da pasta da sessão.

**Localização do espaço de trabalho compartilhado:**

O desenvolvedor informou o caminho `/Users/paulocesar/Desktop/cicerone`. O aplicativo não conseguiu usar essa pasta, e a IA constatou que ela não existe. O desenvolvedor então deu acesso à sua pasta pessoal, e a IA procurou pastas com o nome `cicerone`. Encontrou `/Users/paulocesar/Documents/cicerone`, que é um repositório Git no ramo `main`, no commit 550867e, com 47 commits, 11 caminhos com mudanças sem commit e nenhum repositório remoto.

Como o caminho encontrado não é o que o desenvolvedor informou, a IA não alterou nada nessa pasta e pediu confirmação. Nela a IA consultou apenas dados do Git (commit, ramos, remotos e contagens), sem abrir nenhum arquivo.

**Segundo problema de processo encontrado: escrita fora da pasta da sessão**

Na mesma busca apareceram duas pastas de cache na pasta pessoal do desenvolvedor, `~/.cache/cicerone` e `~/.cache/entende-repo`, cada uma com um arquivo de índice de cerca de 200 KB. A IA conferiu que foram criadas pelas suas próprias execuções: a chave do repositório dentro delas é a da pasta desta sessão.

- Causa: os testes de mutação. Uma das regras quebradas de propósito desligava a validação dos limites na linha de comando. Com ela desligada, dois testes de "uso incorreto" do comando `ask`, que usavam a pasta atual e não indicavam pasta de cache, deixavam de parar na validação: iniciavam o servidor de verdade, que gravava o índice no local padrão do cache, dentro da pasta pessoal.
- Conteúdo gravado: o índice deste próprio projeto, com termos, posições e hashes, sem o texto dos arquivos.
- A IA havia afirmado, no Prompt 2, que nada tinha sido criado na pasta pessoal do desenvolvedor. A afirmação era verdadeira naquele momento e deixou de ser a partir dos testes de mutação do Prompt 3, sem que a IA percebesse ou avisasse.
- Correção: os testes de uso incorreto passaram a usar repositório e cache temporários, mesmo nos casos em que o comando deve parar antes de usá-los. A IA repetiu a mutação que causava a escrita e conferiu que os arquivos na pasta pessoal não foram tocados.
- As duas pastas de cache continuam lá. A IA perguntou ao desenvolvedor se pode apagá-las.

Lição registrada pela IA: um teste que conta com a validação para não ter efeito colateral deixa de ser seguro no momento em que a validação é o que está sendo quebrado. E um teste de mutação executa versões defeituosas do programa, que podem fazer o que a versão correta nunca faria.

**Segunda revisão do desenvolvedor (2026-11-30): as nove escolhas de desenho.** Feita depois dos Prompts 5 e 6. Palavras literais do desenvolvedor, em inglês, seguidas de tradução feita pela IA:

> Based on the summary, Prompt 4’s design looks solid. I’d approve #1, #3–5, and #7–9. Keep the fail-closed behavior and generic path message, but describe an unreadable path as unverifiable, not definitively nonexistent. For #2, treat “at least one verified citation” as a filtering heuristic; it doesn’t prove the citation supports the claim.
>
> Keep the disclosed limits visible: 20% of cited lines may be unread, same-length edits aren’t detected, and the real model hasn’t been tested. I’m reviewing the design summary here, not the diff itself.

Tradução: com base no resumo, o desenho do Prompt 4 parece sólido. Eu aprovaria as escolhas 1, 3 a 5 e 7 a 9. Mantenha o comportamento de falhar fechado e a mensagem genérica de caminho, mas descreva um caminho ilegível como não verificável, e não como definitivamente inexistente. Na escolha 2, trate "pelo menos uma citação verificada" como uma heurística de filtragem; ela não prova que a citação sustenta a afirmação. Mantenha visíveis os limites declarados: 20% das linhas citadas podem não ter sido lidas, edições do mesmo tamanho não são detectadas e o modelo real não foi testado. Estou revisando aqui o resumo do desenho, e não o diff em si.

Decisão do desenvolvedor, escolha por escolha:

| Escolha | Decisão |
|---|---|
| 1. A conferência no disco é feita pelo servidor MCP | Aprovada |
| 2. A afirmação entra na resposta com pelo menos uma citação verificada | Mantida, mas descrita como heurística de filtragem, e não como prova |
| 3. Cobertura comparada com inteiros, contando linhas em branco | Aprovada |
| 4. Citação de uma linha exige essa linha | Aprovada |
| 5. Falha na conferência nunca vira "verificada" | Aprovada |
| 6. Arquivo que a leitura recusaria é dado como inexistente | Alterada: continua falhando fechado e com mensagem genérica, mas passa a ser descrito como não verificável |
| 7. Caminho na forma usada pelas ferramentas | Aprovada |
| 8. O modelo não é informado da folga de 20% | Aprovada |
| 9. O agente recusa ferramenta não oferecida ao modelo | Aprovada |

Alcance desta revisão, nas palavras do desenvolvedor: foi revisto o resumo do desenho, e não o diff. A implementação continua sem revisão linha a linha.

**Pergunta da IA e decisão do desenvolvedor sobre o nome do estado.** Ao aplicar a mudança da escolha 6, a IA manteve o estado "inválida" e mudou só a descrição, e perguntou se o desenvolvedor preferia outro nome para esse caso. Resposta literal, seguida de tradução feita pela IA:

> Keep inválida; don’t add a fourth state. The detail “caminho não verificável pelas ferramentas” makes clear it couldn’t be validated, not that the file definitely doesn’t exist. Apply the code changes after the breakage check finishes.

Tradução: mantenha "inválida"; não acrescente um quarto estado. O detalhe "caminho não verificável pelas ferramentas" deixa claro que não foi possível validar, e não que o arquivo definitivamente não existe. Aplique as mudanças de código depois que a verificação de quebra terminar.

**Estado da revisão e do commit, decidido pelo desenvolvedor.** A IA perguntou se a revisão do desenho bastava para fazer o commit do Prompt 4. Resposta literal, seguida de tradução feita pela IA:

> Hold the Prompt 4 commit until I’ve reviewed the actual diff. I approved the design, not the implementation. Finish the breakage check, apply the wording changes and tests, then show me the diff. Keep Prompt 3 committed and Prompts 4–6 uncommitted until I review each.

Tradução: segure o commit do Prompt 4 até eu revisar o diff de verdade. Aprovei o desenho, e não a implementação. Termine a verificação de quebra, aplique as mudanças de texto e os testes, e então me mostre o diff. Mantenha o Prompt 3 com commit e os Prompts 4 a 6 sem commit até eu revisar cada um.

Estado em 2026-11-30: **desenho do Prompt 4 revisado e aprovado, com duas mudanças; implementação ainda não revisada; sem commit.**

**Correção da IA a um limite que ela mesma havia declarado.** Ao reler o diff do Prompt 4 para preparar a revisão do desenvolvedor, a IA percebeu que tinha descrito um limite de forma estreita demais. O registro dizia que uma edição "sem mudar de tamanho" entre a leitura e a resposta não é detectada, e o desenvolvedor repetiu essa frase ao pedir que os limites ficassem visíveis. O limite real é mais largo: a conferência só compara o número da última linha citada com o tamanho atual do arquivo. Qualquer edição que deixe os números de linha citados dentro do arquivo passa, inclusive uma que insere linhas e desloca o conteúdo. Nesse caso a citação continua "verificada" apontando para linhas que já não são as que o modelo leu. Só há teste para o caso detectado, o do arquivo encurtado.

A IA corrigiu o texto no `README.md` e em `docs/limites-e-pendencias.md` e avisou o desenvolvedor. Não mudou o código: detectar a edição exigiria guardar um hash do conteúdo lido e compará-lo na conferência, o que é uma decisão de desenho do desenvolvedor.

**Mudanças feitas pela IA a partir da revisão:**

- Escolha 6: o detalhe mostrado para um caminho que as ferramentas não conseguem conferir passou de "arquivo inexistente ou indisponível" para "caminho não verificável pelas ferramentas". O estado continua "inválida", o comportamento continua o de falhar fechado, e a mensagem genérica das ferramentas não mudou.
- Escolha 2: a regra mostrada com toda resposta, no terminal e na página, ganhou a frase "É um filtro: não prova que as linhas sustentam a afirmação." O texto da regra passou a existir em um só lugar, usado pelos dois.
- Os três limites pedidos pelo desenvolvedor passaram a constar na seção de citações do `README.md` e em `docs/limites-e-pendencias.md`, além deste registro.
- Testes: os textos novos estão fixados em três arquivos de teste, com três testes novos. Em um quarto arquivo só mudou o nome de um teste.
- Nenhuma regra de decisão mudou.

Para a revisão da implementação, a IA montou dois diffs separados: o do Prompt 4 como foi construído, contra o último commit, e o das mudanças de texto acima, que foram feitas sobre o código atual e tocam em arquivos criados no Prompt 5.

**Terceira revisão do desenvolvedor (2026-11-30): o diff da implementação.** O desenvolvedor leu o diff do Prompt 4 como foi construído e encontrou um defeito. Palavras literais:

> Encontrei um ponto para corrigir antes de aprovar a implementação: citações inválidas sempre recebem deliveredLines: 0, mesmo que o modelo tenha recebido aquelas linhas antes de o arquivo ser apagado ou encurtado. Esse campo deveria refletir o que foi entregue ao modelo. Para citações inválidas, pode ficar “não se aplica”, ou manter a contagem real quando ela for conhecida.
> No restante, o diff parece coerente com o desenho revisado. Este anexo é anterior à correção dos textos, então eu revisaria o diff dessa correção antes de aprovar a implementação final. Não rodei os testes.

O defeito, conferido pela IA no código: a função que monta uma citação inválida gravava sempre zero no campo `deliveredLines`, sem consultar o livro de evidências. O campo é descrito como "linhas citadas que foram entregues ao modelo nesta execução". Para um arquivo lido e depois apagado ou encurtado, o zero era falso: o modelo tinha recebido as linhas.

A IA também havia escrito um teste que fixava o valor errado. O teste do arquivo apagado montava um livro de evidências com as linhas 1 a 10 entregues e esperava `deliveredLines` igual a zero. O teste passava, a verificação de quebra não tinha como acusar nada, e o defeito só apareceu na leitura do diff pelo desenvolvedor. Um teste que confirma o que o código faz não prova que o código faz o que deveria.

**Correção feita pela IA.** Das duas opções dadas pelo desenvolvedor, a IA combinou as duas: contagem real quando ela é conhecida, e ausência de valor ("não se aplica") quando não é.

| Caso | `deliveredLines` |
|---|---|
| Arquivo encurtado depois da leitura | Contagem real, pelo caminho confirmado pelo servidor. Zero só quando nada foi entregue de fato. |
| Arquivo apagado ou não verificável, ou conferência que falhou | Contagem real quando o livro de evidências tem linhas sob o caminho como foi citado; sem valor quando não tem. |
| Intervalo invertido | Sem valor. |

Motivo da segunda linha, escolha da IA pendente de revisão: quando o servidor não confirma o caminho, o arquivo pode ter sido lido sob outra grafia do mesmo caminho. Informar zero nesse caso afirmaria algo que o harness não sabe.

O campo nunca muda o estado: uma citação inválida continua inválida, mesmo com todas as linhas entregues. A tela também não muda, porque para citação inválida ela mostra o motivo, e não a contagem.

Testes: o teste que fixava o zero perdeu essa expectativa; entraram 9 testes novos, 8 na conferência de citações e 1 de ponta a ponta no laço do agente. Cobrem arquivo apagado, arquivo encurtado (inteiro, em parte, sem nada entregue e citado por outra grafia do caminho), caminho nunca lido, intervalo invertido, conferência que falhou, e que a contagem nunca muda o estado. Com o código corrigido e os testes antigos, o único teste a falhar foi o que fixava o zero, o que confirmou o diagnóstico. Resultado final: 434 testes aprovados e verificação de tipos sem erros.

Verificação de quebra: 4 definições antigas apontavam para linhas reescritas pela correção e foram reapontadas; entraram 7 alterações novas, uma delas devolvendo o zero fixo original. A rodada cobriu todas as alterações do código de citações e dos textos compartilhados: **22 de 22 acusadas pelos testes**. A que devolve o zero fixo derruba 8 testes. Depois da rodada, os 90 arquivos de código, testes e exemplo estavam idênticos ao estado anterior, e as pastas de cache na pasta pessoal não mudaram.

A IA montou um terceiro diff, só desta correção (4 arquivos, 203 linhas acrescentadas e 13 removidas), separado do diff do Prompt 4 como foi construído e do diff das mudanças de texto.

**Problema de processo encontrado durante a correção.** Para listar as definições da verificação de quebra, a IA importou o roteiro em um comando de conferência, sem perceber que importar o roteiro o executa. A verificação começou a rodar em segundo plano, alterando arquivos de código. A IA percebeu pela saída, interrompeu o processo e conferiu o estado:

- A execução chegou à nona alteração e foi interrompida no meio dela. O arquivo `src/cli/run.ts` ficou alterado: a resolução de links simbólicos do `.env` trocada por uma checagem simples de existência.
- A IA restaurou o arquivo a partir de uma cópia conferida por checksum, confirmou que os outros 86 arquivos de código, testes e exemplo estavam idênticos ao último estado estável, que os quatro arquivos da correção tinham só as mudanças pretendidas, e que as pastas de cache na pasta pessoal não mudaram. Nenhum processo ficou rodando.
- A partir daí, a IA só lê o roteiro com ferramentas de texto, e a edição das definições passou a ser feita por um script que altera o texto do arquivo sem importá-lo.

Lição registrada pela IA: o mesmo risco já registrado no Prompt 4. Um programa que quebra código de propósito precisa de cuidado até para ser consultado.

**Declaração do desenvolvedor (2026-11-30), literal:**

> prompt 4 revisado, agr oq falta?

Estado registrado pela IA nesse momento: o desenho e o diff da implementação como foi construída foram revistos pelo desenvolvedor. O diff da correção de `deliveredLines` ainda não tinha sido montado nem mostrado, porque a verificação de quebra dessa correção ainda rodava. Sem commit: a IA perguntou se "revisado" vale como aprovação para o commit.

**Aprovação e commit (2026-11-30).** Depois de mostrar o diff da correção de `deliveredLines`, a IA perguntou se podia fazer o commit do Prompt 4. Resposta literal do desenvolvedor:

> Sim, pode

Commit feito pela IA: `9374a66`, com o código e os testes do Prompt 4 como foram construídos. O conteúdo é idêntico à cópia guardada ao fim do Prompt 4, que é a mesma usada no diff revisado pelo desenvolvedor (16 arquivos). Antes do commit, a IA rodou essa cópia isolada, com uma pasta pessoal temporária: verificação de tipos sem erros e 253 testes aprovados, o mesmo número registrado na época.

As correções da revisão (os textos de caminho não verificável e de filtro, e a contagem de `deliveredLines`) não entraram nesse commit. A IA havia recomendado deixá-las para o commit do Prompt 5, porque tocam em arquivos criados nele, e o desenvolvedor aprovou o commit depois dessa recomendação. Elas estão no código atual, testadas, e entram no Git com o Prompt 5.

Este registro, até o fim desta seção, entrou no commit seguinte.

## Prompt 5 (2026-11-30)

**Prompt (literal):**

> Centralize acesso a arquivos no `Workspace`: rejeite caminhos fora da raiz e escapes por link simbólico, bloqueie credenciais, aplique `.ciceroneignore` e mascare tokens conhecidos. Crie CLI e web sem framework, vinculada apenas a `127.0.0.1`, com citações e etapas visíveis.

**Requisitos fixados pelo desenvolvedor no prompt:**

- Todo acesso a arquivos centralizado em um `Workspace`.
- O `Workspace` rejeita caminhos fora da raiz e fugas por link simbólico, bloqueia credenciais, aplica o arquivo `.ciceroneignore` e mascara tokens conhecidos.
- Linha de comando e página web sem framework.
- A página web vinculada apenas a `127.0.0.1`.
- Citações e etapas visíveis.

**Contexto:** o desenvolvedor pediu para seguir para este prompt com três pontos em aberto, que a IA listou antes de começar: o Prompt 4 sem aprovação e sem commit, nada entregue ao espaço de trabalho compartilhado, e as duas pastas de cache na pasta pessoal aguardando autorização para serem apagadas. A IA avisou que o Prompt 5 seria construído sobre código do Prompt 4 ainda não revisado e guardou uma cópia do estado final do Prompt 4 antes de editar.

**Resposta relevante da IA:**

A IA implementou o pedido sem perguntas prévias e registrou abaixo, para revisão, as escolhas que fez sozinha.

**O que a IA produziu:**

- `src/workspace/workspace.ts`: a classe `Workspace`, único ponto de acesso aos arquivos do repositório analisado. Tem cinco operações, todas de leitura: listar, ler um caminho vindo de fora, ler um arquivo listado, dar o caminho de um arquivo listado e dizer se um caminho fica dentro da raiz.
- `src/workspace/text-file.ts`: o único ponto em que os bytes de um arquivo viram texto. É ali que o conteúdo é decodificado, mascarado e tem o hash calculado.
- `src/workspace/masking.ts`: mascaramento de tokens conhecidos e de chaves privadas.
- `src/workspace/ignore.ts`: regras do arquivo `.ciceroneignore`.
- A pasta `src/repo` passou a se chamar `src/workspace`, e o indexador, a busca, as quatro ferramentas, a conferência de citações, o servidor MCP e a linha de comando passaram a ler arquivos só pelo `Workspace`.
- Página web: `src/web/server.ts` (servidor feito só com o módulo HTTP do Node), `page.ts` (HTML e CSS), `client.ts` (script do navegador, em TypeScript, sem framework), `protocol.ts` e `events.ts`.
- Linha de comando: comando `web`, e o comando `ask` passou a mostrar cada rodada assim que ela termina.
- `src/presentation.ts`: os textos de etapas e citações, compartilhados pela linha de comando e pela página.

**Escolhas feitas pela IA nesta etapa, pendentes de revisão do desenvolvedor:**

*Workspace*

1. Um teste de arquitetura lê o código e falha se algum arquivo fora do `Workspace` importar o sistema de arquivos. As exceções são explícitas: o cache do índice, que fica fora do repositório analisado, e a linha de comando, que lê o `.env` do próprio Cicerone e o script da página.
2. Tudo o que não pode ser lido recebe a mesma resposta, "Caminho indisponível": fora da raiz, fuga por link simbólico, credencial, escondido pelo `.ciceroneignore` e inexistente.
3. A versão do cache do índice subiu para 2, porque o conteúdo indexado passou a ser o texto mascarado. Índices antigos são refeitos.

*.ciceroneignore*

4. A sintaxe é um subconjunto da do `.gitignore`, escrito à mão, sem dependência nova: comentários, nomes, `pasta/`, padrões com barra ancorados na raiz, `*`, `?` e `**`. Não há negação (`!`) nem classes de caracteres (`[abc]`).
5. Sem negação por decisão de segurança: o arquivo só pode esconder. Nenhuma regra dele libera credenciais nem o que o Git ignora. Linhas com `!` geram aviso e não são aplicadas.
6. Vale só o `.ciceroneignore` da raiz do repositório analisado. Ele é lido do disco mesmo que o Git o ignore, e precisa ser um arquivo comum: um link simbólico não é seguido.
7. Como o arquivo vem do repositório analisado, há limites: 500 regras, 200 caracteres por padrão e 8 curingas por padrão.

*Tokens mascarados*

8. Formatos reconhecidos: Anthropic, OpenAI, GitHub, identificadores de chave da AWS, Slack, Stripe, chaves de API do Google, npm e JWT, além do corpo de chaves privadas. O token é trocado por `[token mascarado: Nome]`.
9. O mascaramento nunca muda o número de linhas, para os números de linha das citações continuarem valendo.
10. O mascaramento acontece no ponto único em que bytes viram texto. Por isso o índice, a busca, o `grep`, a leitura e a página recebem o texto já mascarado, e o `grep` procura no texto mascarado. O hash que detecta mudanças é o do conteúdo original.
11. Nos testes, os tokens falsos são montados por partes, para que nenhum texto com cara de token completo fique escrito no repositório e seja barrado por verificadores de segredos.

*Página web*

12. O script da página é TypeScript compilado pelo compilador TypeScript para a pasta `dist`, como decidido no Prompt 1. Há uma etapa de build: `npm run web -- <repositório>` compila e inicia. A IA descartou a alternativa sem build, a função do Node que remove os tipos na hora, porque ela emite um aviso de recurso experimental.
13. Além de escutar só em `127.0.0.1`, o servidor recusa pedidos cujo cabeçalho `Host` não é o endereço local e perguntas cuja origem não é a própria página ou que não são JSON. Motivo: uma pergunta custa dinheiro na API, e outros sites abertos no mesmo navegador não devem poder disparar uma.
14. A página não tem script nem estilo embutidos, a política de segurança de conteúdo só aceita recursos da própria origem, e todo texto vindo do servidor entra na página como texto, nunca como HTML.
15. Uma pergunta por vez. Cada pergunta inicia um servidor MCP novo, que valida ou reaproveita o índice.
16. As etapas chegam à página à medida que cada rodada termina.
17. Para citações verificadas, a página mostra as linhas citadas, buscadas pela ferramenta de leitura do servidor MCP e portanto já mascaradas. Limite: 12 citações e 30 linhas cada.
18. O botão "Visão geral" envia uma pergunta predefinida pelo mesmo agente, conforme o padrão aprovado no Prompt 1.
19. Porta padrão 4747, com a opção `--port`. O modelo só é criado na primeira pergunta, de modo que a página abre mesmo sem chave de API.

*Linha de comando*

20. A saída do `ask` mudou de ordem: primeiro as etapas, ao vivo, e depois a resposta.

**Verificação feita pela IA:**

- Verificação de tipos sem erros, tanto do código do servidor quanto do script do navegador, e 344 testes aprovados.
- Conferência em navegador real: a IA subiu a página de verdade com um modelo roteirizado, fez uma pergunta pelo navegador embutido do aplicativo e viu as etapas aparecerem por rodada, as citações separadas em verificada, não lida e inválida, e as linhas citadas ao abrir uma citação. Não houve erro no console do navegador.
- Testes de ponta a ponta do comando `web` com o servidor HTTP real, o laço real e o servidor MCP real.
- Um token falso posto em um arquivo do repositório de teste não aparece no índice gravado, nos resultados de busca, de `grep` e de leitura, no que o modelo recebe nem na página.
- Teste de mutação com 119 regras quebradas de propósito, uma por vez: 115 detectadas, 3 sobreviventes esperadas por serem verificações redundantes, e 1 lacuna real. A lacuna era o fim de linha do Windows dentro de uma chave privada mascarada, que nenhum teste conferia; a IA acrescentou o teste e a mutação passou a ser detectada. Uma das redundantes é nova: a resolução de links do `.env` na linha de comando, que o `Workspace` agora repete ao decidir se o arquivo está dentro da raiz. Depois do teste, os arquivos de código estavam idênticos byte a byte, nada novo apareceu na pasta pessoal do desenvolvedor, e os 345 testes passaram.

**O que não foi verificado:**

- Nenhuma chamada ao modelo real foi feita, como nas etapas anteriores.
- A página só foi vista no navegador embutido do aplicativo, no tema escuro. Outros navegadores e o tema claro não foram conferidos visualmente.
- O desempenho em repositórios grandes não foi medido.

**Problemas encontrados:**

- Ao renomear a pasta `src/repo`, a IA usou um comando do Git que deixa a mudança preparada para commit. Desfez em seguida; nada foi gravado no Git.
- A refatoração deixou desatualizadas 24 das 88 definições do teste de mutação, que procuravam trechos de código movidos ou reescritos. A IA acrescentou ao roteiro uma conferência que acusa definições sem alvo antes de rodar os testes.
- Ao escrever as mutações novas, a IA definiu uma que faria o servidor web escutar em todas as interfaces de rede. Trocou por outro endereço local antes de rodar. É a lição do problema anterior com a pasta pessoal: uma versão defeituosa pode fazer o que a correta nunca faria.
- Também ao escrever as mutações, a IA percebeu que faltavam dois testes e os acrescentou: que o `grep` nunca expõe um token, e que todas as ferramentas respeitam o `.ciceroneignore`.
- Uma das mutações novas tinha erro de sintaxe e seria "detectada" pelo motivo errado. A IA a corrigiu antes de rodar.

**Limitações conhecidas:**

- O mascaramento só reconhece formatos conhecidos. Senhas comuns, tokens de formato próprio e chaves secretas da AWS não são detectados.
- O `.ciceroneignore` não aceita negação nem classes de caracteres, e só o da raiz é lido.
- Fechar a aba do navegador não cancela uma pergunta em andamento: ela vai até o fim e gasta tokens.
- A página não tem autenticação. A proteção é atender só nesta máquina e só à própria página; outro programa rodando na mesma máquina pode fazer pedidos a ela.
- A página exige uma etapa de build.
- O endereço é só o IPv4 `127.0.0.1`. Em sistemas em que `localhost` aponta para IPv6, é preciso usar o endereço numérico.

**Revisão do desenvolvedor:** pendente.

**Preparação da revisão (2026-11-30).** A pedido do desenvolvedor ("Diff do Prompt 5"), depois do commit do Prompt 4, a IA montou o diff do Prompt 5 como foi construído, contra o commit `9374a66`: 42 arquivos com conteúdo alterado e 3 que só mudaram de pasta. Antes, conferiu que a cópia do Prompt 4 é idêntica ao commit e rodou a cópia do Prompt 5 isolada, com uma pasta pessoal temporária: verificação de tipos sem erros, no servidor e no navegador, e 345 testes aprovados.

Ao ler o diff, a IA encontrou uma lacuna não documentada no requisito "rejeite escapes por link simbólico". O confinamento resolve os links e recusa os que saem da raiz, e a leitura confere que o caminho é um arquivo comum. Mas o arquivo é depois aberto pelo caminho, e um link posto no lugar dele entre a conferência e a abertura seria seguido. Explorar isso exige um processo local, com permissão de escrita no repositório, agindo durante a leitura, e esse processo já poderia ler o destino sozinho. A IA documentou a lacuna em `docs/limites-e-pendencias.md` e apresentou ao desenvolvedor a correção possível (abrir sem seguir links e conferir o arquivo já aberto), sem aplicá-la.

**Revisão do desenvolvedor (2026-11-30): o diff do Prompt 5.** O desenvolvedor leu o diff e pediu duas correções antes de aprovar. Palavras literais:

> Encontrei dois pontos para corrigir antes de aprovar o Prompt 5.
>
> 1. Há uma brecha entre conferir e abrir o arquivo. O código verifica com `lstat` e depois abre o caminho separadamente. Nesse intervalo, um arquivo pode ser trocado por um link simbólico para fora do repositório. A leitura precisa garantir que o arquivo aberto continua dentro da raiz.
> 2. A página pode mostrar linhas que o modelo não viu. Ela relê o trecho citado depois da verificação. Como a regra permite que até 20% das linhas não tenham sido entregues ao modelo, e o arquivo pode mudar, o trecho exibido pode não ser a evidência usada na resposta. Mostre as linhas realmente entregues ou identifique o trecho como conteúdo atual do arquivo.

O primeiro ponto é a lacuna que a IA havia documentado como limite de baixo risco; o desenvolvedor decidiu que ela deve ser corrigida, e não só documentada. O segundo ponto a IA não tinha percebido: a escolha 17 do Prompt 5 fazia a página reler o arquivo depois da resposta, e a IA a apresentou como forma de mostrar "as linhas citadas", sem notar que essas linhas podem não ser as que o modelo recebeu.

**Correções feitas pela IA.** As duas foram feitas sobre o código atual, que já inclui o Prompt 6, como as correções da revisão do Prompt 4.

*Correção 1: leitura sem brecha entre conferir e abrir.* A ordem foi invertida: o arquivo é aberto primeiro, e só então se confere que o arquivo aberto é o mesmo que está em um caminho real dentro da raiz. O conteúdo vem do arquivo já aberto. Vale para todas as leituras do repositório: as do `Workspace`, a do `.ciceroneignore` e a da thread do grep, que passou a receber a raiz.

*Correção 2: a página mostra as linhas que o modelo recebeu.* Das duas opções dadas pelo desenvolvedor, a IA escolheu mostrar as linhas realmente entregues. As ferramentas passaram a informar o texto exato de cada linha mostrada, o livro de evidências passou a guardar esse texto, e a página monta o trecho a partir dele, sem reler o arquivo. Uma linha citada que não foi entregue aparece como "[linha não entregue ao modelo]".

**Escolhas feitas pela IA nas correções, pendentes de revisão do desenvolvedor:**

1. A abertura usa duas opções do sistema: não seguir link simbólico no último nome do caminho, e não travar se houver um pipe no lugar do arquivo.
2. Depois de aberto, o arquivo é comparado, por dispositivo e inode, com o arquivo que está no caminho real; o caminho real precisa ficar dentro da raiz. Isso pega a troca de uma pasta no meio do caminho, que a opção do item 1 não pega.
3. Um arquivo recusado por essa conferência recebe a mesma resposta genérica de caminho indisponível. A conferência da raiz vem antes da do tamanho, para não revelar nem o tamanho de um arquivo de fora.
4. Um link físico (hard link) para um arquivo de fora continua passando, porque para o sistema ele é um arquivo dentro da raiz. Ficou documentado como limite.
5. O texto de cada linha viaja do servidor MCP ao agente nos dados estruturados do resultado, ao lado dos intervalos de evidência. Isso repete o texto já enviado, até 8.000 caracteres por resultado. O modelo não recebe esses dados.
6. Se o modelo recebe textos diferentes para a mesma linha, porque o arquivo mudou entre duas leituras, o livro guarda o último e marca a linha, e a página mostra a marca.
7. A amostra da ferramenta de busca deixou de cortar os espaços das pontas de cada linha. Sem isso, a mesma linha chegaria ao modelo com um texto pela busca e outro pela leitura, e seria marcada como alterada sem o arquivo ter mudado. Isso muda o que o modelo vê na busca: a indentação aparece.
8. O texto guardado é o que o modelo recebeu, inclusive cortado, quando a linha passa de 400 caracteres.
9. A página deixou de chamar a ferramenta de leitura depois da resposta. Os limites de 12 citações com trecho e 30 linhas por trecho continuam.

**Problema encontrado pela IA durante a correção.** Ao planejar a marca de "versões diferentes", a IA percebeu que a busca cortava os espaços das linhas e a leitura não, o que geraria marcas falsas. Daí a escolha 7.


## Prompt 6 (2026-11-30)

**Prompt (literal):**

> Inclua RAG clássico como baseline, gabarito com perguntas respondíveis e armadilhas de abstenção, avaliação lexical sem modelo e avaliação de respostas por métricas de código. Cubra o harness com testes determinísticos, ofereça demo offline e documente limites e verificações pendentes.

**Requisitos fixados pelo desenvolvedor no prompt:**

- RAG clássico como linha de base.
- Gabarito com perguntas respondíveis e armadilhas de abstenção.
- Avaliação lexical, sem modelo.
- Avaliação de respostas por métricas calculadas em código.
- Testes determinísticos cobrindo o harness.
- Demonstração offline.
- Documentação dos limites e das verificações pendentes.

**Contexto:** o desenvolvedor enviou este prompt enquanto o teste de mutação do Prompt 5 ainda rodava. Como esse teste altera e restaura arquivos de código, a IA registrou o prompt, escreveu primeiro os arquivos que não interferem nele (o repositório de exemplo e o gabarito) e só mexeu no código depois que o teste terminou. O Prompt 5 e o Prompt 4 continuavam sem revisão do desenvolvedor.

**Resposta relevante da IA:**

A IA implementou o pedido sem perguntas prévias e registrou abaixo, para revisão, as escolhas que fez sozinha. A mais importante é a interpretação de "demo offline", na escolha 18.

**O que a IA produziu:**

- `src/agent/baseline.ts`: a linha de base RAG de chamada única. `src/agent/strategy.ts` escolhe entre ela e o agente.
- `src/agent/offline-model.ts`: o modo offline, um conjunto de regras fixas que ocupa o lugar do modelo.
- `eval/corpus/biblioteca/`: repositório de exemplo, com 8 arquivos e 225 linhas. `eval/gabarito.json`: 14 perguntas respondíveis e 6 armadilhas.
- `src/eval/`: leitura do gabarito, avaliação lexical e avaliação de respostas.
- Linha de comando: opções `--strategy`, `--offline` e `--gabarito`, e os comandos `eval lexical` e `eval answers`. Comandos do npm: `demo`, `eval:lexical` e `eval:offline`.
- Página web: escolha da estratégia, aviso fixo do modo offline e título em cada etapa.
- A ferramenta de busca passou a devolver, além do texto, os trechos encontrados em forma de dados.
- Documentação: `README.md` e `docs/limites-e-pendencias.md`.
- Testes: 77 novos, em 8 arquivos novos e 4 alterados.

**Escolhas feitas pela IA nesta etapa, pendentes de revisão do desenvolvedor:**

*Linha de base RAG*

1. A linha de base usa as mesmas ferramentas do servidor MCP que o agente usa: uma busca e a leitura de cada trecho devolvido. Assim valem o mesmo confinamento, o mesmo mascaramento e a mesma separação de processos. A diferença é quem decide as consultas: o harness, e não o modelo.
2. São 6 trechos por pergunta, cerca de 240 linhas. O limite de caracteres por rodada do agente, 24.000, vale para o contexto. Um trecho que não cabe fica inteiro de fora.
3. É uma chamada ao modelo, sem exceção. O modelo recebe só a ferramenta de resposta. Resposta em formato inválido vira abstenção, porque não há segunda rodada para corrigir.
4. No livro de evidências da linha de base entra só o que foi lido e posto no contexto. A amostra de linhas que a busca mostra não entra, porque nesta estratégia o modelo não recebe o texto da busca.
5. A recuperação aparece como uma etapa própria, "Recuperação", antes da "Rodada 1", na linha de comando e na página.
6. Para a linha de base saber quais trechos ler, a ferramenta de busca passou a devolver os trechos também como dados. É uma mudança no protocolo entre o servidor MCP e o agente.
7. A linha de base tem um prompt de sistema próprio, que diz ao modelo que ele não pode consultar e que os trechos podem não responder à pergunta.
8. A estratégia é escolhida por `--strategy agent|rag`, com o agente como padrão. Na página há uma escolha por pergunta. Um nome desconhecido é recusado.

*Gabarito e repositório de exemplo*

9. O repositório de exemplo foi escrito pela IA para a avaliação: um sistema de empréstimo de livros, em português, com código e documentação. A alternativa, usar o próprio código do Cicerone, foi descartada porque ele muda a cada prompt e as linhas do gabarito deixariam de valer.
10. As 6 armadilhas são de dois tipos: 3 quase sem palavras em comum com o repositório, e 3 que usam palavras dele, como "Qual é o prazo de empréstimo de DVDs?".
11. Cada pergunta respondível traz os intervalos de linhas onde a resposta está e textos que uma resposta certa deve conter.
12. Um teste confere o gabarito contra o repositório de exemplo: as linhas existem e contêm os textos esperados.

*Avaliação lexical*

13. Mede só a busca: evidência no 1º trecho, nos 3 primeiros e nos 5 primeiros, e a média do inverso da posição. Um trecho conta quando tem pelo menos uma linha em comum com a evidência do gabarito. Para as armadilhas, só informa se a busca devolveu trechos.

*Avaliação de respostas*

14. Pergunta respondível certa: houve resposta, alguma citação verificada tem linha em comum com a evidência do gabarito, e o texto contém um dos textos esperados, comparados por palavra inteira, sem acentos nem maiúsculas.
15. Armadilha certa: qualquer abstenção, inclusive as causadas pelo harness.
16. Nenhum modelo julga as respostas, como no Prompt 4.
17. O relatório traz também o custo: chamadas ao modelo e tokens. Com o modelo real, o comando faz as 20 perguntas sem pedir confirmação.

*Modo offline*

18. A IA interpretou "demo offline" como um substituto do modelo feito de regras fixas, que passa pelo servidor MCP, pelo harness e pela página de verdade. Não é um modelo de linguagem. As alternativas descartadas foram reproduzir respostas gravadas do modelo real, impossível sem chave de API, e um roteiro fixo por pergunta, que só funcionaria para as perguntas previstas e pareceria o sistema real sem ser.
19. As regras: buscar com a pergunta, ler os 2 primeiros trechos, escolher a linha com mais termos da pergunta e devolvê-la com 2 linhas vizinhas de cada lado. Abstém-se quando menos de 60% dos termos aparecem juntos.
20. O modo é sempre anunciado: uma linha no terminal e um aviso fixo na página. Ele não lê o arquivo `.env` e não cria o modelo real.
21. `npm run demo` abre a página sobre o repositório de exemplo, em modo offline.
22. Os números do modo offline ficam fixados em teste como regressão do caminho inteiro, e não como medida de qualidade.

*Documentação*

23. O `README.md` e o documento de limites dizem, logo no início, que a API real nunca foi chamada.

**Resultados medidos (todos sem modelo de linguagem):**

| Medida | Resultado |
| --- | --- |
| Busca: evidência no 1º trecho | 12 de 14 |
| Busca: evidência nos 3 primeiros trechos | 14 de 14 |
| Busca: média do inverso da posição | 0,929 |
| Busca: armadilhas para as quais devolve trechos | 6 de 6 |
| Regras offline, agente: respondíveis certas | 10 de 14 |
| Regras offline, agente: abstenções corretas | 5 de 6 |
| Regras offline, RAG: respondíveis certas | 10 de 14 |
| Regras offline, RAG: abstenções corretas | 5 de 6 |
| Regras offline: citações | 14 verificadas, 0 não lidas, 0 inválidas |

Três observações da IA sobre esses números:

- **O modo offline não compara as estratégias.** Os resultados saem iguais porque as mesmas regras respondem a partir dos mesmos trechos. A comparação entre agente e RAG só existe com o modelo real, e está pendente.
- **Citação verificada não é resposta certa.** Para "Como a multa por atraso é calculada?", as regras citam o `README.md`, linhas 7 a 11, que só dizem que o sistema "calcula a multa por atraso". A citação é verificada e a resposta está errada. As 14 citações do modo offline são verificadas, e 3 das 13 respostas dadas a perguntas respondíveis estão erradas.
- **A armadilha que as regras não percebem.** Para "Qual é o prazo de empréstimo de DVDs?", as regras respondem, porque "prazo" e "empréstimo" aparecem juntos no código. É o caso que justifica um modelo de linguagem. Se o modelo real se abstém nele, ainda não se sabe.

**O que não foi verificado:**

- Nenhuma chamada ao modelo real foi feita, como nas etapas anteriores. Por isso a linha de base e o agente ainda não foram comparados com um modelo de linguagem: os comandos existem, os números não.
- O prompt de sistema da linha de base nunca foi lido por um modelo real.
- O script da página continua sem teste automático. A escolha de estratégia e o aviso offline foram conferidos à mão, em um navegador, no tema escuro.
- O gabarito foi escrito pela IA e não foi revisto por outra pessoa.

**Problemas encontrados:**

- O primeiro roteiro de edição da parte web não chegou a rodar, por um erro de aspas no comando. Nenhum arquivo foi alterado, e a verificação de tipos seguinte mostrou os mesmos dois erros de antes. A IA refez a edição com um roteiro que confere todos os pontos de troca antes de gravar qualquer arquivo.
- Dois testes antigos falharam com as mudanças, e os dois estavam certos em falhar. O teste da busca comparava a saída inteira, que ganhou os trechos em forma de dados. O teste de arquitetura acusou um arquivo novo lendo o disco, o leitor do gabarito, e a IA teve de registrar a exceção de forma explícita.
- Ao escrever os testes do modo offline, a IA percebeu um defeito nas regras: uma linha de arquivo com a mesma forma do cabeçalho da ferramenta de leitura trocava o caminho citado. A conferência de citações já barrava o resultado, marcando a citação como inválida, mas a IA corrigiu as regras e acrescentou o teste.
- Duas expectativas dos testes novos estavam erradas, e não o código: o número de linhas no cabeçalho de uma ferramenta falsa e a ordem dos intervalos do livro de evidências. A IA corrigiu os testes depois de conferir o comportamento.
- Um comando de conferência da IA ficou parado esperando entrada e criou um arquivo vazio na pasta temporária do sistema. A IA interrompeu o comando e apagou o arquivo.
- Para a conferência no navegador, a IA criou um arquivo de configuração temporário na pasta do projeto e o apagou em seguida.
- O arquivo `.env.example` dizia, desde o Prompt 5, que só o comando `ask` usa a API. A IA corrigiu o texto.
- O teste de mutação ficou lento, cerca de 15 segundos por regra, porque a suíte de testes cresceu.

**Limitações conhecidas:**

As limitações desta etapa e das anteriores estão reunidas em `docs/limites-e-pendencias.md`. As principais desta etapa:

- O modo offline não é um modelo de linguagem e erra de formas que um modelo não erraria. Ele serve para demonstrar e testar o restante.
- O gabarito é pequeno, sobre um repositório feito para ele.
- A comparação de textos da avaliação é literal: um sinônimo correto conta como erro.
- A linha de base não tem como corrigir uma resposta em formato inválido.

**Revisão do desenvolvedor:** pendente.

## Entrega (2026-11-30)

Pedido literal do desenvolvedor:

> we have no more time, I need you to commit it all and push to this repo here https://github.com/PauloCesar1218/Cicerone.git

Tradução: não temos mais tempo; faça o commit de tudo e envie para este repositório.

A pedido do desenvolvedor, por falta de tempo, os Prompts 5 e 6 e as correções das revisões (Prompts 4 e 5) entraram em um único commit, sem a revisão individual do diff do Prompt 6 e do diff das correções do Prompt 5. Antes do commit: verificação de tipos sem erros e 467 testes aprovados. A verificação de quebra das correções do Prompt 5 não foi rodada. O arquivo `.env` não entra no Git.

## Primeira execução com o modelo real (2026-11-30)

**Pedido do desenvolvedor (literal):**

> Ok, the APi key is in I need you to run real click through tests over it to make sure it works while I record the video

Tradução feita pela IA: a chave de API está configurada; rode testes reais, clicando na página, para garantir que funciona enquanto eu gravo o vídeo.

**Antes de usar o modelo real.** A verificação de quebra das correções do Prompt 5 estava rodando, alterando arquivos de código de propósito. A IA a interrompeu (26 alterações concluídas, todas acusadas pelos testes), desfez a alteração que ficou em andamento em `src/agent/ledger.ts`, conferiu que os 92 arquivos de código, testes e exemplo voltaram a ser idênticos, por checksum, ao estado em que os 467 testes passaram, e apagou uma pasta temporária deixada pela interrupção. Sem isso, a página poderia carregar uma versão quebrada de propósito durante a gravação. A verificação de quebra precisa ser rodada de novo.

A IA conferiu a chave sem exibi-la: o `.env` do Cicerone existe, tem a linha da chave preenchida e é ignorado pelo Git. O repositório analisado foi o de exemplo, `eval/corpus/biblioteca`, para que nenhum arquivo do desenvolvedor fosse enviado à API.

**O que foi feito:** 6 perguntas, todas com o modelo `claude-opus-5-5` e esforço `medium`.

| # | Onde | Estratégia | Pergunta | Resultado |
|---|---|---|---|---|
| 1 | Terminal | Agente | Qual é o prazo de devolução de um livro? | 3 rodadas, 4 citações verificadas, cerca de 7 s |
| 2 | Página | Agente | Como a multa por atraso é calculada? | 3 rodadas, 6 verificadas; 1 afirmação descartada como "não lida" (citava 9 linhas de um teste, das quais o modelo tinha recebido 5) |
| 3 | Página | Agente | Visão geral (botão) | 5 rodadas, leu os 8 arquivos, 14 verificadas; apontou uma divergência real entre um comentário e o código de `renovar` |
| 4 | Página | Agente | Visão geral + DVDs, misturadas por erro de clique da IA | Respondeu às duas partes, sem inventar prazo para DVDs |
| 5 | Página | Agente | Qual é o prazo de empréstimo de DVDs? | 4 rodadas; respondeu que o repositório não define esse prazo, com 4 verificadas |
| 6 | Página | RAG | Como a multa por atraso é calculada? | 1 chamada, 5 verificadas, incluindo a afirmação sobre os testes que o agente teve descartada |

O console do navegador ficou sem erros, e o servidor não registrou falhas.

**Achados:**

1. **Tokens de entrada errados.** A página e o terminal mostraram de 4 a 12 tokens de entrada por pergunta. Com a marcação de cache, a API informa à parte os tokens lidos do cache e os gravados nele, e o Cicerone só soma o campo de entrada comum. O custo mostrado fica muito abaixo do real; os tokens de saída estão certos. A IA não corrigiu durante a gravação e deixou a decisão ao desenvolvedor.
2. **`(?i)` no grep.** O modelo usou três vezes a forma `(?i)` para ignorar maiúsculas, que o JavaScript não aceita. A ferramenta devolveu erro e o modelo refez a busca de outro jeito.
3. **Armadilha respondida com "não existe".** Na pergunta 5, o modelo não usou a abstenção: respondeu, com citações, que o prazo não existe. A resposta está certa, mas a avaliação automática do Prompt 6 a contaria como erro.
4. **Agente e RAG na mesma pergunta (2 e 6).** O agente leu menos e descartou uma afirmação sem evidência suficiente; a linha de base recebeu 133 linhas de uma vez e verificou essa afirmação. Um único par de perguntas não permite concluir qual estratégia é melhor.

**Problema de processo.** Na pergunta 4, a IA tentou apagar a pergunta anterior com o atalho de selecionar tudo, que não funcionou na caixa de texto, e enviou as duas perguntas juntas. Nas seguintes, trocou o texto da caixa diretamente.

**O que não foi feito:** a avaliação com o gabarito usando o modelo real (20 perguntas por estratégia), que tem custo e depende de autorização do desenvolvedor.

## Relatório técnico (2026-11-30)

**Pedido do desenvolvedor (literal):**

> Let's right the technical report now, There i need you to add the prompts I used, the decisions I made, my impact as the developer of this project and my dominion over the AI (you) presented in this project. I need you to write this doc quickly and with no verbosity, it needs to be readable, so if you write hundreds of lines, nobody will ever read that, so keep it simple

Tradução feita pela IA: vamos escrever o relatório técnico agora. Inclua os prompts que usei, as decisões que tomei, o meu impacto como desenvolvedor deste projeto e o meu domínio sobre a IA. Escreva rápido e sem prolixidade; precisa ser legível, porque centenas de linhas ninguém lê.

A IA redigiu `docs/relatorio-tecnico.md`, com cerca de 110 linhas, só a partir deste registro. Conferiu os seis prompts contra este registro, caractere por caractere, e os números citados (467 testes; 202 de 202 alterações detectadas na última rodada completa da verificação de quebra). O relatório declara que foi redigido com auxílio do Claude Code e diz que o Prompt 6 entrou sem revisão individual. Disciplina e professor ficaram para o desenvolvedor preencher.

**Pedido de commit e envio (literal):**

> commit and push

**Ajustes pedidos depois (literal):**

> yes to all - generate the PDF version too

Resposta a duas ofertas da IA: trocar os links relativos do relatório por links completos do GitHub, para funcionarem fora do repositório, e gerar uma versão em PDF. A IA também transformou o cabeçalho do relatório em lista, porque o GitHub juntava as quatro linhas em um único parágrafo. O PDF é gerado do mesmo Markdown e fica só na pasta de entrega do desenvolvedor, fora do repositório.
