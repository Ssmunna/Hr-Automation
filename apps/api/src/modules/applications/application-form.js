import { AppError } from '../../lib/errors.js';

/** The form a circular uses: its own choice, else the department variant, else the default (published version). */
export async function resolveApplicationFormVersion(tx, circular) {
  const dept = await tx.department.findUnique({
    where: { id: circular.departmentId },
    select: { code: true },
  });
  const keys = [`application.${dept.code.toLowerCase()}`, 'application.default'];
  const candidates = circular.applicationFormId
    ? await tx.formDefinition.findMany({
        where: { id: circular.applicationFormId, deletedAt: null },
      })
    : await tx.formDefinition.findMany({ where: { key: { in: keys }, deletedAt: null } });
  const chosen = circular.applicationFormId
    ? candidates[0]
    : keys.map((k) => candidates.find((c) => c.key === k)).find(Boolean);
  const version =
    chosen &&
    (await tx.formVersion.findFirst({ where: { formId: chosen.id, status: 'PUBLISHED' } }));
  if (!version)
    throw new AppError('INVALID_STATE', 'The application form is not available right now');
  return version;
}
