// Server side of the webcam cloud map: camera orientation (calibrated from the landscape, checked
// on every frame) and turning frames into 3D cloud / clear-air evidence.
// Only derived numbers are kept: skyline points, per-bin texture references, fitted poses.
import { db } from './db.js';
import { camEye, horizonProfile, predictedSkyline } from '../src/camgeo.js';
import { fitPose, checkPose } from '../src/campose.js';
import { classifyBins, fuse, cellsOut, volumePrior } from '../src/cloudmap.js';
import { sunPosition } from '../src/sun.js';
import { recogniseView, commonFp, blendFp, shiftPose, MIN_STRUCTURE } from '../src/camview.js';

const CALIBRATE_PER_RUN = 2;     // the pose search costs ~2 s per camera
const RECALIBRATE_DAYS = 14;
const MIN_SKYLINE_PTS = 20;
const MAX_VIEWS = 8;             // per camera; the least recently seen is forgotten
const ALIGNED = 0.5;             // cells: a frame this close to its view's reference shares its skyline

const profiles = new Map(); // horizon profiles, kept while this server instance is warm
function profileFor(cam, heightAt) {
  if (!profiles.has(cam.id)) profiles.set(cam.id, horizonProfile(camEye(cam, heightAt), heightAt));
  return profiles.get(cam.id);
}

export async function loadPoses() {
  const { rows } = await db().query('select cam_id, pose, fit, status, ref, updated_at, checked_at from camera_pose');
  return new Map(rows.map((r) => [r.cam_id, r]));
}

