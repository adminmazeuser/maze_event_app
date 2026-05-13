import { KamanConnector } from '@yoctotta/kaman-connector';

let sharedConnector: KamanConnector | null = null;

/**
 * Get a KamanConnector instance.
 * If a token is provided, returns a new instance configured for that user.
 * Otherwise, returns a shared instance using the API key for server-side operations.
 */
export function getKamanClient(token?: string): KamanConnector {
  const rawBaseUrl = process.env.KAMAN_API_URL;
  // `KAMAN_API_URL` should point at the Kaman backend (e.g. https://kaman.ai).
  // In some local setups it can be misconfigured to this Next.js app URL
  // (or a relative path), which breaks server-to-server calls.
  const baseUrl =
    rawBaseUrl && /^https?:\/\//i.test(rawBaseUrl)
      ? rawBaseUrl
      : 'https://kaman.ai';
  const apiKey = process.env.KAMAN_API_KEY;

  if (token) {
    // Return a new instance with the user's token
    return new KamanConnector({
      baseUrl,
      token,
    });
  }

  // Return shared instance with API key for server-side operations
  if (!sharedConnector) {
    sharedConnector = new KamanConnector({
      baseUrl,
      apiKey,
    });
  }

  return sharedConnector;
}

/**
 * Check if mock mode is enabled
 */
export function isMockMode(): boolean {
  return process.env.USE_MOCK === 'true';
}
