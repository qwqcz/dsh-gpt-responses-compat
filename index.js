import { createCompatibilityHook } from './compat.js';

export const name = 'gpt-responses-compat';
export const inject = ['llm'];

export function apply(ctx) {
  const hook = createCompatibilityHook();
  ctx.effect(() => {
    hook.install();
    return () => hook.dispose();
  });
  ctx.on('llm/stream', (options, next) => hook.stream(options, next));
  ctx.logger.info('GPT Responses compatibility enabled: explicit non-strict function tools; Chat Completions unchanged');
}
