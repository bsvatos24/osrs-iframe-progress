// ============================================================
// Skills / Bosses / Activities: one cycling item, two gauges, milestones.
// ============================================================

import { el } from "../dom.js";
import { arcGauge, milestoneBar, rankBadge } from "../components.js";
import { fmt, formatCompact, formatRank } from "../format.js";
import { MAX_SKILL_XP } from "../osrs.js";

const GAUGE_SIZE = 200;

export function renderItemView(state) {
  const current = state.current;
  const msCard = el("section", "card full cardMilestones");
  if (current) {
    msCard.appendChild(milestoneBar(current.milestones, current.milestoneCurrent, current.milestoneUnit));
  }

  return {
    className: "grid",
    children: [
      card("cardArc", state, current, primaryGauge),
      card("cardArc", state, current, function (item) { return secondaryGauge(item, state.recent); }),
      msCard
    ]
  };
}

function card(className, state, current, build) {
  const section = el("section", "card " + className);
  if (state.loading && !current) section.appendChild(el("div", "cardMsg", "Loading…"));
  else if (state.error && !current) section.appendChild(el("div", "cardMsg", state.error));
  else if (!current) section.appendChild(el("div", "cardMsg", "No data"));
  else section.appendChild(build(current));
  return section;
}

function primaryGauge(item) {
  const remaining = Math.max(0, item.primaryTarget - item.primaryCurrent);

  if (item.primaryUnit === "kills") {
    return arcGauge({
      size: GAUGE_SIZE,
      value: item.primaryCurrent,
      max: item.primaryTarget,
      labelTop: item.primaryLabelTop,
      centerMainParts: { top: fmt(item.primaryCurrent), bottom: fmt(item.primaryTarget) },
      centerSub: item.maxedMilestones ? "All milestones" : fmt(remaining) + " Remaining",
      centerHint: item.maxedMilestones ? "Complete" : "To next milestone"
    });
  }

  // A maxed skill measures against 200m XP rather than a non-existent level 100.
  if (item.primaryUnit === "xp-200m") {
    const capped = item.primaryCurrent >= MAX_SKILL_XP;
    return arcGauge({
      size: GAUGE_SIZE,
      value: item.primaryCurrent,
      max: MAX_SKILL_XP,
      tone: capped ? "prism" : "gold",
      labelTop: item.primaryLabelTop,
      centerMainParts: { top: formatCompact(item.primaryCurrent), bottom: "200m" },
      centerSub: capped ? "Maxed" : formatCompact(remaining) + " XP Left",
      centerHint: capped ? "200M reached" : "To 200m XP"
    });
  }

  return arcGauge({
    size: GAUGE_SIZE,
    value: item.primaryCurrent,
    max: item.primaryTarget,
    labelTop: item.primaryLabelTop,
    centerMainParts: { top: fmt(item.primaryCurrent), bottom: fmt(item.primaryTarget) },
    centerSub: fmt(remaining) + " XP Left",
    centerHint: "To next level"
  });
}

function secondaryGauge(item, recent) {
  if (item.secondaryType === "rank") {
    return recent ? recentCard(item, recent) : rankBadge(item.secondaryLabelTop, item.secondaryCurrent);
  }

  const target = item.secondaryTarget || 1;
  const remaining = Math.max(0, target - (item.secondaryCurrent || 0));
  const toward200m = item.secondaryUnit === "xp-200m";
  const capped = toward200m && remaining === 0;

  return arcGauge({
    size: GAUGE_SIZE,
    value: item.secondaryCurrent || 0,
    max: target,
    tone: capped ? "prism" : toward200m ? "gold" : null,
    labelTop: item.secondaryLabelTop,
    centerMainParts: {
      top: formatCompact(item.secondaryCurrent || 0),
      bottom: formatCompact(target)
    },
    centerSub: capped ? "Maxed" : formatCompact(remaining) + " XP Left",
    centerHint: capped ? "200M reached" : toward200m ? "To 200m XP" : "To 99"
  });
}

// --- Recent kills / completions --------------------------------------------
// Today, the last 7 days, and a bar per day, from Wise Old Man's history. The
// global rank this card used to be all of moves to its foot.

function recentCard(item, recent) {
  const wrap = el("div", "recent");
  wrap.appendChild(el("div", "gaugeTop",
    item.category === "bosses" ? "Recent kills" : "Recent completions"));

  const ok = recent.status === "ok";
  const totals = el("div", "recentTotals");
  totals.appendChild(recentTotal("Today", ok ? recent.today : undefined));
  totals.appendChild(recentTotal("7 days", ok ? recent.week : undefined));
  wrap.appendChild(totals);

  if (ok) wrap.appendChild(recentChart(recent.daily));
  else wrap.appendChild(el("div", "recentNote", recentNote(recent)));

  wrap.appendChild(el("div", "gaugeSub recentRank",
    "Global rank " + formatRank(item.secondaryCurrent)));
  return wrap;
}

function recentNote(recent) {
  if (recent.status === "loading") return "Loading history\u2026";
  if (recent.status === "untracked") return "Now tracked on Wise Old Man - counts start from its next update";
  return recent.error || "History unavailable";
}

// `gain` is a gains.countGain result: undefined while loading, null when the
// history cannot say (not on the hiscores at the start of the window).
function recentTotal(label, gain) {
  const box = el("div", "recentTotal");
  const known = gain && typeof gain.count === "number";
  box.appendChild(el("div", "recentNum" + (known && gain.count > 0 ? " recentNumUp" : ""),
    known ? (gain.count > 0 ? "+" : "") + gain.count.toLocaleString() : "\u2014"));
  box.appendChild(el("div", "recentLabel", label));
  return box;
}

function recentChart(daily) {
  const chart = el("div", "recentChart");
  const max = Math.max(1, ...daily.map(function (d) { return d.count || 0; }));
  const last = daily.length - 1;

  daily.forEach(function (d, i) {
    const col = el("div", "recentCol" + (i === last ? " recentColToday" : ""));
    col.appendChild(el("div", "recentCount", d.count == null ? "\u2014" : d.count > 0 ? String(d.count) : ""));
    const track = el("div", "recentTrack");
    const bar = el("div", "recentBar");
    bar.style.height = d.count ? Math.max(4, (d.count / max) * 100) + "%" : "0";
    track.appendChild(bar);
    col.appendChild(track);
    col.appendChild(el("div", "recentDay", i === last ? "Today"
      : new Date(d.day).toLocaleDateString(undefined, { weekday: "short" })));
    col.title = new Date(d.day).toLocaleDateString() + ": "
      + (d.count == null ? "no history" : d.count.toLocaleString());
    chart.appendChild(col);
  });
  return chart;
}
