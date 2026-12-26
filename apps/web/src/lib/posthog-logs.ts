/**
 * Server-side PostHog log export (OpenTelemetry OTLP over HTTP).
 *
 * Only lines emitted through `serverLog` reach PostHog; the app's existing
 * console output and loggers are not attached to this exporter. To export more,
 * call `serverLog` from the place that logs (or forward a logger's output to it).
 *
 * The provider is built lazily on first use and never blocks boot. A missing
 * token leaves logging a no-op (with a one-time warning outside production).
 */
import { SeverityNumber, type Logger } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";

type Level = "info" | "warn" | "error";

const SEVERITY: Record<Level, SeverityNumber> = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

let provider: LoggerProvider | null = null;
let logger: Logger | null = null;
let warnedMissingToken = false;

function getLogger(): Logger | null {
  if (logger) return logger;

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  if (!token) {
    if (!warnedMissingToken && process.env.NODE_ENV !== "production") {
      warnedMissingToken = true;
      console.warn(
        "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
      );
    }
    return null;
  }

  const host =
    process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim().replace(/\/+$/, "") ||
    "https://us.i.posthog.com";

  provider = new LoggerProvider({
    resource: resourceFromAttributes({ "service.name": "koraa-web" }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }),
      }),
    ],
  });
  logger = provider.getLogger("koraa-web-server");
  return logger;
}

/** Emit one structured line to PostHog Logs. Never throws, never awaits delivery. */
export function serverLog(
  level: Level,
  body: string,
  attributes?: Record<string, string | number | boolean>,
) {
  try {
    getLogger()?.emit({
      body,
      severityNumber: SEVERITY[level],
      severityText: level.toUpperCase(),
      attributes,
    });
  } catch {
    // Logging must never affect the request.
  }
}

/** Flush buffered lines; call from `after()` in a route handler, not before responding. */
export async function flushServerLogs() {
  try {
    await provider?.forceFlush();
  } catch {
    // Delivery failures are ignored on purpose.
  }
}
