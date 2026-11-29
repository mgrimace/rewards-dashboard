// Global email masking for screenshots: swaps email addresses in the DOM
// (text nodes, title/placeholder attributes) for stable ACCOUNT_n labels.
const KEY = "emailsHidden";
const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const ATTRS = ["title", "placeholder", "aria-label"];

// email (lower-cased) -> Map(serverId -> account index), fed by /api/accounts
// responses so labels match the ACCOUNT_n shown in the Accounts view.
const registry = new Map();
const originals = new WeakMap();
let hidden = localStorage.getItem(KEY) === "1";
let applying = false;
let getSelectedServer = () => "";
let refreshQueued = false;

export function registerAccounts(serverId, accounts) {
  let changed = false;
  for (const a of accounts || []) {
    if (!a?.email || !Number.isInteger(a.index)) continue;
    const k = a.email.trim().toLowerCase();
    if (!registry.has(k)) registry.set(k, new Map());
    const byServer = registry.get(k);
    if (byServer.get(serverId || "") !== a.index) { byServer.set(serverId || "", a.index); changed = true; }
  }
  if (changed && hidden && !refreshQueued) {
    refreshQueued = true;
    queueMicrotask(() => { refreshQueued = false; apply(); });
  }
}

function label(email, node) {
  const byServer = registry.get(email.trim().toLowerCase());
  if (!byServer) return "ACCOUNT_?";
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const ctx = el?.closest("[data-server-id]")?.dataset.serverId;
  for (const id of [ctx, getSelectedServer(), ""]) {
    if (id != null && byServer.has(id)) return `ACCOUNT_${byServer.get(id)}`;
  }
  const indexes = new Set(byServer.values());
  return indexes.size === 1 ? `ACCOUNT_${[...indexes][0]}` : "ACCOUNT_?";
}
const mask = (s, node) => s.replace(EMAIL_RE, (m) => label(m, node));

function maskNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (originals.has(node)) {
      if (node.data !== originals.get(node).masked) originals.delete(node);
      else return;
    }
    if (!EMAIL_RE.test(node.data)) { EMAIL_RE.lastIndex = 0; return; }
    EMAIL_RE.lastIndex = 0;
    const masked = mask(node.data, node);
    originals.set(node, { orig: node.data, masked });
    node.data = masked;
  } else if (node.nodeType === Node.ELEMENT_NODE) {
    if (/^(SCRIPT|STYLE|TEXTAREA)$/.test(node.tagName)) return;
    for (const a of ATTRS) {
      const v = node.getAttribute(a);
      if (v && /@/.test(v)) {
        const key = `data-orig-${a}`;
        if (!node.hasAttribute(key)) node.setAttribute(key, v);
        node.setAttribute(a, mask(v, node));
      }
    }
    node.childNodes.forEach(maskNode);
  }
}

function unmask(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const o = originals.get(n);
    if (o && n.data === o.masked) n.data = o.orig;
    originals.delete(n);
  }
  for (const a of ATTRS) {
    root.querySelectorAll(`[data-orig-${a}]`).forEach((el) => {
      el.setAttribute(a, el.getAttribute(`data-orig-${a}`));
      el.removeAttribute(`data-orig-${a}`);
    });
  }
}

function apply() {
  applying = true;
  unmask(document.body);
  if (hidden) maskNode(document.body);
  applying = false;
  const btn = document.getElementById("emailToggle");
  if (btn) {
    const text = hidden ? "Show email addresses" : "Hide email addresses";
    btn.setAttribute("aria-pressed", String(hidden));
    btn.setAttribute("aria-label", text);
    btn.title = text;
    btn.querySelector("i").className = `ph ${hidden ? "ph-eye-slash" : "ph-eye"}`;
  }
}

export function initEmailMask(selectedServer) {
  if (selectedServer) getSelectedServer = selectedServer;
  new MutationObserver((muts) => {
    if (!hidden || applying) return;
    applying = true;
    for (const m of muts) {
      if (m.type === "childList") m.addedNodes.forEach(maskNode);
      else maskNode(m.target);
    }
    applying = false;
  }).observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTRS,
  });
  document.getElementById("emailToggle")?.addEventListener("click", () => {
    hidden = !hidden;
    localStorage.setItem(KEY, hidden ? "1" : "0");
    apply();
  });
  apply();
}
