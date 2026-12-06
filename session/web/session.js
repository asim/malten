"use strict";

const el = id => document.getElementById(id);
const roomReply = replyComposer(el("reply-draft"), el("message"));
const params = new URLSearchParams(location.search);
let room = params.get("room") || "";
let invite = new URLSearchParams(location.hash.slice(1)).get("invite");
const inviteKey = "malten-invite-" + room;
if (invite && room) {
  sessionStorage.setItem(inviteKey, invite);
  history.replaceState(null, "", location.pathname + location.search);
} else if (room) {
  invite = sessionStorage.getItem(inviteKey);
}
let current;
let busy = false;
let loading = false;
let expiryTimer;
let lastInvites;
let lastMessages;

function errorMessage(text = "") {
  el("error").textContent = text;
  el("error").hidden = !text;
}

async function request(path, data) {
  const options = data ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)} : {};
  const response = await fetch("/session/" + path, {cache: "no-store", ...options});
  if (response.status === 204) return null;
  if (!response.ok) {
    const error = new Error((await response.text()).trim() || "Couldn’t load this private session.");
    error.status = response.status;
    error.posted = response.headers.get("X-Malten-Posted") === "1";
    throw error;
  }
  return response.json();
}

function button(text, handler) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "secondary";
  node.textContent = text;
  node.onclick = handler;
  return node;
}

function showInvites(invites) {
  const key = JSON.stringify(invites);
  if (key === lastInvites) return;
  lastInvites = key;
  el("guests").hidden = !invites.length;
  el("seats").replaceChildren(...invites.map((token, i) => {
    const li = document.createElement("li");
    li.textContent = "Guest " + (i + 1) + (token ? "" : " · Joined");
    if (token) {
      const url = new URL("/session", location.origin);
      url.searchParams.set("room", room);
      url.hash = new URLSearchParams({invite: token});
      const copy = button("Copy invite", async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          copy.textContent = "Copied";
        } catch {
          let input = li.querySelector("input");
          if (!input) { input = document.createElement("input"); input.readOnly = true; input.setAttribute("aria-label", "Guest invite link"); li.append(input); }
          input.value = url.href;
          input.select();
        }
      });
      li.append(copy);
    }
    return li;
  }));
}

function highlightRoomMessage() {
  const list = el("messages");
  list.querySelector(".linked-message")?.classList.remove("linked-message");
  if (location.hash.startsWith("#message-")) {
    const target = el(location.hash.slice(1));
    if (target?.parentElement === list) target.classList.add("linked-message");
  }
}

function showMessages(messages) {
  const key = JSON.stringify(messages);
  if (key === lastMessages) return;
  lastMessages = key;
  const byID = new Map(messages.map(m => [m.id, m]));
  if (roomReply.parent && !byID.has(roomReply.parent)) roomReply.unavailable();
  const quote = m => m && ({text: m.text, author: m.author, expires: current.ends_at * 1000});
  el("messages").replaceChildren(...messages.map(m => {
    const li = document.createElement("li");
    const name = m.author === "Malten" ? maltenProfileLink(m.author) : document.createElement("strong");
    name.textContent = m.author;
    const time = document.createElement("time");
    const at = new Date(m.created * 1000);
    time.dateTime = at.toISOString();
    time.textContent = at.toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    const text = document.createElement(m.html && m.author === "Malten" ? "div" : "p");
    if (m.html && m.author === "Malten") {
      // The server renders agent Markdown with raw HTML and unsafe URLs disabled.
      text.className = "agent-reply";
      text.innerHTML = m.html;
    } else { text.textContent = m.text; }
    linkMaltenMentions(text);
    li.id = "message-" + m.id;
    li.append(name, time);
    if (m.parent) {
      const preview = replyQuote(quote(byID.get(m.parent)), m.parent, "#message-" + m.parent);
      if (preview) li.append(preview);
    }
    li.append(text, replyButton(() => roomReply.select(m.id, quote(m))));
    return li;
  }));
  highlightRoomMessage();
}

function render(data) {
  current = data;
  room = data.room;
  const active = data.status === "active";
  const paid = data.status === "paid";
  const pending = data.status === "pending";
  const unconfirmed = data.status === "unconfirmed";
  const end = new Date((data.ends_at || 0) * 1000);
  el("invitation").hidden = el("home").hidden = true;
  el("room").hidden = false;
  el("title").textContent = "Private session";
  const states = {
    unconfirmed: "Your booking is saved in this browser. Check again to get the price.",
    pending: "Awaiting payment. Return here after checkout to confirm your booking.",
    paid: data.host ? "Payment confirmed. Start when everyone is ready." : "Your place is saved. The host will start the reflection.",
    active: "This private session ends at " + end.toLocaleTimeString([], {hour: "2-digit", minute: "2-digit", timeZoneName: "short"}) + ".",
    expired: "This private session has ended."
  };
  el("status").textContent = states[data.status];
  el("quote").hidden = !(data.host && data.amount && (pending || paid));
  if (!el("quote").hidden) {
    const price = new Intl.NumberFormat(undefined, {style: "currency", currency: data.currency});
    el("quote").textContent = data.minutes + " minutes · " + data.participants + (data.participants === 1 ? " place" : " places") +
      " at " + price.format(data.amount / data.participants / 100) + " each · " + price.format(data.amount / 100) + " total";
  }
  el("checkout").hidden = !data.checkout;
  if (data.checkout) el("checkout").href = data.checkout;
  else el("checkout").removeAttribute("href");
  el("refresh").hidden = !(data.host && (pending || unconfirmed));
  el("refresh").textContent = unconfirmed ? "Get price" : "Check payment";
  el("start").hidden = !(data.host && paid);
  el("chat").hidden = !active;
  if (!active) {
    el("message").value = "";
    roomReply.clear();
  }
  showInvites(data.invites || []);
  showMessages(active ? (data.messages || []) : []);
  clearTimeout(expiryTimer);
  if (active) {
    const delay = Math.max(0, (data.ends_at - data.now) * 1000);
    expiryTimer = setTimeout(() => render({...data, status: "expired", invites: [], messages: []}), delay);
  }
}

