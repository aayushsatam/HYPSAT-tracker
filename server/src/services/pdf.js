// Note: pdfkit's built-in Helvetica covers Latin text only. Register a Unicode
// font here if names or content use other scripts.
const fs = require('node:fs');
const {
  workDocument,
  taskSheetDocument,
  employeeSheetDocument,
} = require('./workDocument');
const clock = require('./clock');

function newDocument() {
  // Loaded on first use so the server starts quickly.
  const PDFDocument = require('pdfkit');
  return new PDFDocument({ margin: 50, bufferPages: true });
}

function render(res, filename, draw) {
  const doc = newDocument();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  doc.pipe(res);
  draw(doc);
  doc.end();
}

const heading = (doc, text) =>
  doc.moveDown().font('Helvetica-Bold').fontSize(13).text(text).font('Helvetica');
const body = (doc, text) => doc.fontSize(10).text(text);
const bullets = (doc, items) =>
  body(doc, items.length ? items.map((i) => `• ${i}`).join('\n') : 'None');
const stamp = (date) => new Date(date).toISOString();

function signedProject(res, { version, signatures, names }) {
  const { snapshot, documentHash, lockedAt, revision } = version;
  render(res, `signed-project-v${revision}.pdf`, (doc) => {
    doc.font('Helvetica-Bold').fontSize(18).text(snapshot.title).font('Helvetica');
    body(doc, `Deadline: ${snapshot.deadline} (${snapshot.timezone})`);
    body(doc, `Revision ${revision}, locked ${stamp(lockedAt)}`);
    body(doc, `SHA-256: ${documentHash}`);
    heading(doc, 'Description');
    body(doc, snapshot.description);
    heading(doc, 'Members');
    bullets(
      doc,
      snapshot.members.map(
        (m) =>
          `${names.get(m.userId) ?? m.userId} — ${m.projectRole}${m.mustSign ? ' (signer)' : ''}`,
      ),
    );
    heading(doc, 'Signatures');
    for (const s of signatures) {
      doc.moveDown(0.5);
      body(doc, `${names.get(String(s.userId)) ?? s.userId} — ${stamp(s.signedAt)}`);
      if (s.type === 'typed') {
        doc.font('Helvetica-Oblique').fontSize(14).text(s.signature).font('Helvetica');
        continue;
      }
      try {
        doc.image(Buffer.from(s.signature.split(',')[1], 'base64'), { fit: [200, 60] });
      } catch {
        body(doc, '(signature image could not be read)');
      }
    }
  });
}

function meetingRecord(res, { project, meeting, report, minutes, names }) {
  render(res, `week-${meeting.weekNumber}.pdf`, (doc) => {
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(`${project.title} — week ${meeting.weekNumber}`)
      .font('Helvetica');
    body(doc, `Meeting: ${stamp(meeting.scheduledAt)}`);
    const r = report.generatedJson;
    heading(doc, `Progress report (${r.status.replaceAll('_', ' ')})`);
    body(doc, r.summary);
    for (const [label, key] of [
      ['Achievements', 'achievements'],
      ['Blockers', 'blockers'],
      ['Risks', 'risks'],
      ['Suggested agenda', 'suggestedAgenda'],
    ]) {
      heading(doc, label);
      bullets(doc, r[key]);
    }
    heading(doc, 'Member highlights');
    bullets(
      doc,
      r.memberHighlights.map((h) => `${h.member}: ${h.highlight}`),
    );
    heading(doc, 'Minutes');
    if (!minutes) {
      body(doc, 'Not submitted yet.');
      return;
    }
    body(
      doc,
      `By ${names.get(String(minutes.writtenBy)) ?? 'unknown'} at ${stamp(minutes.submittedAt)}`,
    );
    body(doc, minutes.content);
    heading(doc, 'Decisions');
    bullets(doc, minutes.decisions);
    for (const a of minutes.addenda) {
      heading(doc, `Addendum — ${stamp(a.at)}`);
      body(doc, a.text);
    }
  });
}

