/* ROOTS Recruiting: Outlook-Add-in (Lesen und Verfassen).
 * 1. Erkennt den Bewerber aus der geoeffneten Mail (Absender, Empfaenger oder Mailtext).
 * 2. Findet ihn in recruiting.applicants oder legt ihn nach Bestaetigung an.
 * 3. Bietet die Vorlagen aus dem Leitfaden "Bewerberkommunikation" an und oeffnet die
 *    Antwort (Lesen) bzw. fuellt die Nachricht (Verfassen). Fuehrt optional den Status mit.
 * Rechte: Lesen can_access_tool('recruiting'), Anlegen/Aendern can_edit_tool('recruiting'). */
(function () {
  "use strict";

  const SB_URL = "https://csmguwcvzreefluhahyu.supabase.co";
  const SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNzbWd1d2N2enJlZWZsdWhhaHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5NjM0ODcsImV4cCI6MjA5MjUzOTQ4N30.Fiafx7XBaQZXUX3bKQIBH7znBHx3B51yL-bftOHsL4Q";
  const T = window.RootsRecruitingTexts;
  const esc = T.esc;
  const COLS = "id,session_id,full_name,first_name,last_name,email,position_applied,role_title,pipeline_status,recommendation_last,weighted_score,updated_at";
  const STATUS = { new: "Neu", screening: "Screening", erst: "Erstgespräch", zweit: "Zweitgespräch", dritt: "Drittgespräch", offer: "Angebot", hired: "Eingestellt", rejected: "Abgelehnt", withdrawn: "Zurückgezogen" };
  const POSITION_DEFAULT = "Junior Marketing Consultant";
  /* Status nach dem Oeffnen der Vorlage, nur vorwaerts (Absage immer) */
  const NEXT_STATUS = { ansprache: "screening", erst: "erst", zweit: "zweit", absage: "rejected", absage_kurz: "rejected", absage_zweit: "rejected" };
  const ORDER = ["new", "screening", "erst", "zweit", "dritt", "offer", "hired"];
  const NO = new Set(["absage", "absage_kurz", "absage_zweit"]);
  const GROUPS = [
    { title: "Organisatorisch", icon: "fa-building", kinds: ["ansprache"] },
    { title: "Einladungen", icon: "fa-calendar-check", kinds: ["erst", "zweit"] },
    { title: "Absagen", icon: "fa-circle-xmark", kinds: ["absage_kurz", "absage", "absage_zweit"] },
  ];
  const GROUP_OF = { ansprache: "", erst: "Einladung", zweit: "Einladung", absage_kurz: "Absage", absage: "Absage", absage_zweit: "Absage" };
  const fullLabel = (k) => [GROUP_OF[k], T.label(k)].filter(Boolean).join(" ").replace("Absage Nach", "Absage nach");
  const KIND_ICON = {
    ansprache: "fa-building-user",
    erst: "fa-handshake",
    zweit: "fa-people-group",
    absage_kurz: "fa-envelope-open-text",
    absage: "fa-handshake-slash",
    absage_zweit: "fa-users-slash",
  };
  const PLATFORM = /(stepstone|linkedin|indeed|xing|join\.com|personio|softgarden|workday|greenhouse|recruitee|smartrecruiters|kununu|absolventa|jobware|monster)/i;
  const NOREPLY = /^(no-?reply|noreply|donotreply|jobs?|bewerbung(en)?|karriere|careers?|notifications?|info|mailer)$/i;
  const OWN_DOMAIN = /@roots-consultants\.(com|de)$/i;

  const $ = (id) => document.getElementById(id);
  let storage;
  try { localStorage.setItem("roots-rec-probe", "1"); localStorage.removeItem("roots-rec-probe"); storage = localStorage; } catch { storage = undefined; }
  const sb = window.supabase.createClient(SB_URL, SB_ANON, {
    auth: { persistSession: !!storage, autoRefreshToken: true, detectSessionInUrl: false, storage, storageKey: "roots-rec-outlook" },
  });
  const rec = () => sb.schema("recruiting");

  const st = {
    mode: "read", rows: [], erstDatum: {}, uid: null,
    detected: null,   // {first, last, email, source}
    person: null,     // Bewerberzeile aus der DB
    form: null,       // {mode:"new"|"edit", values}
    sent: new Set(), busy: null,
  };
  $("year").textContent = String(new Date().getFullYear());

  /* ---------------------------------------------------------------- Hilfen --- */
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
  const low = (s) => String(s || "").trim().toLowerCase();
  const nameOf = (a) => [a.first_name, a.last_name].filter((s) => String(s || "").trim()).join(" ") || a.full_name || "";
  const firstOf = (a) => String(a.first_name || "").trim() || String(a.full_name || "").trim().split(/\s+/)[0] || "";
  const positionOf = (a) => a.position_applied || a.role_title || "";
  const initials = (n) => String(n || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim());
  const today = () => new Date().toISOString().slice(0, 10);

  /* ------------------------------------------------------------- Erkennung --- */
  /** "Weber, Lea" / "Lea Weber via LinkedIn" / "Lea Weber (Bewerbung)" -> {first, last} */
  function splitName(raw) {
    const n = String(raw || "").replace(/["']/g, "").replace(/\s+via\s+.*$/i, "").replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim();
    if (!n || n.includes("@")) return { first: "", last: "" };
    if (n.includes(",")) { const [l, f] = n.split(",").map((x) => x.trim()); return { first: f || "", last: l || "" }; }
    const parts = n.split(" ");
    if (parts.length === 1) return { first: parts[0], last: "" };
    return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
  }

  const looksLikeService = (addr) => {
    const a = low(addr);
    return !a || OWN_DOMAIN.test(a) || PLATFORM.test(a) || NOREPLY.test(a.split("@")[0]);
  };

  /** Bewerber im Mailtext: weitergeleitete Mail oder Jobportal-Formular. */
  function fromBody(text, skip) {
    const t = String(text || "");
    const fwd = /(?:^|\n)\s*(?:Von|From)\s*:\s*"?([^"<\n]*?)"?\s*<([^>\s]+@[^>\s]+)>/i.exec(t);
    if (fwd && !looksLikeService(fwd[2])) return { ...splitName(fwd[1]), email: fwd[2].trim(), source: "weitergeleiteter Mail" };
    const mails = [...t.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map((m) => m[0]).filter((m) => !looksLikeService(m) && low(m) !== low(skip));
    const vn = /Vorname\s*:\s*([^\n]+)/i.exec(t), nn = /Nachname\s*:\s*([^\n]+)/i.exec(t);
    const full = /(?:^|\n)\s*(?:Name|Bewerber(?:in)?|Kandidat(?:in)?)\s*:\s*([^\n]+)/i.exec(t);
    const name = vn || nn ? { first: (vn?.[1] || "").trim(), last: (nn?.[1] || "").trim() } : full ? splitName(full[1]) : { first: "", last: "" };
    if (!mails.length && !name.first && !name.last) return null;
    return { ...name, email: mails[0] || "", source: "Mailtext" };
  }

  async function detect() {
    const item = Office.context.mailbox.item;
    st.mode = item.to?.setAsync ? "compose" : "read";
    let who = null;
    if (st.mode === "read") {
      const f = item.from || item.sender || {};
      if (!looksLikeService(f.emailAddress)) who = { ...splitName(f.displayName), email: f.emailAddress || "", source: "Absender" };
      if (!who || !who.first || !who.last) {
        let body = "";
        try { body = await call(item.body.getAsync.bind(item.body), Office.CoercionType.Text); } catch (_) { /* ohne Text */ }
        const b = fromBody(body, f.emailAddress);
        if (b) who = who ? { ...who, first: who.first || b.first, last: who.last || b.last } : b;
      }
    } else {
      try {
        const to = await call(item.to.getAsync.bind(item.to));
        const r = (to || []).find((x) => !OWN_DOMAIN.test(x.emailAddress || ""));
        if (r) who = { ...splitName(r.displayName), email: r.emailAddress || "", source: "Empfänger" };
      } catch (_) { /* leer */ }
    }
    st.detected = who;
  }

  function match(d) {
    if (!d) return null;
    if (d.email) { const m = st.rows.find((a) => low(a.email) === low(d.email)); if (m) return m; }
    if (d.first && d.last) {
      const full = low(`${d.first} ${d.last}`);
      return st.rows.find((a) => low(nameOf(a)) === full || low(a.full_name) === full) || null;
    }
    return null;
  }

  /* --------------------------------------------------------------- Laden --- */
  function showLogin(err = "") {
    $("app").hidden = true; $("reload").hidden = true; $("foot-actions").hidden = true;
    $("login").hidden = false;
    $("login-err").hidden = !err;
    $("login-err").innerHTML = err ? `<i class="fa-solid fa-circle-exclamation"></i>${esc(err)}` : "";
    const user = Office.context?.mailbox?.userProfile?.emailAddress;
    if (user && !$("email").value) $("email").value = user;
    ($("email").value ? $("password") : $("email")).focus();
  }

  async function load() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return showLogin();
    st.uid = session.user.id;
    sb.realtime.setAuth(session.access_token);
    subscribe();
    st.profileP = loadProfileBookings();
    $("login").hidden = true; $("app").hidden = false; $("reload").hidden = false; $("foot-actions").hidden = false;
    $("who").textContent = session.user.email;
    $("reload").classList.add("spin");
    $("person").innerHTML = '<div class="skel"></div>';
    try {
      const [rows, interviews] = await Promise.all([
        rec().from("applicants").select(COLS).order("updated_at", { ascending: false }).limit(1000).then(unwrap),
        rec().from("interviews").select("session_id,recommendation,weighted_overall,datum:erst->meta->>datum,reco_erst:erst->>recommendation,reco_zweit:zweit->>recommendation").limit(2000).then(unwrap),
        detect(),
      ]);
      st.rows = rows || [];
      st.iv = Object.fromEntries((interviews || []).filter((i) => i.session_id).map((i) => [i.session_id, i]));
      st.erstDatum = Object.fromEntries((interviews || []).filter((i) => i.session_id && i.datum).map((i) => [i.session_id, i.datum]));
    } catch (e) {
      if (/JWT|token/i.test(e.message)) { await sb.auth.signOut(); return showLogin(); }
      $("person").innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i>${esc(e.message)}</div>`;
      return;
    } finally {
      $("reload").classList.remove("spin");
    }
    st.person = match(st.detected);
    st.form = st.person ? null : st.detected ? { mode: "new", values: fromDetected(st.detected) } : null;
    st.sent.clear();
    renderPerson(); renderSteps();
  }

  const fromDetected = (d) => ({ first: d.first || "", last: d.last || "", email: d.email || "", position: POSITION_DEFAULT, source: d.source, orig: { first: d.first || "", last: d.last || "", email: d.email || "" } });
  const blank = () => ({ first: "", last: "", email: "", position: POSITION_DEFAULT });

  /* Empfehlung und Score aus dem Gespräch, Bewerberzeile nur als Rückfall. */
  const recOf = (a) => { const i = a?.session_id && st.iv?.[a.session_id]; return (i && (i.reco_zweit || i.reco_erst || i.recommendation)) || a?.recommendation_last || ""; };
  const scoreOf = (a) => {
    const v = (a?.session_id && st.iv?.[a.session_id]?.weighted_overall) ?? a?.weighted_score;
    const n = v == null || v === "" ? NaN : Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  /* ------------------------------------------------------------ Bewerber --- */
  function lockSteps() { /* Antwortoptionen sind immer nutzbar */ }

  function renderPerson() {
    const box = $("person");
    if (st.form) {
      const v = st.form.values, isNew = st.form.mode === "new";
      const ch = (k) => (v.orig && String(v.orig[k] ?? "") !== String(v[k] ?? "") ? "changed" : "");
      box.innerHTML = `<form class="who-card" id="pform" novalidate>
        <div class="who-top" style="margin-bottom:12px">
          <div class="avatar new" id="pf-av">${esc(initials(`${v.first} ${v.last}`))}</div>
          <div><div class="who-name">${isNew ? "Neuer Bewerber" : "Bewerber bearbeiten"}</div>
          <div class="who-tags" style="margin-top:4px">${isNew ? '<span class="tag tag-warn"><i class="fa-solid fa-circle-plus"></i>Noch nicht im Tool</span>' : ""}${v.source ? `<span class="tag tag-std"><i class="fa-solid fa-wand-magic-sparkles"></i>Aus ${esc(v.source)}</span>` : ""}</div></div>
        </div>
        <div class="grid2">
          <label class="field"><span class="flabel">Vorname</span><input name="first" value="${esc(v.first)}" class="${ch("first")}" autocomplete="off"></label>
          <label class="field"><span class="flabel">Nachname</span><input name="last" value="${esc(v.last)}" class="${ch("last")}" autocomplete="off"></label>
        </div>
        <label class="field"><span class="flabel">E-Mail</span><input name="email" type="email" value="${esc(v.email)}" class="${ch("email")}" autocomplete="off"></label>
        <label class="field"><span class="flabel">Position</span><input name="position" value="${esc(v.position)}" autocomplete="off"></label>
        <label class="confirm"><input type="checkbox" name="ok"><span>Name und E-Mail geprüft</span></label>
        <button class="btn-primary" type="submit" disabled><i class="fa-solid ${isNew ? "fa-user-plus" : "fa-floppy-disk"}"></i>${isNew ? "Im Recruiting-Tool anlegen" : "Speichern"}</button>
        <div class="who-acts" style="justify-content:center">${st.person ? '<button class="btn-ghost" type="button" data-act="cancel"><i class="fa-solid fa-xmark"></i>Abbrechen</button>' : ""}<button class="btn-ghost" type="button" data-act="pick"><i class="fa-solid fa-magnifying-glass"></i>Vorhandenen wählen</button></div>
      </form>`;
      const f = $("pform");
      const sync = () => {
        const ok = f.ok.checked && f.first.value.trim() && f.last.value.trim() && isEmail(f.email.value);
        f.querySelector("button[type=submit]").disabled = !ok || st.busy === "save";
      };
      f.addEventListener("input", (ev) => {
        const n = ev.target.name;
        if (n && n !== "ok") {
          v[n] = ev.target.value;
          if (v.orig && n in v.orig) ev.target.classList.toggle("changed", String(v.orig[n]) !== ev.target.value);
          f.ok.checked = false; // nach jeder Aenderung neu bestaetigen
          $("pf-av").textContent = initials(`${v.first} ${v.last}`);
        }
        sync();
      });
      f.addEventListener("change", sync);
      f.addEventListener("submit", (ev) => { ev.preventDefault(); if (!f.querySelector("button[type=submit]").disabled) savePerson(); });
      sync();
      lockSteps(true);
      return;
    }
    if (!st.person) {
      box.innerHTML = `<div class="who-card"><div class="empty" style="padding:6px 0 14px"><i class="fa-regular fa-user"></i>Kein Bewerber in dieser Mail erkannt</div>
        <button class="btn-primary" type="button" data-act="pick"><i class="fa-solid fa-magnifying-glass"></i>Bewerber wählen</button>
        <button class="btn-line" type="button" data-act="new"><i class="fa-solid fa-user-plus"></i>Neu anlegen</button></div>`;
      lockSteps(true);
      return;
    }
    const a = st.person, erst = a.session_id && st.erstDatum[a.session_id];
    const diff = st.detected?.email && a.email && low(st.detected.email) !== low(a.email);
    box.innerHTML = `<div class="who-card">
      <div class="who-top">
        <div class="avatar">${esc(initials(nameOf(a)))}</div>
        <div style="min-width:0"><div class="who-name">${esc(nameOf(a) || "Ohne Namen")}</div>
        <div class="who-sub">${a.email ? esc(a.email) : '<span class="tag tag-bad">Keine E-Mail</span>'}</div></div>
      </div>
      <div class="who-tags">
        <span class="tag tag-std">${esc(STATUS[a.pipeline_status] || a.pipeline_status || "Neu")}</span>
        ${positionOf(a) ? `<span class="tag tag-ok">${esc(positionOf(a))}</span>` : ""}
        ${erst ? `<span class="tag tag-ok"><i class="fa-regular fa-calendar"></i>Erstgespräch ${esc(T.fmtDate(erst))}</span>` : ""}
        ${scoreOf(a) != null ? `<span class="tag tag-ok"><i class="fa-solid fa-star"></i>Score ${scoreOf(a).toFixed(1).replace(".", ",")} / 5</span>` : ""}
        ${recOf(a) ? `<span class="tag tag-std">${esc(recOf(a))}</span>` : ""}
        ${diff ? `<span class="tag tag-warn">${st.mode === "compose" ? "Empfänger" : "Absender"} ${esc(st.detected.email)}</span>` : ""}
      </div>
      <div class="who-acts">
        <button class="btn-ghost" type="button" data-act="edit"><i class="fa-solid fa-pen"></i>Bearbeiten</button>
        <button class="btn-ghost" type="button" data-act="pick"><i class="fa-solid fa-arrow-right-arrow-left"></i>Anderer Bewerber</button>
      </div>
    </div>`;
    lockSteps(!a.email);
  }

  async function savePerson() {
    const v = st.form.values, isNew = st.form.mode === "new";
    const first = v.first.trim(), last = v.last.trim(), email = v.email.trim(), position = v.position.trim() || POSITION_DEFAULT;
    if (isNew) {
      const dup = st.rows.find((a) => low(a.email) === low(email));
      if (dup) { st.person = dup; st.form = null; renderPerson(); renderSteps(); return toast("Bewerber war schon im Tool", "ok"); }
    }
    st.busy = "save";
    const btn = $("pform").querySelector("button[type=submit]");
    btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>Speichern';
    const payload = { first_name: first, last_name: last, full_name: `${first} ${last}`, email, position_applied: position, updated_by: st.uid };
    try {
      let row;
      if (isNew) {
        row = await rec().from("applicants").insert({ ...payload, role_title: position, application_source: "E-Mail", application_date: today(), pipeline_status: "new", created_by: st.uid }).select(COLS).single().then(unwrap);
        st.rows.unshift(row);
      } else {
        row = await rec().from("applicants").update(payload).eq("id", st.person.id).select(COLS).single().then(unwrap);
        st.rows = st.rows.map((a) => (a.id === row.id ? row : a));
      }
      st.person = row; st.form = null;
      toast(isNew ? `${first} ${last} im Recruiting-Tool angelegt` : "Gespeichert", "ok");
    } catch (e) {
      st.busy = null;
      toast(/row-level|permission|0 rows|coerce/i.test(e.message) ? "Keine Schreibrechte im Recruiting-Tool" : e.message, "err");
      renderPerson();
      return;
    }
    st.busy = null;
    renderPerson(); renderSteps();
  }

  /* ------------------------------------------------------------- Schritte --- */
  function suggest(a) {
    if (!a) return null;
    const r = recOf(a), p = a.pipeline_status || "new";
    if (["rejected", "withdrawn", "hired", "offer"].includes(p)) return null;
    if (r === "Nicht einstellen" || (p === "zweit" && r === "Nicht passend")) return "absage_zweit";
    if (r === "Nicht passend") return "absage";
    if (r === "Zum Zweitgespräch einladen") return "zweit";
    if (p === "new") return "ansprache";
    if (p === "screening") return "erst";
    return null;
  }

  function renderSteps() {
    const sug = suggest(st.person);
    let i = 0;
    const groups = sug ? [{ title: "Vorschlag", icon: "fa-star", kinds: [sug] }, ...GROUPS.map((g) => ({ ...g, kinds: g.kinds.filter((k) => k !== sug) })).filter((g) => g.kinds.length)] : GROUPS;
    $("steps").innerHTML = groups.map((g) => `<div class="grp-title"><i class="fa-solid ${g.icon}"></i>${esc(g.title)}</div>` + g.kinds.map((k) => {
      const done = st.sent.has(k), busy = st.busy === k, no = NO.has(k);
      const cls = ["step", no ? "no" : "", k === sug ? "sug" : "", done ? "done" : ""].filter(Boolean).join(" ");
      const dot = `<i class="fa-solid ${done ? "fa-check" : KIND_ICON[k]}"></i>`;
      return `<div class="${cls}" style="animation-delay:${i++ * 45}ms">
        <span class="dot">${dot}</span>
        <span><span class="step-label">${esc(T.label(k))}</span>${k === sug ? '<span class="sug-tag">Vorschlag</span>' : ""}</span>
        <button class="go" type="button" data-kind="${k}" aria-label="${esc(fullLabel(k))} öffnen"${st.busy ? " disabled" : ""}><i class="fa-solid ${busy ? "fa-circle-notch fa-spin" : done ? "fa-rotate-right" : "fa-arrow-right"}"></i></button>
      </div>`;
    }).join("")).join("");
  }

  /** Link aus den Recruiting-Settings (users.profiles.bookings_url), sonst der im Add-in gespeicherte. */
  const bookingsLink = (kind) => {
    if (!["erst", "zweit"].includes(kind)) return "";
    const rs = Office.context?.roamingSettings;
    const own = rs ? (rs.get("bookings_" + kind) || rs.get("bookings_erst") || "").trim() : "";
    return String(st.profileBookings || "").trim() || own;
  };

  async function loadProfileBookings() {
    try {
      const { data } = await sb.schema("users").from("profiles").select("bookings_url").eq("id", st.uid).maybeSingle();
      st.profileBookings = data?.bookings_url || "";
    } catch { st.profileBookings = ""; }
  }

  /** Fehlt der Link: abfragen, im Add-in speichern, optional in den Recruiting-Settings. Liefert true wenn gesetzt. */
  function askBookings() {
    return new Promise((resolve) => {
      $("nl-url").value = "";
      $("nl-tool").checked = true;
      openSheet("needlink");
      setTimeout(() => $("nl-url").focus(), 50);
      const form = $("nl-form");
      const done = (ok) => { form.onsubmit = null; $("needlink")._onclose = null; closeSheet("needlink"); resolve(ok); };
      $("needlink")._onclose = () => resolve(false);
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const v = $("nl-url").value.trim();
        if (!T.validUrl(v)) { $("nl-url").focus(); return toast("Link muss mit https:// beginnen", "err"); }
        const rs = Office.context?.roamingSettings;
        if (rs) { rs.set("bookings_erst", v); await new Promise((r) => rs.saveAsync(r)); }
        if ($("nl-tool").checked) {
          const { error } = await sb.schema("users").from("profiles").update({ bookings_url: v }).eq("id", st.uid);
          if (error) toast("Im Recruiting-Tool nicht gespeichert: " + error.message, "err");
          else { st.profileBookings = v; toast("Bookings-Link gespeichert, auch im Recruiting-Tool", "ok"); }
        } else toast("Bookings-Link gespeichert", "ok");
        done(true);
      };
    });
  }

  /** Daten fuer die Vorlage: Bewerber aus dem Tool, sonst Formular oder Erkennung, sonst leer. */
  function recipient() {
    const a = st.person;
    if (a) return { name: nameOf(a), vorname: firstOf(a), email: a.email || "", position: positionOf(a), erstdatum: a.session_id ? st.erstDatum[a.session_id] : "" };
    const v = st.form?.values || st.detected || {};
    const first = String(v.first || "").trim(), last = String(v.last || "").trim();
    return { name: [first, last].filter(Boolean).join(" "), vorname: first, email: String(v.email || "").trim(), position: v.position || "", erstdatum: "" };
  }

  async function send(kind) {
    if (st.busy) return;
    const r = recipient();
    if (["erst", "zweit"].includes(kind) && st.profileP) await st.profileP;
    if (["erst", "zweit"].includes(kind) && !bookingsLink(kind) && !(await askBookings())) return;
    st.busy = kind; renderSteps();
    try {
      const mail = T.build(kind, {
        ...r,
        absender: String(Office.context.mailbox.userProfile?.displayName || "").split(/\s*[|·]\s*/)[0].replace(/\s*\(.*\)\s*$/, "").trim(),
        link: bookingsLink(kind),
      });
      const item = Office.context.mailbox.item;
      if (st.mode === "compose") {
        // Direkt in die offene Mail: Empfaenger nur wenn leer, Betreff nur wenn leer
        if (r.email) {
          const to = await call(item.to.getAsync.bind(item.to));
          if (!to?.length) await call(item.to.setAsync.bind(item.to), [{ displayName: r.name || r.email, emailAddress: r.email }]);
        }
        const subj = await call(item.subject.getAsync.bind(item.subject));
        if (!String(subj || "").trim()) await call(item.subject.setAsync.bind(item.subject), mail.subject);
        await call(item.body.prependAsync.bind(item.body), mail.html, { coercionType: Office.CoercionType.Html });
      } else {
        // Antwort auf die offene Mail, kein neues Fenster
        item.displayReplyForm({ htmlBody: mail.html });
      }
      st.sent.add(kind);
      const notes = [];
      const noLink = mail.needsLink && !mail.hasLink;
      if (noLink) notes.push("Bookings-Link fehlt");
      const moved = st.person ? await advance(st.person, kind) : null;
      if (moved) notes.push("Status: " + STATUS[moved]);
      toast(`${fullLabel(kind)} ${st.mode === "compose" ? "eingefügt" : "als Antwort geöffnet"}${notes.length ? " · " + notes.join(" · ") : ""}`, noLink ? "err" : "ok");
    } catch (e) {
      toast(e.message || String(e), "err");
    } finally {
      st.busy = null;
      if (!st.form) renderPerson();
      renderSteps();
    }
  }

  async function advance(a, kind) {
    const next = NEXT_STATUS[kind];
    if (!next || a.pipeline_status === next) return null;
    if (next !== "rejected" && ORDER.indexOf(a.pipeline_status) >= ORDER.indexOf(next)) return null;
    try {
      const row = await rec().from("applicants").update({ pipeline_status: next, updated_by: st.uid }).eq("id", a.id).select(COLS).single().then(unwrap);
      st.person = row; st.rows = st.rows.map((x) => (x.id === row.id ? row : x));
      return next;
    } catch (e) {
      toast("Status nicht gesetzt: " + e.message, "err");
      return null;
    }
  }

  /* ------------------------------------------------------------- Blaetter --- */
  function openSheet(id) { $(id).classList.add("open"); $(id).setAttribute("aria-hidden", "false"); }
  function closeSheet(id) { const el = $(id); el.classList.remove("open"); el.setAttribute("aria-hidden", "true"); const f = el._onclose; el._onclose = null; if (f) f(); }
  document.querySelectorAll(".sheet").forEach((s) => s.addEventListener("click", (ev) => { if (ev.target === s || ev.target.closest("[data-close]")) closeSheet(s.id); }));

  function renderPick() {
    const q = low($("search").value);
    const rows = st.rows.filter((a) => !q || [nameOf(a), a.email].some((v) => low(v).includes(q))).slice(0, 60);
    $("pick-list").innerHTML = rows.length ? rows.map((a, i) => `<button type="button" class="pick-item" data-id="${esc(a.id)}" style="animation-delay:${Math.min(i, 10) * 30}ms">
        <span class="avatar">${esc(initials(nameOf(a)))}</span>
        <span style="min-width:0"><span class="subject">${esc(nameOf(a) || "Ohne Namen")}</span><span class="who-sub">${esc(a.email || "Keine E-Mail")} · ${esc(STATUS[a.pipeline_status] || "Neu")}</span></span>
      </button>`).join("") : '<div class="empty"><i class="fa-solid fa-magnifying-glass"></i>Keine Treffer</div>';
  }

  $("person").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "pick") { $("search").value = ""; renderPick(); openSheet("picker"); setTimeout(() => $("search").focus(), 300); }
    if (act === "new") { st.form = { mode: "new", values: st.detected ? fromDetected(st.detected) : blank() }; renderPerson(); }
    if (act === "edit") {
      const a = st.person, sn = splitName(a.full_name);
      const vals = { first: a.first_name || sn.first, last: a.last_name || sn.last, email: a.email || st.detected?.email || "", position: positionOf(a) || POSITION_DEFAULT };
      st.form = { mode: "edit", values: { ...vals, orig: { first: vals.first, last: vals.last, email: a.email || "" } } };
      renderPerson();
    }
    if (act === "cancel") { st.form = null; renderPerson(); renderSteps(); }
  });
  $("search").addEventListener("input", renderPick);
  $("pick-list").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-id]");
    if (!b) return;
    st.person = st.rows.find((a) => a.id === b.dataset.id) || null; st.form = null; st.sent.clear();
    closeSheet("picker"); renderPerson(); renderSteps();
  });
  $("pick-new").addEventListener("click", () => {
    closeSheet("picker");
    st.form = { mode: "new", values: st.detected ? fromDetected(st.detected) : blank() };
    renderPerson();
  });
  $("steps").addEventListener("click", (ev) => { const b = ev.target.closest("[data-kind]"); if (b && !b.disabled) send(b.dataset.kind); });

  /* ------------------------------------------------------------ Anmeldung --- */
  $("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("login").querySelector("button[type=submit]");
    btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>Anmelden';
    const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
    btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i>Anmelden';
    $("password").value = "";
    if (error) return showLogin(/invalid/i.test(error.message) ? "E-Mail oder Passwort falsch" : error.message);
    load();
  });
  $("reload").addEventListener("click", () => load());
  $("logout").addEventListener("click", async () => { if (channel) { sb.removeChannel(channel); channel = null; } await sb.auth.signOut(); showLogin(); });

  /* ------------------------------------------------------------- Echtzeit --- */
  let channel = null;
  function subscribe() {
    if (channel) return;
    channel = sb.channel("rec-outlook-applicants")
      .on("postgres_changes", { event: "*", schema: "recruiting", table: "applicants" }, (p) => {
        if (p.eventType === "DELETE") {
          st.rows = st.rows.filter((a) => a.id !== p.old?.id);
          if (st.person && st.person.id === p.old?.id) { st.person = null; toast("Bewerber wurde im Recruiting-Tool gelöscht", "err"); }
        } else {
          const row = p.new;
          const i = st.rows.findIndex((a) => a.id === row.id);
          if (i >= 0) st.rows[i] = { ...st.rows[i], ...row }; else st.rows.unshift(row);
          if (st.person && st.person.id === row.id) st.person = { ...st.person, ...row };
          else if (!st.person && !st.form && match(st.detected)) st.person = match(st.detected);
        }
        if (!st.form && !st.busy) { renderPerson(); renderSteps(); }
        if ($("picker").classList.contains("open")) renderPick();
      })
      .subscribe();
  }

  Office.onReady(() => {
    load().catch((e) => toast(e.message, "err"));
    // Angeheftete Leiste: andere Mail gewaehlt, neu erkennen
    try { Office.context.mailbox.addHandlerAsync(Office.EventType.ItemChanged, () => load().catch((e) => toast(e.message, "err"))); } catch (_) { /* nicht unterstuetzt */ }
  });
})();
