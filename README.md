# Cicerone

Ferramenta local, somente leitura, para entender repositórios de código.
Você faz uma pergunta em português; o Cicerone consulta o repositório e responde
citando caminho relativo e linhas. Quando não há evidência, ele se abstém.

Este é um projeto acadêmico desenvolvido com assistência de IA. O registro dos
prompts, das respostas relevantes, das decisões e das correções está em
[docs/registro-ia.md](docs/registro-ia.md). Os limites conhecidos e o que ainda
não foi verificado estão em [docs/limites-e-pendencias.md](docs/limites-e-pendencias.md).

> **Estado atual.** Todo o caminho é testado automaticamente com modelos falsos
> e com o modo offline. Com o modelo real, houve uma primeira rodada manual de
> 6 perguntas (terminal e página), todas respondidas. A avaliação com o gabarito
> usando o modelo real, e portanto a comparação entre agente e RAG, ainda não foi feita.

## Requisitos

- Node.js 22.18 ou mais novo (o TypeScript roda direto, sem etapa de build para o servidor).
- npm.

```bash
npm install
```

## Demonstração offline, sem chave de API

```bash
npm run demo
```

O comando serve a página sobre o repositório de exemplo `eval/corpus/biblioteca`
e mostra o endereço, `http://127.0.0.1:4747/`. Abra esse endereço no navegador.
Encerre com Ctrl+C.

No modo offline **nenhum modelo de linguagem é usado**. No lugar do modelo entra
um conjunto de regras fixas: busca com a pergunta, lê os dois primeiros trechos
e devolve as linhas mais parecidas com a pergunta, ou se abstém. Ele não
interpreta a pergunta nem o código. O que a demonstração mostra de verdade é o
restante: servidor MCP, limites, livro de evidências, conferência de citações e
a página. A página e a linha de comando avisam sempre que o modo está ativo.

## Uso com o modelo real

1. Copie `.env.example` para `.env`, nesta pasta, e preencha `ANTHROPIC_API_KEY`.
2. Rode um dos comandos abaixo.

```bash
npm run web -- /caminho/do/repositorio
```

```bash
npm run cicerone -- ask /caminho/do/repositorio "Onde as citações são conferidas?"
```

Com o modelo real, os trechos lidos do repositório analisado são enviados à API
do modelo. No modo offline nada sai da máquina.

## Comandos

| Comando | O que faz | Usa a API do modelo? |
| --- | --- | --- |
| `index <repositório>` | Cria o índice BM25 do repositório | Não |
| `search <repositório> <consulta>` | Busca por palavras no índice | Não |
| `ask <repositório> <pergunta>` | Responde no terminal, com etapas e citações | Sim, exceto com `--offline` |
| `web <repositório>` | Página local em `127.0.0.1` | Sim, exceto com `--offline` |
| `eval lexical` | Avalia só a busca, com o gabarito | Não |
| `eval answers` | Avalia as respostas, com o gabarito | Sim, exceto com `--offline` |

Todos são chamados com `node src/cli.ts <comando>` ou `npm run cicerone -- <comando>`.
A lista completa de opções aparece com `node src/cli.ts --help`. As principais:

- `--strategy agent|rag`: como responder (veja abaixo). Padrão: `agent`.
- `--offline`: troca o modelo pelas regras fixas descritas acima.
- `--max-steps`, `--max-parallel`, `--max-round-chars`: limites por pergunta.
- `--cache-dir <pasta>`: onde guardar o índice. Precisa ficar fora do repositório analisado.
- `--port <n>`: porta da página. Padrão: 4747.

## Duas estratégias de resposta

- **Agente** (`agent`): o modelo decide quais consultas fazer, usando quatro
  ferramentas somente leitura servidas por um servidor MCP em outro processo:
  busca BM25, `grep`, leitura e listagem. O harness limita rodadas (8), chamadas
  por rodada (4) e caracteres de resultado por rodada (24.000).
- **RAG de chamada única** (`rag`): linha de base clássica. O harness faz uma
  busca com a própria pergunta, lê os 6 primeiros trechos e entrega tudo ao
  modelo de uma vez. O modelo não consulta nada: só responde, em uma chamada.

As duas usam a mesma ferramenta de resposta e a mesma conferência de citações,
para a comparação entre elas ser justa.

## Citações conferidas por código

O harness guarda um livro de evidências: os intervalos de linhas realmente
entregues ao modelo. Depois da resposta, cada citação é conferida no disco e
recebe um de três estados:

| Estado | Significado |
| --- | --- |
| verificada | O arquivo e as linhas existem, e pelo menos 80% das linhas citadas foram entregues ao modelo |
| não lida | O arquivo e as linhas existem, mas o modelo não recebeu linhas suficientes |
| inválida | O caminho não pôde ser verificado pelas ferramentas, ou as linhas estão fora do arquivo |

Um caminho "não verificável" não é o mesmo que um arquivo inexistente. As
ferramentas respondem do mesmo jeito para um arquivo que não existe, que fica
fora do repositório, que é uma credencial ou que foi escondido: o Cicerone não
diz qual é o caso, e a citação fica sem verificação em todos eles.

