/* ROOTS Recruiting: Outlook-Add-in im Verfassen-Fenster.
 * Liest Bewerber live aus recruiting.applicants (RLS: can_access_tool('recruiting')),
 * schlaegt je Bewerber Absage oder Einladung zum Zweitgespraech vor und fuellt
 * An, Betreff und Text. Der Text kommt vor die Outlook-Signatur. Schreibt nichts in die DB. */
(function () {
  "use strict";

  const SB_URL = "https://csmguwcvzreefluhahyu.supabase.co";
  const SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNzbWd1d2N2enJlZWZsdWhhaHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5NjM0ODcsImV4cCI6MjA5MjUzOTQ4N30.Fiafx7XBaQZXUX3bKQIBH7znBHx3B51yL-bftOHsL4Q";
  const T = window.RootsRecruitingTexts;
  const esc = T.esc;
  const COLS = "id,session_id,full_name,first_name,last_name,email,position_applied,role_title,pipeline_status,recommendation_last,updated_at";
  const HIDDEN = new Set(["hired", "withdrawn"]);
  const STATUS = { new: "Neu", screening: "Screening", erst: "Erstgespräch", zweit: "Zweitgespräch", dritt: "Drittgespräch", offer: "Angebot", hired: "Eingestellt", rejected: "Abgelehnt", withdrawn: "Zurückgezogen" };
  const KIND_LABEL = { absage: "Absage", zweit: "Zweitgespräch" };

  const $ = (id) => document.getElementById(id);
  let storage;
  try { localStorage.setItem("roots-rec-probe", "1"); localStorage.removeItem("roots-rec-probe"); storage = localStorage; } catch { storage = undefined; }
  const sb = window.supabase.createClient(SB_URL, SB_ANON, {
    auth: { persistSession: !!storage, autoRefreshToken: true, detectSessionInUrl: false, storage, storageKey: "roots-rec-outlook" },
  });
  const rec = () => sb.schema("recruiting");

  const st = { view: /view=termine/.test(location.search) ? "termine" : "bewerber", slots: [], picked: [], slotsLoaded: false, rows: [], erstDatum: {}, inserted: new Set(), busyKey: null, animate: true, loaded: false };
  $("year").textContent = String(new Date().getFullYear());

  function toast(text, tone = "") {
    const icon = tone === "ok" ? "fa-circle-check" : tone === "err" ? "fa-circle-exclamation" : "fa-circle-info";
    const el = document.createElement("div");
    el.className = "toast" + (tone ? " " + tone : "");
    el.innerHTML = `<i class="fa-solid ${icon}"></i><span>${esc(text)}</span>`;
    $("toasts").appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, tone === "err" ? 6000 : 3500);
  }
  function call(fn, ...args) {
    return new Promise((resolve, reject) => {
      fn(...args, (r) => (r.status === Office.AsyncResultStatus.Succeeded ? resolve(r.value) : reject(new Error(r.error?.message || "Outlook hat die Aktion abgelehnt"))));
    });
  }
  const unwrap = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  const nameOf = (a) => [a.first_name, a.last_name].filter((s) => String(s || "").trim()).join(" ") || a.full_name || "";
  const positionOf = (a) => a.position_applied || a.role_title || "";

  /** Vorschlag aus Empfehlung und Pipeline-Status. */
  function suggest(a) {
    const r = a.recommendation_last || "";
    if (a.pipeline_status === "rejected" || r === "Nicht passend" || r === "Nicht einstellen") return "absage";
    if (r === "Zum Zweitgespräch einladen" || a.pipeline_status === "zweit") return "zweit";
    return null;
  }

  /* ----------------------------------------------------------- Ansichten --- */
  function showLogin(err = "") {
    if (st.view !== "bewerber") return;
    $("app").hidden = true;
    $("reload").hidden = true;
    $("foot-actions").hidden = true;
    $("login").hidden = false;
    $("login-err").hidden = !err;
    $("login-err").innerHTML = err ? `<i class="fa-solid fa-circle-exclamation"></i>${esc(err)}` : "";
    const user = Office.context?.mailbox?.userProfile?.emailAddress;
    if (user && !$("email").value) $("email").value = user;
    ($("email").value ? $("password") : $("email")).focus();
  }

  async function load() {
    if (st.view !== "bewerber") return;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return showLogin();
    $("login").hidden = true;
    $("app").hidden = false;
    $("reload").hidden = false;
    $("foot-actions").hidden = false;
    $("who").textContent = session.user.email;
    $("reload").classList.add("spin");
    if (!st.loaded) $("lists").innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
    try {
      const [rows, interviews] = await Promise.all([
        rec().from("applicants").select(COLS).order("updated_at", { ascending: false }).limit(500).then(unwrap),
        rec().from("interviews").select("session_id,datum:erst->meta->>datum").limit(1000).then(unwrap),
      ]);
      st.rows = (rows || []).filter((a) => !HIDDEN.has(a.pipeline_status));
      st.erstDatum = Object.fromEntries((interviews || []).filter((i) => i.session_id && i.datum).map((i) => [i.session_id, i.datum]));
      st.loaded = true;
      if (!rows?.length) {
        $("lists").innerHTML = '<div class="empty"><i class="fa-solid fa-lock"></i>Kein Zugriff auf das Recruiting-Tool</div>';
        return;
      }
    } catch (e) {
      if (/JWT|token/i.test(e.message)) { await sb.auth.signOut(); return showLogin(); }
      $("lists").innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i>${esc(e.message)}</div>`;
      return;
    } finally {
      $("reload").classList.remove("spin");
    }
    st.animate = true;
    render();
  }

  const delay = (i) => (st.animate ? ` style="animation-delay:${Math.min(i, 12) * 40}ms"` : ' style="animation-duration:0s"');

  function card(a, i) {
    const sug = suggest(a);
    const btn = (kind) => {
      const key = a.id + ":" + kind, done = st.inserted.has(key), busy = st.busyKey === key;
      const icon = done ? "fa-check" : busy ? "fa-circle-notch fa-spin" : kind === "absage" ? "fa-xmark" : "fa-calendar-plus";
      return `<button type="button" class="act${kind === "absage" ? " no" : ""}${sug === kind ? " sug" : ""}${done ? " done" : ""}" data-id="${esc(a.id)}" data-kind="${kind}"${st.busyKey ? " disabled" : ""}><i class="fa-solid ${icon}"></i>${KIND_LABEL[kind]}</button>`;
    };
    const erst = a.session_id && st.erstDatum[a.session_id];
    return `<div class="item"${delay(i)}>
      <span class="ic${sug === "absage" ? " no" : ""}"><i class="fa-solid ${sug === "absage" ? "fa-user-xmark" : sug === "zweit" ? "fa-user-check" : "fa-user"}"></i></span>
      <span>
        <span class="row"><span class="subject">${esc(nameOf(a) || "Ohne Namen")}</span><span class="tag tag-std">${esc(STATUS[a.pipeline_status] || a.pipeline_status || "Neu")}</span></span>
        ${positionOf(a) ? `<span class="cust">${esc(positionOf(a))}</span>` : ""}
        <span class="meta">${a.email ? `<span><i class="fa-regular fa-envelope"></i>${esc(a.email)}</span>` : '<span class="tag tag-bad">Keine E-Mail</span>'}${erst ? `<span><i class="fa-regular fa-calendar"></i>Erstgespräch ${esc(T.fmtDate(erst))}</span>` : ""}</span>
        <span class="acts">${btn("zweit")}${btn("absage")}</span>
      </span>
    </div>`;
  }

  function render() {
    if (!st.loaded) return;
    const q = $("search").value.trim().toLowerCase();
    const rows = st.rows.filter((a) => !q || [nameOf(a), a.email, positionOf(a)].some((v) => String(v || "").toLowerCase().includes(q)));
    const groups = [
      ["zweit", "Empfohlen: Zweitgespräch", "fa-user-check"],
      ["absage", "Empfohlen: Absage", "fa-user-xmark"],
      [null, "Weitere Bewerber", "fa-users"],
    ];
    let i = 0;
    const html = groups.map(([kind, title, icon]) => {
      const list = rows.filter((a) => suggest(a) === kind);
      if (!list.length) return "";
      return `<div class="sec"><i class="fa-solid ${icon}"></i>${esc(title)}<span class="count">${list.length}</span></div><div class="list">${list.map((a) => card(a, i++)).join("")}</div>`;
    }).join("");
    $("lists").innerHTML = html || `<div class="empty"><i class="fa-solid ${q ? "fa-magnifying-glass" : "fa-inbox"}"></i>${q ? "Keine Treffer" : "Keine offenen Bewerber"}</div>`;
    st.animate = false;
  }

  /* ------------------------------------------------------------ Einfuegen --- */
  async function insert(id, kind) {
    const key = id + ":" + kind;
    if (st.busyKey) return;
    const a = st.rows.find((x) => x.id === id);
    if (!a) return;
    const item = Office.context?.mailbox?.item;
    if (!item || !item.to?.setAsync) return toast("Nur im Fenster einer neuen Nachricht verfügbar", "err");
    st.busyKey = key;
    render();
    try {
      const mail = T.build(kind, { name: nameOf(a), position: positionOf(a), erstdatum: a.session_id ? st.erstDatum[a.session_id] : "" });
      if (a.email) await call(item.to.setAsync.bind(item.to), [{ displayName: nameOf(a) || a.email, emailAddress: a.email }]);
      await call(item.subject.setAsync.bind(item.subject), mail.subject);
      await call(item.body.prependAsync.bind(item.body), mail.html, { coercionType: Office.CoercionType.Html });
      st.inserted.add(key);
      toast(a.email ? `${KIND_LABEL[kind]} für ${nameOf(a)} eingefügt` : `${KIND_LABEL[kind]} eingefügt · Empfänger fehlt`, a.email ? "ok" : "err");
    } catch (e) {
      toast(e.message || String(e), "err");
    } finally {
      st.busyKey = null;
      render();
    }
  }


  /* ------------------------------------------------------- Termine anbieten --- */
  const C = window.RootsRecruitingCalendar;
  const MAX_PICK = 3;
  const dayKey = (d) => d.toDateString();
  const slotKey = (s) => String(s.start.getTime());

  function setView(v) {
    st.view = v;
    $("tab-bew").classList.toggle("on", v === "bewerber");
    $("tab-term").classList.toggle("on", v === "termine");
    $("termine").hidden = v !== "termine";
    if (v === "termine") {
      $("login").hidden = true; $("app").hidden = true; $("foot-actions").hidden = true; $("reload").hidden = false;
      if (!st.slotsLoaded) loadSlots();
    } else {
      load().catch((e) => toast(e.message, "err"));
    }
  }

  async function loadSlots() {
    $("slots").innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
    $("pick").hidden = true;
    $("reload").classList.add("spin");
    try {
      st.slots = await C.freeSlots();
      st.slotsLoaded = true;
      const keep = new Set(st.slots.flatMap((d) => d.slots.map(slotKey)));
      st.picked = st.picked.filter((s) => keep.has(slotKey(s)));
      renderSlots();
    } catch (e) {
      $("slots").innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i>${esc(e.message || String(e))}</div>`;
    } finally {
      $("reload").classList.remove("spin");
    }
  }

  function renderSlots() {
    const full = st.picked.length >= MAX_PICK;
    const on = new Set(st.picked.map(slotKey));
    $("slots").innerHTML = st.slots.length
      ? st.slots.map((d) => `<div class="day">
          <div class="sec"><i class="fa-regular fa-calendar"></i>${esc(T.WD[d.day.getDay()])}, ${esc(d.day.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }))}<span class="count">${d.slots.length}</span></div>
          <div class="chips">${d.slots.map((s) => {
            const k = slotKey(s), sel = on.has(k);
            return `<button type="button" class="chip${sel ? " on" : ""}" data-slot="${k}"${!sel && full ? " disabled" : ""}>${esc(T.hm(s.start))}</button>`;
          }).join("")}</div>
        </div>`).join("")
      : `<div class="empty"><i class="fa-regular fa-calendar-xmark"></i>Keine freie Stunde in den nächsten ${C.CFG.days} Arbeitstagen</div>`;
    $("pick").hidden = !st.slots.length;
    const n = st.picked.length;
    $("picked").innerHTML = n ? st.picked.slice().sort((a, b) => a.start - b.start).map((s) => esc(T.slotLabel(s))).join("<br>") : `Bis zu ${MAX_PICK} Termine`;
    $("block").disabled = !n || st.busyKey === "block";
    $("block-label").textContent = n ? `${n} ${n === 1 ? "Termin" : "Termine"} blocken und einfügen` : "Termine wählen";
  }

  function toggleSlot(k) {
    const i = st.picked.findIndex((s) => slotKey(s) === k);
    if (i >= 0) st.picked.splice(i, 1);
    else if (st.picked.length < MAX_PICK) {
      const s = st.slots.flatMap((d) => d.slots).find((x) => slotKey(x) === k);
      if (s) st.picked.push(s);
    }
    renderSlots();
  }

  /** Erster Empfaenger als Name, wenn er nach einem Namen aussieht. */
  async function recipientName(item) {
    try {
      const to = await call(item.to.getAsync.bind(item.to));
      const n = String(to?.[0]?.displayName || "").trim();
      return n && !n.includes("@") ? n : "";
    } catch (_) { return ""; }
  }

  async function blockAndInsert() {
    const item = Office.context?.mailbox?.item;
    if (!item || !item.body?.prependAsync) return toast("Nur im Fenster einer neuen Nachricht verfügbar", "err");
    const slots = st.picked.slice().sort((a, b) => a.start - b.start);
    if (!slots.length || st.busyKey) return;
    st.busyKey = "block";
    $("block").disabled = true;
    $("block-label").textContent = "Blocker werden angelegt";
    const name = await recipientName(item);
    const label = "Blocker Erstgespräch" + (name ? " " + name : "");
    let made = 0;
    try {
      for (const s of slots) { await C.createBlocker(s, label); made++; }
      const mail = T.build("einladung", { name, slots });
      const subj = await call(item.subject.getAsync.bind(item.subject));
      if (!String(subj || "").trim()) await call(item.subject.setAsync.bind(item.subject), mail.subject);
      await call(item.body.prependAsync.bind(item.body), mail.html, { coercionType: Office.CoercionType.Html });
      toast(`${made} Blocker angelegt, Termine eingefügt`, "ok");
      st.picked = [];
      st.busyKey = null;
      loadSlots();
    } catch (e) {
      toast((made ? `${made} von ${slots.length} Blockern angelegt. ` : "") + (e.message || String(e)), "err");
      st.busyKey = null;
      if (made) loadSlots(); else renderSlots();
    }
  }

  $("slots").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-slot]");
    if (b && !b.disabled) toggleSlot(b.dataset.slot);
  });
  $("block").addEventListener("click", blockAndInsert);
  $("tab-bew").addEventListener("click", () => setView("bewerber"));
  $("tab-term").addEventListener("click", () => setView("termine"));

  /* ------------------------------------------------------------ Ereignisse --- */
  $("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("login").querySelector("button[type=submit]");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>Anmelden';
    const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i>Anmelden';
    $("password").value = "";
    if (error) return showLogin(/invalid/i.test(error.message) ? "E-Mail oder Passwort falsch" : error.message);
    load();
  });
  $("lists").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-kind]");
    if (b && !b.disabled) insert(b.dataset.id, b.dataset.kind);
  });
  $("search").addEventListener("input", render);
  $("reload").addEventListener("click", () => (st.view === "termine" ? loadSlots() : load()));
  $("logout").addEventListener("click", async () => { await sb.auth.signOut(); st.loaded = false; showLogin(); });

  Office.onReady(() => setView(st.view));
})();
