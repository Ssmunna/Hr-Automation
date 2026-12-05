import { richToHtml } from '../../lib/richText.js';
import { AppError } from '../../lib/errors.js';
import { clock, dhakaDate } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';

const isoDate = (d) => d.toISOString().slice(0, 10);

/** Everything here is public: only what a candidate should see, never ids of staff, status history or internal notes. */
export function createPublicJobsService({ prisma }) {
  const today = () => new Date(dhakaDate(clock.now()));

  async function company() {
    const [name, area, address, email] = await Promise.all(
      ['company.name', 'company.area', 'company.address', 'company.contact_email'].map((k) =>
        getSetting(prisma, k),
      ),
    );
    return { name, area, address, email };
  }

  return {
    company,

    /** Published circulars whose deadline has not passed (the deadline day itself is still open). */
    async list({ q, departmentId }) {
      const rows = await prisma.circular.findMany({
        where: {
          status: 'PUBLISHED',
          deadline: { gte: today() },
          ...(departmentId ? { departmentId } : {}),
          ...(q
            ? {
                OR: [
                  { title: { contains: q, mode: 'insensitive' } },
                  { department: { name: { contains: q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        orderBy: [{ deadline: 'asc' }, { publishedAt: 'desc' }],
        include: { department: { select: { id: true, name: true } } },
        take: 200,
      });
      return {
        company: await company(),
        jobs: rows.map((c) => ({
          slug: c.slug,
          title: c.title,
          department: c.department,
          workMode: c.workMode,
          employmentType: c.employmentType,
          deadline: isoDate(c.deadline),
        })),
      };
    },

    async get(slug) {
      const c = await prisma.circular.findFirst({
        where: { slug, status: { in: ['PUBLISHED', 'CLOSED'] } },
        include: {
          department: { select: { id: true, name: true } },
          officeLocation: { select: { name: true } },
        },
      });
      if (!c) throw new AppError('NOT_FOUND', 'Job not found');
      const isOpen = c.status === 'PUBLISHED' && c.deadline >= today();
      const base = {
        slug: c.slug,
        title: c.title,
        department: c.department,
        company: await company(),
        isOpen,
      };
      if (!isOpen) return base; // a closed position shows no details
      const sub = c.circularSubmissionId
        ? await prisma.formSubmission.findUnique({ where: { id: c.circularSubmissionId } })
        : null;
      const a = sub?.answers ?? {};
      return {
        ...base,
        workMode: c.workMode,
        employmentType: c.employmentType,
        vacancies: c.vacancies,
        deadline: isoDate(c.deadline),
        officeName: c.officeLocation?.name ?? null,
        salary:
          c.showSalary && (c.salaryMin || c.salaryMax)
            ? { min: c.salaryMin?.toString() ?? null, max: c.salaryMax?.toString() ?? null }
            : null,
        // safe HTML (older circulars hold plain lines and are turned into a list here)
        qualifications: richToHtml(a.qualifications),
        responsibilities: richToHtml(a.responsibilities),
        benefits: richToHtml(a.benefits),
        experienceYears: a.experience_years ?? null,
        aboutTeam: richToHtml(a.about_team) || null,
      };
    },
  };
}
