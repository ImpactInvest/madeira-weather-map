// Postgres access (Neon in production). One pooled connection per function instance.
import pg from 'pg';

let pool = null, ready = null;
export const hasDb = () => !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);

export function db() {
  if (!pool) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    const local = /localhost|127\.0\.0\.1/.test(url);
    pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10000, ssl: local ? false : { rejectUnauthorized: true } });
  }
  return pool;
}

// Idempotent schema. Runs once per cold start; cheap when everything exists.
const SCHEMA = [
  `create table if not exists forecast_runs (
     id bigserial primary key,
     model text not null,
     fetched_at timestamptz not null default now(),
     valid_from timestamptz not null,
     valid_to timestamptz not null,
     payload jsonb not null)`,
  `create index if not exists forecast_runs_model_time on forecast_runs (model, fetched_at desc)`,
  `alter table forecast_runs add column if not exists cost real`,
  // every outbound Open-Meteo request, successful or not: the basis of the rate-limit budget
  `create table if not exists api_calls (
     id bigserial primary key,
     at timestamptz not null default now(),
     api text not null,
     cost real not null,
     status int,
     note text)`,
  `create index if not exists api_calls_time on api_calls (api, at desc)`,
  `create table if not exists observations (
     id bigserial primary key,
     kind text not null,              -- 'webcam' | 'metar'
     station text not null,           -- webcam id or ICAO code
     observed_at timestamptz not null,
     data jsonb not null,
     unique (kind, station, observed_at))`,
  `create index if not exists observations_recent on observations (kind, observed_at desc)`,
  `create table if not exists verification (
     id bigserial primary key,
     at timestamptz not null,
     kind text not null,              -- 'in_cloud' | 'sky_cover' | 'cloud_base'
     station text not null,
     observed double precision,
     forecast double precision,
     model text,
     detail jsonb,
     unique (kind, station, at))`,
  // one verification row per model, so models can be compared on the same observations
  `alter table verification drop constraint if exists verification_kind_station_at_key`,
  `create unique index if not exists verification_per_model on verification (kind, station, at, coalesce(model, ''))`,
  // webcam orientation from the landscape: skyline points per frame (derived numbers only) and the fitted pose
  `create table if not exists camera_skyline (
     id bigserial primary key,
     cam_id text not null,
     at timestamptz not null,
     aspect real not null,
     pts jsonb not null)`,
  `create index if not exists camera_skyline_cam on camera_skyline (cam_id, at desc)`,
  `alter table camera_skyline add column if not exists view_id bigint`,
  // the views each webcam has shown (cameras get turned and switch presets): an edge fingerprint
  // to recognise the view by, and its pose once known
  `create table if not exists camera_view (
     id bigserial primary key,
     cam_id text not null,
     aspect real not null,
     fp text not null,               -- base64, 2 x 64 x 36 bytes (src/camview.js)
     n int not null default 1,       -- frames recognised as this view
     pose jsonb,
     fit jsonb,
     created_at timestamptz not null default now(),
     last_seen timestamptz not null default now())`,
  `create index if not exists camera_view_cam on camera_view (cam_id)`,
  `create table if not exists camera_pose (
     cam_id text primary key,
     pose jsonb,
     fit jsonb,
     status text not null,           -- 'ok' | 'moved' | 'failed'
     ref jsonb,                      -- per-bin texture on clear days
     updated_at timestamptz not null default now(),
     checked_at timestamptz)`,
  // latest webcam cloud map only (it is large and only the newest one is ever used)
  `create table if not exists cloud_map (
     id int primary key default 1,
     at timestamptz not null,
     data jsonb not null)`,
  `create table if not exists pipeline_runs (
     id bigserial primary key,
     started_at timestamptz not null default now(),
     finished_at timestamptz,
     trigger text,
     ok boolean,
     stages jsonb,
     analysis jsonb)`,
  `create index if not exists pipeline_runs_time on pipeline_runs (started_at desc)`,
  // usage, only from visitors who allowed it (src/usage.js, api/collect.js). visitor is the random id
  // in their mwm_vid cookie; no IP address, no user agent string, nothing about who they are.
  `create table if not exists usage_events (
     id bigserial primary key,
     at timestamptz not null default now(),
     visitor text not null,
     session text not null,
     kind text not null,             -- 'start' | 'tap' | 'active' | 'perf' | 'error'
     name text,                      -- the control tapped, the error message, the measure
     value real,                     -- seconds in use, milliseconds to load
     device text,                    -- 'phone' | 'tablet' | 'desktop'
     browser text,
     country text,
     detail jsonb)`,
  `create index if not exists usage_events_time on usage_events (at desc)`,
  `create index if not exists usage_events_visitor on usage_events (visitor)`,
  // every request to the app's own API: what the dashboard watches for server errors and slowness
  `create table if not exists api_requests (
     id bigserial primary key,
     at timestamptz not null default now(),
     route text not null,
     status int not null,
     ms int not null,
     error text)`,
  `create index if not exists api_requests_time on api_requests (at desc)`,
  // notes visitors send from the question mark (api/feedback.js): read in the owner's dashboard
  `create table if not exists feedback (
     id bigserial primary key,
     at timestamptz not null default now(),
     message text not null,
     contact text,                   -- an email address, only if the visitor chose to give one
     device text,
     browser text,
     country text,
     lang text,
     detail jsonb)`,
  `create index if not exists feedback_time on feedback (at desc)`,
];
export async function ensureSchema() {
  if (!ready) {
    ready = (async () => { for (const q of SCHEMA) await db().query(q); })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}
// Keep the database small: full forecast payloads for 7 days, raw observations for 90.
export async function prune() {
  await db().query(`delete from forecast_runs where fetched_at < now() - interval '7 days'`);
  await db().query(`delete from observations where observed_at < now() - interval '90 days'`);
  await db().query(`delete from pipeline_runs where started_at < now() - interval '30 days'`);
  await db().query(`delete from camera_view where last_seen < now() - interval '60 days'`);
  await db().query(`delete from api_calls where at < now() - interval '7 days'`);
  // usage is kept 13 months, as long as the consent that allowed it lasts
  await db().query(`delete from usage_events where at < now() - interval '13 months'`);
  await db().query(`delete from api_requests where at < now() - interval '90 days'`);
}
