import { clock } from '../../lib/time.js';

const TTL_SEC = 60;
const VERSION_KEY = 'acc:version';

/** Loads a user's roles and delegations once per request from a 60-second Redis cache. */
export function createAccessService({ prisma, redis }) {
  async function fromDb(userId) {
    const [userRoles, delegations] = await Promise.all([
      prisma.userRole.findMany({
        where: { userId },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      }),
      prisma.approvalDelegation.findMany({
        where: { delegateId: userId, revokedAt: null, endsAt: { gt: clock.now() } },
      }),
    ]);
    const global = new Set();
    const byDept = {};
    for (const ur of userRoles) {
      for (const rp of ur.role.permissions) {
        const key = rp.permission.key;
        if (ur.departmentId == null) global.add(key);
        else (byDept[key] ??= []).push(ur.departmentId);
      }
    }
    return {
      global: [...global].sort(),
      byDept,
      roles: userRoles.map((ur) => ({ key: ur.role.key, departmentId: ur.departmentId })),
      delegations: delegations.map((d) => ({
        id: d.id,
        delegatorId: d.delegatorId,
        keys: d.permissionKeys,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
      })),
    };
  }

  const cacheKey = async (userId) => `acc:${(await redis.get(VERSION_KEY)) ?? 0}:${userId}`;

  return {
    async load(userId) {
      const key = await cacheKey(userId);
      const hit = await redis.get(key);
      if (hit) return JSON.parse(hit);
      const access = await fromDb(userId);
      await redis.set(key, JSON.stringify(access), 'EX', TTL_SEC);
      return access;
    },
    /** One user's roles or delegations changed. */
    async invalidateUser(userId) {
      await redis.del(await cacheKey(userId));
    },
    /** A role's permissions changed: everyone's cached access is stale. */
    async invalidateAll() {
      await redis.incr(VERSION_KEY);
    },
  };
}
