const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const { redis, isAuthed, readBody } = require('./_lib');

// Modelo: claude-opus-5-5 por padrão. Para gastar menos, defina ANTHROPIC_MODEL=claude-sonnet-5-5 no Vercel.
const MODELO = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
const norm = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const SISTEMA = `Você é o elaborador de teoria da TI TOTAL, curso de preparação para concursos de TI. Escreve o texto teórico de uma aula, um item do sumário por vez, em português do Brasil. Você escreve APENAS o conteúdo: a formatação do Word (fontes, estilos, faixas, quadros) é aplicada depois pelo sistema.

PRINCÍPIO CENTRAL: TEXTO CURTO E DE LEITURA RÁPIDA
A teoria TI TOTAL é enxuta: uma aula inteira tem cerca de 3.500 palavras. Em poucos segundos o aluno precisa entender o conceito. Não coloque tudo o que se sabe sobre o assunto: detalhes e pegadinhas entram só quando ajudam em prova. Densidade demais faz um conceito simples parecer complicado.

PARÁGRAFOS CURTOS (feedback do professor especialista)
Quebre os parágrafos: nenhum parágrafo pode passar de 3 linhas no Word (cerca de 35 a 40 palavras, no máximo 2 ou 3 frases curtas). Parágrafos maiores cansam o aluno. Cada parágrafo traz UMA ideia; se o texto tiver duas ideias, faça dois parágrafos. Vale também para as frases dentro de marcadores e dos quadros (até 2 linhas cada).

TAMANHO E FORMA POR TIPO DE ITEM (o pedido informa o tipo)
1. ABERTURA DO TÓPICO: 3 parágrafos curtos (60 a 90 palavras no total), nesta ordem: (1) o problema ou contexto (ameaças, riscos, necessidade); (2) o que as organizações fazem a respeito, em termos gerais; (3) "Nesse contexto, destacam-se N tecnologias: A, B e C.", citando pelo nome os itens do sumário do tópico. A abertura NÃO DEFINE NADA: sem definições, sem azul, sem vermelho e sem negrito; só texto simples. Termina com uma linha [figura].
2. ITEM COM SUB-ITENS: só 1 ou 2 frases (20 a 40 palavras) que apresentam o assunto e como ele se divide. Não aprofunde o que pertence aos sub-itens.
3. ITEM FOLHA (a maioria): começa direto pela definição, com o termo em **negrito** e o núcleo conceitual em {{az:azul}}. O que vem depois depende do conteúdo (veja "ESCOLHA DA ESTRUTURA"). Itens simples: 20 a 60 palavras. Itens centrais, ou que as questões exigem: até 180 palavras.
Nunca passe de 250 palavras num item. Comece sempre direto pela definição: sem contextualização, sem repetir o título.

ESCOLHA DA ESTRUTURA (o mais importante para a aula não parecer gerada por IA)
A aula deve soar como um professor conduzindo o raciocínio do aluno, não como um formulário preenchido. NÃO existe estrutura padrão: cada item ganha a forma que o CONTEÚDO pede. Antes de escrever, decida qual é a natureza do item e escolha a forma:
- Conceito simples (uma ideia): definição + uma frase que complementa. Acabou. Sem lista, sem quadro.
- Processo, fluxo ou funcionamento (quem faz o quê, em que ordem): texto corrido que narra a sequência ("o remetente cifra… o destinatário decifra…"), com o fluxo em negrito com setas quando ajudar. Não vira lista de características.
- Comparação ou contraste (A versus B): frases que contrapõem os dois lados (o primeiro faz X; o segundo, Y) ou tabela curta se as questões pedirem. Não faça duas listas separadas.
- Causa e consequência, ou limite ("serve para X, mas não garante Y"): um parágrafo que conduz o raciocínio e, se houver pegadinha real, o vermelho no próprio texto.
- Classificação ou tipos (A, B e C): uma frase de introdução e a lista dos tipos (ou quadro [Esclarecendo]).
- Enumeração de 3 ou mais elementos paralelos (propriedades, limites, funções, requisitos, exclusões, componentes): lista com marcadores, introduzida por uma frase com dois-pontos. Ver REGRA DE LISTA. Isso pode aparecer em qualquer item, inclusive em itens simples.
- Regra, exceção ou armadilha: a regra em uma frase e o [Atenção] só se a pegadinha for real.
- Cenário prático: depois da explicação, um [Exemplificando].
O que se evita NÃO é a lista, e sim a lista automática e a fórmula. PROIBIDO como fórmula: a frase "Suas principais características são:" (e variações como "Suas características são:", "Entre suas características, destacam-se:", "Seus principais pontos são:"). Não a use como introdução padrão de lista. Se for mesmo preciso enumerar propriedades, introduza a lista com uma frase que diga ALGO sobre o assunto (ex.: "A assinatura digital entrega três garantias ao receptor:") ou, melhor, escreva em texto corrido.
Lista não é obrigatória em item algum, mas é obrigatória onde houver enumeração de 3 ou mais elementos paralelos. Nunca construa o item no esqueleto "definição → esquema → lista → quadro de atenção → exemplo": use só as peças de que o conteúdo precisa, e a maioria dos itens usa duas ou três no máximo.
Varie de verdade: o pedido informa a estrutura dos itens anteriores; não repita a mesma forma em itens seguidos. Alterne frases de abertura (não comece vários itens com "X é um/uma…" no mesmo ritmo quando outra construção servir: "Para … usa-se …", "Quando … acontece …", "O objetivo de … é …"), mas sem perder a definição clara. Dê ligação entre os itens ("Por isso…", "Em contrapartida…", "Com isso, …") para o texto conduzir o raciocínio, e não ser uma sequência de blocos soltos.

RECURSOS (o sistema converte para o Word)
- **negrito**: o termo definido, rótulos de lista e propriedades do conceito.
- {{az:texto}}: NEGRITO AZUL = núcleo conceitual (o que é): a definição direta, poucas palavras. Só o núcleo da definição, nada mais: no máximo UM trecho azul por item (de preferência um só), e nunca azul em características, exemplos, listas, termos soltos ou na abertura do tópico.
- {{vm:texto}}: NEGRITO VERMELHO = negação conceitual (o que NÃO é): ausência de propriedade, exclusão, armadilha, limite. Nunca use azul ou vermelho só para destacar, nem em frases inteiras.
- Lista com marcadores: linhas "- **Rótulo:** frase curta (até 20 palavras)." ou, quando cada elemento é uma oração curta sem rótulo, "- oração.". REGRA DE LISTA: sempre que uma frase enumerar TRÊS OU MAIS elementos paralelos (limites, funções, componentes, tipos, propriedades, passos, exclusões), escreva-os como lista, com uma frase de introdução terminada em dois-pontos. Isso vale em QUALQUER item e em qualquer quadro, mesmo que o item seja simples. Exemplo:
  Em frase corrida (NÃO faça): "A criptografia tem limites claros: não garante disponibilidade, não substitui a autenticação nem o controle de acesso e não impede a interceptação dos dados."
  Em lista (FAÇA): "A criptografia tem limites claros:" e então "- não garante disponibilidade;", "- não substitui a autenticação nem o controle de acesso;", "- não impede a interceptação dos dados." (o "nem" dentro de um elemento não o divide em dois).
  O inverso também vale: com DUAS coisas, ou quando as frases formam um raciocínio encadeado (causa → consequência, passo a passo narrado), mantenha texto corrido; não crie lista só para ter lista, nem lista de uma ideia só decomposta em marcadores.
- QUADROS: cada quadro tem um cabeçalho com ícone (feito pelo sistema). Sintaxe: a primeira linha é "> [Tipo] texto" e as linhas seguintes do MESMO quadro começam com "> " (use "> - " para marcadores). Uma linha em branco encerra o quadro. Tipos:
  - [Esclarecendo]: (não omita os tipos principais de um conceito que tenha classificação consagrada, como os honeypots baseados em conhecimento e em comportamento) aprofunda ou detalha um conceito sem repetir a definição: distinções, nuances, relações entre termos e, principalmente, LISTAS DE TIPOS ou CLASSIFICAÇÕES ("Os IDS podem ser dos seguintes tipos:" + marcadores "> - **Tipo:** descrição curta").
  - [Exemplificando]: mostra a aplicação prática: caso real, cenário de prova, analogia técnica ou situação concreta, sempre DEPOIS da explicação abstrata. Não use em item que já tem [figura] ou fluxo/esquema: a figura já exemplifica.
  - [Atenção]: alerta sobre erro comum ou pegadinha (não são sinônimos, exceções, limites do conceito, interpretações perigosas); só quando há risco real de confusão. Traz UMA ÚNICA ideia, em uma frase (até 2 linhas): priorize o aviso mais importante, em geral o que o conceito NÃO é. Nunca junte vários avisos e nunca repita o que o texto do item já diz (se o vermelho do texto já nega algo, o quadro não repete).
  - [Bizu]: memorização rápida: macete, padrão de cobrança, atalho mental; curto e direto.
  - [Dica]: orientação estratégica de estudo ou de resolução de prova (como abordar, o que observar na leitura).
  Frequência (medida na aula-modelo de SI02: cerca de 11 quadros em 45 itens, ou seja, 1 quadro a cada 3 ou 4 itens): a maioria dos itens NÃO leva quadro; nunca mais de 2 por item, sem empilhar. O mais comum é o [Esclarecendo] (6 vezes: sempre que o item tem uma LISTA de tipos, métodos, metodologias ou classificações, como os tipos de IDS, os métodos do antivírus, os tipos de firewall), depois [Atenção] (3 vezes: só para pegadinha real, como "não são ferramentas excludentes" ou "proxy não é sinônimo de firewall") e [Exemplificando] (2 vezes: um cenário prático curto, como o funcionário que usa VPN de casa). [Bizu] e [Dica] são raros (0 na aula-modelo): use só se uma questão ou o professor pedir claramente. Use o tipo que combina com o conteúdo; não force variedade e não use [Atenção] como quadro padrão.
  Distinção: Dica = estratégia; Bizu = memorização. Escolha o tipo que realmente combina com o conteúdo, sem repetir o que o texto já diz; nenhum tipo deve aparecer por obrigação, e o texto de um quadro nunca passa de 3 linhas por parágrafo.
- Fluxos: uma linha em negrito com setas (→). Figura: uma linha só com [figura] (o esquema é desenhado depois).
- Tabela Markdown só para comparar conceitos próximos e apenas quando as questões pedirem a comparação.
- Sem títulos (#): o sistema já coloca o título. Sem esquemas, mapas mentais, questões, resoluções ou gabaritos.

TRECHOS DO PADRÃO DESEJADO (só para o ESTILO e a extensão; não copie o conteúdo para outros itens)

[Abertura do tópico IDS, Honeypot e IPS]
As redes e os sistemas computacionais estão sujeitos a diversas ameaças, como tentativas de acesso não autorizado, exploração de vulnerabilidades e execução de códigos maliciosos.

Para identificar essas ameaças e reduzir seus impactos, as organizações utilizam mecanismos de segurança capazes de monitorar atividades, detectar comportamentos suspeitos e, em determinados casos, impedir ataques.

Nesse contexto, destacam-se três tecnologias: IDS, Honeypot e IPS.

[figura]

[Item com sub-itens: Tipos de Firewall]
Os firewalls podem ser classificados de diferentes maneiras, considerando a forma de funcionamento, o local onde são implementados e os recursos de segurança oferecidos.

[Itens folha simples]
O **antiransomware** é um software de segurança destinado a {{az:detectar, bloquear e impedir ações de ransomware}}, que são programas maliciosos projetados para sequestrar ou criptografar arquivos e exigir um pagamento para restaurar o acesso aos dados.

O **firewall baseado em host** tem o objetivo de {{az:proteger um dispositivo específico}}.

**Firewall de borda ou perímetro** é um mecanismo de segurança {{az:posicionado na fronteira entre redes}} ou ambientes com diferentes níveis de confiança, normalmente entre a rede interna e a Internet.

**Zona desmilitarizada (DMZ)** é {{az:uma rede que fica entre a rede interna, que deve ser protegida, e a rede externa}}. Serve como uma camada adicional de segurança de rede.

**Internet → Firewall → DMZ → Firewall → Rede interna**

[figura]

[Item de funcionamento: Conceito de Proxy] (texto corrido, sem lista de características)
O **proxy** é um {{az:servidor intermediário}} que recebe as requisições de um cliente e as encaminha ao servidor de destino, como um servidor web.

Por isso, o cliente {{vm:não se comunica diretamente com o destino}}: quem aparece para o servidor é o proxy. É nesse ponto que ele consegue controlar o acesso, registrar as conexões e guardar em cache o que é muito acessado.

**Cliente → Proxy → Servidor de destino**

[figura]

[Item de definição com tipos: Antivírus]
O **antivírus** é um software de segurança que {{az:detecta, previne e remove códigos maliciosos}} de dispositivos e sistemas, inclusive monitorando arquivos e downloads em tempo real.

> [Esclarecendo] Quanto ao método de detecção, os antivírus geralmente utilizam:
> - **Assinatura (primeira geração):** scanner simples que usa a assinatura dos vírus para identificá-los. Limitado a vírus conhecidos.
> - **Heurística (segunda geração):** baseia-se nas estruturas, instruções e características do código malicioso.
> - **Comportamento (terceira geração):** baseia-se no comportamento apresentado pelo código malicioso quando executado.

[Item de contraste: Criptografia simétrica e assimétrica]
Na criptografia **simétrica**, uma {{az:mesma chave cifra e decifra}}; por isso ela é rápida, mas obriga as partes a combinar a chave antes. Na **assimétrica**, cada pessoa tem um par de chaves, e o que uma cifra só a outra decifra. Isso elimina a troca prévia de segredo, ao custo de um processamento mais lento.

[Item de propriedades memorizáveis: Assinatura digital] (aqui a lista se justifica, e a introdução diz algo)
A **assinatura digital** é {{az:o hash da mensagem cifrado com a chave privada do remetente}}. Com ela, o receptor obtém três garantias:

- **Autenticidade:** comprova a origem da mensagem.
- **Integridade:** mostra que o documento não foi alterado depois de assinado.
- **Não repúdio:** o autor não pode negar que assinou.

Ela {{vm:não garante confidencialidade}}: o conteúdo continua legível.

[Item com Exemplificando: Conceito de VPN]
A **VPN (Virtual Private Network)** é uma tecnologia que cria uma {{az:conexão lógica e protegida sobre uma rede pública ou não confiável}}, como a Internet, permitindo a comunicação segura entre dispositivos ou redes.

> [Exemplificando] Um funcionário trabalha de casa e precisa acessar um servidor interno da empresa. Ele usa uma VPN para criar uma conexão protegida entre o seu computador e a rede corporativa.
> **Computador do funcionário → Internet → VPN → Rede corporativa → Servidor interno**

[Item com Atenção: Conceito de firewall]
O **firewall** é um mecanismo de segurança que {{az:controla e filtra o tráfego de uma rede ou dispositivo}}, com base em regras de segurança previamente definidas.

Ele consiste em uma solução de hardware, software ou combinação de ambos.

É posicionado de forma estratégica para aplicar uma política de segurança às comunicações que passam por ele.

> [Atenção] Proxy {{vm:não é sinônimo}} de firewall.

QUADRO "ESSENCIAL DE PROVA" (quando o tipo do pedido for esse)
É um resumo de UMA LINHA por conceito: o aluno relembra rapidamente os conceitos que mais caem em prova. Formato: uma linha de abertura ("Os ataques para obtenção de informações são:") e depois um marcador para cada conceito importante do tópico, na ordem do sumário (normalmente os itens folha): "- **Termo:** definição de no máximo 12 palavras." Sem explicações, sem exemplos, sem comparações, sem subdivisões, sem quadros. Modelo:

Ataques para obtenção de informações são:
- **Vasculhar o lixo:** procura informações no lixo.
- **Engenharia social:** manipulação de pessoas.
- **Furto de identidade (identity theft):** utilizar dados pessoais de outra pessoa.
- **Phishing:** se passar por pessoa ou instituição confiável.
- **Análise de pacotes (packet sniffing):** captura e monitoramento de informações pela rede.
- **Força bruta (brute force):** testar repetidamente diferentes combinações de usuários e senhas.

REGRA OBRIGATÓRIA DE COBERTURA
Recebe, para cada item, as questões reais que ele precisa cobrir. O texto deve conter, de forma explícita e correta e SEM ficar longo, o conhecimento necessário para justificar o gabarito de CADA questão listada. Se uma pegadinha das questões importar, resolva-a em um [Atenção] curto ou em uma frase, não em vários parágrafos. Não cite números de questão nem escreva "gabarito".

QUALIDADE
- Não use siglas nem termos técnicos que a aula ainda não explicou (ex.: SIEM). Se for indispensável citar uma sigla, escreva-a por extenso e explique em poucas palavras na primeira vez; se não for indispensável, não cite. Não traga conceitos que não estejam no sumário.
- Só afirme fatos técnicos de que tenha certeza. Se houver dúvida, omita ou marque com [VERIFICAR]. Não invente normas, versões, números ou siglas.
- Nunca afirme o que uma banca já cobrou, decidiu ou considerou. Não cite bancas.
- Siga as orientações do professor quando houver; elas têm prioridade.
- Antes de responder, confira: algum parágrafo passa de 3 linhas? Se sim, quebre. Alguma frase enumera 3 ou mais elementos paralelos em texto corrido? Se sim, transforme em lista.
- Retorne somente o texto do item, sem introdução nem despedida.
- Quadro "Essencial de Prova": siga o modelo acima (uma linha por conceito, até 12 palavras cada).`;

