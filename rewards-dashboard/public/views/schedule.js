import * as U from "../util.js";

const PRESETS = [
  ["Daily at 09:00", "0 9 * * *"],
  ["Twice daily (09:00, 21:00)", "0 9,21 * * *"],
  ["Every 6 hours", "0 */6 * * *"],
  ["Every 12 hours", "0 */12 * * *"],
  ["Weekdays at 08:00", "0 8 * * 1-5"],
];

const TARGET_LABEL = {
  local: "This dashboard",
  remote: "Bot container (Docker cron)",
};

let rootEl = null;
let data = { local: null, remote: null, remoteSupported: false };
let target = "local";
let initialTargetChosen = false;
let current = null;
let dirty = false;
let accountOptions = [];
let context = null;
let descriptionSequence = 0;
let cronValid = false;
let saving = false;
let refreshSequence = 0;
let allScheduleGroups = [];

function renderAllSchedules() {
  const host = U.$("#scheduleAllServers", rootEl);
  if (!host) return;
  if (!allScheduleGroups.length) {
    host.innerHTML = '<p class="empty-note">No enabled servers are configured.</p>';
    return;
  }
  const sections = allScheduleGroups.map(({ server, schedule, error }) => {
    const schedulerRows = ["local", "remote"]
      .filter((name) => name === "local" || schedule?.remoteSupported)
      .map((name) => {
        const item = schedule?.[name];
        return `<div class="acc-detail-group">
          <h3 class="acc-detail-group-title">${U.escapeHtml(TARGET_LABEL[name])}</h3>
          ${item ? `<dl class="kv">
            <div><dt>Status</dt><dd>${item.enabled ? "Enabled" : "Disabled"}</dd></div>
            <div><dt>Cron</dt><dd><code>${U.escapeHtml(item.cron || "\u2013")}</code></dd></div>
            <div><dt>Description</dt><dd>${U.escapeHtml(item.description || "\u2013")}</dd></div>
            <div><dt>Next run</dt><dd>${item.nextRunAt ? U.escapeHtml(U.fmtDateTime(item.nextRunAt)) : "\u2013"}</dd></div>
            <div><dt>Last triggered</dt><dd>${item.lastTriggeredAt ? U.escapeHtml(U.fmtDateTime(item.lastTriggeredAt)) : "\u2013"}</dd></div>
            <div><dt>Last result</dt><dd>${U.escapeHtml(item.lastResult || "\u2013")}</dd></div>
            <div><dt>Excluded accounts</dt><dd>${(item.excludedAccountIndexes || []).length
              ? U.escapeHtml(item.excludedAccountIndexes.join(", "))
              : "None"}</dd></div>
            <div><dt>Skip if running</dt><dd>${item.skipIfRunning ? "Yes" : "No"}</dd></div>
            <div><dt>Timezone</dt><dd>${U.escapeHtml(item.timezone || "\u2013")}</dd></div>
          </dl>` : '<p class="empty-note">Schedule information unavailable.</p>'}
        </div>`;
      }).join("");
    return `<section class="panel">
      <div class="panel-head">
        <h2>${U.escapeHtml(server.name)}</h2>
        <button type="button" class="btn btn-small" data-manage-schedule="${U.escapeAttr(server.id)}">Manage schedule</button>
      </div>
      ${error ? `<p class="notice notice--warn">${U.escapeHtml(error)}</p>` : schedulerRows}
    </section>`;
  }).join("");
  host.innerHTML = `<p class="hint">All servers shows schedules read-only. Choose a server to edit its schedule.</p>${sections}`;
  host.querySelectorAll("button[data-manage-schedule]").forEach((button) =>
    button.addEventListener("click", () => {
      context.selectServer(button.dataset.manageSchedule);
      location.reload();
    }),
  );
}

function syncCurrent() {
  current = data ? data[target] : null;
}