// Stage: orientation. frames: { [camId]: { skyline, aspect, feat, inCloud } } from this run.
export async function orientCameras(cams, frames, terrain) {
  const poses = await loadPoses();
  const now = new Date().toISOString();
  const notes = { stored: 0, ok: 0, moved: 0, unverified: 0, calibrated: [], failed: [], views: 0, newViews: 0, turned: 0 };
  // 0. which view is each camera showing? A known view with a pose gives this frame's pose (moved
  //    by however far the camera has panned); a view never seen before is added to the camera's
  //    library and has to be oriented from its own skylines.
  const views = await recogniseViews(cams, frames, notes);
  for (const cam of cams) {
    const f = frames[cam.id], p = poses.get(cam.id), v = f?.view;
    if (!v) continue;
    if (v.pose) {
      const pose = shiftPose(v.pose, f.aspect, f.shift.dx, f.shift.dy);
      const same = p?.pose && p.status === 'ok' && Math.abs(((p.pose.bearing - pose.bearing + 540) % 360) - 180) < 0.2 && Math.abs(p.pose.pitch - pose.pitch) < 0.1 && Math.abs(p.pose.hfov - v.pose.hfov) < 0.5;
      if (!same) {
        const fit = { ...(v.fit || {}), aspect: f.aspect, view: v.id, skyline: predictedSkyline(pose, f.aspect, profileFor(cam, terrain.heightAt), 32).map((s) => (s.v == null ? null : +s.v.toFixed(3))) };
        await savePose(cam.id, pose, fit, 'ok');
        poses.set(cam.id, { ...(p || {}), cam_id: cam.id, pose, fit, status: 'ok', updated_at: new Date().toISOString() });
        if (p?.pose && p.fit?.view !== v.id) notes.turned++;
      }
    } else if (p?.status === 'ok' && (views.get(cam.id) || []).some((o) => o.pose && o.id !== v.id)) {
      // turned to a view whose direction is not known yet: the old pose no longer applies
      await db().query(`update camera_pose set status = 'moved', checked_at = now() where cam_id = $1`, [cam.id]);
      p.status = 'moved'; notes.turned++;
    }
  }
  // 1. keep this run's skylines (derived points only), but only for cameras that will need them:
  //    not yet oriented, failed, moved, or due. At most the latest 10 per camera are kept.
  const needs = (id) => { const p = poses.get(id); return !p || p.status !== 'ok' || (frames[id]?.view && !frames[id].view.pose) || (Date.now() - +new Date(p.updated_at)) / 86400000 > RECALIBRATE_DAYS - 2; };
  for (const cam of cams) {
    const f = frames[cam.id];
    if (!f || f.inCloud || f.skyline.length < MIN_SKYLINE_PTS || !needs(cam.id)) continue;
    // skylines from different views must never be fitted together; a frame panned away from its
    // view's reference is left out rather than mixed in
    if (f.view && !aligned(f)) continue;
    await db().query('insert into camera_skyline (cam_id, at, aspect, pts, view_id) values ($1, $2, $3, $4, $5)', [cam.id, now, f.aspect, JSON.stringify(f.skyline.map((p) => [+p.u.toFixed(4), +p.v.toFixed(4)])), f.view?.id ?? null]);
    await db().query(`delete from camera_skyline where cam_id = $1 and id not in (select id from camera_skyline where cam_id = $1 order by at desc limit 10)`, [cam.id]);
    notes.stored++;
  }
  // 2. is each calibrated camera still pointing where we think?
  for (const cam of cams) {
    const p = poses.get(cam.id), f = frames[cam.id];
    if (!p || p.status === 'failed' || !f) continue;
    const chk = checkPose(p.pose, f.aspect, profileFor(cam, terrain.heightAt), f.skyline, p.fit?.blocked || []);
    f.poseCheck = chk.status;
    notes[chk.status === 'moved' ? 'moved' : chk.status === 'ok' ? 'ok' : 'unverified']++;
    if (chk.status === 'moved') {
      await db().query(`update camera_pose set status = 'moved', checked_at = now() where cam_id = $1`, [cam.id]); p.status = 'moved';
      // the view's pose was wrong, or this was a different view that looked alike: forget it
      if (f.view?.pose) { await db().query('update camera_view set pose = null, fit = null where id = $1', [f.view.id]); f.view.pose = null; }
    } else if (chk.status === 'ok') {
      await db().query(`update camera_pose set status = 'ok', checked_at = now() where cam_id = $1`, [cam.id]);
      // a pose the skyline confirms belongs to the view on screen (how the first view of an
      // already oriented camera gets its pose)
      if (f.view && !f.view.pose && aligned(f)) await setViewPose(f.view, p.pose, p.fit);
    }
  }
  // 3. calibrate the cameras that need it most: never done, moved, then the oldest
  const due = cams.filter((c) => frames[c.id] && !frames[c.id].inCloud).map((c) => {
    const p = poses.get(c.id);
    const age = p ? (Date.now() - +new Date(p.updated_at)) / 86400000 : Infinity;
    // a failed first attempt (cloudy skyline, too few frames) is retried after a day, not two weeks
    const rank = !p ? 0 : p.status === 'moved' ? 1 : p.status === 'failed' && age > 1 ? 2 : age > RECALIBRATE_DAYS ? 3 : 9;
    return { c, rank, age };
  }).filter((x) => x.rank < 9).sort((a, b) => a.rank - b.rank || b.age - a.age).slice(0, CALIBRATE_PER_RUN);
  for (const { c } of due) {
    const f = frames[c.id];
    if (f.view?.pose) continue; // known view: its pose was carried over above
    const { rows } = await db().query(
      `select pts from camera_skyline where cam_id = $1 and abs(aspect - $2) < 0.01 and view_id is not distinct from $3 order by at desc limit 6`, [c.id, f.aspect, f.view?.id ?? null]);
    const pts = rows.flatMap((r) => r.pts.map(([u, v]) => ({ u, v })));
    if (rows.length < 2 || pts.length < MIN_SKYLINE_PTS * 2) continue; // wait for clear frames from at least two runs
    const prof = profileFor(c, terrain.heightAt);
    const fit = { ...fitPose(pts, f.aspect, prof, { bearing: c.bearing_deg, fov: c.fov_deg, confidence: c.bearing_confidence }), aspect: f.aspect, frames: rows.length };
    // where the terrain model puts the skyline in this camera's frame, for drawing over the live view
    if (fit.pose) fit.skyline = predictedSkyline(fit.pose, f.aspect, prof, 32).map((s) => (s.v == null ? null : +s.v.toFixed(3)));
    const status = fit.confidence === 'low' ? 'failed' : 'ok';
    if (f.view) fit.view = f.view.id;
    await savePose(c.id, fit.pose, fit, status);
    if (status === 'ok' && f.view) await setViewPose(f.view, fit.pose, fit);
    poses.set(c.id, { cam_id: c.id, pose: fit.pose, fit, status, ref: poses.get(c.id)?.ref || null });
    (status === 'ok' ? notes.calibrated : notes.failed).push(`${c.id} (${fit.status}${fit.pose ? `, ${Math.round(fit.pose.bearing)}°` : ''})`);
    if (status === 'ok' && f) f.poseCheck = checkPose(fit.pose, f.aspect, profileFor(c, terrain.heightAt), f.skyline, fit.blocked).status;
  }
  await db().query(`delete from camera_skyline where at < now() - interval '30 days'`);
  const usable = [...poses.values()].filter((p) => p.status === 'ok').length;
  return {
    poses,
    status: notes.moved ? 'warn' : 'ok',
    detail: `${notes.views} cameras' views recognised (${notes.newViews} new, ${notes.turned} turned since last run); `
      + `${usable} cameras oriented from the landscape; ${notes.ok} confirmed this run, ${notes.moved} moved, ${notes.unverified} could not be checked`
      + (notes.calibrated.length ? `; calibrated ${notes.calibrated.join(', ')}` : '') + (notes.failed.length ? `; could not orient ${notes.failed.join(', ')}` : ''),
  };
}

