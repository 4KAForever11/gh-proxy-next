// @ts-check
/**
 * Cloudflare Workers entry point (ES modules).
 */
import { handleRequest } from './app.js';
export { VisitorCounter } from './visitors.js';

export default {
  /**
   * @param {Request} request
   * @param {Record<string, unknown>} env
   * @param {ExecutionContext} ctx
   * @returns {Promise<Response>}
   */
  async fetch(request, env, ctx) {
    return handleRequest(request, env, {
      fetch: (...args) => globalThis.fetch(...args),
      ctx,
    });
  },
};