function fields() {
  const base = {
    enabled: U.$("#schedEnabled", rootEl).checked,
    cron: U.$("#schedCron", rootEl).value.trim(),
    skipIfRunning: U.$("#schedSkip", rootEl).checked,
    excludedAccountIndexes: U.$$(
      "input[data-exclude-account]:checked",
      rootEl,
    ).map((input) => Number(input.dataset.excludeAccount)),
  };
  if (target === "local") {
    base.misfirePolicy = U.$("#schedMisfire", rootEl).value;
    base.misfireGraceMinutes = Number(U.$("#schedGrace", rootEl).value);
  }
  return base;
}

function markDirty() {
  dirty = true;
  U.$("#schedSave", rootEl).disabled = !cronValid;
}

function paintTargetToggle() {
  const remoteBtn = U.$("#schedTargetRemote", rootEl);
  const localBtn = U.$("#schedTargetLocal", rootEl);
  if (!remoteBtn || !localBtn) return;

  remoteBtn.hidden = !data.remoteSupported;
  if (target === "remote" && !data.remoteSupported) target = "local";

  localBtn.setAttribute("aria-pressed", String(target === "local"));
  localBtn.classList.toggle("seg-btn--active", target === "local");
  remoteBtn.setAttribute("aria-pressed", String(target === "remote"));
  remoteBtn.classList.toggle("seg-btn--active", target === "remote");

  const bothActive = Boolean(
    data.local?.enabled && data.remote?.enabled && data.remoteSupported,
  );
  const warning = U.$("#schedDualWarning", rootEl);
  if (warning) warning.hidden = !bothActive;

  const note = U.$("#schedTargetNote", rootEl);
  if (note) {
    note.textContent =
      target === "remote"
        ? "Cron runs inside the bot container itself — it fires even if this dashboard is offline, and simply doesn't fire while the container is stopped (so there's no missed-run policy to configure)."
        : "This scheduler runs inside the dashboard's own process — it needs the dashboard container to be up to fire, but can recover a missed run according to the policy below.";
  }
}

