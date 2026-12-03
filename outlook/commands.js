/* ROOTS Recruiting: Menueband-Befehle Standard-Absage und Standard-Einladung.
 * Text kommt vor die Outlook-Signatur (prependAsync), Betreff nur wenn leer. */
(function () {
  "use strict";
  const T = window.RootsRecruitingTexts;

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

  async function insert(kind, label, event) {
    const item = Office.context.mailbox.item;
    try {
      const mail = T.build(kind, {});
      const subj = await call(item.subject.getAsync.bind(item.subject));
      if (!String(subj || "").trim()) await call(item.subject.setAsync.bind(item.subject), mail.subject);
      await call(item.body.prependAsync.bind(item.body), mail.html, { coercionType: Office.CoercionType.Html });
      notify(item, `${label} eingefügt`, false);
    } catch (e) {
      notify(item, e.message || String(e), true);
    } finally {
      event.completed();
    }
  }

  function insertStandardAbsage(event) { insert("absage", "Standard-Absage", event); }
  function insertStandardEinladung(event) { insert("einladung", "Standard-Einladung", event); }

  Office.onReady(() => {
    if (Office.actions?.associate) {
      Office.actions.associate("insertStandardAbsage", insertStandardAbsage);
      Office.actions.associate("insertStandardEinladung", insertStandardEinladung);
    }
  });
  window.insertStandardAbsage = insertStandardAbsage;
  window.insertStandardEinladung = insertStandardEinladung;
})();
