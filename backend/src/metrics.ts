export const metrics = {
  startedAt: new Date().toISOString(),
  requests: 0,
  serverErrors: 0,
  generations: [] as { durationMs: number; gaps: number; at: string }[],
};
export function recordGeneration(durationMs: number, gaps: number) {
  const sample = { durationMs, gaps, at: new Date().toISOString() };
  metrics.generations.push(sample);
  if (metrics.generations.length > 100) metrics.generations.shift();
  console.log(JSON.stringify({ event: 'roster.generated', ...sample }));
}
export function metricsSnapshot() {
  const times = metrics.generations.map((g) => g.durationMs).sort((a, b) => a - b);
  return {
    startedAt: metrics.startedAt,
    requests: metrics.requests,
    serverErrors: metrics.serverErrors,
    generationSamples: times.length,
    generationP95Ms: times[Math.ceil(times.length * 0.95) - 1] || 0,
  };
}