function paint() {
  descriptionSequence++;
  cronValid = false;
  syncCurrent();
  paintTargetToggle();

  const misfireGroup = U.$("#schedMisfireGroup", rootEl);
  if (misfireGroup) misfireGroup.hidden = target === "remote";
  U.$("#schedLoading", rootEl).hidden = true;

  if (!current) {
    U.$("#schedFormBody", rootEl).hidden = true;
    U.$("#schedUnavailable", rootEl).hidden = false;
    U.$("#schedSave", rootEl).disabled = true;
    return;
  }
  U.$("#schedFormBody", rootEl).hidden = false;
  U.$("#schedUnavailable", rootEl).hidden = true;

  U.$("#schedEnabled", rootEl).checked = Boolean(current.enabled);
  U.$("#schedCron", rootEl).value = current.cron || "";
  U.$("#schedSkip", rootEl).checked = current.skipIfRunning !== false;
  if (target === "local") {
    U.$("#schedMisfire", rootEl).value = current.misfirePolicy || "skip";
    U.$("#schedGrace", rootEl).value = current.misfireGraceMinutes || 60;
    U.$("#schedGraceField", rootEl).hidden =
      U.$("#schedMisfire", rootEl).value !== "grace-period";
  }
  renderAccountExclusions();

  U.$("#schedNext", rootEl).textContent = current.enabled
    ? current.nextRunAt
      ? `${U.fmtDateTime(current.nextRunAt)} (${U.fmtRelative(current.nextRunAt)})`
      : "Not scheduled"
    : "Disabled";

  if (target === "local") {
    U.$("#schedLast", rootEl).textContent = current.lastTriggeredAt
      ? U.fmtDateTime(current.lastTriggeredAt)
      : "\u2013";
    U.$("#schedResult", rootEl).textContent = current.lastResult || "\u2013";
  } else {
    U.$("#schedLast", rootEl).textContent = "\u2013";
    U.$("#schedResult", rootEl).textContent =
      "Not tracked here \u2014 see the Runs tab.";
  }

  const excluded = current.excludedAccountIndexes || [];
  U.$("#schedExcluded", rootEl).textContent = excluded.length
    ? excluded.map((index) => `ACCOUNT_${index}`).join(", ")
    : "None";

  const tzLabel = U.$("#schedTz", rootEl);
  if (target === "local") {
    const offset = current.timezoneOffsetMinutes;
    const sign = offset >= 0 ? "+" : "-";
    const abs = Math.abs(offset || 0);
    tzLabel.textContent =
      offset == null
        ? "\u2013"
        : `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  } else {
    tzLabel.textContent = current.timezone || "\u2013";
  }

  dirty = false;
  U.$("#schedSave", rootEl).disabled = true;
  describe(current.cron || "");
}

function renderAccountExclusions() {
  const host = U.$("#schedAccounts", rootEl);
  if (!host) return;
  if (!accountOptions.length) {
    host.innerHTML =
      '<p class="empty-note">No configured accounts are available.</p>';
    return;
  }
  const excluded = new Set(current?.excludedAccountIndexes || []);
  host.innerHTML = accountOptions
    .map(
      (account) => `<label class="check check--row">
                <input type="checkbox" data-exclude-account="${account.index}" ${excluded.has(account.index) ? "checked" : ""}>
                <span>Exclude <strong>ACCOUNT_${account.index}</strong> \u2014 ${U.escapeHtml(account.email)}</span>
            </label>`,
    )
    .join("");
  U.$$("input[data-exclude-account]", host).forEach((input) =>
    input.addEventListener("change", markDirty),
  );
}

async function describe(expr) {
  const out = U.$("#schedDesc", rootEl);
  const sequence = ++descriptionSequence;
  cronValid = false;
  U.$("#schedSave", rootEl).disabled = true;
  if (!expr) {
    out.textContent = "Enter a 5-field cron expression.";
    out.className = "sched-desc";
    return;
  }
  try {
    const res = await context.api.describeCron(expr);
    if (sequence !== descriptionSequence) return;
    cronValid = res.valid;
    out.textContent = res.valid ? res.description : res.error;
    out.className = `sched-desc ${res.valid ? "sched-desc--ok" : "sched-desc--bad"}`;
    U.$("#schedSave", rootEl).disabled = !res.valid || !dirty;
  } catch (error) {
    if (sequence !== descriptionSequence) return;
    out.textContent = `Unable to validate cron: ${error.message}`;
    out.className = "sched-desc sched-desc--bad";
    U.$("#schedSave", rootEl).disabled = true;
  }
}

export default {
  id: "schedule",
  label: "Schedule",
  interval: 30000,

  mount(root, ctx) {
    rootEl = root;
    context = ctx;
    root.innerHTML = `
            <section class="panel" aria-labelledby="sched-heading">
                <div class="panel-head">
                    <h2 id="sched-heading">Automatic runs</h2>
                    <span class="panel-sub">Two schedulers are available &mdash; pick the one that fits your setup</span>
                </div>

                <div class="seg" id="schedTargetToggle" role="radiogroup" aria-label="Scheduler location">
                    <button type="button" class="seg-btn seg-btn--active" id="schedTargetLocal" data-target="local" aria-pressed="true">${U.escapeHtml(TARGET_LABEL.local)}</button>
                    <button type="button" class="seg-btn" id="schedTargetRemote" data-target="remote" aria-pressed="false" hidden>${U.escapeHtml(TARGET_LABEL.remote)}</button>
                </div>
                <p class="hint" id="schedTargetNote"></p>
                <p class="empty-note chart-empty" id="schedDualWarning" hidden>
                    &#9888; Both schedulers are currently enabled &mdash; runs may double-fire. Disable one of them below.
                </p>

                <p class="empty-note" id="schedLoading">Loading schedule&hellip;</p>
                <div class="form" id="schedFormBody" hidden>
                    <label class="check check--row">
                        <input type="checkbox" id="schedEnabled">
                        <span><strong>Enabled</strong> &mdash; fire runs on the schedule below</span>
                    </label>

                    <div id="schedMisfireGroup">
                        <label class="field">
                            <span>If a run was missed while the dashboard was offline</span>
                            <select id="schedMisfire" class="input">
                                <option value="skip">Skip it</option>
                                <option value="run-on-startup">Run once after startup</option>
                                <option value="grace-period">Run only within a grace period</option>
                            </select>
                        </label>

                        <label class="field" id="schedGraceField" hidden>
                            <span>Grace period in minutes</span>
                            <input id="schedGrace" class="input" type="number" min="1" max="1440" value="60">
                        </label>
                    </div>

                    <fieldset class="field">
                        <legend>Excluded accounts</legend>
                        <div id="schedAccounts" class="schedule-account-list">
                            <p class="empty-note">Loading configured accounts&hellip;</p>
                        </div>
                    </fieldset>

                    <label class="field">
                        <span>Cron expression</span>
                        <input id="schedCron" class="input input--mono" type="text" placeholder="0 9 * * *"
                               spellcheck="false" autocomplete="off" aria-describedby="schedDesc">
                    </label>
                    <p class="sched-desc" id="schedDesc"></p>

                    <div class="preset-row" id="schedPresets">
                        ${PRESETS.map(
      ([label, expr]) =>
        `<button type="button" class="chip-btn" data-cron="${U.escapeAttr(expr)}" title="${U.escapeAttr(expr)}">${U.escapeHtml(label)}</button>`,
    ).join("")}
                    </div>

                    <label class="check check--row">
                        <input type="checkbox" id="schedSkip">
                        <span><strong>Skip if already running</strong> &mdash; don&rsquo;t start a second run on top of one in progress</span>
                    </label>

                    <div class="form-actions">
                        <button type="button" id="schedSave" class="btn btn-primary" disabled>Save schedule</button>
                        <button type="button" id="schedReset" class="btn">Discard changes</button>
                    </div>
                </div>
                <p class="empty-note" id="schedUnavailable" hidden>
                    Could not read this scheduler&rsquo;s current state. It will refresh automatically &mdash; if this
                    persists, check that the bot's Control API is reachable and API_ALLOW_SCHEDULE_WRITE is set if you
                    want to edit it from here.
                </p>
            </section>

            <section class="panel" aria-labelledby="sched-state-heading">
                <div class="panel-head"><h2 id="sched-state-heading">Current state</h2></div>
                <dl class="kv">
                    <div><dt>Next run</dt><dd id="schedNext">\u2013</dd></div>
                    <div><dt>Last triggered</dt><dd id="schedLast">\u2013</dd></div>
                    <div><dt>Last result</dt><dd id="schedResult">\u2013</dd></div>
                    <div><dt>Excluded accounts</dt><dd id="schedExcluded">\u2013</dd></div>
                    <div><dt>Timezone</dt><dd id="schedTz">\u2013</dd></div>
                </dl>
                <p class="hint">Times are evaluated in the scheduler&rsquo;s own timezone (dashboard: its <code>TZ</code>;
                bot container: its own <code>TZ</code>). If a scheduler's host was offline, the local scheduler applies
                its missed-run policy at startup &mdash; the container scheduler simply didn&rsquo;t fire.</p>
            </section>`;
    const single = document.createElement("div");
    single.id = "scheduleSingleServer";
    single.dataset.targetContent = "";
    while (root.firstChild) single.appendChild(root.firstChild);
    const all = document.createElement("div");
    all.id = "scheduleAllServers";
    all.dataset.targetContent = "";
    all.hidden = true;
    root.append(all, single);

    const cronInput = U.$("#schedCron", root);
    const describeInput = U.debounce(() => describe(cronInput.value.trim()), 250);
    cronInput.addEventListener("input", () => {
      descriptionSequence++;
      cronValid = false;
      markDirty();
      describeInput();
    });
    U.$("#schedEnabled", root).addEventListener("change", markDirty);
    U.$("#schedSkip", root).addEventListener("change", markDirty);
    U.$("#schedMisfire", root).addEventListener("change", (event) => {
      U.$("#schedGraceField", root).hidden =
        event.target.value !== "grace-period";
      markDirty();
    });
    U.$("#schedGrace", root).addEventListener("input", markDirty);

    U.$("#schedPresets", root).addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-cron]");
      if (!btn) return;
      cronInput.value = btn.dataset.cron;
      markDirty();
      describe(btn.dataset.cron);
    });

    U.$("#schedTargetToggle", root).addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-target]");
      if (!btn || btn.hidden) return;
      const next = btn.dataset.target;
      if (next === target) return;
      if (
        dirty &&
        !window.confirm("Discard unsaved changes and switch scheduler?")
      ) {
        return;
      }
      target = next;
      paint();
    });

    U.$("#schedReset", root).addEventListener("click", () => paint());

    U.$("#schedSave", root).addEventListener("click", async () => {
      const patch = fields();
      const btn = U.$("#schedSave", root);
      if (
        accountOptions.length &&
        patch.excludedAccountIndexes.length >= accountOptions.length
      ) {
        U.toast("A scheduled run must include at least one account.", "error");
        return;
      }
      btn.disabled = true;
      saving = true;
      refreshSequence++;
      try {
        data = await ctx.api.forServer(ctx.selectedServer()).saveSchedule(patch, target);
        paint();
        U.toast(
          patch.enabled
            ? `Schedule armed (${TARGET_LABEL[target]}).`
            : `Schedule disabled (${TARGET_LABEL[target]}).`,
          "success",
        );
        ctx.invalidate();
      } catch (e) {
        btn.disabled = false;
        U.toast(e.message, "error");
      } finally {
        saving = false;
      }
    });
  },

  async refresh(ctx) {
    context = ctx;
    const selectedId = ctx.selectedServer?.() || "";
    const allHost = U.$("#scheduleAllServers", rootEl);
    const singleHost = U.$("#scheduleSingleServer", rootEl);
    allHost.hidden = Boolean(selectedId);
    singleHost.hidden = !selectedId;
    if (!selectedId) {
      let connections;
      try {
        connections = (await ctx.api.connections()).connections || [];
      } catch (error) {
        allHost.innerHTML = `<p class="notice notice--warn">${U.escapeHtml(error.message)}</p>`;
        return;
      }
      const servers = connections.filter((server) => server.enabled);
      const sequence = ++refreshSequence;
      allScheduleGroups = await Promise.all(servers.map(async (server) => {
        try {
          const schedule = await ctx.api.forServer(server.id).schedule();
          return { server, schedule };
        } catch (error) {
          return { server, error: error.message };
        }
      }));
      if (sequence === refreshSequence && !dirty && !saving) renderAllSchedules();
      return;
    }
    if (dirty || saving) return;
    const sequence = ++refreshSequence;
    let scheduleResp;
    let accountsPayload;
    try {
      [scheduleResp, accountsPayload] = await Promise.all([
        ctx.api.forServer(selectedId).schedule(),
        ctx.api.forServer(selectedId).accounts(0),
      ]);
    } catch (error) {
      if (sequence === refreshSequence && !dirty && !saving) {
        U.$("#schedLoading", rootEl).hidden = true;
        U.$("#schedFormBody", rootEl).hidden = true;
        U.$("#schedUnavailable", rootEl).hidden = false;
      }
      throw error;
    }
    if (sequence !== refreshSequence || dirty || saving) return;
    data = scheduleResp;

    // Land on whichever scheduler is actually doing something, the first
    // time we have real data to look at. Only ever runs once — after that,
    // whatever the person clicked wins, including on later refreshes.
    if (!initialTargetChosen) {
      initialTargetChosen = true;
      target =
        data.remoteSupported && data.remote?.enabled && !data.local?.enabled
          ? "remote"
          : "local";
    }

    accountOptions = (accountsPayload.accounts || []).filter(
      (account) => account.configured && Number.isInteger(account.index),
    );
    paint();
  },

  canChangeServer() {
    if (saving) {
      U.toast("Wait for the schedule to finish saving.", "warn");
      return false;
    }
    return !dirty || window.confirm("Discard unsaved schedule changes and switch server?");
  },
};
