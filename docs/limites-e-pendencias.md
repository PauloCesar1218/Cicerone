# Limites e verificações pendentes

Este documento separa três coisas: o que foi verificado e como, o que ainda não
foi verificado, e os limites conhecidos do Cicerone. Ele acompanha o
[registro do uso de IA](registro-ia.md).

Data desta versão: 2026-11-30.

## 1. O que foi verificado, e como

| O quê | Como |
| --- | --- |
| Confinamento de caminhos, credenciais, `.ciceroneignore` e máscara de tokens | Testes automáticos com pastas temporárias, links simbólicos reais e tokens falsos |
| Índice, BM25, cache fora do repositório e busca | Testes automáticos |
| Ferramentas somente leitura e servidor MCP | Testes automáticos, com o servidor real falando por stdio |
| Laço do agente, limites e conferência de citações | Testes automáticos, com modelo falso que segue um roteiro |
| Linha de base RAG de chamada única | Testes automáticos, com modelo falso |
| Comandos `ask`, `web` e `eval` de ponta a ponta | Testes automáticos: servidor MCP, harness e servidor web reais; só o modelo é falso ou offline |
| Página web | Conferida em navegador real, com modelo falso (Prompt 5) e no modo offline (Prompt 6): etapas, três estados de citação, escolha de estratégia, aviso offline, abstenção, sem erros no console. Depois da revisão do Prompt 5, conferida de novo com modelo falso: linhas citadas e não entregues aparecem marcadas |
| Leitura sem brecha entre conferir e abrir | Testes automáticos que trocam de verdade uma pasta por um link para fora entre a listagem e a leitura, e que trocam o arquivo depois de aberto |
| Gabarito | Teste automático confere que as linhas de evidência existem no repositório de exemplo e contêm os textos esperados |
| Os testes detectam defeitos de verdade | Verificação de quebra: o código é alterado de propósito, regra por regra, e os testes precisam falhar. O resultado de cada rodada está no registro |

Todos os testes são determinísticos: não usam rede, chave de API nem relógio.

## 2. Verificações pendentes

### 2.1 O modelo real foi usado só em uma rodada manual

Durante o desenvolvimento não havia chave de API. Em 2026-11-30, com a chave
configurada pelo desenvolvedor, houve uma rodada manual de 6 perguntas sobre o
repositório de exemplo: 1 pelo terminal e 5 pela página, com as duas
estratégias. O que essa rodada mostrou:

- a API aceita o pedido como ele é montado (modelo `claude-opus-5-5`, esforço
  `medium`, marcação de cache);
- nas 6 perguntas, o modelo entregou a resposta pela ferramenta `responder`, com
  todas as citações das afirmações aceitas verificadas;
- o tempo por pergunta ficou entre cerca de 7 e 40 segundos.

O que continua sem verificação:

- a qualidade das respostas e das abstenções em escala: 6 perguntas não são uma medida;
- **o custo**: o total de tokens de entrada mostrado está errado, porque não soma
  os tokens lidos do cache e gravados nele (ver 3.7);
- as mensagens para erros reais da API, como chave recusada e limite de uso.

### 2.2 Comparação entre agente e RAG

O gabarito e os comandos de avaliação existem, mas a comparação só tem sentido
com o modelo real. Os números do modo offline saem iguais nas duas estratégias,
porque as mesmas regras fixas respondem a partir dos mesmos trechos. Eles não
dizem qual estratégia é melhor.

### 2.3 Limites e configuração do modelo

Rodadas (8), chamadas por rodada (4), caracteres por rodada (24.000), trechos da
linha de base (6), cobertura mínima da citação (80%) e esforço do modelo são
escolhas iniciais. A decisão registrada é revê-las depois de uma execução real.

### 2.4 Revisões do desenvolvedor em aberto

As escolhas dos Prompts 4, 5 e 6 e a correção de link simbólico da Etapa 1
aguardam revisão. O estado de cada uma está no registro.

### 2.5 Outras lacunas

- **Sistema operacional.** Tudo foi rodado só em macOS, com Node 22.18. Windows e
  Linux não foram testados; o tratamento de caminhos e de links simbólicos no
  Windows é o ponto de maior risco.
- **Script da página.** O script do navegador não tem teste automático. Ele passa
  pela verificação de tipos e pela conferência manual em um navegador, e só em um,
  no tema escuro. O tema claro e outros navegadores não foram conferidos.
- **Acessibilidade da página.** Não foi auditada.
- **Repositórios grandes.** Há limites de quantidade e tamanho, mas o tempo de
  indexação e de busca em um repositório grande não foi medido.
- **Gabarito.** Foi escrito pelo mesmo assistente que escreveu a ferramenta, sobre
  um repositório de exemplo feito para isso. Ninguém independente o validou.

## 3. Limites conhecidos

### 3.1 Busca

