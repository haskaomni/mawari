export type PerfMeasureName =
  | 'mawari:video-analyze'
  | 'mawari:frame-extract'
  | 'mawari:frame-encode'
  | 'mawari:vault-save';

export interface PerfSummary {
  frames?: number;
  format?: string;
  bytes?: number;
  extra?: Record<string, unknown>;
}

export interface PerfSpan {
  finish(summary?: PerfSummary): number;
}

let markSeq = 0;

export function isPerfLoggingEnabled(): boolean {
  try {
    if (typeof location === 'undefined' || typeof location.search !== 'string') {
      return false;
    }
    const params = new URLSearchParams(location.search);
    return params.get('perf') === '1';
  } catch {
    return false;
  }
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function startPerfMeasure(name: PerfMeasureName): PerfSpan {
  const id = ++markSeq;
  const startMark = `${name}:start:${id}`;
  const endMark = `${name}:end:${id}`;
  const start = nowMs();
  let finished = false;

  try {
    if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
      performance.mark(startMark);
    }
  } catch {
    // ignore in restricted environments
  }

  return {
    finish(summary?: PerfSummary): number {
      if (finished) return 0;
      finished = true;
      const durationMs = Math.max(0, nowMs() - start);

      try {
        if (typeof performance !== 'undefined') {
          if (typeof performance.mark === 'function') {
            performance.mark(endMark);
          }
          if (typeof performance.measure === 'function') {
            performance.measure(name, startMark, endMark);
          }
          if (typeof performance.clearMarks === 'function') {
            performance.clearMarks(startMark);
            performance.clearMarks(endMark);
          }
        }
      } catch {
        // ignore measure failures
      }

      if (isPerfLoggingEnabled()) {
        const payload: Record<string, unknown> = {
          durationMs: Math.round(durationMs * 100) / 100,
        };
        if (summary?.frames !== undefined) payload.frames = summary.frames;
        if (summary?.format !== undefined) payload.format = summary.format;
        if (summary?.bytes !== undefined) payload.bytes = summary.bytes;
        if (summary?.extra) {
          Object.assign(payload, summary.extra);
        }
        console.info(`[mawari:perf] ${name}`, payload);
      }

      return durationMs;
    },
  };
}
