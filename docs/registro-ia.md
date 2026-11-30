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