Só entra na resposta a afirmação com pelo menos uma citação verificada. Sem
nenhuma, o resultado é uma abstenção. Nenhum outro modelo é usado como juiz.
Essa regra é um **filtro**, e não uma prova: ela tira da resposta o que não tem
nenhuma citação conferida, mas não garante que a citação sustenta a afirmação.

Na página, cada citação verificada pode ser aberta para ver as linhas **como o
modelo as recebeu**, tiradas do livro de evidências. A página não relê o
arquivo: uma linha citada que não chegou ao modelo aparece marcada, sem texto.

Limites desta conferência, que valem para toda resposta:

- "Verificada" quer dizer que as linhas existem e foram entregues ao modelo. Se
  elas comprovam a afirmação continua sendo julgamento de quem lê.
- Até 20% das linhas de uma citação verificada podem nunca ter sido lidas pelo modelo.
- A conferência no disco olha se o arquivo e os números de linha existem, e não
  se o conteúdo é o mesmo que o modelo leu. Se o arquivo mudar entre a leitura
  e a resposta, a mudança só é percebida quando ele some ou fica mais curto que
  a última linha citada. Uma edição que mantém o tamanho, ou que insere linhas
  e desloca o conteúdo, não é detectada.
- Nada disto foi testado com o modelo real.

## Segurança e privacidade

- **Somente leitura.** Não há ferramenta que escreva, apague ou execute comandos.
- **Confinamento.** Todo acesso a arquivos passa pelo `Workspace`, que recusa
  caminhos fora da raiz e escapes por link simbólico. A leitura abre o arquivo
  primeiro e só então confere que o arquivo aberto está dentro da raiz, para
  não haver brecha entre conferir e abrir.
- **Credenciais.** Arquivos como `.env`, chaves e certificados não são listados,
  lidos nem indexados. Tokens de formatos conhecidos dentro de outros arquivos
  são mascarados antes de chegar ao índice, ao modelo ou à página.
- **`.ciceroneignore`.** Arquivo opcional, na raiz do repositório analisado, com
  padrões no estilo do `.gitignore` (sem negação) para esconder mais arquivos.
- **Página local.** O servidor escuta apenas em `127.0.0.1` e recusa pedidos
  que não vieram da própria página.
- **Chave de API.** O Cicerone só lê o `.env` da própria pasta, e dele só três
  variáveis. O `.env` de um repositório analisado nunca é lido. O servidor de
  ferramentas não recebe a chave.
- **Cache.** O índice fica fora do repositório analisado, por padrão em
  `~/.cache/cicerone/`. O repositório analisado não é modificado.
- **Conteúdo não confiável.** O texto dos arquivos é tratado como dado, e não
  como instrução para o modelo.

## Avaliação

O gabarito está em `eval/gabarito.json` e se refere ao repositório de exemplo
`eval/corpus/biblioteca`: 14 perguntas respondíveis, com as linhas de evidência
e textos esperados, e 6 armadilhas, que o repositório não responde e para as
quais o resultado certo é a abstenção.

```bash
npm run eval:lexical
```

```bash
npm run eval:offline
```

```bash
npm run eval:offline -- --strategy rag
```

Resultados atuais, todos sem modelo de linguagem:

| Medida | Resultado |
| --- | --- |
| Busca: evidência no 1º trecho | 12 de 14 |
| Busca: evidência nos 3 primeiros trechos | 14 de 14 |
| Busca: média do inverso da posição (MRR) | 0,929 |
| Busca: armadilhas para as quais devolve trechos | 6 de 6 |
| Regras offline: perguntas respondíveis certas | 10 de 14 |
| Regras offline: abstenções corretas nas armadilhas | 5 de 6 |

As duas últimas linhas medem as regras fixas do modo offline, e não o Cicerone
com um modelo de linguagem. Elas saem iguais nas duas estratégias, porque as
mesmas regras respondem a partir dos mesmos trechos: **o modo offline não
compara agente e RAG**. Essa comparação exige o modelo real e ainda não foi feita:

```bash
node src/cli.ts eval answers
```

```bash
node src/cli.ts eval answers --strategy rag
```

Cada execução com o modelo real faz as 20 perguntas e gasta tokens da API.

## Testes

```bash
npm test
```

```bash
npm run typecheck
```

Os testes são determinísticos e não usam rede nem chave de API: o modelo é
sempre um roteiro falso ou o modo offline. O servidor MCP, o harness, o índice e
o servidor web usados nos testes de ponta a ponta são os reais.

## Organização do código

| Pasta | Conteúdo |
| --- | --- |
| `src/workspace/` | Único ponto de acesso a arquivos: confinamento, credenciais, `.ciceroneignore`, máscara de tokens |
| `src/index/` | Tokenizador, trechos por linha, BM25, cache e busca |
| `src/tools/` | Ferramentas somente leitura: busca, `grep`, leitura e listagem |
| `src/mcp/` | Servidor MCP por stdio, que expõe as ferramentas |
| `src/agent/` | Laço do agente, linha de base RAG, livro de evidências, conferência de citações, adaptador do modelo e modo offline |
| `src/eval/` | Gabarito, avaliação lexical e avaliação de respostas |
| `src/web/` | Servidor HTTP local, página e script do navegador |
| `src/cli/` | Linha de comando |
| `eval/` | Gabarito e repositório de exemplo |
| `test/` | Testes |
| `docs/` | Registro do uso de IA e limites |
