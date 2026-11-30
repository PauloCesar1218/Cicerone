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