- A busca é lexical (BM25), por decisão do Prompt 2: sem embeddings, sem sinônimos
  e sem redução de palavras ao radical. "isento" não encontra "isentos"; uma
  pergunta com palavras diferentes das do código pode não achar nada.
- Os trechos têm 40 linhas, sem sobreposição. Uma explicação que atravessa a
  fronteira entre dois trechos fica dividida.
- A busca sempre devolve os trechos mais parecidos, haja ou não resposta. No
  gabarito, ela devolve trechos para as 6 armadilhas. Quem decide se abster é o
  modelo, e não a busca.
- Arquivos alterados depois da indexação ficam fora dos resultados até a
  reindexação.

### 3.2 Citações

- "Verificada" significa: o arquivo e as linhas existem no disco agora, e pelo
  menos 80% das linhas citadas foram entregues ao modelo. **Não significa que as
  linhas comprovam a afirmação.** Por decisão do Prompt 4, nenhum outro modelo
  julga isso.
- **Até 20% das linhas citadas podem não ter sido lidas.** A regra dos 80% marca
  como verificada uma citação em que até um quinto das linhas nunca chegou ao
  modelo.
- **Edição entre a leitura e a resposta quase nunca é detectada.** A conferência
  no disco olha se o arquivo e os números de linha existem, e não se o conteúdo
  é o mesmo que o modelo leu. A mudança só é percebida quando o arquivo some,
  deixa de poder ser lido ou fica mais curto que a última linha citada. Uma
  edição que mantém o tamanho não é detectada. Uma edição que insere linhas
  também não: o conteúdo se desloca, e a citação continua verificada apontando
  para outras linhas. O registro do Prompt 4 falava só da edição do mesmo
  tamanho; o limite real é mais largo. Detectar isso exigiria guardar um hash do
  conteúdo lido e compará-lo na conferência, o que não foi feito.
- **A regra de entrada na resposta é um filtro.** Uma afirmação entra quando tem
  pelo menos uma citação verificada. Isso tira da resposta o que não tem nenhuma
  citação conferida; não prova que a citação sustenta a afirmação, nem que as
  outras citações da mesma afirmação valem.
- **O trecho exibido é o que o modelo recebeu.** A página mostra as linhas
  citadas a partir do livro de evidências, e não relendo o arquivo. Uma linha
  citada que não foi entregue aparece marcada, sem texto. Se o modelo recebeu
  textos diferentes para a mesma linha, porque o arquivo mudou entre duas
  leituras, a página mostra o último e marca a linha. O texto é o que chegou ao
  modelo, inclusive cortado, quando a linha passa de 400 caracteres.
- **Caminho não verificável não é arquivo inexistente.** Quando as ferramentas
  não conseguem conferir um caminho, a citação fica sem verificação, e o
  Cicerone não diz o motivo: o arquivo pode não existir, ficar fora do
  repositório, ser uma credencial, estar escondido, ser binário ou grande
  demais. A resposta é a mesma em todos os casos, de propósito, para não revelar
  o que existe fora do que pode ser lido.
- O exemplo concreto está na avaliação offline: para "Como a multa por atraso é
  calculada?", as regras citam o `README.md`, linhas 7 a 11, onde está escrito
  só que o sistema "calcula a multa por atraso". A citação é verificada e a
  resposta está errada.
- O limite de 80% é um valor inicial, sem medição que o justifique.

### 3.3 Avaliação

- São 20 perguntas sobre um repositório de 225 linhas. Serve para comparar
  mudanças no próprio Cicerone, e não para afirmar qualidade em geral.
- Uma resposta respondível conta como certa quando cita a evidência do gabarito em
  citação verificada e contém um dos textos esperados. A comparação é por palavra
  inteira, sem acentos nem maiúsculas: "0,5" não casa com "0,50", e um sinônimo
  correto que não esteja na lista conta como erro.
- Uma armadilha conta como certa com qualquer abstenção, inclusive as causadas
  por limite de rodadas ou por falha de formato.

### 3.4 Modo offline

- Não é um modelo de linguagem. São regras fixas: buscar com a pergunta, ler os
  dois primeiros trechos, escolher a linha com mais termos da pergunta e
  devolvê-la com duas vizinhas de cada lado, ou se abster quando menos de 60% dos
  termos aparecem juntos.
- Ele existe para demonstrar e testar o restante do sistema sem chave de API.
- Erros que ele comete no gabarito, e por quê:

| Pergunta | O que acontece |
| --- | --- |
| Como a multa por atraso é calculada? | Cita o `README.md`, que só menciona o cálculo |
| Quem fica isento de multa? | Abstém-se: "isento" não casa com "isentos" na linha escolhida |
| O que impede a renovação de um empréstimo? | Cita a lista de arquivos do `README.md` |
| Quando um leitor fica bloqueado para novos empréstimos? | Cita a mensagem de erro, e não a regra |
| Qual é o prazo de empréstimo de DVDs? (armadilha) | Responde: "prazo" e "empréstimo" aparecem juntos, e as regras não sabem que DVD não é livro |

  A última linha é o caso que justifica um modelo de linguagem: a pergunta usa as
  palavras do repositório, e só interpretando dá para perceber que ele não a
  responde. Se o modelo real acerta esse caso é uma verificação pendente.

