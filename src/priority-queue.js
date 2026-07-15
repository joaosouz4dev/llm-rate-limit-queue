// Fila por classes com envelhecimento: um item que espera demais
// sobe de prioridade, para que lote nunca morra de fome.

export const CLASSES = ['interactive', 'async', 'batch'];
const DEFAULT_AGING_MS = { async: 30_000, batch: 120_000 };

export class PriorityQueue {
  constructor({ agingMs = DEFAULT_AGING_MS, now = () => Date.now() } = {}) {
    this.agingMs = agingMs;
    this.now = now;
    this.queues = new Map(CLASSES.map((name) => [name, []]));
    this.promotions = 0;
  }

  push(item, priority = 'async') {
    const queue = this.queues.get(priority) || this.queues.get('async');
    queue.push({ ...item, priority, enqueuedAt: item.enqueuedAt ?? this.now() });
  }

  // Promove itens que esperaram alem do teto da sua classe.
  applyAging() {
    const now = this.now();
    for (const [name, threshold] of Object.entries(this.agingMs)) {
      const queue = this.queues.get(name);
      if (!queue) continue;
      const higher = CLASSES[CLASSES.indexOf(name) - 1];
      // Percorre do mais antigo para o mais novo e para no primeiro
      // que ainda nao venceu: a fila esta ordenada por chegada.
      while (queue.length && now - queue[0].enqueuedAt >= threshold) {
        const item = queue.shift();
        item.priority = higher;
        this.queues.get(higher).push(item);
        this.promotions += 1;
      }
    }
  }

  // Serve a classe mais alta que tiver item.
  shift() {
    this.applyAging();
    for (const name of CLASSES) {
      const queue = this.queues.get(name);
      if (queue.length) return queue.shift();
    }
    return null;
  }

  get size() {
    return CLASSES.reduce((total, n) => total + this.queues.get(n).length, 0);
  }

  depthByClass() {
    return Object.fromEntries(CLASSES.map((n) => [n, this.queues.get(n).length]));
  }
}
