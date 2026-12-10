import * as U from "../util.js";
import { currencyOptions, currencySymbol, rateFromReward } from "../pointsValue.js";

let rootEl;
let context;
let connections = [];
let editing = null;
let busy = false;
let dragging = null;
let armedRemove = null; // two-step remove, same pattern as the accounts page
let armedAt = null;
let refreshSequence = 0;

let currencyChoices = null;

function currencySelectOptions(selected) {
  currencyChoices ||= currencyOptions();
  const options = [...currencyChoices];
  // keep a stored value selectable even if this browser's list lacks it
  if (selected && !options.some((option) => option.code === selected))
    options.push({ code: selected, label: selected });
  return `<option value="">Not set</option>${options.map((option) =>
    `<option value="${U.escapeAttr(option.code)}"${option.code === selected ? " selected" : ""}>${U.escapeHtml(option.label)}</option>`).join("")}`;
}

// "$1", "CHF 1", "\u20ac1": one unit of the currency, formatted by Intl.
function oneUnit(code) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code, maximumFractionDigits: 0 }).format(1);
  } catch {
    return `${code} 1`;
  }
}

function valueMeta(connection) {
  return connection.currency && connection.pointsPerUnit
    ? ` \u00b7 ${Number(connection.pointsPerUnit).toLocaleString()} pts per ${oneUnit(connection.currency)}`
    : "";
}

function pointsValueTemplate(edited) {
  const symbol = edited?.currency ? currencySymbol(edited.currency) : "";
  return `
        <div class="field-item field-wide points-value" role="group" aria-labelledby="points-value-title">
          <span id="points-value-title" class="points-value-title">Points value <span class="field-hint">(optional)</span></span>
          <span class="field-hint">Show this server's points as an estimated amount on the Overview. Rates differ by country and reward, so enter what you actually redeem for.</span>
          <div class="field-grid">
            <label class="field field-item">
              <span>Currency</span>
              <select class="input" name="currency">${currencySelectOptions(edited?.currency || "")}</select>
            </label>
            <label class="field field-item">
              <span>Reward cost (points)</span>
              <input class="input" name="rewardCost" data-calc="points" type="number" inputmode="decimal" min="0" step="any"
                autocomplete="off" value="${U.escapeAttr(edited?.rewardCost ?? "")}">
            </label>
            <label class="field field-item">
              <span id="points-worth-label">Is worth${symbol ? ` (${U.escapeHtml(symbol)})` : ""}</span>
              <input class="input" name="rewardWorth" data-calc="worth" type="number" inputmode="decimal" min="0" step="any"
                autocomplete="off" value="${U.escapeAttr(edited?.rewardWorth ?? "")}">
            </label>
            <label class="field field-item">
              <span id="points-rate-label">Points per 1 ${U.escapeHtml(symbol || "unit")}</span>
              <input class="input" name="pointsPerUnit" type="number" inputmode="decimal" min="0" step="any"
                autocomplete="off" value="${U.escapeAttr(edited?.pointsPerUnit ?? "")}" aria-describedby="points-calc-hint">
            </label>
            <button type="button" class="btn btn-warn" data-action="clear-points-value" title="Clear the currency and all values">Clear</button>
          </div>
          <span id="points-calc-hint" class="field-hint">Points per unit is calculated as reward cost divided by worth. Entering a rate directly clears the reward inputs.</span>
        </div>`;
}

