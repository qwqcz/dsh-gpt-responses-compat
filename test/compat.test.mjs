import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompatibilityHook, isGptModel, patchPayload } from '../compat.js';

const endpoint = 'https://api.example.test/v1/responses';
const payloadFor = (model = 'gpt-4o', tools = [{ type: 'function', name: 'weather', parameters: { type: 'object', required: ['city'] } }]) => ({
  model,
  input: [{ role: 'user', content: 'hello' }],
  tools,
  temperature: 0,
});

function makeTarget({ onCall } = {}) {
  const calls = [];
  const original = async function fetchMock(input, init) {
    const call = { thisValue: this, input, init };
    calls.push(call);
    onCall?.(call);
    return new Response('mock response', { status: 200 });
  };
  return { target: { fetch: original }, calls, original };
}

async function consume(iterable) {
  const values = [];
  for await (const value of iterable) values.push(value);
  return values;
}

async function invokeInScope(hook, options, work) {
  return consume(hook.stream(options, async function* () {
    yield await work();
  }));
}

function bodyOf(call) {
  return JSON.parse(call.init?.body ?? '');
}

test('isGptModel matches literal case-insensitive GPT names and rejects non-strings', () => {
  assert.equal(isGptModel('gpt-4o'), true);
  assert.equal(isGptModel('GPT-5'), true);
  assert.equal(isGptModel('vendor/gPt-model'), true);
  assert.equal(isGptModel('chat-model'), false);
  assert.equal(isGptModel(''), false);
  assert.equal(isGptModel(null), false);
  assert.equal(isGptModel(42), false);
  assert.equal(isGptModel({ model: 'gpt-4o' }), false);
});

test('patchPayload is copy-on-write, preserves frozen inputs and schema required', () => {
  const schema = Object.freeze({ type: 'object', required: ['city'], properties: { city: { type: 'string' } } });
  const functionTool = Object.freeze({ type: 'function', name: 'weather', parameters: schema });
  const payload = Object.freeze({ model: 'gpt-4o', tools: Object.freeze([functionTool]), input: Object.freeze([]), metadata: 'keep' });

  const patched = patchPayload(payload);

  assert.notStrictEqual(patched, payload);
  assert.notStrictEqual(patched.tools, payload.tools);
  assert.notStrictEqual(patched.tools[0], functionTool);
  assert.equal(patched.tools[0].strict, false);
  assert.strictEqual(patched.tools[0].parameters, schema);
  assert.deepEqual(patched.tools[0].parameters.required, ['city']);
  assert.equal(Object.hasOwn(payload.tools[0], 'strict'), false);
  assert.equal(Object.isFrozen(payload), true);
  assert.equal(Object.isFrozen(functionTool), true);
});

test('patchPayload preserves explicit strict true and false and recursively patches namespaces', () => {
  const strictTrue = { type: 'function', name: 'already-strict', strict: true, parameters: { required: ['x'] } };
  const strictFalse = { type: 'function', name: 'already-loose', strict: false, parameters: { required: ['y'] } };
  const nestedFunction = { type: 'function', name: 'nested', parameters: { required: ['z'] } };
  const namespace = { type: 'namespace', name: 'ns', tools: [nestedFunction, strictTrue] };
  const payload = { model: 'gpt-4o', tools: [strictTrue, strictFalse, namespace] };

  const patched = patchPayload(payload);

  assert.notStrictEqual(patched, payload);
  assert.strictEqual(patched.tools[0], strictTrue);
  assert.strictEqual(patched.tools[1], strictFalse);
  assert.notStrictEqual(patched.tools[2], namespace);
  assert.notStrictEqual(patched.tools[2].tools, namespace.tools);
  assert.equal(patched.tools[2].tools[0].strict, false);
  assert.strictEqual(patched.tools[2].tools[1], strictTrue);
});

test('patchPayload patches additional_tools input while preserving other input entries', () => {
  const userItem = { type: 'message', role: 'user', content: 'keep' };
  const addition = { type: 'additional_tools', tools: [{ type: 'function', name: 'lookup', parameters: {} }] };
  const payload = { model: 'gpt-4o', input: [userItem, addition], tools: [] };

  const patched = patchPayload(payload);

  assert.notStrictEqual(patched, payload);
  assert.notStrictEqual(patched.input, payload.input);
  assert.strictEqual(patched.input[0], userItem);
  assert.notStrictEqual(patched.input[1], addition);
  assert.equal(patched.input[1].tools[0].strict, false);
  assert.strictEqual(patched.tools, payload.tools);
  assert.equal(Object.hasOwn(addition.tools[0], 'strict'), false);
});

