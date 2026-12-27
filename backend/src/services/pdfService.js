import crypto from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { getEnv } from '../config/env.js';
import { generateQrPngBuffer } from './qrService.js';
import { getStorageObjectBytes, putStorageObject } from './fileStorage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AAU_LOGO_PATH = path.resolve(__dirname, '..', '..', '..', 'frontend', 'public', 'aau-logo.jpg');
const MAIN_GATE_WATERMARK_PATH = path.resolve(__dirname, '..', 'assets', 'aau-main-gate-watermark.jpg');

const COLORS = {
  navy: '#0E2C59',
  navyDeep: '#0B244B',
  navyText: '#142D52',
  slateText: '#2D4669',
  mutedText: '#496387',
  iceBg: '#EAF1FA',
  iceCard: '#E9F0F9',
  ruleDark: '#1A3A69',
  ruleMid: '#8EA5C2',
  ruleLight: '#DCE6F2',
  wavePale: '#B8CDE6',
};

function drawCheckCircle(doc, cx, cy, r = 6.2) {
  doc.save();
  doc.circle(cx, cy, r).fill(COLORS.navy);
  doc
    .moveTo(cx - r * 0.44, cy + r * 0.04)
    .lineTo(cx - r * 0.1, cy + r * 0.36)
    .lineTo(cx + r * 0.46, cy - r * 0.3)
    .lineWidth(1.35)
    .lineCap('round')
    .lineJoin('round')
    .stroke('#FFFFFF');
  doc.restore();
}

function drawShieldBadge(doc, cx, cy, r = 13.5) {
  doc.save();
  doc.circle(cx, cy, r).fill(COLORS.navy);
  // Inner crisp white shield silhouette
  const sw = r * 0.54;
  const sh = r * 0.62;
  doc
    .moveTo(cx, cy - sh)
    .lineTo(cx + sw, cy - sh * 0.62)
    .lineTo(cx + sw, cy + sh * 0.02)
    .bezierCurveTo(cx + sw, cy + sh * 0.62, cx + sw * 0.36, cy + sh * 0.9, cx, cy + sh * 1.05)
    .bezierCurveTo(cx - sw * 0.36, cy + sh * 0.9, cx - sw, cy + sh * 0.62, cx - sw, cy + sh * 0.02)
    .lineTo(cx - sw, cy - sh * 0.62)
    .closePath()
    .fill('#FFFFFF');
  // Navy checkmark inside white shield
  doc
    .moveTo(cx - r * 0.25, cy + r * 0.04)
    .lineTo(cx - r * 0.04, cy + r * 0.24)
    .lineTo(cx + r * 0.3, cy - r * 0.16)
    .lineWidth(1.5)
    .lineCap('round')
    .lineJoin('round')
    .stroke(COLORS.navy);
  doc.restore();
}

function drawInfoIcon(doc, cx, cy, r = 5.5) {
  doc.save();
  doc.circle(cx, cy, r).fill(COLORS.navy);
  doc.circle(cx, cy - 2.1, 0.95).fill('#FFFFFF');
  doc
    .moveTo(cx, cy - 0.3)
    .lineTo(cx, cy + 3.1)
    .lineWidth(1.4)
    .lineCap('round')
    .stroke('#FFFFFF');
  doc.restore();
}

function drawBottomWaves(doc, pageW, pageH) {
  // Back pale blue wave
  doc.save();
  doc
    .moveTo(0, pageH - 40)
    .bezierCurveTo(pageW * 0.22, pageH - 52, pageW * 0.48, pageH - 18, pageW * 0.74, pageH - 36)
    .bezierCurveTo(pageW * 0.87, pageH - 45, pageW * 0.95, pageH - 48, pageW, pageH - 46)
    .lineTo(pageW, pageH)
    .lineTo(0, pageH)
    .closePath()
    .fill(COLORS.wavePale);
  doc.restore();

  // Front deep AAU navy wave
  doc.save();
  doc
    .moveTo(0, pageH - 34)
    .bezierCurveTo(pageW * 0.18, pageH - 46, pageW * 0.42, pageH - 14, pageW * 0.68, pageH - 28)
    .bezierCurveTo(pageW * 0.84, pageH - 36, pageW * 0.94, pageH - 38, pageW, pageH - 36)
    .lineTo(pageW, pageH)
    .lineTo(0, pageH)
    .closePath()
    .fill(COLORS.navy);
  doc.restore();
}