function formTemplate(edited) {
  const nameHidden = Boolean(edited?.nameRedacted);
  const urlHidden = Boolean(edited?.apiUrlRedacted);
  const hasToken = Boolean(edited?.hasToken);
  return `
    <form id="connection-form" class="connection-form form" aria-labelledby="connection-form-heading">
      <h3 id="connection-form-heading" class="connection-form-title">${edited ? `Edit ${U.escapeHtml(edited.name)}` : "Add server"}</h3>
      <div class="field-grid">
        <label class="field field-item">
          <span>Name</span>
          <input class="input" name="name" ${nameHidden ? "" : "required"} maxlength="120" autocomplete="off"
            placeholder="${nameHidden ? "Hidden; leave blank to keep" : "alpha"}"
            value="${U.escapeAttr(nameHidden ? "" : edited?.name || "")}">
        </label>
        <label class="field field-item">
          <span>Control API URL</span>
          <input class="input" name="apiUrl" type="url" inputmode="url" ${urlHidden ? "" : "required"} maxlength="2048"
            autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="${urlHidden ? "Hidden; leave blank to keep" : "http://server:3010"}"
            value="${U.escapeAttr(urlHidden ? "" : edited?.apiUrl || "")}">
        </label>
        <div class="field field-item field-wide">
          <label for="connection-token">Control API token <span class="field-hint">(optional)</span></label>
          <div class="input-group">
            <input class="input input--mono" id="connection-token" name="apiToken" type="password" maxlength="4096"
              autocomplete="new-password" autocapitalize="off" spellcheck="false" aria-describedby="connection-token-hint"
              placeholder="${hasToken ? "Stored token (leave blank to keep)" : "Paste token"}">
            <button type="button" class="btn" data-action="toggle-token" aria-controls="connection-token" aria-pressed="false">Show</button>
            ${hasToken ? `<button type="button" class="btn btn-danger" data-action="arm-clear-token">Delete</button>
            <span class="acc-delete-confirm" data-token-confirm hidden>
              <button type="button" class="btn btn-icon" data-action="cancel-clear-token" aria-label="Cancel delete token" title="Cancel delete token"><i class="ph ph-x" aria-hidden="true"></i></button>
              <button type="button" class="btn btn-danger btn-icon" data-action="clear-token" aria-label="Confirm delete stored token" title="Delete the stored token"><i class="ph ph-trash" aria-hidden="true"></i></button>
            </span>
            <input type="hidden" name="clearToken" value="1" disabled>` : ""}
          </div>
          <span id="connection-token-hint" class="field-hint">${hasToken
            ? "A token is stored. If you change the URL, enter the token again or clear it."
            : "Stored on the dashboard and never displayed again."}</span>
        </div>
        ${pointsValueTemplate(edited)}
      </div>
      ${nameHidden || urlHidden ? '<p class="hint">Fields containing the stored token are hidden. Leave them blank to keep their existing values.</p>' : ""}
      <div id="connection-message" class="notice" role="status" hidden></div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${edited ? "Save changes" : "Add server"}</button>
        <button type="button" class="btn" data-action="test-form">Test connection</button>
        <button type="button" class="btn" data-action="cancel">Cancel</button>
      </div>
    </form>`;
}

function render() {
  const edited = connections.find((connection) => connection.id === editing);
  const formOpen = editing !== null;
  rootEl.innerHTML = `
    <section class="panel" aria-labelledby="connections-heading">
      <div class="panel-head">
        <h2 id="connections-heading">Connections</h2>
        <button type="button" class="btn btn-primary" data-action="add" ${formOpen ? "disabled" : ""}>Add server</button>
      </div>
      <div class="connections-intro">
        <p class="hint">Each server has its own accounts, history, schedule and controls.</p>
        ${connections.length > 1 ? '<p class="hint" id="connection-reorder-help">Drag the handle to reorder servers, or focus it and use the arrow keys.</p>' : ""}
      </div>
      ${formOpen ? formTemplate(edited) : '<div id="connection-message" class="notice" role="status" hidden></div>'}
      <div class="connection-list">
        ${connections.length ? connections.map((connection) => `
          <article class="connection-row" data-connection-id="${U.escapeAttr(connection.id)}">
            <button type="button" class="connection-grab" data-grab="${U.escapeAttr(connection.id)}"
              aria-label="Reorder ${U.escapeAttr(connection.name)}" ${connections.length > 1 ? 'aria-describedby="connection-reorder-help"' : ""}
              title="Drag or use arrow keys to reorder" ${connections.length < 2 || formOpen ? "disabled" : ""}>
              <i class="ph ph-dots-nine" aria-hidden="true"></i>
            </button>
            <div class="connection-info">
              <div class="connection-title">
                <h3>${U.escapeHtml(connection.name)}</h3>
                <span class="pill ${connection.status === "connected" ? "pill-success" : connection.status === "disabled" ? "pill-idle" : "pill-warn"}">${U.escapeHtml(connection.status)}</span>
              </div>
              <span class="connection-meta">${U.escapeHtml(connection.apiUrl)}${U.escapeHtml(valueMeta(connection))} · ${connection.checkedAt ? `Checked ${U.escapeHtml(U.fmtDateTime(connection.checkedAt))}` : "Not checked yet"}${connection.lastError ? ` · ${U.escapeHtml(connection.lastError)}` : ""}</span>
            </div>
            <div class="connection-actions">
              <button type="button" class="btn btn-small" data-action="edit" data-id="${U.escapeAttr(connection.id)}">Edit</button>
              <button type="button" class="btn btn-small" data-action="test" data-id="${U.escapeAttr(connection.id)}">Test</button>
              <button type="button" class="btn btn-small" data-action="toggle" data-id="${U.escapeAttr(connection.id)}">${connection.enabled ? "Disable" : "Enable"}</button>
              <button type="button" class="btn btn-small btn-collapse" data-action="export" data-id="${U.escapeAttr(connection.id)}" aria-label="Export ${U.escapeAttr(connection.name)}" ${formOpen ? "disabled" : ""} title="Export this server's data for an older dashboard"><i class="ph ph-export btn-collapse-icon" aria-hidden="true"></i><span class="btn-collapse-label">Export</span></button>
              ${armedRemove === connection.id
                ? `<span class="acc-delete-confirm">
                    <button type="button" class="btn btn-icon btn-small" data-action="cancel-remove" data-id="${U.escapeAttr(connection.id)}" aria-label="Cancel remove" title="Cancel remove"><i class="ph ph-x" aria-hidden="true"></i></button>
                    <button type="button" class="btn btn-danger btn-icon btn-small" data-action="remove" data-id="${U.escapeAttr(connection.id)}" aria-label="Confirm remove ${U.escapeAttr(connection.name)}" title="Remove this server. Its historical data will be retained."><i class="ph ph-trash" aria-hidden="true"></i></button>
                  </span>`
                : `<button type="button" class="btn btn-danger btn-small btn-collapse" data-action="arm-remove" data-id="${U.escapeAttr(connection.id)}" aria-label="Remove ${U.escapeAttr(connection.name)}" title="${formOpen ? "Finish editing before removing a server" : "Remove this server"}" ${formOpen ? "disabled" : ""}><i class="ph ph-trash btn-collapse-icon" aria-hidden="true"></i><span class="btn-collapse-label">Remove</span></button>`}
            </div>
          </article>`).join("") : '<p class="empty-note">No servers configured. Add a connection to get started.</p>'}
      </div>
    </section>`;
}

