/**
 * fetch through HTTPS_PROXY, HTTP_PROXY and NO_PROXY (either case), read from
 * the environment on each call. undici's fetch takes the agent directly, so
 * this works on every Node behold supports (>= 22.19), where the built-in
 * NODE_USE_ENV_PROXY switch is not on all of them.
 */
import { EnvHttpProxyAgent, fetch as undiciFetch } from "undici";

export async function proxyFetch(url: string, init: { signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<Response> {
  const dispatcher = new EnvHttpProxyAgent();
  try {
    return (await undiciFetch(url, { ...init, dispatcher })) as unknown as Response;
  } finally {
    // close() lets the response in flight finish, then frees the sockets.
    dispatcher.close().catch(() => {});
  }
}
