// Demonstracao: um pico de 10 chamadas de lote chega junto com 5
// interativas contra uma cota apertada (60 req/min, 4 concorrentes).
// A API falsa devolve 429 uma vez para mostrar o retry funcionando.
//
// Repare na ordem de saida: mesmo com o lote submetido primeiro, as
// interativas passam na frente, porque quando a cota aperta quem decide
// a ordem e a classe de prioridade, nao a chegada.

import { Dispatcher } from './src/dispatcher.js';

let calls = 0;
const started = [];

const fakeApi = (label) => async () => {
  calls += 1;
  if (calls === 3) {
    return { ok: false, status: 429, headers: { 'retry-after': '1' } };
  }
  started.push(label);
  await new Promise((r) => setTimeout(r, 50));
  return { ok: true, status: 200, label, usage: { totalTokens: 400 } };
};

const dispatcher = new Dispatcher({
  requestsPerMinute: 60,
  tokensPerMinute: 20_000,
  maxConcurrent: 4,
});

// Enfileira o pico inteiro antes de qualquer despacho: e assim que a
// carga chega na vida real, e e a unica situacao em que a prioridade
// tem o que decidir. Sem contencao, tudo sai na hora e nunca houve fila.
const pending = [];
const submit = (call, priority, estimatedTokens) => {
  pending.push(
    new Promise((resolve, reject) => {
      dispatcher.queue.push({ call, estimatedTokens, resolve, reject }, priority);
    }),
  );
};

for (let i = 0; i < 10; i += 1) submit(fakeApi(`lote-${i}`), 'batch', 800);
for (let i = 0; i < 5; i += 1) submit(fakeApi(`chat-${i}`), 'interactive', 500);

console.log('fila antes do despacho:', dispatcher.queue.depthByClass());

dispatcher.pump();
await Promise.all(pending);

// A ordem de despacho e registrada quando a chamada sai, nao pela ordem
// em que os resultados sao colhidos: Promise.all resolve na ordem do
// array de entrada e esconderia por completo o efeito da prioridade.
console.log('ordem de saida:', started.join(', '));
console.log('metricas:', dispatcher.metrics());
