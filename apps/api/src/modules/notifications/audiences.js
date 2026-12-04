/**
 * Audience → recipients (08-notifications-templates.md §3). A recipient is
 *   { key, userId?, candidateId?, name, email?, phone?, whatsappConsent?, telegramChatId? }
 * `key` identifies the person inside the dedupe key.
 */
const fromUser = (u, links = []) => ({
  key: u.id,
  userId: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  telegramChatId: links.find((l) => l.channel === 'TELEGRAM' && l.isEnabled)?.externalId,
});

export function createAudienceResolver({ prisma }) {
  const usersWhere = (where) =>
    prisma.user
      .findMany({ where: { status: 'ACTIVE', ...where }, include: { channelLinks: true } })
      .then((rows) => rows.map((u) => fromUser(u, u.channelLinks)));
  const byIds = (ids = []) => (ids.length ? usersWhere({ id: { in: ids } }) : []);
  const byGlobalRole = (key) =>
    usersWhere({ roles: { some: { role: { key }, departmentId: null } } });

  const resolvers = {
    USER: (p) => byIds([p.userId ?? p.delegateId].filter(Boolean)),
    HR: () => byGlobalRole('HR'),
    CEO: () => byGlobalRole('CEO'),
    ADMIN: () => byGlobalRole('ADMIN'),
    MARKETING: () => byGlobalRole('MARKETING'),
    SUPERVISOR: (p) =>
      usersWhere({
        roles: { some: { role: { key: 'SUPERVISOR' }, departmentId: p.departmentId } },
      }),
    ASSIGNED_SORTERS: (p) => byIds(p.sorterIds),
    PANEL: (p) => byIds(p.panelUserIds),
    TECH_REVIEWERS: (p) => byIds(p.reviewerIds),
    EMPLOYEE: (p) => byIds([p.employeeUserId].filter(Boolean)),
    CANDIDATE: (p) =>
      p.candidate
        ? [
            {
              key: p.candidate.id ?? p.candidate.email,
              candidateId: p.candidate.id,
              isCandidate: true,
              name: p.candidate.name,
              email: p.candidate.email,
              phone: p.candidate.phone,
              whatsappConsent: Boolean(p.candidate.whatsappConsent),
            },
          ]
        : [],
    BANK: async () => {
      const row = await prisma.setting.findUnique({ where: { key: 'bank.email' } });
      return row?.value ? [{ key: 'bank', name: 'Bank', email: row.value }] : [];
    },
  };

  return async (audience, payload) => (resolvers[audience] ? resolvers[audience](payload) : []);
}
