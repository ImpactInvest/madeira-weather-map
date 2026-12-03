// Keeps motion smooth by choosing how much detail the GPU can afford.
// It learns the display's own frame interval (60 Hz, 120 Hz, or a capped 30) from the fastest frames.
// When frames are slow it tries a much cheaper level: if frames get clearly faster the GPU was the limit,
// so it climbs back one level at a time and stops at the last level that keeps up. If they don't get
// faster (a capped display, or a busy CPU) it goes back and waits longer before trying again.
// Every step is judged on the frames after it and undone if it didn't help.
//   level 0 is the most detailed; the caller maps levels to resolutions.
//   explore: the level tried when frames are slow (the cheapest one that is cheap to switch to);
//   levels beyond it are taken one at a time, only while frames are still slow there.
export function createGovernor({ levels, start = 0, explore = levels - 1, window: WIN = 500, calmFor = 4000 } = {}) {
  const st = {
    level: start, vsync: 1000 / 60,
    mins: [], fr: 0, miss: 0, ms: 0, minDt: Infinity, // the current half-second window
    calm: 0, slow: 0, probe: null, t: 0, quick: false,
    upAt: 0, upWait: 10000, tryAt: 0, tryWait: 20000, fails: 0,
  };
  const step = (to, mean) => { st.probe = { from: st.level, mean, skip: 1, left: 2, worst: 0, sum: 0 }; st.level = to; st.calm = st.slow = 0; };
  // dt: ms since the previous frame; canChange: false while the person is touching the map
  function frame(dt, canChange = true) {
    if (!(dt > 0) || dt > 250) return st.level; // a hidden tab or a stall says nothing about the GPU
    st.t += dt; st.fr++; st.ms += dt; st.minDt = Math.min(st.minDt, dt);
    if (dt > st.vsync * 1.5) st.miss++;
    if (st.ms < WIN) return st.level;
    st.mins.push(st.minDt); if (st.mins.length > 8) st.mins.shift();
    st.vsync = Math.max(1000 / 250, Math.min(...st.mins));
    const rate = st.miss / st.fr, mean = st.ms / st.fr;
    st.fr = st.miss = st.ms = 0; st.minDt = Infinity;
    if (!canChange) { st.calm = st.slow = 0; return st.level; } // never change detail under the person's fingers
    const P = st.probe;
    if (P) { // judge a change on the windows after it (the first may include the change itself)
      if (P.skip) { P.skip--; return st.level; }
      P.worst = Math.max(P.worst, rate); P.sum += mean;
      if (--P.left > 0) return st.level;
      st.probe = null;
      const after = P.sum / 2;
      if (st.level > P.from) {
        if (after < P.mean * 0.85) st.quick = true; // much faster: climb back briskly
        else { st.level = P.from; st.tryAt = ++st.fails >= 2 ? Infinity : st.t + st.tryWait; } // twice no better: it's a capped display, stop asking
      } else if (P.worst > 0.08 || after > P.mean * 1.15) { // richer cost frames: back, and wait longer next time
        st.level = P.from; st.quick = false; st.upAt = st.t + st.upWait; st.upWait = Math.min(st.upWait * 3, 300000);
      }
      return st.level;
    }
    if (rate > 0.25 || st.vsync > 22) st.slow++; else st.slow = 0;
    if (st.slow >= 2 && st.level < explore && st.t >= st.tryAt) { step(explore, mean); return st.level; }
    if (st.slow >= 2 && st.level >= explore && st.level < levels - 1 && st.t >= st.tryAt) { step(st.level + 1, mean); return st.level; }
    if (rate >= 0.03) { st.calm = 0; return st.level; }
    st.calm += WIN;
    if (st.calm >= (st.quick ? 1000 : calmFor) && st.level > 0 && st.t >= st.upAt) step(st.level - 1, mean);
    return st.level;
  }
  return { frame, get level() { return st.level; }, get vsync() { return st.vsync; } };
}
