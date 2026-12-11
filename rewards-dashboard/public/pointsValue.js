// Points <-> estimated value helpers.
//
// Redemption rates differ by country, by reward (Microsoft vs Amazon cards...)
// and change over time, so there is deliberately NO rate table here. Each
// server stores a currency and a rate the user declares ("points per 1 unit"),
// and everything below is arithmetic and Intl formatting around those two
// values. Values are estimates; the UI labels them as such.
//
// Currencies are never converted into each other (that would need exchange
// rates). Servers that share a currency are summed; servers with different
// currencies are listed side by side.

const FRACTION = 4; // rate precision kept when derived from a reward

export function currencyList() {
  return Intl.supportedValuesOf("currency");
}

export function currencySymbol(code, locale, display = "narrowSymbol") {
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      currencyDisplay: display,
    }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value || code;
  } catch {
    return code;
  }
}

// Dropdown entries. The code leads so keyboard type-ahead works ("CAD"), with
// the symbol alongside because several currencies share "$".
export function currencyOptions(locale) {
  let names = null;
  try { names = new Intl.DisplayNames(locale, { type: "currency" }); } catch { /* no names */ }
  return currencyList().map((code) => {
    const symbol = currencySymbol(code, locale);
    const name = names?.of(code);
    const label = `${code} (${symbol})${name && name !== code ? ` \u2014 ${name}` : ""}`;
    return { code, symbol, name: name || code, label };
  });
}

function positive(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

// "This reward costs `points` and is worth `worth`" -> points per 1 unit.
export function rateFromReward(points, worth) {
  const p = Number(points);
  const w = Number(worth);
  if (!positive(p) || !positive(w)) return null;
  const rate = p / w;
  return Math.round(rate * 10 ** FRACTION) / 10 ** FRACTION;
}

// A server only counts as configured when it has a valid currency and rate.
export function serverValueConfig(server) {
  if (!server || typeof server.currency !== "string" || !positive(server.pointsPerUnit)) return null;
  return { currency: server.currency, rate: server.pointsPerUnit };
}

export function makeValueFormatter(config, { locale, display = "narrowSymbol" } = {}) {
  const make = (signDisplay) => new Intl.NumberFormat(locale, {
    style: "currency",
    currency: config.currency,
    currencyDisplay: display,
    signDisplay,
  });
  const plainFmt = make("auto");
  const signedFmt = make("exceptZero");
  const toValue = (points) => points / config.rate;
  return {
    currency: config.currency,
    toValue,
    plain: (points) => plainFmt.format(toValue(points)),
    signed: (points) => signedFmt.format(toValue(points)),
  };
}

// Everything the Overview needs to render in either unit.
//   servers: the connection records ({ id, currency, pointsPerUnit, ... })
//   mode:    "pts" | "value" (the user's saved preference)
export function createUnitView(servers, mode, { locale, formatPoints = (n) => Number(n).toLocaleString(locale) } = {}) {
  const configs = new Map();
  for (const server of servers || []) {
    const config = serverValueConfig(server);
    if (config) configs.set(server.id, config);
  }
  const codes = [...new Set([...configs.values()].map((config) => config.currency))];
  // "$" alone is ambiguous once servers use different currencies (USD vs CAD),
  // so fall back to the unambiguous form ("CA$") only in that case.
  const display = codes.length > 1 ? "symbol" : "narrowSymbol";
  const formatters = new Map(
    [...configs].map(([id, config]) => [id, makeValueFormatter(config, { locale, display })]),
  );
  const anyConfigured = configs.size > 0;
  const active = mode === "value" && anyConfigured;

  return {
    anyConfigured,
    active,
    // Formatter for a server, or null when values are off / not set up there.
    formatterFor: (serverId) => (active ? formatters.get(serverId) || null : null),
    // Label for the "$" half of the toggle.
    toggleLabel: () => {
      if (codes.length === 1) return currencySymbol(codes[0], locale);
      return codes.length > 1 ? "value" : "$";
    },
    // Combined balance across accounts as display text. Same-currency servers
    // are summed; different currencies are listed side by side; accounts on
    // servers with no rate stay in points.
    combinedText: (accounts) => {
      const byCurrency = new Map();
      let unconfiguredPoints = 0;
      let unconfigured = false;
      for (const account of accounts || []) {
        const points = account.lastPoints || 0;
        const formatter = formatters.get(account.serverId);
        if (!formatter) {
          unconfiguredPoints += points;
          unconfigured = true;
          continue;
        }
        byCurrency.set(
          formatter.currency,
          (byCurrency.get(formatter.currency) || 0) + formatter.toValue(points),
        );
      }
      const parts = [...byCurrency].map(([currency, value]) =>
        new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: display }).format(value));
      if (unconfigured && (unconfiguredPoints > 0 || !parts.length)) parts.push(`${formatPoints(unconfiguredPoints)} pts`);
      return parts.join(" + ");
    },
  };
}