function drawSignature(doc, record) {
  if (record.signatureType === 'typed') {
    doc.font('Helvetica-Oblique').fontSize(14).text(record.signature).font('Helvetica');
    return;
  }
  try {
    doc.image(Buffer.from(record.signature.split(',')[1], 'base64'), { fit: [200, 60] });
  } catch {
    body(doc, '(signature image could not be read)');
  }
}

// Task sheet design: navy banner, royal-blue accents, like the web app.
const C = {
  navy: '#0b1230',
  blue: '#2147f5',
  pale: '#e9eeff',
  line: '#d3dbf5',
  ink: '#10162f',
  muted: '#5b6588',
};
const LEFT = 50;
const VALUE = 100; // where the value column starts, inside each task
const width = (doc) => doc.page.width - LEFT * 2;
const room = (doc, need) => {
  if (doc.y + need > doc.page.height - 60) doc.addPage();
};

const sheet = {
  banner(doc, { title, name, created }) {
    const w = doc.page.width;
    doc.rect(0, 0, w, 120).fill(C.navy);
    doc.rect(0, 0, w, 5).fill(C.blue);
    doc.fillColor('#8fa4ff').font('Helvetica-Bold').fontSize(9);
    doc.text('TRAVOINSPIRE', LEFT, 32, { characterSpacing: 2 });
    doc.fillColor('#ffffff').fontSize(28).text(title, LEFT, 48);
    doc.fillColor('#c9d3ff').font('Helvetica').fontSize(13).text(name, LEFT, 86);
    doc.fontSize(9).text(created, LEFT, 34, { width: width(doc), align: 'right' });
    doc.y = 144;
  },
  stats(doc, items) {
    const gap = 10;
    const tile = (width(doc) - gap * (items.length - 1)) / items.length;
    const y = doc.y;
    items.forEach(([n, label], i) => {
      const x = LEFT + i * (tile + gap);
      doc.roundedRect(x, y, tile, 58, 8).fill(C.pale);
      doc.rect(x, y + 14, 3, 30).fill(C.blue);
      doc.fillColor(C.blue).font('Helvetica-Bold').fontSize(22);
      doc.text(String(n), x + 14, y + 10, { width: tile - 20 });
      doc.fillColor(C.muted).font('Helvetica').fontSize(8.5);
      doc.text(label, x + 14, y + 38, { width: tile - 20 });
    });
    doc.y = y + 58 + 24;
  },
  taskStart(doc, value) {
    room(doc, 150);
    if (doc.y > 160) doc.y += 18; // space between tasks
    const [, num, title] = value.match(/^(\d+)\. ([\s\S]*)$/);
    const y = doc.y;
    doc.roundedRect(LEFT, y, width(doc), 40, 8).fill(C.pale);
    doc.circle(LEFT + 22, y + 20, 12).fill(C.blue);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11);
    doc.text(num, LEFT + 10, y + 15.5, { width: 24, align: 'center' });
    doc.fillColor(C.navy).fontSize(14);
    doc.text(title, LEFT + 42, y + 13, {
      width: width(doc) - 230,
      lineBreak: false,
      ellipsis: true,
    });
    doc.bar = y;
    doc.y = y + 40;
  },
  pill(doc, text, tone) {
    doc.font('Helvetica-Bold').fontSize(8.5);
    const w = doc.widthOfString(text) + 20;
    const x = LEFT + width(doc) - w - 12;
    const strong = tone === 'strong';
    doc.roundedRect(x, doc.bar + 11.5, w, 17, 8.5).fill(strong ? C.blue : '#ffffff');
    doc.fillColor(strong ? '#ffffff' : C.blue);
    doc.text(text, x + 10, doc.bar + 16, { lineBreak: false });
    doc.x = LEFT;
    doc.y = doc.bar + 40;
  },
  row(doc, text, label) {
    const x = LEFT + VALUE;
    doc.font('Helvetica').fontSize(10);
    const h = doc.heightOfString(text, { width: width(doc) - VALUE - 8 });
    room(doc, Math.min(h, 60) + 18);
    const y = doc.y;
    doc
      .moveTo(LEFT, y)
      .lineTo(LEFT + width(doc), y)
      .lineWidth(0.5)
      .strokeColor(C.line)
      .stroke();
    doc.fillColor(C.muted).font('Helvetica-Bold').fontSize(8);
    doc.text(label.toUpperCase(), LEFT + 12, y + 10, {
      width: VALUE - 20,
      characterSpacing: 0.6,
    });
    doc.fillColor(C.ink).font('Helvetica').fontSize(10);
    doc.text(text, x, y + 9, { width: width(doc) - VALUE - 8 });
    doc.x = LEFT;
    doc.y = Math.max(doc.y, y + 28) + 6;
  },
  signature(doc, record) {
    room(doc, 70);
    doc.fillColor(C.navy);
    doc.x = LEFT + VALUE;
    drawSignature(doc, record);
    doc.x = LEFT;
  },
  small(doc, text) {
    doc.fillColor(C.muted).font('Helvetica').fontSize(7);
    doc.text(text, LEFT + VALUE, doc.y + 2, { width: width(doc) - VALUE - 8 });
    doc.x = LEFT;
    doc.y += 14;
  },
  muted(doc, text) {
    doc.fillColor(C.muted).font('Helvetica-Oblique').fontSize(10);
    doc.text(text, LEFT + 12, doc.y + 4, { width: width(doc) });
    doc.x = LEFT;
    doc.y += 8;
  },
  teamStart(doc, name, count) {
    room(doc, 110);
    if (doc.y > 160) doc.y += 14;
    const y = doc.y;
    doc.roundedRect(LEFT, y, width(doc), 32, 8).fill(C.pale);
    doc.rect(LEFT, y + 8, 3, 16).fill(C.blue);
    doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(13);
    doc.text(name, LEFT + 14, y + 9, { lineBreak: false });
    const label = String(count);
    const w = doc.widthOfString(label) + 16;
    doc.roundedRect(LEFT + width(doc) - w - 10, y + 7, w, 18, 9).fill(C.blue);
    doc
      .fillColor('#ffffff')
      .fontSize(9)
      .text(label, LEFT + width(doc) - w - 2, y + 12, { lineBreak: false });
    doc.x = LEFT;
    doc.y = y + 32;
  },
  person(doc, p) {
    room(doc, 52);
    const y = doc.y;
    const full = width(doc);
    doc
      .moveTo(LEFT, y)
      .lineTo(LEFT + full, y)
      .lineWidth(0.5)
      .strokeColor(C.line)
      .stroke();
    doc.circle(LEFT + 22, y + 24, 14).fill(C.blue);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11);
    doc.text(p.name.trim()[0].toUpperCase(), LEFT + 8, y + 19.5, {
      width: 28,
      align: 'center',
      lineBreak: false,
    });
    doc
      .fillColor(C.ink)
      .fontSize(11)
      .text(p.name, LEFT + 44, y + 12, { width: 150, lineBreak: false, ellipsis: true });
    doc
      .fillColor(C.blue)
      .font('Helvetica')
      .fontSize(9)
      .text(p.designation, LEFT + 44, y + 28, {
        width: 150,
        lineBreak: false,
        ellipsis: true,
      });
    doc
      .fillColor(C.ink)
      .fontSize(9.5)
      .text(p.email, LEFT + 205, y + 12, {
        width: 175,
        lineBreak: false,
        ellipsis: true,
      });
    doc
      .fillColor(C.muted)
      .fontSize(8.5)
      .text(`${p.phone}  •  ${p.whatsapp}`, LEFT + 205, y + 28, {
        width: 175,
        lineBreak: false,
        ellipsis: true,
      });
    const active = p.state === 'Active';
    doc.font('Helvetica-Bold').fontSize(8.5);
    const w = doc.widthOfString(p.state) + 18;
    const x = LEFT + full - w - 6;
    doc.roundedRect(x, y + 16, w, 17, 8.5).fill(active ? C.blue : C.pale);
    doc
      .fillColor(active ? '#ffffff' : C.blue)
      .text(p.state, x + 9, y + 20.5, { lineBreak: false });
    doc.x = LEFT;
    doc.y = y + 48;
  },
  point(doc, text) {
    doc.font('Helvetica').fontSize(10);
    const w = width(doc) - 30;
    room(doc, doc.heightOfString(text, { width: w }) + 8);
    const y = doc.y + 6;
    doc.circle(LEFT + 14, y + 5, 2.5).fill(C.blue);
    doc.fillColor(C.ink).text(text, LEFT + 26, y, { width: w });
    doc.x = LEFT;
  },
  h(doc, text) {
    room(doc, 110);
    if (doc.y > 160) doc.y += 20;
    doc.fillColor(C.blue).font('Helvetica-Bold').fontSize(15).text(text, LEFT, doc.y);
    doc.y += 5;
    doc
      .moveTo(LEFT, doc.y)
      .lineTo(LEFT + width(doc), doc.y)
      .lineWidth(1)
      .strokeColor(C.line)
      .stroke();
    doc.y += 8;
  },
  para(doc, text) {
    room(doc, 60);
    doc.fillColor(C.ink).font('Helvetica').fontSize(10.5);
    doc.text(text, LEFT, doc.y, { width: width(doc), lineGap: 3 });
    doc.y += 8;
  },
  // One running paragraph per person, starting with their name in bold.
  who(doc, name, text) {
    room(doc, 60);
    doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(10.5);
    doc.text(`${name}: `, LEFT, doc.y, {
      width: width(doc),
      lineGap: 3,
      continued: true,
    });
    doc.fillColor(C.ink).font('Helvetica').text(text);
    doc.x = LEFT;
    doc.y += 8;
  },
  day(doc, label) {
    room(doc, 100);
    doc.font('Helvetica-Bold').fontSize(8);
    const w = doc.widthOfString(label) + 22;
    const x = LEFT + (width(doc) - w) / 2;
    const y = doc.y + 14;
    doc
      .moveTo(LEFT, y + 8)
      .lineTo(LEFT + width(doc), y + 8)
      .lineWidth(0.5)
      .strokeColor(C.line)
      .stroke();
    doc.roundedRect(x, y, w, 16, 8).fill(C.pale);
    doc.fillColor(C.muted).text(label, x + 11, y + 5, { lineBreak: false });
    doc.x = LEFT;
    doc.y = y + 22;
  },
  // A chat bubble: the lead's are solid blue on the right, others pale on the left.
  bubble(doc, { who, when, text, lead }) {
    const max = 330;
    const pad = 12;
    doc.font('Helvetica-Bold').fontSize(8.5);
    const head = doc.widthOfString(who) + doc.widthOfString(when) + 30;
    doc.font('Helvetica').fontSize(10);
    const longest = Math.max(...text.split('\n').map((line) => doc.widthOfString(line)));
    const w = Math.min(max, Math.max(head, longest + 2) + pad * 2);
    const h = doc.heightOfString(text, { width: w - pad * 2 }) + 30;
    room(doc, h + 10);
    const y = doc.y + 8;
    const x = lead ? LEFT + width(doc) - w - 30 : LEFT + 30;
    const face = lead ? LEFT + width(doc) - 11 : LEFT + 11;
    doc.circle(face, y + 11, 11).fill(lead ? C.navy : C.blue);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
    doc.text(who[0].toUpperCase(), face - 11, y + 7.5, {
      width: 22,
      align: 'center',
      lineBreak: false,
    });
    doc.roundedRect(x, y, w, h, 10).fill(lead ? C.blue : C.pale);
    doc
      .fillColor(lead ? '#ffffff' : C.blue)
      .font('Helvetica-Bold')
      .fontSize(8.5);
    doc.text(who, x + pad, y + 8, { lineBreak: false });
    const used = doc.widthOfString(who);
    doc
      .fillColor(lead ? '#cdd8ff' : C.muted)
      .font('Helvetica')
      .fontSize(7.5);
    doc.text(when, x + pad + used + 10, y + 9, { lineBreak: false });
    doc.fillColor(lead ? '#ffffff' : C.ink).fontSize(10);
    doc.text(text, x + pad, y + 21, { width: w - pad * 2 });
    doc.x = LEFT;
    doc.y = y + h;
  },
  page(doc) {
    doc.addPage();
  },
};

