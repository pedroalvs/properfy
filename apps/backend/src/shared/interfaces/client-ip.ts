/**
 * Resolves the real client IP behind the Fly.io proxy.
 *
 * The app only ever receives traffic through Fly's edge proxy, which sets the
 * `Fly-Client-IP` header to the connecting client's address and OVERWRITES any
 * value the client tried to send — so it is authoritative and not spoofable in
 * this topology. We deliberately do NOT trust `X-Forwarded-For`: Fly appends to
 * it rather than replacing it, so a client could inject a forged left-most entry
 * and defeat per-IP rate limiting. One header, one source of truth.
 *
 * Outside Fly (local dev, the Docker load stack, tests) the header is absent and
 * we fall back to Fastify's `request.ip` (the socket address).
 *
 * Fastify's `request` satisfies this structurally; a minimal shape is accepted so
 * route-local structural request types can use it too.
 */
export const FLY_CLIENT_IP_HEADER = 'fly-client-ip';

export interface ClientIpRequest {
  headers: Record<string, string | string[] | undefined>;
  ip: string;
}

export function clientIp(req: ClientIpRequest): string {
  const raw = req.headers[FLY_CLIENT_IP_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : req.ip;
}
