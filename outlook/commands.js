/* ROOTS Recruiting: Menueband-Befehle.
 * Nachricht: Vorlage vor die Outlook-Signatur (prependAsync), Betreff nur wenn leer.
 * Termin: Beschreibung einfuegen, Betreff nur wenn leer, Kategorie "Meetings with externals".
 * Bookings-Links liegen je Nutzer in roamingSettings (gesetzt im Bereich "Bookings"). */
(function () {
  "use strict";
  const T = window.RootsRecruitingTexts;
  const CATEGORY = "Meetings with externals";

  function call(fn, ...args) {
    return new Promise((resolve, reject) => {
      fn(...args, (r) => (r.status === Office.AsyncResultStatus.Succeeded ? resolve(r.value) : reject(new Error(r.error?.message || "Outlook hat die Aktion abgelehnt"))));
    });
  }

  function notify(item, msg, isErr) {
    try {
      item.notificationMessages.replaceAsync("rootsRec", {
        type: isErr ? Office.MailboxEnums.ItemNotificationMessageType.ErrorMessage : Office.MailboxEnums.ItemNotificationMessageType.InformationalMessage,
        message: msg.slice(0, 150), icon: "icon16", persistent: false,
      });
    } catch (_) { /* Hinweis ist optional */ }
  }

  /** Bookings-Link je Gespraech; Zweit- und Case-Link fallen auf den Erstgespraechs-Link zurueck. */
  function bookingsLink(kind) {
    if (!kind) return "";
    const rs = Office.context.roamingSettings;
    return (rs.get("bookings_" + kind) || rs.get("bookings_erst") || "").trim();
  }

  /** Erster Teilnehmer/Empfaenger mit echtem Namen. */
  async function firstName(field) {
    try {
      const list = await call(field.getAsync.bind(field));
      const n = String(list?.[0]?.displayName || "").trim();
      return n && !n.includes("@") ? n : "";
    } catch (_) { return ""; }
  }

  async function run(kind, event) {
    const item = Office.context.mailbox.item;
    const isAppt = item.itemType === Office.MailboxEnums.ItemType.Appointment;
    try {
      const nameField = isAppt ? item.requiredAttendees : item.to;
      const name = nameField ? await firstName(nameField) : "";
      let termin;
      if (isAppt && item.start?.getAsync) { try { termin = await call(item.start.getAsync.bind(item.start)); } catch (_) { /* optional */ } }
      const vals = {
        name, vorname: name.split(/\s+/)[0] || "",
        absender: Office.context.mailbox.userProfile?.displayName || "",
        termin,
      };
      const linkKind = { erst: "erst", zweit: "zweit", case: "case" }[kind];
      vals.link = bookingsLink(linkKind);
      const mail = T.build(kind, vals);
      const subj = await call(item.subject.getAsync.bind(item.subject));
      if (!String(subj || "").trim()) await call(item.subject.setAsync.bind(item.subject), mail.subject);
      await call(item.body.prependAsync.bind(item.body), mail.html, { coercionType: Office.CoercionType.Html });
      if (isAppt && item.categories?.addAsync) { try { await call(item.categories.addAsync.bind(item.categories), [CATEGORY]); } catch (_) { /* Kategorie fehlt im Postfach */ } }
      if (mail.needsLink && !mail.hasLink) notify(item, `${T.label(kind)} eingefügt · Bookings-Link fehlt (Bewerber > Bookings)`, true);
      else notify(item, `${T.label(kind)} eingefügt`, false);
    } catch (e) {
      notify(item, e.message || String(e), true);
    } finally {
      event.completed();
    }
  }

  const FUNCS = {
    insertStandardAbsage: "absage",
    insertStandardEinladung: "erst",
    insertAnsprache: "ansprache",
    insertZweit: "zweit",
    insertCase: "case",
    insertAbsageKurz: "absage_kurz",
    insertTerminErst: "erst_termin",
    insertTerminZweit: "zweit_termin",
    insertTerminCase: "case_termin",
  };

  for (const [fn, kind] of Object.entries(FUNCS)) window[fn] = (event) => run(kind, event);
  Office.onReady(() => {
    if (Office.actions?.associate) for (const fn of Object.keys(FUNCS)) Office.actions.associate(fn, window[fn]);
  });
})();
