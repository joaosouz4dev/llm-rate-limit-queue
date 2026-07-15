// Backoff exponencial com jitter completo, respeitando Retry-After.
// So retenta erro transitorio: 429 e 5xx. Erro de cliente falha na hora.

const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 20_000;

export const isRetryable = (status) =>
  status === 429 || (status >= 500 && status < 600);

// Jitter completo: sorteia em [0, teto]. Espalha a manada melhor
// que somar um ruido pequeno a um valor fixo.
export const backoffWithJitter = (attempt, random = Math.random) => {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return Math.floor(random() * ceiling);
};

export const parseRetryAfter = (header) => {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
};

const readHeader = (response, name) => {
  if (!response.headers) return null;
  if (typeof response.headers.get === 'function') return response.headers.get(name);
  return response.headers[name] ?? null;
};

export async function callWithRetry(doCall, { sleep, random = Math.random } = {}) {
  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const response = await doCall();
    if (response.ok) return response;

    if (!isRetryable(response.status)) {
      // Erro permanente: retentar so reproduz a mesma falha.
      throw new Error(`Falha permanente: HTTP ${response.status}`);
    }

    lastError = new Error(`HTTP ${response.status}`);
    const serverHint = parseRetryAfter(readHeader(response, 'retry-after'));
    const delay = serverHint ?? backoffWithJitter(attempt, random);
    await sleep(delay);
  }
  throw lastError;
}