function message(text, ok) {
  const el = U.$("#connection-message", rootEl);
  el.hidden = false;
  el.className = `notice ${ok ? "notice--success" : "notice--warn"}`;
  el.textContent = text;
}

function formValues() {
  const form = U.$("#connection-form", rootEl);
  if (!form.reportValidity()) return null;
  const data = new FormData(form);
  const edited = connections.find((connection) => connection.id === editing);
  const body = {};
  if (!edited?.nameRedacted || data.get("name")) body.name = data.get("name");
  if (!edited?.apiUrlRedacted || data.get("apiUrl")) body.apiUrl = data.get("apiUrl");
  const token = data.get("apiToken");
  if (token || data.has("clearToken") || editing === "new") body.apiToken = data.has("clearToken") ? "" : token;
  const currency = data.get("currency") || null;
  const rateText = String(data.get("pointsPerUnit") ?? "").trim();
  const pointsPerUnit = rateText === "" ? null : Number(rateText);
  const costText = String(data.get("rewardCost") ?? "").trim();
  const worthText = String(data.get("rewardWorth") ?? "").trim();
  const rewardCost = costText === "" ? null : Number(costText);
  const rewardWorth = worthText === "" ? null : Number(worthText);
  if ((rewardCost === null) !== (rewardWorth === null) ||
      (rewardCost !== null && (!(rewardCost > 0) || !(rewardWorth > 0)))) {
    message("Enter both the reward cost and worth above zero, or leave both blank.", false);
    return null;
  }
  if (rewardCost !== null) {
    const calculated = rateFromReward(rewardCost, rewardWorth);
    if (!Number.isFinite(calculated) || calculated <= 0) {
      message("The calculated rate must be greater than zero after rounding to four decimal places.", false);
      return null;
    }
  }
  if ((currency === null) !== (pointsPerUnit === null) || (pointsPerUnit !== null && !(pointsPerUnit > 0))) {
    message("Set both a currency and a points rate above zero, or leave both blank.", false);
    return null;
  }
  body.currency = currency;
  body.pointsPerUnit = pointsPerUnit;
  body.rewardCost = rewardCost;
  body.rewardWorth = rewardWorth;
  return body;
}

// Keep the currency symbol in the labels, and fill the rate from a reward's
// cost and worth ("6,500 pts is worth 5" -> 1,300 points per 1).
function syncCurrencyLabels() {
  const code = U.$('#connection-form [name="currency"]', rootEl)?.value;
  const symbol = code ? currencySymbol(code) : "";
  const rate = U.$("#points-rate-label", rootEl);
  const worth = U.$("#points-worth-label", rootEl);
  if (rate) rate.textContent = `Points per 1 ${symbol || "unit"}`;
  if (worth) worth.textContent = `Is worth${symbol ? ` (${symbol})` : ""}`;
}