/**
 * Generates the official AAU Completion Record PDF buffer + SHA-256 hash (BR-061 to BR-063, DC-22).
 * Carries AAU Main Gate architectural header watermark, AAU seal, unique reference,
 * official form number, full approver names, QR code, and tamper-evident hash;
 * no certificate-based electronic signatures in v1 (BR-063).
 */
export async function buildCompletionPdfBuffer({ snapshot, verifyUrl }) {
  const qrBuffer = await generateQrPngBuffer(verifyUrl);

  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      info: {
        Title: `AAU Clearance Completion Record - ${snapshot.referenceNo}`,
        Author: 'Addis Ababa University - Office of the Registrar',
        Subject: 'Official Student Clearance Completion Record',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width; // 595.28
    const pageH = doc.page.height; // 841.89
    const marginL = 40;
    const marginR = 40;
    const contentW = pageW - marginL - marginR;

    // 1. Clean white page canvas + top soft pale ice-blue wash
    doc.rect(0, 0, pageW, pageH).fill('#FFFFFF');

    const topWash = doc.linearGradient(0, 0, 0, 265);
    topWash.stop(0, '#EDF3FB');
    topWash.stop(0.62, '#F6F9FD');
    topWash.stop(1, '#FFFFFF');
    doc.rect(0, 0, pageW, 265).fill(topWash);

    // 2. Top-right faded AAU 6 Kilo Main Gate architectural watermark (full-bleed width, zero seam)
    if (fsSync.existsSync(MAIN_GATE_WATERMARK_PATH)) {
      doc.save();
      doc.rect(0, 0, pageW, 270).clip();
      doc.opacity(0.75);
      const wmW = pageW + 30;
      const wmH = wmW * (9 / 16);
      doc.image(MAIN_GATE_WATERMARK_PATH, -4, -10, { width: wmW, height: wmH });
      doc.restore();

      // Gentle bottom fade so watermark melts seamlessly into pure white
      const bottomFade = doc.linearGradient(0, 215, 0, 270);
      bottomFade.stop(0, '#FFFFFF', 0);
      bottomFade.stop(1, '#FFFFFF', 1);
      doc.rect(0, 215, pageW, 55).fill(bottomFade);
    }

    // 3. Official Header Block (AAU Seal + Hairline + University Title)
    const sealSize = 58;
    const sealX = marginL;
    const sealY = 48;
    if (fsSync.existsSync(AAU_LOGO_PATH)) {
      doc.save();
      doc.circle(sealX + sealSize / 2, sealY + sealSize / 2, sealSize / 2 + 1).fill('#FFFFFF');
      doc.circle(sealX + sealSize / 2, sealY + sealSize / 2, sealSize / 2).clip();
      doc.image(AAU_LOGO_PATH, sealX, sealY, { width: sealSize, height: sealSize });
      doc.restore();
    }

    // Hairline vertical divider next to seal
    doc
      .moveTo(sealX + sealSize + 18, sealY + 2)
      .lineTo(sealX + sealSize + 18, sealY + sealSize - 2)
      .lineWidth(0.85)
      .stroke(COLORS.ruleMid);

    const headerTextX = sealX + sealSize + 34;
    doc
      .font('Times-Bold')
      .fontSize(17.5)
      .fillColor(COLORS.navy)
      .text('ADDIS ABABA UNIVERSITY', headerTextX, sealY + 11, {
        characterSpacing: 0.4,
        lineBreak: false,
      });

    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor(COLORS.navyText)
      .text('Office of the Registrar  ·  Clearance Completion Record', headerTextX, sealY + 34, {
        lineBreak: false,
      });

    // Subtle divider under header
    const headerRuleY = 126;
    doc
      .moveTo(marginL, headerRuleY)
      .lineTo(pageW - marginR, headerRuleY)
      .lineWidth(0.75)
      .stroke('#BACAE0');

    // 4. Metadata Block (aligned key : value pairs)
    const metaStartY = 142;
    const labelX = marginL;
    const colonX = 162;
    const valueX = 176;
    const valueW = pageW - valueX - marginR;

    const formLines = snapshot.formNoLabel
      ? `${snapshot.formName}\n(${snapshot.formNoLabel})`
      : snapshot.formName;

    const metaRows = [
      { label: 'Reference No.', value: snapshot.referenceNo || '—' },
      { label: 'Form', value: formLines || '—' },
      { label: 'Student', value: snapshot.studentName || '—' },
      { label: 'Completed At (UTC)', value: snapshot.completedAt || '—' },
    ];

    let cursorY = metaStartY;
    for (const row of metaRows) {
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLORS.navyText)
        .text(row.label, labelX, cursorY, { width: colonX - labelX - 6, lineBreak: false });

      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(COLORS.slateText)
        .text(':', colonX, cursorY, { lineBreak: false });

      doc.font('Helvetica').fontSize(9.5).fillColor(COLORS.navyText);
      const valHeight = doc.heightOfString(row.value, { width: valueW, lineGap: 2 });
      doc.text(row.value, valueX, cursorY, { width: valueW, lineGap: 2 });

      cursorY += Math.max(19, valHeight + 8);
    }

    // Crisp horizontal rule separating metadata and Office Approvals
    const sectionRuleY = cursorY + 10;
    doc
      .moveTo(34, sectionRuleY)
      .lineTo(pageW - 34, sectionRuleY)
      .lineWidth(0.95)
      .stroke(COLORS.ruleDark);

    // 5. "— Office Approvals" Heading
    const approvalsHeadingY = sectionRuleY + 20;
    doc.rect(34, approvalsHeadingY + 7, 44, 2.8).fill(COLORS.navy);
    doc
      .font('Times-Bold')
      .fontSize(15)
      .fillColor(COLORS.navy)
      .text('Office Approvals', 90, approvalsHeadingY, { lineBreak: false });

    // 6. Numbered Office Approvals List (auto-sized so 4..8 stages fit cleanly on 1 A4 page)
    const approvals = snapshot.approvals || [];
    const listTopY = approvalsHeadingY + 28;
    const verificationCardH = 132;
    const footerTopY = 758;
    const maxListBottomY = footerTopY - verificationCardH - 32; // ~594
    const availableListH = Math.max(140, maxListBottomY - listTopY);
    const rowCount = Math.max(1, approvals.length);
    const rowH = Math.min(46, Math.max(30, Math.floor(availableListH / rowCount)));

    const railX = 92;
    const officeTextX = 114;
    const pillW = 166;
    const pillH = 22;
    const pillX = pageW - 34 - pillW;

    let rowY = listTopY;
    if (approvals.length > 0) {
      // Continuous vertical hairline between step numbers and office descriptions
      doc
        .moveTo(railX, listTopY + 4)
        .lineTo(railX, listTopY + approvals.length * rowH - 6)
        .lineWidth(0.9)
        .stroke('#7A92B2');

      approvals.forEach((mark, idx) => {
        const seqNum = String(mark.sequenceNo ?? idx + 1).padStart(2, '0');
        const centerY = rowY + rowH / 2;

        // Serif zero-padded sequence number
        doc
          .font('Times-Bold')
          .fontSize(rowH >= 40 ? 18 : 15.5)
          .fillColor(COLORS.navy)
          .text(seqNum, 36, centerY - (rowH >= 40 ? 10 : 8.5), {
            width: 44,
            align: 'left',
            lineBreak: false,
          });

        // Office title + Full approver name (DC-22)
        const titleOffset = rowH >= 40 ? 14 : 11.5;
        doc
          .font('Times-Bold')
          .fontSize(rowH >= 40 ? 11.5 : 10.5)
          .fillColor(COLORS.navy)
          .text(mark.officeTitle || 'Approving Office', officeTextX, centerY - titleOffset, {
            width: pillX - officeTextX - 14,
            ellipsis: true,
            lineBreak: false,
          });

        doc
          .font('Helvetica')
          .fontSize(8.8)
          .fillColor(COLORS.slateText)
          .text(`Approved by ${mark.approverName || 'Authorized Officer'}`, officeTextX, centerY + 1, {
            width: pillX - officeTextX - 14,
            ellipsis: true,
            lineBreak: false,
          });

        // Timestamp pill with check circle
        const pillY = centerY - pillH / 2;
        doc.roundedRect(pillX, pillY, pillW, pillH, pillH / 2).fill(COLORS.iceBg);
        drawCheckCircle(doc, pillX + 14, centerY, 6.2);
        doc
          .font('Helvetica')
          .fontSize(8.2)
          .fillColor(COLORS.navyText)
          .text(mark.decidedAt || '', pillX + 26, centerY - 4, {
            width: pillW - 34,
            ellipsis: true,
            lineBreak: false,
          });

        // Subtle separator line between rows
        if (idx < approvals.length - 1) {
          doc
            .moveTo(officeTextX, rowY + rowH)
            .lineTo(pageW - 34, rowY + rowH)
            .lineWidth(0.55)
            .stroke(COLORS.ruleLight);
        }

        rowY += rowH;
      });
    } else {
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(COLORS.mutedText)
        .text('No office approvals recorded.', officeTextX, rowY + 10);
      rowY += 36;
    }

    // 7. Left vertical deep-navy edge accent bar with diagonal bevel notch below approvals
    const leftBarEndY = Math.min(rowY + 16, footerTopY - verificationCardH - 20);
    doc.save();
    doc
      .moveTo(0, 0)
      .lineTo(9.5, 0)
      .lineTo(9.5, leftBarEndY - 10)
      .lineTo(0, leftBarEndY)
      .closePath()
      .fill(COLORS.navy);
    doc.restore();

    // 8. Document Verification Card (QR Code + Shield Badge + BR-063 Electronically Generated Notice)
    const cardX = 30;
    const cardW = pageW - 60;
    const cardY = Math.max(rowY + 24, footerTopY - verificationCardH - 26);

    doc.roundedRect(cardX, cardY, cardW, verificationCardH, 14).fill(COLORS.iceCard);

    // Crisp white framed QR code on left
    const qrFrameSize = 104;
    const qrFrameX = cardX + 16;
    const qrFrameY = cardY + (verificationCardH - qrFrameSize) / 2;
    doc.roundedRect(qrFrameX, qrFrameY, qrFrameSize, qrFrameSize, 6).fill('#FFFFFF');
    doc.image(qrBuffer, qrFrameX + 4, qrFrameY + 4, {
      width: qrFrameSize - 8,
      height: qrFrameSize - 8,
    });

    // Vertical hairline divider inside verification card
    const cardDivX = qrFrameX + qrFrameSize + 20;
    doc
      .moveTo(cardDivX, cardY + 20)
      .lineTo(cardDivX, cardY + verificationCardH - 20)
      .lineWidth(0.8)
      .stroke('#9FB3CC');

    // Right verification details
    const cardRightX = cardDivX + 20;
    const cardRightW = cardX + cardW - cardRightX - 18;

    drawShieldBadge(doc, cardRightX + 14, cardY + 34, 13.5);
    doc
      .font('Times-Bold')
      .fontSize(15)
      .fillColor(COLORS.navy)
      .text('Document Verification', cardRightX + 38, cardY + 25, { lineBreak: false });

    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor(COLORS.navyText)
      .text(
        'Scan the QR code to verify this clearance record or visit the AAU Clearance Management System.',
        cardRightX + 38,
        cardY + 49,
        { width: cardRightW - 38, lineGap: 2.2 }
      );

    // Compact verification URL line
    if (verifyUrl) {
      doc
        .font('Helvetica')
        .fontSize(7.6)
        .fillColor(COLORS.mutedText)
        .text(verifyUrl, cardRightX + 38, cardY + 79, {
          width: cardRightW - 38,
          ellipsis: true,
          lineBreak: false,
        });
    }

    // Horizontal hairline inside verification card
    const noticeRuleY = cardY + 96;
    doc
      .moveTo(cardRightX, noticeRuleY)
      .lineTo(cardX + cardW - 18, noticeRuleY)
      .lineWidth(0.65)
      .stroke('#C8D6E8');

    // Electronically generated notice (BR-063)
    const noticeY = cardY + 109;
    drawInfoIcon(doc, cardRightX + 7, noticeY + 3.5, 5.5);
    doc
      .font('Helvetica')
      .fontSize(8.2)
      .fillColor(COLORS.navyText)
      .text(
        'This document is electronically generated and does not require a signature.',
        cardRightX + 18,
        noticeY - 0.5,
        { width: cardRightW - 18, lineBreak: false }
      );

    // 9. Official Footer Bar + Bottom Curved Wave Ribbon
    doc
      .moveTo(30, footerTopY)
      .lineTo(pageW - 30, footerTopY)
      .lineWidth(0.8)
      .stroke(COLORS.ruleDark);

    doc
      .font('Times-Bold')
      .fontSize(9.5)
      .fillColor(COLORS.navy)
      .text('ADDIS ABABA UNIVERSITY', 34, footerTopY + 14, {
        characterSpacing: 0.9,
        lineBreak: false,
      });

    // Vertical hairline before motto
    const mottoDivX = 396;
    doc
      .moveTo(mottoDivX, footerTopY + 9)
      .lineTo(mottoDivX, footerTopY + 28)
      .lineWidth(0.8)
      .stroke('#7A92B2');

    doc
      .font('Times-Italic')
      .fontSize(10.5)
      .fillColor(COLORS.navy)
      .text('Knowledge for a Better Ethiopia', mottoDivX + 14, footerTopY + 13, {
        width: contentW - 350,
        lineBreak: false,
      });

    drawBottomWaves(doc, pageW, pageH);

    doc.end();
  });

  const pdfHash = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, pdfHash };
}

export async function persistCompletionPdf(
  { requestId, buffer },
  { env = getEnv(), s3Client = null, db = null } = {}
) {
  const relPath = path.posix.join('pdfs', `completion-${requestId}-${Date.now()}.pdf`);
  await putStorageObject(relPath, buffer, {
    mimeType: 'application/pdf',
    metadata: { purpose: 'completion_document', requestId: String(requestId) },
    env,
    s3Client,
    db,
  });
  return relPath;
}

export async function verifyStoredPdfHash(
  pdfPath,
  expectedHash,
  { storageDriver = null, env = getEnv(), s3Client = null, db = null } = {}
) {
  try {
    const bytes = await getStorageObjectBytes(pdfPath, {
      storageDriver,
      env,
      s3Client,
      db,
    });
    const actual = crypto.createHash('sha256').update(bytes).digest('hex');
    return {
      bytes,
      integrity: actual === expectedHash ? 'HASH_OK' : 'HASH_MISMATCH',
    };
  } catch {
    return { bytes: null, integrity: 'HASH_MISMATCH' };
  }
}
