/* ROOTS Recruiting: Kalenderzugriff ueber Microsoft Graph.
 * Anmeldung per Nested App Authentication (NAA) im Outlook-Konto des Add-in-Nutzers,
 * Rueckfall auf MSAL-Popup. Benoetigt eine Entra-App-Registrierung (CLIENT_ID unten)
 * mit SPA-Redirect brk-multihub://pgoutzeris-stack.github.io und der Berechtigung Calendars.ReadWrite. */
(function () {
  "use strict";

  const CLIENT_ID = "dc192efd-5b6d-45d3-afd5-92631a10cef5"; // Entra-App "ROOTS Recruiting Outlook"
  const AUTHORITY = "https://login.microsoftonline.com/2e437a35-749e-4dab-b000-3f831304fa83";
  const SCOPES = ["Calendars.ReadWrite"];
  const TZ = "Europe/Berlin";
  const GRAPH = "https://graph.microsoft.com/v1.0";

  // Suchraum fuer freie Termine
  const CFG = { days: 10, dayStart: 9, dayEnd: 18, stepMin: 30, lengthMin: 60, minLeadHours: 12 };

  let pca = null, nested = false;

  async function client() {
    if (pca) return pca;
    if (!CLIENT_ID) throw new Error("Kalenderzugriff ist noch nicht eingerichtet (Entra-App fehlt)");
    const msal = window.msal;
    const auth = { clientId: CLIENT_ID, authority: AUTHORITY, redirectUri: location.origin + location.pathname };
    try {
      pca = await msal.createNestablePublicClientApplication({ auth });
      nested = true;
    } catch (_) {
      pca = await msal.createStandardPublicClientApplication({ auth, cache: { cacheLocation: "localStorage" } });
      nested = false;
    }
    return pca;
  }

  async function token() {
    const app = await client();
    const login = Office.context?.mailbox?.userProfile?.emailAddress;
    const req = { scopes: SCOPES, loginHint: login };
    const account = app.getAllAccounts().find((a) => !login || a.username?.toLowerCase() === login.toLowerCase()) || app.getAllAccounts()[0];
    try {
      const r = await app.acquireTokenSilent(account ? { ...req, account } : req);
      return r.accessToken;
    } catch (_) {
      const r = await app.acquireTokenPopup(req);
      return r.accessToken;
    }
  }

  async function graph(path, opts = {}) {
    const t = await token();
    const res = await fetch(GRAPH + path, {
      ...opts,
      headers: { Authorization: "Bearer " + t, "Content-Type": "application/json", Prefer: `outlook.timezone="${TZ}"`, ...(opts.headers || {}) },
    });
    if (!res.ok) {
      let msg = res.status + "";
      try { msg = (await res.json()).error?.message || msg; } catch (_) { /* leer */ }
      throw new Error("Kalender: " + msg);
    }
    return res.status === 204 ? null : res.json();
  }

  const pad = (n) => String(n).padStart(2, "0");
  const localIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const parseLocal = (s) => new Date(String(s).slice(0, 19)); // Graph liefert dank Prefer-Header Ortszeit ohne Zone

  /** Arbeitstage ab morgen. */
  function workdays() {
    const out = [];
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    while (out.length < CFG.days) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    }
    return out;
  }

  /** Belegte Zeiten im Suchraum. Alles ausser "frei" zaehlt als belegt, auch "mit Vorbehalt". */
  async function busy(from, to) {
    const list = [];
    let url = `/me/calendarView?startDateTime=${encodeURIComponent(from.toISOString())}&endDateTime=${encodeURIComponent(to.toISOString())}&$select=start,end,showAs,isCancelled,isAllDay&$top=250`;
    while (url) {
      const r = await graph(url);
      for (const e of r.value || []) {
        if (e.isCancelled || e.showAs === "free" || e.showAs === "workingElsewhere") continue;
        list.push({ s: parseLocal(e.start.dateTime), e: parseLocal(e.end.dateTime) });
      }
      url = r["@odata.nextLink"] ? r["@odata.nextLink"].replace(GRAPH, "") : null;
    }
    return list;
  }

  /** Freie Slots je Tag: [{day: Date, slots: [{start, end}]}]. */
  async function freeSlots() {
    const days = workdays();
    const from = new Date(days[0]); from.setHours(CFG.dayStart, 0, 0, 0);
    const to = new Date(days[days.length - 1]); to.setHours(CFG.dayEnd, 0, 0, 0);
    const taken = await busy(from, to);
    const earliest = Date.now() + CFG.minLeadHours * 3600e3;
    return days.map((day) => {
      const slots = [];
      for (let m = CFG.dayStart * 60; m + CFG.lengthMin <= CFG.dayEnd * 60; m += CFG.stepMin) {
        const s = new Date(day); s.setHours(0, m, 0, 0);
        const e = new Date(s.getTime() + CFG.lengthMin * 60e3);
        if (s.getTime() < earliest) continue;
        if (taken.some((b) => b.s < e && b.e > s)) continue;
        slots.push({ start: s, end: e });
      }
      return { day, slots };
    }).filter((d) => d.slots.length);
  }

  /** Blocker ohne Teilnehmer im eigenen Kalender. */
  function createBlocker(slot, label) {
    return graph("/me/events", {
      method: "POST",
      body: JSON.stringify({
        subject: label,
        start: { dateTime: localIso(slot.start), timeZone: TZ },
        end: { dateTime: localIso(slot.end), timeZone: TZ },
        showAs: "busy",
        isReminderOn: false,
        categories: ["ROOTS Recruiting"],
      }),
    });
  }

  window.RootsRecruitingCalendar = { freeSlots, createBlocker, configured: () => !!CLIENT_ID, CFG };
})();
