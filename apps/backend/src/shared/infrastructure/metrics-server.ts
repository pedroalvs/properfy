/**
 * Private Prometheus metrics server.
 *
 * Serves the prom-client exposition on a DEDICATED port that is deliberately NOT
 * declared in `fly.*.toml`'s `[http_service]`, so Fly's edge proxy never routes
 * public traffic to it — only Fly's managed Prometheus reaches it over the private
 * 6PN network. This is why the exposition is here and not a Fastify route on the
 * public 3000 port (that would be publicly reachable).
 *
 * Started only when `METRICS_PORT` is set (prod/staging/dev via Fly env); unset in
 * local dev and tests, so nothing extra listens there.
 */
import http from 'node:http';
import { enableDefaultMetrics, renderMetrics, metricsContentType } from './prometheus';

export interface MetricsServerLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface MetricsServerOptions {
  port: number;
  /** Bind address. Default '::' accepts the Fly private IPv6 network (and IPv4). */
  host?: string;
  /** Scrape path; must match the `path` in fly.toml's `[[metrics]]`. */
  path?: string;
  logger?: MetricsServerLogger;
}

export const DEFAULT_METRICS_PATH = '/metrics/prometheus';

/**
 * Build the request handler for the metrics server. Exposed for unit testing
 * without binding a socket. Replies 200 + exposition on GET `path`, else 404.
 */
export function createMetricsRequestHandler(
  path: string = DEFAULT_METRICS_PATH,
  logger?: MetricsServerLogger,
): http.RequestListener {
  return (req, res) => {
    // Strip any query string; compare only the path.
    const url = req.url ?? '';
    const reqPath = url.split('?', 1)[0];
    if (req.method !== 'GET' || reqPath !== path) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    void renderMetrics()
      .then((body) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', metricsContentType());
        res.end(body);
      })
      .catch((err: unknown) => {
        res.statusCode = 500;
        res.end('metrics error');
        // Surface but never crash the scrape path.
        logger?.error(err, 'metrics render failed');
      });
  };
}

/**
 * Start the private metrics server. Turns on default (process/runtime) metrics,
 * then listens on the dedicated port. Returns the server for shutdown.
 */
export function startMetricsServer(options: MetricsServerOptions): http.Server {
  const path = options.path ?? DEFAULT_METRICS_PATH;
  const host = options.host ?? '::';
  enableDefaultMetrics();
  const server = http.createServer(createMetricsRequestHandler(path, options.logger));
  server.listen(options.port, host, () => {
    options.logger?.info(
      { port: options.port, host, path },
      'Metrics server listening (private scrape endpoint)',
    );
  });
  server.on('error', (err) => {
    options.logger?.error(err, 'Metrics server error');
  });
  return server;
}
