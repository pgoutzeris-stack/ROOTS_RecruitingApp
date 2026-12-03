/* ROOTS Recruiting: Mailtexte fuer das Outlook-Add-in.
 * Einzige Quelle fuer Betreff und Text (Leitfaden "Bewerberkommunikation").
 * taskpane.js und commands.js lesen nur hier.
 * Platzhalter: {vorname}, {name}, {position}, {erstdatum}, {absender}, {termin}, {frist} (heute + 5 Tage).
 * Fehlt ein Wert, faellt der Satzteil in [[...]] weg.
 * Zeilen-Marker: "{{link}}" = Bookings-Link oder Rueckfallsatz, "?link " = nur mit Link. */
(function () {
  "use strict";

  const POSITION_DEFAULT = "Junior Marketing Consultant";
  const SUBJECT = "Bewerbung {position}[[ - {name}]]";

  const TEXTS = {
    ansprache: {
      label: "Erstansprache",
      subject: SUBJECT,
      body: [
        "Hallo {vorname},",
        "",
        "vielen Dank für Deine Bewerbung bei ROOTS, sie hat uns gut gefallen. Gern würden wir Dich zu einem ersten 45-minütigen Kennenlernen per Teams einladen.",
        "",
        "Vorab eine wichtige Frage: Wo wohnst Du aktuell? Die Stelle sieht mindestens 60 % Präsenz vor, also drei Tage pro Woche in unserem Büro am Factory Campus in Düsseldorf-Lierenfeld. Passt das für Dich, und wann könntest Du frühestens bei uns anfangen?",
        "",
        "Wenn ja, schicken wir Dir einen Link, über den Du Dir einen Termin für das Erstgespräch aussuchen kannst.",
        "",
        "Beste Grüße",
      ],
    },
    erst: {
      label: "Erstgespräch",
      subject: SUBJECT,
      link: "erst",
      body: [
        "Hallo {vorname},",
        "",
        "vielen Dank für Deine Rückmeldung. {intro}",
        "",
        "{{link}}",
        "?link Bitte wähle einen Slot bis zum {frist}",
        "",
        "Ziel unseres Gesprächs ist es, gemeinsam zu prüfen, wie gut die Rolle und unser Arbeitsumfeld zu Deinen Erwartungen und Stärken passen. Wir führen das Interview strukturiert, d. h. wir stellen allen Kandidatinnen und Kandidaten ähnliche Fragen, um fair vergleichen zu können. Das Gespräch dauert ca. 45 bis 60 Minuten und besteht aus:",
        "- einem kurzen ROOTS-Intro",
        "- Deiner Selbstvorstellung",
        "- Fragen zu Deinen bisherigen Erfahrungen",
        "- einigen situativen Fragen",
        "- Zeit für Deine Fragen an uns",
        "",
        "Wichtig ist uns, Dich besser kennenzulernen und Deine Herangehensweise zu verstehen.",
        "",
        "?link Falls keiner der angebotenen Termine passt, melde Dich gern kurz bei mir mit zwei Alternativen.",
        "?link ",
        "Wir freuen uns darauf, Dich kennenzulernen!",
        "",
        "Beste Grüße",
      ],
    },
    zweit: {
      label: "Zweitgespräch",
      subject: SUBJECT,
      link: "zweit",
      body: [
        "Hallo {vorname},",
        "",
        "wir haben uns sehr über das Erstgespräch[[ am {erstdatum}]] gefreut und möchten Dich gern zu einem Zweitgespräch einladen.",
        "",
        "{{link}}",
        "?link Bitte wähle einen Slot bis zum {frist}",
        "",
        "Ziel des Zweitgesprächs ist es, gemeinsam in die fachlichen Details Deiner bisherigen Projekte einzusteigen und Dir weitere Personen aus unserem Team vorzustellen. Auch dieses Gespräch führen wir strukturiert. Es dauert ca. 60 Minuten und besteht aus:",
        "- einer kurzen Vorstellung",
        "- einem fachlichen Vertiefungsteil zu Deinen bisherigen Projekten und Methoden",
        "- Fragen zur Zusammenarbeit und zu typischen Situationen im Beratungsalltag",
        "- ausreichend Zeit für Deine Fragen an uns und das Team",
        "",
        "?link Falls keiner der angebotenen Termine passt, melde Dich gern kurz bei mir mit zwei Alternativen.",
        "?link ",
        "Wir freuen uns auf den nächsten Schritt mit Dir!",
        "",
        "Beste Grüße",
      ],
    },
    case: {
      label: "Case Interview",
      subject: SUBJECT,
      link: "case",
      body: [
        "Hallo {vorname},",
        "",
        "wir möchten Dich sehr gern zum Case Interview einladen, dem letzten Schritt unseres Auswahlprozesses. Dort besprichst Du mit uns persönlich, wie Du einen Fall strukturiert und analytisch angehst.",
        "",
        "{{link}}",
        "",
        "?link Falls kein Termin passt, nenne mir gern zwei Alternativen.",
        "?link ",
        "Sobald der Termin steht, schicke ich Dir den Case mit ausreichend Vorlauf zur Vorbereitung.",
        "",
        "Beste Grüße",
      ],
    },
    absage: {
      label: "Absage nach Gespräch",
      subject: SUBJECT,
      body: [
        "Hallo {vorname},",
        "",
        "nochmals vielen Dank für Deine Bewerbung[[, das Gespräch am {erstdatum}]] und Dein Interesse an ROOTS.",
        "",
        "Nach sorgfältiger Abwägung setzen wir den Auswahlprozess mit anderen Kandidatinnen und Kandidaten fort, deren Profil derzeit noch besser zu unseren Anforderungen passt. Die Entscheidung ist uns nicht leichtgefallen.",
        "",
        "Wenn Du einverstanden bist, dass wir Dich in unserem Talent Pool für künftige Positionen berücksichtigen, gib uns gern kurz Bescheid. Andernfalls löschen wir Deine Daten nach Ablauf der gesetzlichen Aufbewahrungsfrist.",
        "",
        "Für Deinen weiteren Weg wünschen wir Dir alles Gute und viel Erfolg.",
        "",
        "Beste Grüße",
      ],
    },
    absage_kurz: {
      label: "Absage ohne Gespräch",
      subject: SUBJECT,
      body: [
        "Hallo {vorname},",
        "",
        "vielen Dank für Dein Interesse an der Position als {position} bei ROOTS. Leider können wir Deine Bewerbung nicht weiter berücksichtigen.",
        "",
        "Deine Daten löschen wir nach Ablauf der gesetzlichen Aufbewahrungsfrist.",
        "",
        "Danke für Deine Zeit. Wir wünschen Dir alles Gute für Deinen weiteren beruflichen Weg.",
        "",
        "Beste Grüße",
      ],
    },

    /* Beschreibungen fuer die Teams-Einladung (Termin-Fenster) */
    erst_termin: {
      label: "Beschreibung Erstgespräch",
      subject: "Erstgespräch[[ {name}]] x ROOTS",
      body: [
        "Hallo {vorname},",
        "",
        "in unserem Gespräch wollen wir gemeinsam prüfen, wie gut die Rolle und unser Arbeitsumfeld zu Deinen Erwartungen und Stärken passen.",
        "",
        "Wir führen das Interview strukturiert, stellen also allen Kandidatinnen und Kandidaten ähnliche Fragen, um fair vergleichen zu können. Das Gespräch dauert ca. 45 bis 60 Minuten:",
        "- kurzes ROOTS-Intro",
        "- Deine Selbstvorstellung",
        "- Fragen zu Deinen bisherigen Erfahrungen",
        "- einige situative Fragen",
        "- Zeit für Deine Fragen an uns",
        "",
        "Uns ist wichtig, Dich besser kennenzulernen und Deine Herangehensweise zu verstehen.",
        "",
        "Ich freue mich auf den Austausch!",
        "",
        "Beste Grüße",
      ],
    },
    zweit_termin: {
      label: "Beschreibung Zweitgespräch",
      subject: "Zweitgespräch[[ {name}]] x ROOTS",
      body: [
        "Hallo {vorname},",
        "",
        "im Zweitgespräch steigen wir gemeinsam in die fachlichen Details Deiner bisherigen Projekte ein und stellen Dir weitere Personen aus unserem Team vor.",
        "",
        "Auch dieses Gespräch führen wir strukturiert. Es dauert ca. 60 Minuten:",
        "- kurze Vorstellung",
        "- fachliche Vertiefung zu Deinen bisherigen Projekten und Methoden",
        "- Fragen zur Zusammenarbeit und zu typischen Situationen im Beratungsalltag",
        "- ausreichend Zeit für Deine Fragen an uns und das Team",
        "",
        "Wir freuen uns auf den nächsten Schritt mit Dir.",
        "",
        "Beste Grüße",
      ],
    },
    case_termin: {
      label: "Beschreibung Case Interview",
      subject: "Case Interview[[ {name}]] x ROOTS",
      body: [
        "Hallo {vorname},",
        "",
        "wir freuen uns sehr auf das Case Interview mit Dir!",
        "",
        "Den Case findest Du anbei. Du hast bis zur Vorstellung[[ am {termin}]] Zeit, ihn zu bearbeiten, und musst ihn uns vorab nicht zuschicken.",
        "",
        "Plane den Umfang so, dass Du Deine Ergebnisse in 20 bis 30 Minuten strukturiert präsentieren kannst. Danach stellen wir Dir noch einige Rückfragen.",
        "",
        "Wir sind ausdrücklich offen für unterschiedliche Sichtweisen. Wichtig ist uns, dass Du Deine Argumente nachvollziehbar begründest und zeigst, wie Du aus Deiner Analyse strategischen Mehrwert ableitest.",
        "",
        "Viel Erfolg bei der Vorbereitung, wir freuen uns auf Deine Präsentation.",
        "",
        "Beste Grüße",
      ],
    },
  };

  const LINK_INTRO = "Über diesen Link kannst Du mir Deine Terminpräferenz mitteilen:";
  const FRIST_TAGE = 5;
  const LINK_TEXT = "Termin auswählen";
  const LINK_OFFEN = "Nenne mir gern zwei bis drei Termine in den nächsten zwei Wochen, die Dir passen.";
  const FONT = "font-family:Aptos,Arial,Helvetica,sans-serif;font-size:11pt";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
    return m ? `${m[3]}.${m[2]}.${m[1]}` : String(v || "").trim();
  }
  /** "12.12. um 10:00 Uhr" */
  function fmtTermin(d) {
    if (!(d instanceof Date) || isNaN(d)) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}. um ${p(d.getHours())}:${p(d.getMinutes())} Uhr`;
  }
  const validUrl = (u) => /^https:\/\/\S+$/i.test(String(u || "").trim());

  function fill(tpl, vals) {
    const get = (k) => String(vals[k] ?? "").trim();
    return tpl
      .replace(/\[\[(.*?)\]\]/g, (_, part) => ([...part.matchAll(/\{(\w+)\}/g)].every((m) => get(m[1])) ? part : ""))
      .replace(/\{(\w+)\}/g, (_, k) => get(k))
      .replace(/^Hallo ,/, "Hallo,");
  }

  /** Mail fuer eine Art und optionale Daten {vorname, name, position, erstdatum, absender, link, termin}. */
  function build(kind, vals = {}) {
    const t = TEXTS[kind];
    if (!t) throw new Error("Unbekannte Vorlage: " + kind);
    const link = validUrl(vals.link) ? String(vals.link).trim() : "";
    const absender = String(vals.absender || "").trim();
    const v = {
      ...vals,
      position: String(vals.position || "").trim() || POSITION_DEFAULT,
      erstdatum: fmtDate(vals.erstdatum),
      termin: fmtTermin(vals.termin),
      intro: absender ? `Ich bin ${absender} und führe das Erstgespräch mit Dir.` : "Ich führe das Erstgespräch mit Dir.",
      frist: (() => { const d = new Date(); d.setDate(d.getDate() + FRIST_TAGE); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.`; })(),
    };
    const P = (h) => `<p style="margin:0;${FONT}">${h || "&nbsp;"}</p>`;
    const text = [], html = [];
    let list = [];
    const flush = () => { if (list.length) { html.push(`<ul style="margin:0 0 0 18px;padding:0;${FONT}">${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`); list = []; } };
    for (let raw of t.body) {
      if (raw.startsWith("?link ")) { if (!link) continue; raw = raw.slice(6); }
      if (raw === "{{link}}") {
        flush();
        if (link) {
          text.push(LINK_INTRO, link);
          html.push(P(esc(LINK_INTRO)), P(`<a href="${esc(link)}">${LINK_TEXT}</a>`));
        } else {
          text.push(LINK_OFFEN); html.push(P(esc(LINK_OFFEN)));
        }
        continue;
      }
      const l = fill(raw, v);
      text.push(l);
      if (l.startsWith("- ")) { list.push(l.slice(2)); continue; }
      flush();
      html.push(P(esc(l)));
    }
    flush();
    return { subject: fill(t.subject, v), text: text.join("\n"), html: html.join("") + "<p>&nbsp;</p>", needsLink: !!t.link, linkKind: t.link || null, hasLink: !!link };
  }

  const label = (k) => TEXTS[k]?.label || k;
  window.RootsRecruitingTexts = { build, label, fmtDate, esc, validUrl, MAIL_KINDS: ["ansprache", "erst", "zweit", "case", "absage", "absage_kurz"], TERMIN_KINDS: ["erst_termin", "zweit_termin", "case_termin"] };
})();