const aligned = (f) => !f.shift || (Math.abs(f.shift.dx) < ALIGNED && Math.abs(f.shift.dy) < ALIGNED);

async function savePose(camId, pose, fit, status) {
  await db().query(
    `insert into camera_pose (cam_id, pose, fit, status, updated_at, checked_at) values ($1, $2, $3, $4, now(), now())
     on conflict (cam_id) do update set pose = excluded.pose, fit = excluded.fit, status = excluded.status, updated_at = now(), checked_at = now()`,
    [camId, JSON.stringify(pose || null), JSON.stringify(fit), status]);
}
async function setViewPose(view, pose, fit) {
  const { skyline, ...rest } = fit || {};
  await db().query('update camera_view set pose = $1, fit = $2 where id = $3', [JSON.stringify(pose), JSON.stringify(rest), view.id]);
  view.pose = pose; view.fit = rest;
}

const toB64 = (fp) => Buffer.from(fp).toString('base64');
const fromB64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));

// Match each frame against its camera's known views. Sets f.view and f.shift (cells the scene has
// moved since the view's reference). Frames without enough structure (fog, dusk) are not matched.
async function recogniseViews(cams, frames, notes) {
  const { rows } = await db().query('select id, cam_id, aspect, fp, n, pose, fit from camera_view');
  const views = new Map();
  for (const r of rows) {
    if (!views.has(r.cam_id)) views.set(r.cam_id, []);
    views.get(r.cam_id).push({ ...r, id: +r.id, fp: fromB64(r.fp) });
  }
  // what all this run's frames share says nothing about which view one of them is
  const usable = cams.map((c) => frames[c.id]).filter((f) => f?.fp && !f.inCloud && f.fp.structure >= MIN_STRUCTURE);
  const common = usable.length >= 8 ? commonFp(usable.map((f) => f.fp)) : null;
  for (const cam of cams) {
    const f = frames[cam.id];
    if (!f?.fp || f.inCloud || f.fp.structure < MIN_STRUCTURE) continue;
    const list = views.get(cam.id) || [];
    const m = recogniseView(f.fp, list.filter((v) => Math.abs(v.aspect - f.aspect) < 0.01), common);
    notes.views++;
    if (m.view) {
      f.view = m.view; f.shift = { dx: m.dx, dy: m.dy };
      // the reference learns slowly from frames that line up with it, so passing cloud fades out
      if (aligned(f)) m.view.fp = blendFp(m.view.fp, f.fp);
      await db().query('update camera_view set n = n + 1, last_seen = now(), fp = $1 where id = $2', [toB64(m.view.fp), m.view.id]);
    } else {
      if (list.length >= MAX_VIEWS) {
        const { rows: old } = await db().query('select id from camera_view where cam_id = $1 order by last_seen asc limit 1', [cam.id]);
        if (old[0]) { await db().query('delete from camera_view where id = $1', [old[0].id]); list.splice(list.findIndex((v) => v.id === +old[0].id), 1); }
      }
      const { rows: ins } = await db().query('insert into camera_view (cam_id, aspect, fp) values ($1, $2, $3) returning id', [cam.id, f.aspect, toB64(f.fp)]);
      const v = { id: +ins[0].id, cam_id: cam.id, aspect: f.aspect, fp: Uint8Array.from(f.fp), n: 1, pose: null, fit: null };
      list.push(v); views.set(cam.id, list);
      f.view = v; f.shift = { dx: 0, dy: 0 }; notes.newViews++;
    }
  }
  return views;
}

