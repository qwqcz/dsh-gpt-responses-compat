import { AsyncLocalStorage } from 'node:async_hooks';

/** Name matching is deliberately literal: no provider, endpoint or model rewriting. */
export function isGptModel(model) {
  return typeof model === 'string' && /gpt/i.test(model);
}

function patchTools(tools) {
  if (!Array.isArray(tools)) return tools;
  let changed = false;
  const result = tools.map(tool => {
    if (!tool || typeof tool !== 'object') return tool;
    if (tool.type === 'function' && !Object.hasOwn(tool, 'strict')) {
      changed = true;
      return { ...tool, strict: false };
    }
    if (tool.type === 'namespace' && Array.isArray(tool.tools)) {
      const nested = patchTools(tool.tools);
      if (nested !== tool.tools) {
        changed = true;
        return { ...tool, tools: nested };
      }
    }
    return tool;
  });
  return changed ? result : tools;
}

/** Copy-on-write. Never changes schema, history order, sampling or cache settings. */
export function patchPayload(payload) {
  if (!payload || typeof payload !== 'object' || !isGptModel(payload.model)) return payload;
  const tools = patchTools(payload.tools);
  let input = payload.input;
  if (Array.isArray(input)) {
    let changed = false;
    const mapped = input.map(item => {
      if (item?.type !== 'additional_tools') return item;
      const additions = patchTools(item.tools);
      if (additions === item.tools) return item;
      changed = true;
      return { ...item, tools: additions };
    });
    if (changed) input = mapped;
  }
  return tools === payload.tools && input === payload.input
    ? payload : { ...payload, ...(tools === payload.tools ? {} : { tools }), ...(input === payload.input ? {} : { input }) };
}

function requestFacts(input, init) {
  try {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? (input instanceof URL ? input.href : input));
    const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase();
    return method === 'POST' && /^https?:$/.test(url.protocol)
      && /\/responses\/?$/.test(url.pathname) ? { request } : undefined;
  } catch {
    return undefined;
  }
}

/** A per-plugin, revocable transport hook. No config writes or credential access. */
export function createCompatibilityHook({ target = globalThis, onPatch = () => {} } = {}) {
  const scope = new AsyncLocalStorage();
  const previousFetch = target.fetch;
  if (typeof previousFetch !== 'function') throw new Error('GPT Responses compatibility requires Fetch');
  let enabled = true;
  let patchedRequests = 0;

  async function wrappedFetch(input, init) {
    const active = scope.getStore();
    const facts = enabled && active && requestFacts(input, init);
    if (!facts) return Reflect.apply(previousFetch, this, [input, init]);

    // OpenAI SDK uses a JSON string body. Request inputs are also supported.
    // Unknown body representations pass through unchanged rather than being consumed.
    let body = init?.body;
    if (body === undefined && facts.request) {
      body = await facts.request.clone().text();
    }
    if (typeof body !== 'string') return Reflect.apply(previousFetch, this, [input, init]);
    let payload;
    try { payload = JSON.parse(body); } catch { return Reflect.apply(previousFetch, this, [input, init]); }
    if (payload?.model !== active.model) return Reflect.apply(previousFetch, this, [input, init]);
    const patched = patchPayload(payload);
    if (patched === payload) return Reflect.apply(previousFetch, this, [input, init]);

    const nextBody = JSON.stringify(patched);
    // A manually supplied length would otherwise describe the old JSON body.
    const headers = new Headers(init?.headers ?? facts.request?.headers);
    headers.delete('content-length');
    patchedRequests++;
    // Diagnostics contain no request body, prompt, URL, headers or credentials.
    try { onPatch({ model: active.model, patchedRequests }); } catch { /* Diagnostics never break dispatch. */ }
    if (facts.request) {
      const effective = new Request(facts.request, { ...init, body: nextBody, headers });
      return Reflect.apply(previousFetch, this, [effective]);
    }
    return Reflect.apply(previousFetch, this, [input, { ...init, body: nextBody, headers }]);
  }

  return {
    install() { target.fetch = wrappedFetch; },
    /** Iterate under ALS, not just construct a lazy generator inside ALS. */
    async *stream(options, next) {
      if (!enabled || !isGptModel(options?.model)) {
        yield* next();
        return;
      }
      const state = { model: options.model };
      const iterable = scope.run(state, next);
      const iterator = iterable[Symbol.asyncIterator]();
      let exhausted = false;
      try {
        while (true) {
          const step = await scope.run(state, () => iterator.next());
          if (step.done) { exhausted = true; return; }
          yield step.value;
        }
      } finally {
        if (!exhausted && iterator.return) await scope.run(state, () => iterator.return());
      }
    },
    dispose() {
      enabled = false;
      // Do not clobber another plugin that wrapped Fetch after this one.
      // If still chained, the disabled wrapper becomes a transparent pass-through.
      if (target.fetch === wrappedFetch) target.fetch = previousFetch;
    },
    get patchedRequests() { return patchedRequests; },
  };
}
