import { readFile } from 'node:fs/promises';

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

/**
 * `/jobs/:slug` is served by the API so shared links (Facebook, LinkedIn) show a proper title and preview card,
 * without server-rendering the whole app. The built index.html gets the job's meta tags; the SPA then takes over.
 */
export function jobMeta({ indexHtmlPath, service, appUrl }) {
  return async (req, res, next) => {
    let html;
    try {
      html = await readFile(indexHtmlPath, 'utf8');
    } catch {
      return next(); // no built web app next to the API (development): the Vite dev server handles the page
    }
    let status = 200;
    let title = 'Jobs';
    let description = 'Open positions';
    try {
      const job = await service.get(req.params.slug);
      title = `${job.title} · ${job.company.name}`;
      description = job.isOpen
        ? `${job.department.name} · ${job.company.area}. Apply by ${job.deadline}.`
        : 'This position is closed.';
    } catch {
      status = 404;
    }
    const url = `${appUrl}/jobs/${req.params.slug}`;
    const tags = [
      `<meta name="description" content="${esc(description)}" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:title" content="${esc(title)}" />`,
      `<meta property="og:description" content="${esc(description)}" />`,
      `<meta property="og:url" content="${esc(url)}" />`,
      `<meta name="twitter:card" content="summary" />`,
    ].join('\n    ');
    res
      .status(status)
      .type('html')
      .send(
        html
          .replace(/<title>.*?<\/title>/, `<title>${esc(title)}</title>`)
          .replace('</head>', `    ${tags}\n  </head>`),
      );
  };
}
