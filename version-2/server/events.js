// Live updates. Every open page holds one stream; when bookings change, pages are told
// to fetch again. The message carries no details, so nothing private travels this way.
const streams = new Set();
const MAX_STREAMS = 1000;

export function openStream(req, res) {
  if (streams.size >= MAX_STREAMS) return res.status(503).end();
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  streams.add(res);
  const heartbeat = setInterval(() => res.write(': still here\n\n'), 25000);
  req.on('close', () => { clearInterval(heartbeat); streams.delete(res); });
}
export const announceChange = () => { for (const res of streams) res.write('data: change\n\n'); };
export const closeStreams = () => { for (const res of streams) res.end(); };