test('patchPayload returns the exact original reference when no changes are needed', () => {
  const strictTool = { type: 'function', name: 'safe', strict: true };
  const payload = { model: 'gpt-4o', tools: [strictTool], input: [{ type: 'message' }] };
  assert.strictEqual(patchPayload(payload), payload);
  const nonGptPayload = { model: 'claude-3', tools: [{ type: 'function' }] };
  assert.strictEqual(patchPayload(nonGptPayload), nonGptPayload);
  const nonObject = 'not a payload';
  assert.strictEqual(patchPayload(nonObject), nonObject);
});

test('hook filters scope, model, protocol, method, and path before patching', async () => {
  const { target, calls, original } = makeTarget();
  const hook = createCompatibilityHook({ target });
  hook.install();
  const body = JSON.stringify(payloadFor('gpt-4o'));

  await target.fetch(endpoint, { method: 'POST', body });
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(endpoint, { method: 'POST', body }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(endpoint.replace('https:', 'http:'), { method: 'POST', body }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(endpoint, { method: 'GET', body }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch('https://api.example.test/v1/chat/completions', { method: 'POST', body }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(endpoint, { method: 'POST', body: JSON.stringify(payloadFor('gpt-4')) }));
  await invokeInScope(hook, { model: 'claude-3' }, () => target.fetch(endpoint, { method: 'POST', body }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch('not a URL', { method: 'POST', body }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch('ftp://api.example.test/v1/responses', { method: 'POST', body }));

  assert.equal(calls.length, 9);
  assert.equal(hook.patchedRequests, 2);
  assert.equal(bodyOf(calls[0]).tools[0].strict, undefined);
  assert.equal(bodyOf(calls[1]).tools[0].strict, false);
  assert.equal(bodyOf(calls[2]).tools[0].strict, false);
  for (const call of calls.slice(3)) assert.equal(call.init?.body && JSON.parse(call.init.body).tools[0].strict, undefined);
  assert.equal(calls[7].input, 'not a URL');
  assert.equal(calls[8].input, 'ftp://api.example.test/v1/responses');
  assert.strictEqual(target.fetch instanceof Function, true);
  hook.dispose();
  assert.strictEqual(target.fetch, original);
});

test('hook passes invalid JSON and non-string bodies through unchanged', async () => {
  const { target, calls } = makeTarget();
  const hook = createCompatibilityHook({ target });
  hook.install();
  const signal = new AbortController().signal;
  const cases = [
    { body: '{invalid json' },
    { body: new Uint8Array([123, 125]) },
    { body: null },
    {},
  ];
  for (const init of cases) {
    await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(endpoint, { method: 'POST', signal, ...init }));
  }
  assert.equal(calls.length, cases.length);
  assert.equal(hook.patchedRequests, 0);
  assert.equal(calls[0].init.body, cases[0].body);
  assert.strictEqual(calls[1].init.body, cases[1].body);
  assert.strictEqual(calls[2].init.body, null);
  assert.equal(calls[3].init.body, undefined);
  hook.dispose();
});

test('hook supports Request and URL inputs, rewrites body, headers, and preserves signal', async () => {
  const { target, calls } = makeTarget();
  const hook = createCompatibilityHook({ target });
  hook.install();
  const controller = new AbortController();
  const request = new Request(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '999', 'x-request': 'yes' },
    body: JSON.stringify(payloadFor('gpt-4o')),
    signal: controller.signal,
  });
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(request, { signal: controller.signal }));
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(new URL(endpoint), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '999', 'x-url': 'yes' },
    body: JSON.stringify(payloadFor('gpt-4o')),
    signal: controller.signal,
  }));

  assert.equal(calls.length, 2);
  const requestCall = calls[0];
  assert.equal(requestCall.input instanceof Request, true);
  assert.equal(requestCall.input.url, endpoint);
  assert.equal(requestCall.input.method, 'POST');
  assert.equal(requestCall.input.headers.get('content-type'), 'application/json');
  assert.equal(requestCall.input.headers.has('content-length'), false);
  assert.equal(requestCall.input.headers.get('x-request'), 'yes');
  assert.equal(requestCall.input.signal.aborted, controller.signal.aborted);
  assert.equal((await requestCall.input.clone().json()).tools[0].strict, false);

  const urlCall = calls[1];
  assert.strictEqual(urlCall.input.href, endpoint);
  assert.equal(urlCall.init.headers.has('content-length'), false);
  assert.equal(urlCall.init.headers.get('x-url'), 'yes');
  assert.equal(urlCall.init.signal.aborted, controller.signal.aborted);
  assert.equal(JSON.parse(urlCall.init.body).tools[0].strict, false);
  hook.dispose();
});