### 3.5 Linha de base RAG

- Uma busca, até 6 trechos e uma chamada. Não há segunda rodada: uma resposta em
  formato inválido vira abstenção.
- Trechos que não cabem no limite de caracteres ficam fora do contexto.

### 3.6 Segurança e privacidade

- **Envio de conteúdo.** Com o modelo real, os trechos lidos do repositório
  analisado são enviados à API do modelo. Só o modo offline não envia nada.
- **Máscara de tokens.** Cobre formatos conhecidos: Anthropic, OpenAI, GitHub,
  AWS, Slack, Stripe, Google, npm, JWT e chaves privadas em PEM. Um segredo em
  outro formato, ou uma senha comum em um arquivo de configuração, passa.
- **Credenciais por nome.** Arquivos de credenciais são reconhecidos pelo nome e
  pela extensão, e não pelo conteúdo.
- **Link físico (hard link).** A leitura abre o arquivo primeiro e só então
  confere que o arquivo aberto é o mesmo que está em um caminho real dentro da
  raiz; assim, trocar o arquivo ou uma pasta por um link simbólico durante a
  leitura não funciona. Um link físico criado dentro do repositório para um
  arquivo de fora, porém, passa nessa conferência: para o sistema, ele é um
  arquivo dentro da raiz. Criá-lo exige permissão de escrita no repositório e
  um arquivo de fora no mesmo disco.
- **Windows.** A abertura sem seguir links usa uma opção que o Windows não tem.
  Lá, a proteção depende só da comparação do arquivo aberto com o caminho real,
  que não foi testada nesse sistema.
- **Instruções escondidas no repositório.** O prompt manda o modelo tratar o
  conteúdo dos arquivos como dado. Isso é uma instrução, e não uma garantia. O que
  limita o dano são as barreiras em código: ferramentas somente leitura,
  confinadas à raiz, sem acesso a credenciais e sem nenhuma forma de escrever,
  executar ou enviar dados. A resistência do modelo real a essas instruções não
  foi testada.
- **Página local.** Não há senha. A proteção é escutar só em `127.0.0.1` e
  conferir os cabeçalhos `Host` e `Origin`. Outro programa na mesma máquina
  consegue falar com a porta.
- **`.ciceroneignore`.** É um subconjunto do `.gitignore`: sem negação, com
  limites de quantidade e tamanho de regras.
- **Sem Git.** Quando o repositório analisado não é um repositório Git, o
  `.gitignore` dele não é interpretado: vale uma lista fixa de pastas ignoradas,
  como `node_modules` e `dist`.

### 3.7 Achados da primeira rodada com o modelo real

- **Tokens de entrada subestimados.** Com a marcação de cache, a API informa à
  parte os tokens lidos do cache e os gravados nele. O Cicerone só soma o campo
  de entrada comum, e mostrou de 4 a 12 tokens de entrada por pergunta, um
  número sem relação com o custo real. Os tokens de saída estão certos. Não corrigido.
- **Opção `(?i)` no grep.** O modelo usou mais de uma vez a forma `(?i)` para
  ignorar maiúsculas, que as expressões regulares do JavaScript não aceitam. A
  ferramenta devolveu erro, e o modelo repetiu a busca com a opção `ignore_case`
  ou com classes de caracteres. Custou rodadas, mas não errou a resposta.
- **Armadilha respondida com "não existe".** Para "Qual é o prazo de empréstimo
  de DVDs?", o modelo não se absteve: respondeu que o repositório não define
  esse prazo, com citações verificadas. A resposta está certa, mas a avaliação
  automática conta qualquer resposta a uma armadilha como erro. A métrica, e não
  o modelo, é que precisa de revisão.

### 3.8 Arquivos e uso

- Arquivos binários, fora de UTF-8 ou maiores que 512 KiB não são vistos.
- O índice cobre no máximo 5.000 arquivos e 64 MiB. Acima disso, o índice fica
  incompleto, e o comando avisa.
- A página atende uma pergunta por vez e não guarda histórico.
- Fechar a aba do navegador não cancela uma pergunta em andamento: ela vai até o
  fim e, com o modelo real, gasta tokens.
- A página exige uma etapa de build do script do navegador, feita pelos comandos
  `npm run web` e `npm run demo`.
- O endereço é só o IPv4 `127.0.0.1`. Em sistemas em que `localhost` aponta para
  IPv6, é preciso usar o endereço numérico.
- Com o modelo real, `eval answers` faz as 20 perguntas sem pedir confirmação,
  com até 8 chamadas ao modelo em cada uma.
- Perguntas, respostas e interface são só em português.