function syncRateFromReward() {
  const points = U.$('#connection-form [data-calc="points"]', rootEl)?.value;
  const worth = U.$('#connection-form [data-calc="worth"]', rootEl)?.value;
  const rate = rateFromReward(points, worth);
  U.$('#connection-form [name="pointsPerUnit"]', rootEl).value = Number.isFinite(rate) && rate > 0 ? String(rate) : "";
}

async function run(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (error) { message(error.message, false); }
  finally { busy = false; }
}

function reorderedIds(id, beforeId) {
  const ids = connections.map((connection) => connection.id);
  const from = ids.indexOf(id);
  if (from < 0 || (beforeId !== null && !ids.includes(beforeId))) return null;
  const to = beforeId === null ? ids.length : ids.indexOf(beforeId);
  ids.splice(from, 1);
  ids.splice(to - (from < to ? 1 : 0), 0, id);
  return ids.every((item, index) => item === connections[index].id) ? null : ids;
}

function clearDrag() {
  rootEl.querySelectorAll(".connection-row").forEach((row) =>
    row.classList.remove("connection-row--dragging", "connection-row--drop-before", "connection-row--drop-after"));
  dragging = null;
}

export default {
  id: "connections",
  label: "Connections",
  interval: 10000,
  mount(root, ctx) {
    rootEl = root;
    context = ctx;
    const persistOrder = (ids, focusId) => {
      if (!ids) return;
      refreshSequence++;
      void run(async () => {
        await context.api.reorderConnections(ids);
        await this.refresh(context, { force: true });
        message("Server order updated.", true);
        if (focusId) {
          [...root.querySelectorAll("[data-grab]")].find((handle) => handle.dataset.grab === focusId)?.focus();
        }
      });
    };
    root.addEventListener("pointerdown", (event) => {
      const handle = event.target.closest("button[data-grab]");
      if (!handle || handle.disabled || busy || editing !== null || event.button !== 0) return;
      refreshSequence++;
      dragging = { id: handle.dataset.grab, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, beforeId: null };
      handle.setPointerCapture(event.pointerId);
      handle.closest(".connection-row").classList.add("connection-row--dragging");
    });
    root.addEventListener("pointermove", (event) => {
      if (!dragging || dragging.pointerId !== event.pointerId) return;
      if (!dragging.moved && Math.hypot(event.clientX - dragging.x, event.clientY - dragging.y) < 6) return;
      dragging.moved = true;
      const rows = [...root.querySelectorAll(".connection-row")];
      rows.forEach((row) => row.classList.remove("connection-row--drop-before", "connection-row--drop-after"));
      const before = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return event.clientY < rect.top + rect.height / 2;
      });
      dragging.beforeId = before?.dataset.connectionId || null;
      if (before) before.classList.add("connection-row--drop-before");
      else rows.at(-1)?.classList.add("connection-row--drop-after");
      event.preventDefault();
    });
    root.addEventListener("pointerup", (event) => {
      if (!dragging || dragging.pointerId !== event.pointerId) return;
      const { id, beforeId, moved } = dragging;
      clearDrag();
      if (moved) persistOrder(reorderedIds(id, beforeId), id);
    });
    root.addEventListener("pointercancel", (event) => {
      if (dragging?.pointerId === event.pointerId) clearDrag();
    });
    root.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && editing !== null && !busy && event.target.closest("#connection-form")) {
        event.preventDefault();
        U.$('#connection-form [data-action="cancel"]', rootEl).click();
        return;
      }
      const handle = event.target.closest("button[data-grab]");
      if (!handle || handle.disabled || busy || dragging || editing !== null || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const index = connections.findIndex((connection) => connection.id === handle.dataset.grab);
      if (index < 0) return;
      const before = event.key === "ArrowUp" ? connections[index - 1] : connections[index + 2];
      if (event.key === "ArrowUp" && !before) return;
      if (event.key === "ArrowDown" && index === connections.length - 1) return;
      persistOrder(reorderedIds(handle.dataset.grab, before?.id || null), handle.dataset.grab);
    });
    root.addEventListener("input", (event) => {
      if (event.target.matches?.("#connection-form [data-calc]")) syncRateFromReward();
      else if (event.target.matches?.('#connection-form [name="pointsPerUnit"]')) {
        U.$('#connection-form [name="rewardCost"]', rootEl).value = "";
        U.$('#connection-form [name="rewardWorth"]', rootEl).value = "";
      }
    });
    root.addEventListener("change", (event) => {
      if (event.target.matches?.('#connection-form [name="currency"]')) syncCurrencyLabels();
    });
    root.addEventListener("submit", (event) => {
      if (event.target.id !== "connection-form") return;
      event.preventDefault();
      const body = formValues();
      if (!body) return;
      void run(async () => {
        if (editing === "new") await context.api.addConnection(body);
        else await context.api.updateConnection(editing, body);
        location.reload();
      });
    });
    root.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button || busy || dragging) return;
      const { action, id } = button.dataset;
      if (editing !== null && ["arm-remove", "cancel-remove", "remove", "export"].includes(action)) return;
      if (action === "remove" && !U.confirmReady(armedAt)) return;
      const connection = connections.find((item) => item.id === id);
      if (action === "toggle-token") {
        const input = U.$("#connection-token", rootEl);
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.textContent = show ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(show));
        return;
      }
      if (action === "clear-points-value") {
        const form = U.$("#connection-form", rootEl);
        U.$('[name="currency"]', form).value = "";
        for (const name of ["rewardCost", "rewardWorth", "pointsPerUnit"]) U.$(`[name="${name}"]`, form).value = "";
        syncCurrencyLabels();
        return;
      }
      if (["arm-clear-token", "cancel-clear-token", "clear-token"].includes(action)) {
        const form = U.$("#connection-form", rootEl);
        const armBtn = U.$('[data-action="arm-clear-token"]', form);
        const confirmEl = U.$("[data-token-confirm]", form);
        if (action === "clear-token") {
          if (!U.confirmReady(armedAt)) return;
          const input = U.$("#connection-token", form);
          input.value = "";
          input.disabled = true;
          input.placeholder = "Token will be deleted on save";
          U.$('[name="clearToken"]', form).disabled = false;
          U.$('[data-action="toggle-token"]', form).disabled = true;
          U.$("#connection-token-hint", form).textContent = "The stored token is removed when you save changes.";
        }
        armedAt = action === "arm-clear-token" ? performance.now() : null;
        confirmEl.hidden = action !== "arm-clear-token";
        armBtn.hidden = action !== "cancel-clear-token";
        if (action === "cancel-clear-token") armBtn.focus();
        else if (action === "arm-clear-token") U.$('[data-action="cancel-clear-token"]', form).focus();
        return;
      }
      if (action === "arm-remove" || action === "cancel-remove") {
        armedRemove = action === "arm-remove" ? id : null;
        armedAt = armedRemove ? performance.now() : null;
        render();
        const next = action === "arm-remove" ? "cancel-remove" : "arm-remove";
        [...rootEl.querySelectorAll(`[data-action="${next}"]`)].find((b) => b.dataset.id === id)?.focus();
        return;
      }
      if (action === "add" || action === "edit" || action === "cancel") {
        armedRemove = null;
        armedAt = null;
        const previous = editing;
        editing = action === "add" ? "new" : action === "edit" ? id : null;
        render();
        if (editing !== null) U.$("#connection-form input:not([type=hidden])", rootEl)?.focus();
        else if (previous === "new") U.$('[data-action="add"]', rootEl)?.focus();
        else [...rootEl.querySelectorAll('[data-action="edit"]')].find((b) => b.dataset.id === previous)?.focus();
        return;
      }
      void run(async () => {
        if (action === "test-form") {
          const body = formValues();
          if (!body) return;
          if (editing !== "new") body.id = editing;
          const result = await context.api.testConnection(body);
          message(result.message, result.ok);
        } else if (action === "test" && connection) {
          const result = await context.api.testConnection({ id });
          message(`${connection.name}: ${result.message}`, result.ok);
        } else if (action === "toggle" && connection) {
          await context.api.updateConnection(id, { enabled: !connection.enabled });
          location.reload();
        } else if (action === "export" && connection) {
          const result = await context.api.exportConnection(id);
          message(`Export saved in the data directory as ${result.filename}. Automatic run settings are preserved.`, true);
        } else if (action === "remove" && connection) {
          armedRemove = null;
          armedAt = null;
          await context.api.removeConnection(id);
          location.reload();
        }
      });
    });
  },
  async refresh(ctx, { force = false } = {}) {
    if (editing !== null || dragging || (!force && (busy || rootEl.contains(document.activeElement)))) return;
    const sequence = ++refreshSequence;
    const next = (await ctx.api.connections()).connections || [];
    if (sequence !== refreshSequence || dragging || editing !== null || (!force && busy)) return;
    connections = next;
    render();
  },
};