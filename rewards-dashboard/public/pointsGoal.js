// Points-goal alert helpers.
//
// The bot's webhook filter can only match keywords (substring) and regexes
// against each log line - it has no notion of "balance >= N". So a goal of
// 6500 written as a keyword would only ever fire on a balance of exactly
// 6500. Instead we compile the goal into ONE regex that matches any balance
// >= N on the end-of-account summary line the bot prints, e.g.
//
//   Finished account: me@outlook.com | pointsGained=90 | previousBalance=6480
//   | currentBalance=6570 | durationSeconds=...
//
// The regex is stored in webhook.webhookLogFilter.regexPatterns alongside any
// patterns the user wrote themselves. To find "our" pattern again without
// keeping any extra state, the goal is encoded in a named capture group:
// (?<pointsGoal_6500>...). Nothing else in the config needs to change, and
// the goal survives dashboard restarts because it lives in the bot's config.

export const MIN_GOAL = 1;
export const MAX_GOAL = 100_000_000;

const GOAL_GROUP_RE = /\(\?<pointsGoal_(\d+)>/;

// Source for "decimal integer >= n" (no leading zeros). Works digit by digit:
// any number with more digits qualifies; with the same digit count, it
// qualifies if it matches n up to some position and is strictly greater at
// that position; or it equals n.
//
//   n = 1000 -> [1-9]\d{4,}|[2-9]\d{3}|1[1-9]\d{2}|10[1-9]\d|100[1-9]|1000
export function atLeastSource(n) {
  const s = String(n);
  const k = s.length;
  const alts = [`[1-9]\\d{${k},}`];
  for (let i = 0; i < k; i++) {
    const d = Number(s[i]);
    if (d === 9) continue;
    const cls = d === 8 ? "9" : `[${d + 1}-9]`;
    const rest = k - i - 1;
    alts.push(`${s.slice(0, i)}${cls}${rest ? `\\d${rest > 1 ? `{${rest}}` : ""}` : ""}`);
  }
  alts.push(s);
  return alts.join("|");
}

export function parseGoalInput(raw) {
  const cleaned = String(raw ?? "").replace(/[,\s_]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isSafeInteger(n) || n < MIN_GOAL || n > MAX_GOAL) return null;
  return n;
}

// Case-insensitive at match time (the bot compiles patterns with the "i" flag).
export function buildGoalPattern(n) {
  return (
    `(?:Finished|Completed) account:.*?\\bcurrentBalance=` +
    `(?<pointsGoal_${n}>${atLeastSource(n)})(?!\\d)`
  );
}

export function findGoal(patterns) {
  const list = Array.isArray(patterns) ? patterns : [];
  for (let index = 0; index < list.length; index++) {
    const m = typeof list[index] === "string" ? GOAL_GROUP_RE.exec(list[index]) : null;
    if (m) return { index, goal: Number(m[1]), pattern: list[index] };
  }
  return null;
}

// Returns a new array: every previous goal pattern removed, user's own
// patterns untouched and in order, and the new goal appended (if any).
export function withGoal(patterns, goal) {
  const kept = (Array.isArray(patterns) ? patterns : []).filter(
    (p) => !(typeof p === "string" && GOAL_GROUP_RE.test(p)),
  );
  return goal == null ? kept : [...kept, buildGoalPattern(goal)];
}

// What the Set/Update button should do for what is currently typed.
// `current` is the saved goal (a number) or null/undefined when none is saved.
// A blank field with a saved goal means "turn it off"; a blank field with
// nothing saved has nothing to do, so it is reported as invalid input.
export function goalAction(raw, current) {
  const blank = String(raw ?? "").trim() === "";
  if (blank) return current != null ? { type: "clear" } : { type: "invalid" };
  const goal = parseGoalInput(raw);
  return goal == null ? { type: "invalid" } : { type: "set", goal };
}

export function goalButtonLabel(raw, current) {
  if (current == null) return "Set goal";
  return goalAction(raw, current).type === "clear" ? "Clear goal" : "Update goal";
}
