// ============================================================
// Wise Old Man: shared history for gains on both apps - XP per skill, and
// kill counts / completions per boss and activity.
//
// The hiscores only say what a player has now. Wise Old Man (wiseoldman.net)
// stores a snapshot every time a player is updated, on its servers, so every
// viewer sees the same history from day one - unlike history.js, which only
// knows the days this browser had the page open.
//
// WOM only records a player when something asks it to. This module asks:
// a player WOM has not seen is tracked, and one whose newest snapshot is
// older than STALE_MS is updated, fire-and-forget. The views never wait on
// that; they measure up to the live hiscores numbers instead.
//
// Limits (from WOM's server source): 20 requests a minute and 500 an hour
// per IP without an API key, and one update per player per 60 seconds. A
// load here is at most two requests per player, throttled by the caller.
// ============================================================

import { ACTIVITY_NAMES, BOSS_NAME_LIST, SKILL_NAMES } from "./hiscore-data.js";
import { NON_COUNT_ACTIVITIES } from "./constants.js";

export const WOM_API = "https://api.wiseoldman.net/v2";
export const WOM_SITE = "https://wiseoldman.net";

const HISTORY_DAYS = 14;
const SNAPSHOT_LIMIT = 200; // WOM's maximum page size
const STALE_MS = 30 * 60 * 1000;
const TIMEOUT_MS = 10000;

// WOM keys skills by lowercase name, except that Runecraft is "runecrafting".
const SKILL_KEYS = SKILL_NAMES.map(function (name) {
  return { name: name, key: name === "Runecraft" ? "runecrafting" : name.toLowerCase() };
});

// WOM keys bosses and activities by snake_case name ("the_corrupted_gauntlet"),
// which for nearly every entry is the hiscores name with the punctuation
// dropped. The exceptions are spelled out. League Points has no WOM metric,
// and ranks or points balances (NON_COUNT_ACTIVITIES) are not counts, so a
// "gain" in them would mean nothing - neither is tracked.
const SCORE_ALIASES = {
  "Tombs of Amascut: Expert Mode": "tombs_of_amascut_expert",
  "Rifts closed": "guardians_of_the_rift"
};

function womKey(name) {
  if (SCORE_ALIASES[name]) return SCORE_ALIASES[name];
  return name.toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

// Some WOM keys carry a "the_" the hiscores name does not, so both are tried
// against each snapshot.
const SCORE_KEYS = BOSS_NAME_LIST.map(function (name) { return { name: name, group: "bosses", field: "kills" }; })
  .concat(ACTIVITY_NAMES
    .filter(function (name) { return !NON_COUNT_ACTIVITIES.has(name); })
    .map(function (name) { return { name: name, group: "activities", field: "score" }; }))
  .map(function (s) { return Object.assign(s, { key: womKey(s.name) }); });

export function womProfileUrl(player) {
  return WOM_SITE + "/players/" + encodeURIComponent(player);
}

function request(method, path, signal) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
  const onAbort = function () { controller.abort(); };
  if (signal) signal.addEventListener("abort", onAbort, { once: true });

  return fetch(WOM_API + path, { method: method, signal: controller.signal })
    .finally(function () {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    });
}

// Ask WOM to fetch a player's current hiscores. Never throws: a rate limit
// or an outage just means this snapshot is skipped.
function requestUpdate(player) {
  return request("POST", "/players/" + encodeURIComponent(player)).catch(function () {});
}

// A WOM snapshot reduced to what the gains views use: when, each skill's XP,
// and each boss's kills / activity's score, all by hiscores display name.
// null where unranked: the real number is below the hiscores' cutoff, not 0.
function toPoint(snapshot) {
  const skills = {};
  const data = (snapshot.data && snapshot.data.skills) || {};
  SKILL_KEYS.forEach(function (s) {
    const xp = data[s.key] && data[s.key].experience;
    skills[s.name] = typeof xp === "number" && xp >= 0 ? xp : null;
  });

  const scores = {};
  SCORE_KEYS.forEach(function (s) {
    const group = (snapshot.data && snapshot.data[s.group]) || {};
    const row = group[s.key] || group["the_" + s.key];
    const n = row && row[s.field];
    scores[s.name] = typeof n === "number" && n >= 0 ? n : null;
  });

  return { at: Date.parse(snapshot.createdAt), skills: skills, scores: scores };
}

// One player's recent history, oldest first:
//   { status: "ok", points: [{ at, skills }] }
//   { status: "untracked", points: [] }   WOM had never seen them; now asked
//   { status: "error", points: [], error }
export async function loadHistory(player, signal) {
  const end = new Date();
  const start = new Date(end.getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000);
  const path = "/players/" + encodeURIComponent(player) + "/snapshots"
    + "?startDate=" + encodeURIComponent(start.toISOString())
    + "&endDate=" + encodeURIComponent(end.toISOString())
    + "&limit=" + SNAPSHOT_LIMIT;

  let res;
  try {
    res = await request("GET", path, signal);
  } catch (err) {
    if (signal && signal.aborted) throw err;
    return { status: "error", points: [], error: "Couldn't reach Wise Old Man" };
  }

  if (res.status === 404) {
    requestUpdate(player);
    return { status: "untracked", points: [] };
  }
  if (!res.ok) {
    return { status: "error", points: [], error: res.status === 429
      ? "Wise Old Man is rate limiting this connection"
      : "Wise Old Man returned " + res.status };
  }

  const snapshots = await res.json();
  // WOM returns newest first.
  const points = (Array.isArray(snapshots) ? snapshots : []).map(toPoint)
    .filter(function (p) { return Number.isFinite(p.at); })
    .sort(function (a, b) { return a.at - b.at; });

  const newest = points.length ? points[points.length - 1].at : 0;
  if (Date.now() - newest > STALE_MS) requestUpdate(player);

  return { status: "ok", points: points };
}

export function loadHistories(players, signal) {
  return Promise.all(players.map(function (p) {
    return loadHistory(p, signal).catch(function (err) {
      if (signal && signal.aborted) throw err;
      return { status: "error", points: [], error: "Couldn't load history" };
    });
  }));
}