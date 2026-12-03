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
        "{{termine}}",
        "",
        "Viele Grüße",
      ],
    },
  };

  const TERMINE_OFFEN = "Bitte nennen Sie uns zwei bis drei Termine in den nächsten zwei Wochen, die Ihnen passen.";
  const TERMINE_INTRO = "Folgende Termine kann ich Ihnen anbieten:";
  const TERMINE_FRAGE = "Bitte geben Sie mir kurz Bescheid, welcher Termin Ihnen passt.";
  const FONT = "font-family:Aptos,Arial,Helvetica,sans-serif;font-size:11pt";
  const WD = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  const hm = (d) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  /** "Donnerstag, 04.12.2026, 09:00 bis 10:00 Uhr" */
  const slotLabel = (s) => `${WD[s.start.getDay()]}, ${s.start.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}, ${hm(s.start)} bis ${hm(s.end)} Uhr`;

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
    const P = (l) => `<p style="margin:0;${FONT}">${l ? esc(l) : "&nbsp;"}</p>`;
    const slots = Array.isArray(vals.slots) ? vals.slots : [];
    const textLines = [], htmlParts = [];
    for (const raw of t.body) {
      if (raw !== "{{termine}}") {
        const l = fill(raw, v);
        textLines.push(l); htmlParts.push(P(l));
        continue;
      }
      if (!slots.length) {
        textLines.push(TERMINE_OFFEN); htmlParts.push(P(TERMINE_OFFEN));
        continue;
      }
      const items = slots.map(slotLabel);
      textLines.push(TERMINE_INTRO, ...items.map((x) => "• " + x), "", TERMINE_FRAGE);
      htmlParts.push(P(TERMINE_INTRO), `<ul style="margin:4px 0 4px 18px;padding:0;${FONT}">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`, P(""), P(TERMINE_FRAGE));
    }
    return { subject: fill(t.subject, v), text: textLines.join("\n"), html: htmlParts.join("") + "<p>&nbsp;</p>" };
  }

  window.RootsRecruitingTexts = { build, fmtDate, esc, slotLabel, hm, WD };
})();