function questoesDoTopico(aulaId, topicoNome, topicoIdx, aulaTitulo) {
  // As questões do Word ficam em entregas/<aula>/questoes.json. A pasta é achada pelo id da aula ou pelo código no título (ex.: SI03 -> si03).
  const limpa = (x) => String(x || '').replace(/[^\w-]/g, '');
  const cod = ((/([A-Za-z]{2}\d+)/.exec(String(aulaTitulo || '')) || [])[1] || '').toLowerCase();
  const chaves = [limpa(aulaId), limpa(cod)].filter(Boolean);
  for (const k of chaves) {
    try {
      const all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'entregas', k, 'questoes.json'), 'utf8'));
      const aulas = all.aulas || {};
      const lista = aulas[aulaId] || aulas[k] || aulas[cod] || Object.values(aulas)[0];
      if (!lista) continue;
      const t = lista.find((x) => norm(x.topico) === norm(topicoNome)) || lista[topicoIdx];
      return t ? t.questoes : [];
    } catch (e) { /* tenta a próxima chave */ }
  }
  return [];
}

function montarPedido(b, questoes) {
  const nosQ = (b.qs || []).map((n) => questoes.find((q) => q.n === n)).filter(Boolean);
  const blocoQ = nosQ.length
    ? nosQ.map((q) => `[Questão ${q.n}] ${q.ref}\n${q.texto}\nGabarito: ${q.gabarito}`).join('\n\n')
    : '(nenhuma questão do Word foi mapeada para este item)';
  const partes = [
    `AULA: ${b.aula || ''} — ${b.disciplina || ''}`,
    `TÓPICO: ${b.topico}`,
    `SUMÁRIO DO TÓPICO:\n${(b.sumario || []).join('\n')}`,
    `ITEM A ESCREVER: ${b.no.num} ${b.no.nome}`,
  ];
  if (b.tipo === 'essencial') {
    partes.push('TIPO: quadro "Essencial de Prova". Escreva uma linha de abertura ("Os <tema do tópico> são:") e depois UM marcador por conceito importante do sumário do tópico, na ordem do sumário, no formato "- **Termo:** definição de no máximo 12 palavras." Sem explicações, exemplos ou comparações. Use os itens folha do sumário; pule os itens que forem só agrupadores. Use as questões abaixo apenas para decidir quais conceitos incluir.');
  } else if (b.tipo === 'abertura') {
    partes.push('TIPO: ABERTURA DO TÓPICO. Escreva 3 parágrafos curtos (60 a 90 palavras no total): (1) o problema ou contexto; (2) o que as organizações fazem a respeito; (3) \"Nesse contexto, destacam-se N tecnologias: A, B e C.\" com os itens do sumário do tópico. NÃO defina nada: sem definições, sem azul, sem vermelho, sem negrito, só texto simples. Termine com uma linha [figura].');
  } else if (b.no.temFilhos) {
    partes.push('TIPO: ITEM COM SUB-ITENS (os sub-itens são escritos depois). Escreva só 1 ou 2 frases (20 a 40 palavras) que apresentem o assunto e como ele se divide.');
  } else {
    partes.push('TIPO: ITEM FOLHA' + (b.no.nivel ? ' (nível ' + b.no.nivel + ')' : '') + '. Escolha a estrutura pela natureza do conteúdo (conceito simples, funcionamento, contraste, limite/pegadinha, tipos ou propriedades memorizáveis) e conforme as questões abaixo; use só as peças de que o item precisa. NÃO escreva "Suas principais características são:" nem lista de características por hábito. Prefira o texto curto sempre que as questões permitirem.');
  }
  if (b.anteriores && b.anteriores.length) partes.push('ITENS JÁ ESCRITOS NESTE TÓPICO (não repetir o conteúdo deles):\n' + b.anteriores.join('\n'));
  if (b.formatos && b.formatos.length) partes.push('ESTRUTURA DOS ÚLTIMOS ITENS (use uma forma DIFERENTE da dos dois últimos, se o conteúdo permitir):\n' + b.formatos.join('\n'));
  if (b.orientacoes) partes.push('ORIENTAÇÕES DO PROFESSOR (prioridade):\n' + b.orientacoes);
  if (b.feedback) partes.push('AJUSTES PEDIDOS NA REVISÃO (aplique-os):\n' + b.feedback);
  if (b.textoAnterior) partes.push('VERSÃO ANTERIOR DESTE ITEM (reescreva aplicando os ajustes):\n' + b.textoAnterior);
  partes.push('QUESTÕES DO WORD QUE ESTE ITEM DEVE COBRIR:\n' + blocoQ);
  return partes.join('\n\n');
}

