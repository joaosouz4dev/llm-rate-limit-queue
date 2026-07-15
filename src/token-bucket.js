// Balde de tokens com reabastecimento continuo.
// Nao usa setInterval: calcula o nivel sob demanda a partir do tempo
// decorrido, o que evita drift e nao segura o event loop.

export class TokenBucket {
  constructor({ capacity, refillPerSecond, now = () => Date.now() }) {
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.now = now;
    this.level = capacity;
    this.lastRefill = now();
  }

  refill() {
    const now = this.now();
    const elapsedSeconds = (now - this.lastRefill) / 1000;
    if (elapsedSeconds <= 0) return;
    this.level = Math.min(
      this.capacity,
      this.level + elapsedSeconds * this.refillPerSecond,
    );
    this.lastRefill = now;
  }

  // Tenta retirar 'amount' tokens. Devolve true se conseguiu.
  tryRemove(amount) {
    this.refill();
    if (this.level < amount) return false;
    this.level -= amount;
    return true;
  }

  // Quantos ms faltam ate haver 'amount' tokens disponiveis.
  waitTimeMs(amount) {
    this.refill();
    if (this.level >= amount) return 0;
    const missing = amount - this.level;
    return Math.ceil((missing / this.refillPerSecond) * 1000);
  }

  // Devolve tokens ao balde quando a estimativa foi maior que o uso real.
  giveBack(amount) {
    this.refill();
    this.level = Math.min(this.capacity, this.level + Math.max(0, amount));
  }
}
