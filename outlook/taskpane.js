/* ROOTS Recruiting: Outlook-Add-in im Verfassen-Fenster.
 * Liest Bewerber live aus recruiting.applicants (RLS: can_access_tool('recruiting')),
 * schlaegt je Bewerber die naechste Vorlage vor und fuellt An, Betreff und Text.
 * Bookings-Links je Nutzer in Office roamingSettings. Der Text kommt vor die Outlook-Signatur. Schreibt nichts in die DB. */
(function () {
  "use strict";

  const SB_URL = "https://csmguwcvzreefluhahyu.supabase.co";
  const SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNzbWd1d2N2enJlZWZsdWhhaHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5NjM0ODcsImV4cCI6MjA5MjUzOTQ4N30.Fiafx7XBaQZXUX3bKQIBH7znBHx3B51yL-bftOHsL4Q";
  const T = window.RootsRecruitingTexts;
  const esc = T.esc;
  const COLS = "id,session_id,full_name,first_name,last_name,email,position_applied,role_title,pipeline_status,recommendation_last,updated_at";
  const HIDDEN = new Set(["hired", "withdrawn"]);
  const STATUS = { new: "Neu", screening: "Screening", erst: "Erstgespräch", zweit: "Zweitgespräch", dritt: "Drittgespräch", offer: "Angebot", hired: "Eingestellt", rejected: "Abgelehnt", withdrawn: "Zurückgezogen" };
  const ICON = { ansprache: "fa-paper-plane", erst: "fa-calendar-plus", zweit: "fa-calendar-plus", case: "fa-briefcase", absage: "fa-xmark", absage_kurz: "fa-xmark" };
  const NO = new Set(["absage", "absage_kurz"]);

  const $ = (id) => document.getElementById(id);
  let storage;
  try { localStorage.setItem("roots-rec-probe", "1"); localStorage.removeItem("roots-rec-probe"); storage = localStorage; } catch { storage = undefined; }
  const sb = window.supabase.createClient(SB_URL, SB_ANON, {
    auth: { persistSession: !!storage, autoRefreshToken: true, detectSessionInUrl: false, storage, storageKey: "roots-rec-outlook" },
  });
  const rec = () => sb.schema("recruiting");

  const st = { view: /view=(termine|bookings)/.test(location.search) ? "bookings" : "bewerber", rows: [], erstDatum: {}, inserted: new Set(), busyKey: null, animate: true, loaded: false };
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

  const vornameOf = (a) => String(a.first_name || "").trim() || String(a.full_name || "").trim().split(/\s+/)[0] || "";
  const hadInterview = (a) => !!(a.session_id && st.erstDatum[a.session_id]) || ["erst", "zweit", "dritt", "offer"].includes(a.pipeline_status);

  /** Naechste Vorlage aus Empfehlung und Pipeline-Status. */
  function suggest(a) {
    const r = a.recommendation_last || "", p = a.pipeline_status;
    if (p === "rejected" || r === "Nicht passend" || r === "Nicht einstellen") return hadInterview(a) ? "absage" : "absage_kurz";
    if (r === "Zum Drittgespräch einladen" || p === "dritt") return "case";
    if (r === "Zum Zweitgespräch einladen" || p === "zweit") return "zweit";
    if (p === "erst") return "erst";
    if (p === "new" || p === "screening" || !p) return "ansprache";
    return null;
  }

  const bookingsLink = (kind) => {
    if (!["erst", "zweit", "case"].includes(kind)) return "";
    const rs = Office.context?.roamingSettings;
    return rs ? (rs.get("bookings_" + kind) || rs.get("bookings_erst") || "").trim() : "";
  };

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
    const busy = st.busyKey && st.busyKey.startsWith(a.id + ":");
    const done = sug && st.inserted.has(a.id + ":" + sug);
    const main = sug ? `<button type="button" class="act sug${NO.has(sug) ? " no" : ""}${done ? " done" : ""}" data-id="${esc(a.id)}" data-kind="${sug}"${st.busyKey ? " disabled" : ""}><i class="fa-solid ${done ? "fa-check" : busy ? "fa-circle-notch fa-spin" : ICON[sug]}"></i>${esc(T.label(sug))}</button>` : "";
    const others = T.MAIL_KINDS.filter((k) => k !== sug);
    const more = `<select class="more" data-id="${esc(a.id)}" aria-label="Andere Vorlage"${st.busyKey ? " disabled" : ""}><option value="">${sug ? "Andere Vorlage" : "Vorlage wählen"}</option>${others.map((k) => `<option value="${k}">${esc(T.label(k))}${st.inserted.has(a.id + ":" + k) ? " ✓" : ""}</option>`).join("")}</select>`;
    const erst = a.session_id && st.erstDatum[a.session_id];
    return `<div class="item"${delay(i)}>
      <span class="ic${NO.has(sug) ? " no" : ""}"><i class="fa-solid ${NO.has(sug) ? "fa-user-xmark" : sug ? "fa-user-check" : "fa-user"}"></i></span>
      <span>
        <span class="row"><span class="subject">${esc(nameOf(a) || "Ohne Namen")}</span><span class="tag tag-std">${esc(STATUS[a.pipeline_status] || a.pipeline_status || "Neu")}</span></span>
        ${positionOf(a) ? `<span class="cust">${esc(positionOf(a))}</span>` : ""}
        <span class="meta">${a.email ? `<span><i class="fa-regular fa-envelope"></i>${esc(a.email)}</span>` : '<span class="tag tag-bad">Keine E-Mail</span>'}${erst ? `<span><i class="fa-regular fa-calendar"></i>Erstgespräch ${esc(T.fmtDate(erst))}</span>` : ""}</span>
        <span class="acts">${main}${more}</span>
      </span>
    </div>`;
  }

  function render() {
    if (!st.loaded) return;
    const q = $("search").value.trim().toLowerCase();
    const rows = st.rows.filter((a) => !q || [nameOf(a), a.email, positionOf(a)].some((v) => String(v || "").toLowerCase().includes(q)));
    const groups = [
      [["ansprache"], "Erstansprache", "fa-paper-plane"],
      [["erst"], "Erstgespräch", "fa-calendar-plus"],
      [["zweit"], "Zweitgespräch", "fa-user-check"],
      [["case"], "Case Interview", "fa-briefcase"],
      [["absage", "absage_kurz"], "Absage", "fa-user-xmark"],
      [[null], "Weitere Bewerber", "fa-users"],
    ];
    let i = 0;
    const html = groups.map(([kind, title, icon]) => {
      const list = rows.filter((a) => kind.includes(suggest(a)));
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
      const mail = T.build(kind, {
        name: nameOf(a), vorname: vornameOf(a), position: positionOf(a),
        erstdatum: a.session_id ? st.erstDatum[a.session_id] : "",
        absender: Office.context.mailbox.userProfile?.displayName || "",
        link: bookingsLink(kind),
      });
      if (a.email) await call(item.to.setAsync.bind(item.to), [{ displayName: nameOf(a) || a.email, emailAddress: a.email }]);
      await call(item.subject.setAsync.bind(item.subject), mail.subject);
      await call(item.body.prependAsync.bind(item.body), mail.html, { coercionType: Office.CoercionType.Html });
      st.inserted.add(key);
      const miss = [!a.email && "Empfänger fehlt", mail.needsLink && !mail.hasLink && "Bookings-Link fehlt"].filter(Boolean);
      toast(`${T.label(kind)}${a.email ? " für " + nameOf(a) : ""} eingefügt${miss.length ? " · " + miss.join(" · ") : ""}`, miss.length ? "err" : "ok");
    } catch (e) {
      toast(e.message || String(e), "err");
    } finally {
      st.busyKey = null;
      render();
    }
  }


  /* --------------------------------------------------------------- Bookings --- */
  const BK = ["erst", "zweit", "case"];

  function setView(v) {
    st.view = v;
    $("tab-bew").classList.toggle("on", v === "bewerber");
    $("tab-term").classList.toggle("on", v === "bookings");
    $("termine").hidden = v !== "bookings";
    if (v === "bookings") {
      $("login").hidden = true; $("app").hidden = true; $("foot-actions").hidden = true; $("reload").hidden = true;
      const rs = Office.context?.roamingSettings;
      for (const k of BK) $("bk-" + k).value = rs?.get("bookings_" + k) || "";
      $("bk-erst").focus();
    } else {
      load().catch((e) => toast(e.message, "err"));
    }
  }

  $("termine").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const rs = Office.context?.roamingSettings;
    if (!rs) return toast("Nur in Outlook verfügbar", "err");
    for (const k of BK) {
      const v = $("bk-" + k).value.trim();
      if (v && !T.validUrl(v)) { $("bk-" + k).focus(); return toast("Link muss mit https:// beginnen", "err"); }
    }
    for (const k of BK) { const v = $("bk-" + k).value.trim(); if (v) rs.set("bookings_" + k, v); else rs.remove("bookings_" + k); }
    rs.saveAsync((r) => toast(r.status === Office.AsyncResultStatus.Succeeded ? "Bookings-Links gespeichert" : "Speichern fehlgeschlagen", r.status === Office.AsyncResultStatus.Succeeded ? "ok" : "err"));
  });
  $("tab-bew").addEventListener("click", () => setView("bewerber"));
  $("tab-term").addEventListener("click", () => setView("bookings"));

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
  $("lists").addEventListener("change", (ev) => {
    const sel = ev.target.closest("select.more");
    if (sel && sel.value) insert(sel.dataset.id, sel.value);
  });
  $("search").addEventListener("input", render);
  $("reload").addEventListener("click", () => load());
  $("logout").addEventListener("click", async () => { await sb.auth.signOut(); st.loaded = false; showLogin(); });

  Office.onReady(() => setView(st.view));
})();
