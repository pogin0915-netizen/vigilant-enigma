/**
 * A small in-memory log for diagnosing problems. It keeps the last N lines, never writes anywhere by itself,
 * and removes anything that looks like a secret before a line is stored.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export interface LogLine {
  at: number;
  level: LogLevel;
  tag: string;
  message: string;
}

const SECRET_PATTERNS: RegExp[] = [
  /(bearer\s+)[a-z0-9._~+/=-]{8,}/gi,
  /((?:api[_-]?key|token|secret|password|authorization|client[_-]?secret)["']?\s*[:=]\s*["']?)[^\s"',;&]{4,}/gi,
  /([?&](?:key|token|access_token|client_secret|api_key)=)[^&\s]+/gi,
];

export function redact(text: string): string {
  let out = text;
  for (const re of SECRET_PATTERNS) out = out.replace(re, "$1[hidden]");
  return out;
}

export class DebugLog {
  private lines: LogLine[] = [];
  private listeners = new Set<() => void>();
  private version = 0;
  constructor(
    private max = 300,
    private minLevel: LogLevel = "info",
    private now: () => number = Date.now,
  ) {}

  setMinLevel(l: LogLevel): void {
    this.minLevel = l;
  }
  getMinLevel(): LogLevel {
    return this.minLevel;
  }

  log(level: LogLevel, tag: string, message: string): void {
    if (ORDER[level] < ORDER[this.minLevel]) return;
    this.lines.push({ at: this.now(), level, tag: tag.slice(0, 24), message: redact(message).slice(0, 500) });
    if (this.lines.length > this.max) this.lines.splice(0, this.lines.length - this.max);
    this.version++;
    this.listeners.forEach((l) => l());
  }
  debug = (tag: string, m: string) => this.log("debug", tag, m);
  info = (tag: string, m: string) => this.log("info", tag, m);
  warn = (tag: string, m: string) => this.log("warn", tag, m);
  error = (tag: string, m: string) => this.log("error", tag, m);

  all(): readonly LogLine[] {
    return this.lines;
  }
  getVersion(): number {
    return this.version;
  }
  clear(): void {
    this.lines = [];
    this.version++;
    this.listeners.forEach((l) => l());
  }
  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Plain text for sharing in a bug report. */
  toText(): string {
    return this.lines.map((l) => `${new Date(l.at).toISOString()} ${l.level.toUpperCase().padEnd(5)} [${l.tag}] ${l.message}`).join("\n");
  }
}
