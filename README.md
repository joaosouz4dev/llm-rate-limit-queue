# llm-rate-limit-queue

Cliente mínimo de API de LLM com controle de vazão e fila de prioridade. Um token bucket segura a taxa abaixo do limite do provedor, uma fila com classes de prioridade decide quem passa primeiro quando a demanda excede a cota, e o retry com backoff exponencial e jitter respeita o `Retry-After` em vez de martelar o servidor.

O objetivo é transformar um pico de demanda em espera ordenada, e não numa chuva de erros 429.

Código de apoio do artigo [Rate limit e fila de prioridade para APIs de LLM](https://joaovictorsouza.dev/blog/rate-limit-fila-prioridade-apis-llm).

## A ideia

Rate limit não é uma falha esporádica: é um recurso escasso a ser administrado. Retentar um 429 no instante seguinte é responder ao pedido de desacelerar acelerando, e como todas as chamadas que falharam juntas tendem a repetir juntas, a cota inteira acaba gasta em requisições rejeitadas.

Este projeto inverte a ordem: a chamada só sai se houver cota para ela.

## Peças

| Módulo | Responsabilidade |
| --- | --- |
| `src/token-bucket.js` | Segura a taxa. Reabastecimento contínuo calculado sob demanda, sem `setInterval` e sem drift. |
| `src/priority-queue.js` | Decide a ordem. Três classes, com envelhecimento para que lote não morra de fome. |
| `src/retry.js` | Rede de segurança. Backoff exponencial com jitter completo, respeitando o `Retry-After`. |
| `src/dispatcher.js` | Une as três, com limite de concorrência separado do limite de taxa. |

A cota de uma API de LLM tem duas dimensões, requisições por minuto e tokens por minuto, e o dispatcher mantém um balde para cada: a chamada só sai quando os dois autorizam. O balde de tokens é debitado por uma estimativa antes da chamada e reconciliado com o uso real quando a resposta chega.

## Classes de prioridade

| Classe | Exemplo | Tolerância |
| --- | --- | --- |
| `interactive` | Chat com usuário na tela | Segundos |
| `async` | Resumo de ticket, classificação | Dezenas de segundos |
| `batch` | Reprocessar histórico, indexação | Minutos ou horas |

A prioridade é estrita: só se serve a classe mais baixa quando as mais altas estão vazias. Para que isso não deixe o lote parado para sempre, um item que espera além do teto da sua classe sobe de prioridade.

## Rodar o exemplo

```bash
node example.js
```

O exemplo enfileira um pico de 10 chamadas de lote junto com 5 interativas contra uma cota apertada, e injeta um 429 para exercitar o retry. A saída mostra as interativas passando na frente mesmo tendo sido submetidas depois:

```
fila antes do despacho: { interactive: 5, async: 0, batch: 10 }
ordem de saida: chat-0, chat-1, chat-3, chat-4, lote-0, lote-1, ...
```

A chamada que aparece fora de ordem no meio dos lotes é a que recebeu o 429 e voltou depois de respeitar o `Retry-After`.

## Uso

```js
import { Dispatcher } from './src/dispatcher.js';

const dispatcher = new Dispatcher({
  requestsPerMinute: 60,
  tokensPerMinute: 20_000,
  maxConcurrent: 4,
});

const response = await dispatcher.submit(
  () => fetch('https://api.exemplo.com/v1/messages', { method: 'POST', body }),
  { priority: 'interactive', estimatedTokens: 500 },
);
```

Calibre os baldes com uma folga abaixo do teto nominal do seu plano (algo como 80 por cento): a contabilidade do provedor e a sua nunca coincidem exatamente, e a folga é o que evita o 429 de borda.

## Limite conhecido

O balde vive na memória do processo. Com mais de uma réplica, cada uma acredita ter a cota inteira e o 429 volta, com o sintoma característico de erro constante enquanto o painel de cada instância jura estar dentro do limite. Em produção com várias instâncias, mova a contagem para um contador compartilhado (Redis com script Lua atômico para o refill e o débito).

## Licença

MIT