function selectRoom(data) {
  const target = location.hash.startsWith("#message-") ? location.hash : "";
  history.replaceState(null, "", "/session?" + new URLSearchParams({room: data.room}) + target);
  render(data);
  if (target) document.getElementById(target.slice(1))?.scrollIntoView({block: "center"});
}

async function act(task) {
  if (busy) return;
  busy = true;
  document.querySelectorAll("form button, #claim, #refresh, #start").forEach(b => b.disabled = true);
  errorMessage();
  try { await task(); }
  catch (error) { errorMessage(error.message); }
  finally {
    busy = false;
    document.querySelectorAll("form button, #claim, #refresh, #start").forEach(b => b.disabled = false);
  }
}

el("book").onsubmit = event => {
  event.preventDefault();
  act(async () => {
    const participants = Number(el("places").value);
    const key = "malten-checkout-" + participants;
    const ref = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, ref);
    const data = await request("book", {room: ref, participants});
    sessionStorage.removeItem(key);
    selectRoom(data);
  });
};
el("refresh").onclick = () => act(async () => render(await request("refresh", {room})));
el("start").onclick = () => act(async () => render(await request("start", {room})));
el("claim").onclick = () => act(async () => {
  const data = await request("claim", {room, invite});
  sessionStorage.removeItem(inviteKey);
  invite = null;
  selectRoom(data);
});
el("compose").onsubmit = event => {
  event.preventDefault();
  const ask = event.submitter?.value === "ask";
  act(async () => {
    const text = el("message").value.trim();
    if (!text) return;
    if (new TextEncoder().encode(text).length > 4096) throw new Error("Write a message of up to 4,096 UTF-8 bytes.");
    const parent = roomReply.parent;
    function clearSentDraft() {
      if (el("message").value.trim() === text && roomReply.parent === parent) {
        el("message").value = "";
        roomReply.clear();
      }
    }
    try {
      const data = await request("post", {room, text, ask, parent});
      clearSentDraft();
      render(data);
    } catch (error) {
      if (error.posted) clearSentDraft();
      throw error;
    }
  });
};

async function load() {
  const returned = params.get("session");
  if (room && invite) {
    el("title").textContent = "Join a private session";
    el("status").textContent = "Claim your place in this browser. You can return here until the reflection ends.";
    el("invitation").hidden = false;
    return;
  }
  if (returned || room) {
    const data = returned ? await request("return", {payment: returned}) : await request("state?" + new URLSearchParams({room}));
    selectRoom(data);
    if (!returned && data.host && ["paid", "pending", "unconfirmed"].includes(data.status)) {
      render(await request("refresh", {room}));
    }
    return;
  }
  const data = await request("state");
  el("status").textContent = data.available ? "Reserve a private room for yourself or a group. The price is per person. Your time starts when you choose Start reflection." : "Booking is currently unavailable.";
  el("home").hidden = false;
  el("book").hidden = !data.available;
  el("your-bookings").hidden = !data.rooms?.length;
  for (const b of data.rooms || []) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "/session?" + new URLSearchParams({room: b.room});
    a.textContent = (b.host ? "Hosting" : "Guest") + " · " + b.participants + (b.participants === 1 ? " place" : " places") + " · " + b.status;
    li.append(a);
    el("bookings").append(li);
  }
}
async function poll() {
  if (loading || busy || document.hidden || !room || !["active", "paid"].includes(current?.status)) return;
  loading = true;
  const previous = current;
  try {
    const data = await request("state?" + new URLSearchParams({room, since: previous.revision}));
    if (data && previous === current && !busy) { errorMessage(); render(data); }
  } catch (error) {
    if (error.status === 404) render({...previous, status: "expired", invites: [], messages: []});
    else errorMessage(error.message);
  } finally { loading = false; }
}
load().catch(error => { if (!current) el("status").textContent = ""; errorMessage(error.message); });
setInterval(poll, 5000);
document.addEventListener("visibilitychange", poll);
window.addEventListener("hashchange", highlightRoomMessage);
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
