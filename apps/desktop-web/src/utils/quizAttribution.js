const requests = new Map();
let nextId = 0;

export function prepareQuizAttribution(request) {
  if (!request) return undefined;
  const attributionId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${++nextId}`;
  requests.set(attributionId, {
    expires: Date.now() + 600_000,
    token: request.then(response => response?.data?.data?.attribution).catch(() => undefined),
  });
  if (requests.size > 32) requests.delete(requests.keys().next().value);
  return { attributionId };
}

export async function consumeQuizAttribution(attributionId) {
  const entry = requests.get(attributionId);
  requests.delete(attributionId);
  if (!entry || entry.expires < Date.now()) return undefined;
  let timer;
  try {
    return await Promise.race([entry.token, new Promise(resolve => { timer = setTimeout(resolve, 700); })]);
  } finally {
    clearTimeout(timer);
  }
}