function drawFooters(doc, label) {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    const y = doc.page.height - 36;
    doc.page.margins.bottom = 0; // writing here must not add a page
    doc
      .moveTo(LEFT, y - 8)
      .lineTo(LEFT + width(doc), y - 8)
      .lineWidth(0.5)
      .strokeColor(C.line)
      .stroke();
    doc.fillColor(C.muted).font('Helvetica').fontSize(8);
    doc.text(label, LEFT, y, { width: width(doc) / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${count}`, LEFT + width(doc) / 2, y, {
      width: width(doc) / 2,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = 50;
  }
}

function drawBlocks(doc, blocks) {
  const designed = blocks.some(([kind]) => kind === 'banner');
  for (const [kind, value, extra] of blocks) {
    if (designed) {
      sheet[kind](doc, value, extra);
    } else if (kind === 'title') {
      doc.font('Helvetica-Bold').fontSize(18).text(value).font('Helvetica');
    } else if (kind === 'heading') {
      heading(doc, value);
    } else if (kind === 'strong') {
      doc.font('Helvetica-Bold').fontSize(11).text(value).font('Helvetica');
    } else if (kind === 'signature') {
      drawSignature(doc, value);
    } else if (kind === 'page') {
      doc.addPage();
    } else {
      body(doc, value);
    }
  }
  if (designed)
    drawFooters(doc, `Travoinspire · ${blocks.find(([k]) => k === 'banner')[1].title}`);
}

/** The signed work document. Its wording comes from workDocument.js. */
function workRecord(res, record) {
  const signedOn = record.agreements.at(-1) ?? record.proposal;
  const date = signedOn
    ? `-signed-${new Date(signedOn.signedAt).toISOString().slice(0, 10)}`
    : '';
  render(res, `work${date}.pdf`, (doc) =>
    drawBlocks(doc, workDocument(record, clock.now())),
  );
}

function taskSheet(res, records) {
  const date = clock.now().toISOString().slice(0, 10);
  render(res, `task-sheet-${date}.pdf`, (doc) =>
    drawBlocks(doc, taskSheetDocument(records, clock.now())),
  );
}

function employeeSheet(res, people, teams) {
  const date = clock.now().toISOString().slice(0, 10);
  render(res, `employee-sheet-${date}.pdf`, (doc) =>
    drawBlocks(doc, employeeSheetDocument(people, teams, clock.now())),
  );
}

function projectSummary(res, { blocks }) {
  const date = clock.now().toISOString().slice(0, 10);
  render(res, `updates-summary-${date}.pdf`, (doc) => drawBlocks(doc, blocks));
}

/** Writes one PDF to a file on this computer. */
function writeBlocks(file, blocks) {
  return new Promise((resolve, reject) => {
    const doc = newDocument();
    const out = fs.createWriteStream(file);
    out.on('finish', resolve);
    out.on('error', reject);
    doc.pipe(out);
    drawBlocks(doc, blocks);
    doc.end();
  });
}

module.exports = {
  signedProject,
  meetingRecord,
  workRecord,
  taskSheet,
  employeeSheet,
  projectSummary,
  writeBlocks,
};
