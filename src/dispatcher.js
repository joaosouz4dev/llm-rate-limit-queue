// Une fila, balde e retry. A chamada so sai quando ha vaga de
// concorrencia e os dois baldes (requisicoes e tokens) autorizam.

import { TokenBucket } from './token-bucket.js';
import { PriorityQueue } from './priority-queue.js';
import { callWithRetry } from './retry.js';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Dispatcher {
  constructor({
    requestsPerMinute,
    tokensPerMinute,
    maxConcurrent = 8,
    sleep = defaultSleep,
  }) {
    this.requests = new TokenBucket({
      capacity: Math.max(1, Math.ceil(requestsPerMinute / 6)),
      refillPerSecond: requestsPerMinute / 60,
    });
    this.tokens = new TokenBucket({
      capacity: tokensPerMinute,
      refillPerSecond: tokensPerMinute / 60,
    });
    this.queue = new PriorityQueue();
    this.maxConcurrent = maxConcurrent;
    this.sleep = sleep;
    this.inFlight = 0;
    this.running = false;
    this.stats = { dispatched: 0, queueWaitMs: [] };
  }

  submit(call, { priority = 'async', estimatedTokens = 1000 } = {}) {
    return new Promise((resolve, reject) => {
      this.queue.push({ call, estimatedTokens, resolve, reject }, priority);
      this.pump();
    });
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.size > 0) {
        if (this.inFlight >= this.maxConcurrent) break;

        const next = this.queue.shift();
        if (!next) break;

        const cost = next.estimatedTokens;
        if (!this.requests.tryRemove(1) || !this.tokens.tryRemove(cost)) {
          // Sem cota agora: devolve a fila e espera o balde encher.
          this.queue.push(next, next.priority);
          await this.sleep(
            Math.max(this.requests.waitTimeMs(1), this.tokens.waitTimeMs(cost)),
          );
          continue;
        }

        this.inFlight += 1;
        this.stats.dispatched += 1;
        this.stats.queueWaitMs.push(Date.now() - next.enqueuedAt);

        callWithRetry(next.call, { sleep: this.sleep })
          .then((response) => {
            // Reconcilia: estimativa maior que o uso real devolve cota.
            const used = response.usage?.totalTokens ?? cost;
            if (used < cost) this.tokens.giveBack(cost - used);
            next.resolve(response);
          })
          .catch(next.reject)
          .finally(() => {
            this.inFlight -= 1;
            this.pump();
          });
      }
    } finally {
      this.running = false;
    }
  }

  metrics() {
    const waits = this.stats.queueWaitMs;
    const sorted = [...waits].sort((a, b) => a - b);
    return {
      dispatched: this.stats.dispatched,
      inFlight: this.inFlight,
      queueDepth: this.queue.depthByClass(),
      promotions: this.queue.promotions,
      queueWaitP95Ms: sorted.length
        ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
        : 0,
    };
  }
}