test('hook diagnostics cannot affect dispatch and expose no credentials or request data', async () => {
  const { target, calls } = makeTarget();
  const diagnostics = [];
  const secret = 'Bearer should-not-appear';
  const hook = createCompatibilityHook({
    target,
    onPatch(info) {
      diagnostics.push(info);
      throw new Error(secret);
    },
  });
  hook.install();
  const headers = { authorization: secret, 'content-type': 'application/json' };
  const body = JSON.stringify({ ...payloadFor('gpt-4o'), input: [{ content: secret }] });
  await invokeInScope(hook, { model: 'gpt-4o' }, () => target.fetch(endpoint, { method: 'POST', headers, body }));

  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].init.body).tools[0].strict, false);
  assert.deepEqual(diagnostics, [{ model: 'gpt-4o', patchedRequests: 1 }]);
  assert.equal(JSON.stringify(diagnostics).includes(secret), false);
  hook.dispose();
});

test('hook keeps concurrent AsyncLocalStorage model scopes isolated', async () => {
  const { target, calls } = makeTarget();
  const hook = createCompatibilityHook({ target });
  hook.install();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const run = (model, payloadModel) => consume(hook.stream({ model }, async function* () {
    await gate;
    yield await target.fetch(endpoint, { method: 'POST', body: JSON.stringify(payloadFor(payloadModel)) });
  }));
  const first = run('gpt-alpha', 'gpt-alpha');
  const second = run('gpt-beta', 'gpt-alpha');
  await new Promise(resolve => setImmediate(resolve));
  release();
  await Promise.all([first, second]);

  assert.equal(calls.length, 2);
  assert.equal(hook.patchedRequests, 1);
  const patched = calls.find(call => JSON.parse(call.init.body).tools[0].strict === false);
  const passed = calls.find(call => JSON.parse(call.init.body).tools[0].strict === undefined);
  assert.ok(patched);
  assert.ok(passed);
  hook.dispose();
});

test('hook stream is lazy and cancellation calls the underlying iterator return in finally', async () => {
  const { target } = makeTarget();
  const hook = createCompatibilityHook({ target });
  hook.install();
  let started = false;
  let returned = false;
  let nextCalls = 0;
  const iterator = {
    async next() {
      nextCalls++;
      if (nextCalls === 1) return { value: 'first', done: false };
      return { value: undefined, done: true };
    },
    async return(value) {
      returned = value === undefined;
      return { value, done: true };
    },
    [Symbol.asyncIterator]() { return this; },
  };
  const stream = hook.stream({ model: 'gpt-4o' }, () => {
    started = true;
    return iterator;
  });
  assert.equal(started, false);
  assert.equal(nextCalls, 0);
  assert.deepEqual(await stream.next(), { value: 'first', done: false });
  assert.equal(started, true);
  assert.equal(nextCalls, 1);
  await stream.return('cancelled');
  assert.equal(returned, true);
  hook.dispose();
});

test('dispose restores the previous fetch and preserves a subsequent wrapper in the chain', async () => {
  const { target, original } = makeTarget();
  const hook = createCompatibilityHook({ target });
  hook.install();
  const installed = target.fetch;
  const laterCalls = [];
  const later = async function laterWrapper(...args) {
    laterCalls.push(args);
    return Reflect.apply(installed, this, args);
  };
  target.fetch = later;
  hook.dispose();
  assert.strictEqual(target.fetch, later);

  const response = await target.fetch(endpoint, { method: 'POST', body: 'unchanged' });
  assert.equal(response.status, 200);
  assert.equal(laterCalls.length, 1);
  assert.strictEqual(target.fetch, later);

  const second = createCompatibilityHook({ target });
  second.install();
  second.dispose();
  assert.strictEqual(target.fetch, later);
  assert.notStrictEqual(target.fetch, original);
});
