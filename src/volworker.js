// Builds cloud volumes off the main thread, so the map never stutters while the other forecast hours
// are prepared. One job per task, so a newer request (time moved, data reloaded) takes over at once.
import { buildVolume } from './cloudfield.js';

let data = null, tgrid = null, gen = 0, queue = [];
const next = () => {
  const job = queue.shift();
  if (!job) return;
  const r = buildVolume(data, job.i, tgrid, job.opts);
  self.postMessage({ gen, i: job.i, vol: r.data, diag: r.diag, usedRH: r.usedRH, columns: r.columns }, [r.data.buffer]);
  setTimeout(next, 0);
};
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'data') { data = m.data; tgrid = m.tgrid; return; }
  if (m.type === 'build') {
    const idle = !queue.length;
    gen = m.gen; queue = m.jobs;
    if (idle) setTimeout(next, 0);
  }
};