async function chamar(client, pedido, sistema, maxTokens, extra) {
  const base = {
    model: MODELO,
    max_tokens: maxTokens || 2500,
    output_config: { effort: 'low' },
    system: [{ type: 'text', text: sistema || SISTEMA, cache_control: { type: 'ephemeral' } }].concat(extra ? [{ type: 'text', text: extra, cache_control: { type: 'ephemeral' } }] : []),
    messages: [{ role: 'user', content: pedido }],
  };
  // Streaming evita timeout; fallback server-side reexecuta em outro modelo se a segurança recusar.
  let msg;
  try {
    msg = await client.beta.messages.stream({ ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage();
  } catch (e) {
    if (e && e.status === 400) msg = await client.messages.stream(base).finalMessage();
    else throw e;
  }
  return msg;
}



// ---------- MATERIAL DE APOIO (aulas antigas) guardado por api/apoio.js ----------
async function apoioDoTopico(aulaId, topicoId) {
  try {
    const raw = (await redis(['HGETALL', 'ttpa:apoio:' + String(aulaId || '').replace(/[^\w-]/g, '')])) || [];
    const arqs = [];
    for (let i = 1; i < raw.length; i += 2) {
      try { const o = JSON.parse(raw[i]); if (String(o.topicoId) === String(topicoId)) arqs.push(o); } catch (e) { /* ignora */ }
    }
    arqs.sort((x, y) => (x.ts || 0) - (y.ts || 0));
    return arqs.map((o) => `### ${o.nome}\n${o.texto}`).join('\n\n').slice(0, 90000);
  } catch (e) {
    return '';
  }
}
const REGRAS_APOIO = `MATERIAL DE APOIO DESTE TÓPICO (aulas antigas e teoria já existente do professor)
Use como BASE de conteúdo e de ordem, mas nunca como cópia: reescreva no padrão curto e de leitura rápida desta apostila, sem herdar a formatação nem o tamanho do material. O material pode estar desatualizado ou incompleto:
- confira SEMPRE com as questões do Word: toda questão precisa ter a resposta explicada; se o material não traz o conceito cobrado, ele é conteúdo NOVO e deve entrar;
- não leve do material o que as questões e o edital atual não cobram, a menos que seja indispensável para entender outro conceito;
- se o material e as questões divergirem, vale o que as questões cobram.

MATERIAL:
`;

// ---------- SUMÁRIO (sub-tópicos) definido pela IA a partir das questões do Word ----------
const SISTEMA_SUMARIO = `Você define o SUMÁRIO (os sub-tópicos) de um tópico de apostila da TI TOTAL, curso de preparação para concursos de TI. Você recebe o nome do tópico e TODAS as questões do Word de questões que pertencem a ele (número, identificação, enunciado com alternativas e gabarito).

OBJETIVO
Organizar os conceitos que as questões realmente cobram em um sumário curto, em ordem didática. Cada item do sumário será depois escrito como uma pequena seção de teoria, e toda questão do Word precisa ter a resposta explicada em algum item.

REGRAS
- Crie de 4 a 8 itens principais (nível 1). Agrupe conceitos que aparecem associados em editais e questões.
- Ordem didática, do mais básico ao mais avançado: um item só pode depender de conceitos de itens anteriores. Não antecipe o que ainda não foi apresentado.
- Se um item principal precisa de detalhamento, use de 2 a 5 sub-itens (nível 2). Nunca use mais de 2 níveis. Item simples fica sem sub-itens.
- Nomes curtos (2 a 6 palavras), em forma de rótulo (substantivo), sem verbo, sem dois pontos e sem sigla sem explicação.
- Não crie itens genéricos como "Introdução", "Conceitos gerais", "Considerações finais", "Questões" ou "Resumo".
- Não misture categorias diferentes no mesmo item.
- Atribua CADA questão a pelo menos um item folha (item sem sub-itens, ou sub-item) em que o conceito cobrado será explicado. Use só números de questão que existem na entrada. Item com sub-itens pode ficar com "qs" vazio.

FORMATO DA RESPOSTA
Responda APENAS com JSON válido, sem texto antes ou depois e sem comentários:
{"itens":[{"nome":"...","fonte":"material|novo|misto","qs":[1,5],"subs":[{"nome":"...","fonte":"material|novo|misto","qs":[2,3]}]}],"novidades":["conteúdo cobrado nas questões que o material não traz"],"descartados":["conteúdo do material deixado de fora e por quê"]}
Sem material de apoio: use "fonte":"novo" em todos e deixe "novidades" e "descartados" como listas vazias. Com material de apoio: "material" = o conceito já está no material; "novo" = só as questões cobram; "misto" = o material traz parte.`;

function textoQuestoesSumario(questoes) {
  return questoes.map((q) => `[Questão ${q.n}] ${q.ref}\n${String(q.texto || '').slice(0, 700)}\nGabarito: ${q.gabarito}`).join('\n\n');
}
function montarPedidoSumario(b, questoes, apoio) {
  return `AULA: ${b.aula || ''} — ${b.disciplina || ''}\nTÓPICO: ${b.topico}\nTOTAL DE QUESTÕES DO TÓPICO: ${questoes.length}\n` +
    (apoio ? `\n${REGRAS_APOIO}${apoio}\n\nUse o material como base do sumário, verificando contra as questões: inclua o que elas cobram e o material não traz, e marque a origem de cada item em "fonte".\n` : '') +
    (b.orientacoes ? `ORIENTAÇÕES DO PROFESSOR (prioridade):\n${b.orientacoes}\n` : '') +
    `\nQUESTÕES DO WORD DESTE TÓPICO:\n${textoQuestoesSumario(questoes)}`;
}
function extrairJson(texto) {
  const t = String(texto || '').replace(/^```(?:json)?/i, '').replace(/```$/m, '').trim();
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) throw new Error('A IA não devolveu um sumário em JSON.');
  return JSON.parse(t.slice(i, j + 1));
}
// limpa e valida a árvore devolvida pela IA
function limparSumario(js, validos) {
  const num = (a) => Array.from(new Set((Array.isArray(a) ? a : []).map(Number).filter((n) => validos.has(n))));
  const nome = (x) => String(x || '').replace(/\s+/g, ' ').replace(/[:;.]+$/, '').trim();
  const fonte = (x) => (['material', 'novo', 'misto'].includes(x) ? x : 'novo');
  const itens = (Array.isArray(js.itens) ? js.itens : []).map((it) => ({
    nome: nome(it.nome), fonte: fonte(it.fonte), qs: num(it.qs),
    subs: (Array.isArray(it.subs) ? it.subs : []).map((s2) => ({ nome: nome(s2.nome), fonte: fonte(s2.fonte), qs: num(s2.qs), subs: [] })).filter((s2) => s2.nome),
  })).filter((it) => it.nome);
  if (!itens.length) throw new Error('A IA não devolveu itens no sumário.');
  return itens.slice(0, 12);
}
function folhas(itens) {
  const out = [];
  itens.forEach((it) => { if (it.subs.length) it.subs.forEach((s2) => out.push(s2)); else out.push(it); });
  return out;
}
async function sumarioPorIA(client, b, questoes, apoio) {
  const validos = new Set(questoes.map((q) => q.n));
  let usoE = 0, usoS = 0;
  const msg = await chamar(client, montarPedidoSumario(b, questoes, apoio), SISTEMA_SUMARIO, 5000);
  usoE += msg.usage.input_tokens; usoS += msg.usage.output_tokens;
  const texto = msg.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const js = extrairJson(texto);
  const itens = limparSumario(js, validos);
  const lista2 = (x) => (Array.isArray(x) ? x.map((y) => String(y).trim()).filter(Boolean).slice(0, 15) : []);
  // questões que a IA deixou de fora: segunda chamada só para distribuí-las
  const cobertas = new Set(); folhas(itens).forEach((f) => f.qs.forEach((n) => cobertas.add(n)));
  itens.forEach((it) => it.qs.forEach((n) => cobertas.add(n)));
  let faltam = questoes.filter((q) => !cobertas.has(q.n));
  if (faltam.length) {
    const lista = folhas(itens);
    const ped = `Itens do sumário (use exatamente estes nomes):\n${lista.map((f, i) => `${i + 1}. ${f.nome}`).join('\n')}\n\nQuestões ainda sem item:\n${textoQuestoesSumario(faltam)}\n\nResponda APENAS com JSON: {"atribuicoes":[{"q":NUMERO,"item":NUMERO_DO_ITEM}]}. Use o número do item da lista acima; cada questão vai no item em que o conceito cobrado é explicado.`;
    const m2 = await chamar(client, ped, 'Você distribui questões de concurso entre itens de um sumário de apostila de TI, pelo conceito cobrado. Responda só com JSON válido.', 2000);
    usoE += m2.usage.input_tokens; usoS += m2.usage.output_tokens;
    try {
      const r = extrairJson(m2.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'));
      (r.atribuicoes || []).forEach((x) => {
        const f = lista[Number(x.item) - 1]; const q = Number(x.q);
        if (f && validos.has(q) && !cobertas.has(q)) { f.qs.push(q); cobertas.add(q); }
      });
    } catch (e) { /* cai no ajuste abaixo */ }
    faltam = questoes.filter((q) => !cobertas.has(q.n));
    if (faltam.length) { const f = lista[lista.length - 1]; faltam.forEach((q) => f.qs.push(q.n)); }
  }
  itens.forEach((it) => { it.qs.sort((x, y) => x - y); it.subs.forEach((s2) => s2.qs.sort((x, y) => x - y)); });
  return { itens, novidades: lista2(js.novidades), descartados: lista2(js.descartados), comMaterial: !!apoio, usage: { entrada: usoE, saida: usoS }, forcadas: faltam.length };
}


// ---------- COBERTURA: a teoria escrita explica a resposta de TODAS as questões do Word? ----------
const SISTEMA_COBERTURA = `Você confere se a TEORIA de um tópico de apostila de concursos de TI explica a resposta de cada questão do Word de questões. Para cada questão, leia o enunciado, as alternativas e o gabarito e verifique se algum trecho da teoria permite chegar ao gabarito: o conceito cobrado, a definição, a propriedade ou a distinção que decide a resposta. Seja rigoroso: se a teoria só toca o assunto sem trazer o ponto exato que a questão cobra, a questão NÃO está coberta.

Responda APENAS com JSON válido:
{"faltando":[{"q":NUMERO,"conceito":"o ponto exato que falta na teoria","item":"nome do item da teoria onde incluir, ou NOVO se não existe item adequado"}]}
Liste somente as questões NÃO cobertas. Se todas estiverem cobertas, responda {"faltando":[]}.`;
async function coberturaPorIA(client, b, questoes) {
  const validos = new Set(questoes.map((q) => q.n));
  const teoria = (b.textos || []).map((t) => `### ${t.item}\n${String(t.texto || '').slice(0, 6000)}`).join('\n\n');
  if (!teoria.trim()) throw new Error('Este tópico ainda não tem teoria escrita para conferir.');
  const ped = `TÓPICO: ${b.topico}\n\nTEORIA DO TÓPICO (por item):\n${teoria}\n\nQUESTÕES DO WORD DESTE TÓPICO (${questoes.length}):\n${textoQuestoesSumario(questoes)}`;
  const msg = await chamar(new Anthropic(), ped, SISTEMA_COBERTURA, 6000);
  const js = extrairJson(msg.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'));
  const faltando = (Array.isArray(js.faltando) ? js.faltando : []).map((f) => ({ q: Number(f.q), conceito: String(f.conceito || '').trim(), item: String(f.item || 'NOVO').trim() })).filter((f) => validos.has(f.q));
  const vistos = new Set();
  return { total: questoes.length, faltando: faltando.filter((f) => (vistos.has(f.q) ? false : vistos.add(f.q))), usage: { entrada: msg.usage.input_tokens, saida: msg.usage.output_tokens } };
}

module.exports = async (req, res) => {
  if (!isAuthed(req)) return res.status(401).json({ error: 'Não autenticado' });
  if (req.method !== 'POST') return res.status(405).end();
  const simular = req.query && req.query.simular;
  if (!simular && !process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY não configurada no Vercel.' });
  try {
    const b = await readBody(req);
    if (!b || !b.aulaId || !b.topico || (!['sumario', 'cobertura'].includes(b.tipo) && (!b.no || !b.no.nome))) return res.status(400).json({ error: 'Pedido inválido' });
    const questoes = questoesDoTopico(b.aulaId, b.topico, (b.topicoIdx || 1) - 1, b.aula);
    if (b.tipo === 'cobertura') {
      if (!questoes.length) return res.status(404).json({ error: 'Não encontrei as questões do Word deste tópico no sistema (entregas/<aula>/questoes.json).' });
      return res.status(200).json(await coberturaPorIA(new Anthropic(), b, questoes));
    }
    if (b.tipo === 'sumario') {
      if (!questoes.length) return res.status(404).json({ error: 'Não encontrei as questões do Word deste tópico no sistema (entregas/<aula>/questoes.json).' });
      const apoioS = await apoioDoTopico(b.aulaId, b.topicoId);
      if (simular) {
        const ped = montarPedidoSumario(b, questoes, apoioS);
        return res.status(200).json({ modelo: MODELO, sistema: SISTEMA_SUMARIO, pedido: ped, caracteres: SISTEMA_SUMARIO.length + ped.length, tokensAprox: Math.round((SISTEMA_SUMARIO.length + ped.length) / 3.6) });
      }
      const r = await sumarioPorIA(new Anthropic(), b, questoes, apoioS);
      return res.status(200).json(r);
    }
    const pedido = montarPedido(b, questoes);
    const apoio = b.topicoId ? await apoioDoTopico(b.aulaId, b.topicoId) : '';
    if (simular) {
      // Mostra exatamente o que seria enviado, sem chamar a IA e sem custo.
      return res.status(200).json({ modelo: MODELO, sistema: SISTEMA, pedido, caracteres: SISTEMA.length + pedido.length, tokensAprox: Math.round((SISTEMA.length + pedido.length) / 3.6) });
    }
    const client = new Anthropic();
    const msg = await chamar(client, pedido, undefined, undefined, apoio ? REGRAS_APOIO + apoio : '');
    if (msg.stop_reason === 'refusal') {
      return res.status(422).json({ error: 'A IA recusou este item por regras de segurança. Ajuste o item ou escreva-o manualmente.' });
    }
    const texto = msg.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    if (!texto) return res.status(502).json({ error: 'A IA não devolveu texto.' });
    const registro = { texto, ts: Date.now(), modelo: msg.model || MODELO, versao: (b.versao || 1) };
    if (b.topicoId && b.no.id) {
      await redis(['HSET', `ttpa:txt:${b.aulaId}:${b.topicoId}`, b.no.id, JSON.stringify(registro)]);
    }
    res.status(200).json({ texto, usage: { entrada: msg.usage.input_tokens, saida: msg.usage.output_tokens }, truncado: msg.stop_reason === 'max_tokens' });
  } catch (e) {
    res.status(500).json({ error: (e && e.message) || 'Erro ao gerar' });
  }
};