// Stage: cloud map. Uses cameras whose pose is known and was not contradicted this run, and
// mountain cameras inside the cloud.
export async function mapClouds(cams, frames, poses, terrain, priorVol) {
  const now = Date.now(), input = [], perCam = [];
  for (const cam of cams) {
    const p = poses.get(cam.id), f = frames[cam.id];
    if (!f) continue;
    const eye = camEye(cam, terrain.heightAt);
    // A camera inside the cloud says where the cloud is without knowing which way it points (fog is
    // being in the cloud). Low on the coast a grey frame is more often rain or spray.
    if (f.inCloud && (cam.elevation_m ?? 0) >= 300) { input.push({ eye, rays: [], inCloud: true }); perCam.push({ id: cam.id, in_cloud: true }); continue; }
    if (!p || p.status !== 'ok' || f.poseCheck === 'moved') continue;
    if (f.inCloud) { input.push({ eye, rays: [], inCloud: true }); perCam.push({ id: cam.id, in_cloud: true }); continue; }
    const sun = sunPosition(now, cam.lat, cam.lon);
    const rays = classifyBins(f.feat, p.pose, eye, terrain.heightAt, { sunAz: sun.azimuth, sunEl: sun.altitude, blocked: p.fit?.blocked, refTexture: p.ref?.n >= 5 ? p.ref.tex : null });
    // A medium-confidence orientation, or one the skyline could not confirm today (hidden by
    // cloud), still counts, but less: its directions may be off by a degree or two.
    const trust = (p.fit?.confidence === 'high' ? 1 : 0.6) * (f.poseCheck === 'ok' ? 1 : 0.6);
    for (const r of rays) r.w *= trust;
    input.push({ eye, rays });
    const n = {}; for (const r of rays) n[r.cls] = (n[r.cls] || 0) + 1;
    perCam.push({ id: cam.id, rays: n, pose_check: f.poseCheck || 'unverified' });
    await updateTextureRef(cam.id, p, f, rays);
  }
  if (!input.length) return { status: 'skipped', detail: 'no oriented camera has a frame this run', cloudmap: null };
  const { L, placed, offMap } = fuse(input, volumePrior(priorVol), terrain.heightAt);
  const cells = cellsOut(L);
  const cloudCells = cells.filter((c) => c[3] > 0).length;
  return {
    status: 'ok',
    detail: `${input.length} cameras → ${cloudCells} cells with cloud, ${cells.length - cloudCells} confirmed clear; ${placed} cloud sightings placed on the map, ${offMap} beyond it`,
    cloudmap: { at: new Date(now).toISOString(), cells, cams: perCam },
  };
}

// The texture a camera shows on clear days, per bin: what "terrain visible" looks like for this
// camera. Raised quickly on clear frames, lowered slowly, so a foggy run cannot erase it.
async function updateTextureRef(camId, p, f, rays) {
  const cloudy = rays.filter((r) => r.cls === 'cloud' || r.cls === 'hidden').length;
  if (cloudy > rays.length * 0.1 || f.poseCheck !== 'ok') return;
  const tex = p.ref?.tex?.length === f.feat.bins.length ? [...p.ref.tex] : f.feat.bins.map(() => null);
  f.feat.bins.forEach((b, i) => {
    if (b.sky > 0.2) return;
    const t = tex[i];
    tex[i] = +(t == null ? b.texture : b.texture > t ? t + 0.3 * (b.texture - t) : t - 0.02 * (t - b.texture)).toFixed(3);
  });
  const ref = { tex, n: (p.ref?.n || 0) + 1 }; // used once five clear frames have shaped it
  await db().query('update camera_pose set ref = $1 where cam_id = $2', [JSON.stringify(ref), camId]);
  p.ref = ref;
}

// For the app: each oriented camera's pose (no terrain work here: /api/state must stay cheap).
export function poseSummary(poses) {
  const out = {};
  for (const [id, p] of poses) {
    if (!p.pose) continue;
    out[id] = { status: p.status, pose: p.pose, confidence: p.fit?.confidence, checked_at: p.checked_at, aspect: p.fit?.aspect, skyline: p.fit?.skyline || null };
  }
  return out;
}
