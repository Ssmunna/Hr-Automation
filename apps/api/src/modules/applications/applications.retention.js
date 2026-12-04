import { clock } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { audit } from '../audit/audit.service.js';

const BATCH = 200;
const FINAL = ['REJECTED', 'WITHDRAWN'];

/** Calendar months back from now, so "12 months" really is a year. */
function monthsAgo(now, months) {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

/**
 * Retention (Q47): a person whose every application ended (rejected or withdrawn) more than `retention.candidate_months`
 * ago is anonymised. Contact details, answers, files and message texts go; counts, statuses and history stay, so reports
 * still add up. One transaction per person: an interrupted run leaves finished people finished and the rest for tomorrow.
 */
export function createRetention({ prisma, storage, logger }) {
  async function anonymiseOne(id) {
    const keys = [];
    const done = await prisma.$transaction(async (tx) => {
      const c = await tx.candidate.findUnique({
        where: { id },
        include: {
          applications: { select: { id: true, status: true, cvFileId: true, submissionId: true } },
          leads: { select: { id: true, attachments: { select: { fileId: true } } } },
        },
      });
      if (!c || c.anonymizedAt) return false;
      const now = clock.now();
      const fileIds = new Set();
      for (const a of c.applications) {
        if (a.cvFileId) fileIds.add(a.cvFileId);
        const linked = await tx.formSubmissionFile.findMany({
          where: { submissionId: a.submissionId },
          select: { fileId: true },
        });
        for (const f of linked) fileIds.add(f.fileId);
        await tx.formSubmission.update({
          where: { id: a.submissionId },
          data: { answers: {}, answersEnc: null },
        });
      }
      for (const l of c.leads) for (const a of l.attachments) fileIds.add(a.fileId);
      const files = await tx.file.findMany({
        where: { id: { in: [...fileIds] }, deletedAt: null },
        select: { id: true, objectKey: true },
      });
      if (files.length) {
        await tx.file.updateMany({
          where: { id: { in: files.map((f) => f.id) } },
          data: { deletedAt: now },
        });
        keys.push(...files.map((f) => f.objectKey));
      }
      for (const l of c.leads)
        await tx.lead.update({
          where: { id: l.id },
          data: {
            fromEmail: `anon+${l.id}@invalid`,
            fromName: null,
            subject: null,
            bodySnippet: null,
          },
        });
      await tx.candidateConsent.updateMany({ where: { candidateId: id }, data: { ip: null } });
      // The messages stay as facts (what, when, status); what was written and to whom does not.
      await tx.notification.updateMany({
        where: { recipientCandidateId: id },
        data: { body: null, subject: null, variables: {}, toAddress: null },
      });
      await tx.candidate.update({
        where: { id },
        data: {
          fullName: 'Anonymised',
          email: `anon+${id}@invalid`,
          phone: null,
          fatherName: null,
          address: null,
          nidEnc: null,
          nidHash: null,
          nidLast4: null,
          whatsappConsent: false,
          whatsappConsentAt: null,
          anonymizedAt: now,
        },
      });
      await audit(tx, null, {
        action: 'candidate.anonymize',
        entityType: 'Candidate',
        entityId: id,
        after: { applications: c.applications.length, files: files.length },
      });
      return true;
    });
    // Removing the stored objects happens after the commit: a failure leaves an orphan, never a half-anonymised person.
    for (const key of keys) {
      try {
        await storage?.remove?.(key);
      } catch (err) {
        logger?.warn({ key, err: err.message }, 'could not remove a stored file');
      }
    }
    return done;
  }

  return {
    async anonymize() {
      const months = await getSetting(prisma, 'retention.candidate_months');
      const cutoff = monthsAgo(clock.now(), months);
      const due = await prisma.candidate.findMany({
        where: {
          anonymizedAt: null,
          applications: {
            some: {},
            every: { status: { in: FINAL }, statusChangedAt: { lt: cutoff } },
          },
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      let anonymised = 0;
      for (const { id } of due) {
        try {
          if (await anonymiseOne(id)) anonymised += 1;
        } catch (err) {
          logger?.error({ id, err: err.message }, 'anonymisation failed for one candidate');
        }
      }
      return { anonymised };
    },
  };
}
