/* ROOTS Recruiting: Mailtexte fuer das Outlook-Add-in.
 * Einzige Quelle fuer Betreff und Text. taskpane.js und commands.js lesen nur hier.
 * Platzhalter: {name} = "Vorname Nachname", {position}, {erstdatum}. Fehlt ein Wert,
 * faellt der ganze Satzteil in eckigen Klammern [[...]] weg. */
(function () {
  "use strict";

  const TEXTS = {
    absage: {
      subject: "Ihre Bewerbung bei ROOTS[[ als {position}]]",
      body: [
        "Guten Tag {name},",
        "",
        "vielen Dank für Ihr Interesse an ROOTS[[ und für das Gespräch am {erstdatum}]].",
        "",
        "Wir haben uns die Entscheidung nicht leicht gemacht und uns am Ende für andere Kandidatinnen und Kandidaten entschieden, deren Profil näher an den aktuellen Anforderungen der Stelle liegt.",
        "",
        "Wir wünschen Ihnen für Ihren weiteren Weg alles Gute und viel Erfolg.",
        "",
        "Viele Grüße",
      ],
    },
    zweit: {
      subject: "Einladung zum Zweitgespräch bei ROOTS[[ als {position}]]",
      body: [
        "Guten Tag {name},",
        "",
        "vielen Dank für das Gespräch[[ am {erstdatum}]]. Wir haben uns gefreut, Sie kennenzulernen, und möchten Sie gern zu einem Zweitgespräch einladen.",
        "",
        "Im Zweitgespräch lernen Sie weitere Kolleginnen und Kollegen kennen und bearbeiten gemeinsam mit uns eine kurze Fallstudie.",
        "",
        "Bitte nennen Sie uns zwei bis drei Termine in den nächsten zwei Wochen, die Ihnen passen.",
        "",
        "Viele Grüße",
      ],
    },
    einladung: {
      subject: "Einladung zum Kennenlernen bei ROOTS[[ als {position}]]",
      body: [
        "Guten Tag {name},",
        "",
        "vielen Dank für Ihre Bewerbung. Ihr Profil hat uns angesprochen, und wir möchten Sie gern in einem ersten Gespräch kennenlernen.",
        "",
        "Bitte nennen Sie uns zwei bis drei Termine in den nächsten zwei Wochen, die Ihnen passen.",
        "",
        "Viele Grüße",
      ],
    },
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
    return m ? `${m[3]}.${m[2]}.${m[1]}` : String(v || "").trim();
  }

  /** Platzhalter fuellen. Optionale Teile [[...]] fallen weg, wenn ein Platzhalter darin leer ist. */
  function fill(tpl, vals) {
    const get = (k) => String(vals[k] ?? "").trim();
    return tpl
      .replace(/\[\[(.*?)\]\]/g, (_, part) => (/\{(\w+)\}/g.test(part) && [...part.matchAll(/\{(\w+)\}/g)].every((m) => get(m[1])) ? part : ""))
      .replace(/\{(\w+)\}/g, (_, k) => get(k))
      .replace(/Guten Tag ,/, "Guten Tag,");
  }

  /** Mail fuer eine Art ("absage" | "zweit" | "einladung") und optionale Bewerberdaten. */
  function build(kind, vals = {}) {
    const t = TEXTS[kind];
    const v = { ...vals, erstdatum: fmtDate(vals.erstdatum) };
    const lines = t.body.map((l) => fill(l, v));
    const html = lines.map((l) => `<p style="margin:0;font-family:Aptos,Arial,Helvetica,sans-serif;font-size:11pt">${l ? esc(l) : "&nbsp;"}</p>`).join("") + "<p>&nbsp;</p>";
    return { subject: fill(t.subject, v), text: lines.join("\n"), html };
  }

  window.RootsRecruitingTexts = { build, fmtDate, esc };
})();
