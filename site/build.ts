import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  CHROME_WEB_STORE_URL,
  HOME_TITLE,
  NPM_URL,
  PAGES,
  PRODUCT_NAME,
  RELEASES_URL,
  REPO_URL,
  SITE_URL,
  type AnalyticsConfig,
  type PageConfig,
} from './config.ts';
import { htmlLink, markdownHref } from './links.ts';
import { llmsTxt } from './llmsTxt.ts';
import { renderMarkdown, rewriteMarkdownLinks, type Decorations, type RenderedMarkdown } from './markdown.ts';
import { renderPage } from './template.ts';
import { linkTarget, snippetName } from './tracking.ts';

export interface BuildOptions {
  analytics?: AnalyticsConfig;
}

const decorations: Decorations = {
  link: (href) => {
    const target = linkTarget(href);
    return target ? { 'data-track': target } : undefined;
  },
  code: (text) => ({ 'data-snippet': snippetName(text) }),
};

interface BuiltPage {
  page: PageConfig;
  rendered: RenderedMarkdown;
}

function structuredData(built: BuiltPage, version: string): object {
  const url = SITE_URL + built.page.slug;
  if (built.page.slug === '') {
    return {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: PRODUCT_NAME,
      description: built.rendered.description,
      url,
      applicationCategory: 'BrowserApplication',
      operatingSystem: 'Windows, macOS, Linux',
      softwareVersion: version,
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      installUrl: CHROME_WEB_STORE_URL,
      downloadUrl: RELEASES_URL,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      sameAs: [CHROME_WEB_STORE_URL, REPO_URL, NPM_URL],
    };
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: built.rendered.title,
    description: built.rendered.description,
    url,
    isPartOf: { '@type': 'WebSite', name: PRODUCT_NAME, url: SITE_URL },
  };
}

function sitemap(pages: BuiltPage[]): string {
  const urls = pages.map((built) => `  <url><loc>${SITE_URL}${built.page.slug}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export async function buildSite(repoRoot: string, outDir: string, options: BuildOptions = {}): Promise<string[]> {
  await rm(outDir, { recursive: true, force: true });
  const written: string[] = [];
  const write = async (relativePath: string, content: string) => {
    const target = path.join(outDir, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
    written.push(relativePath);
  };

  const extensionPackage = JSON.parse(await readFile(path.join(repoRoot, 'packages/extension/package.json'), 'utf8'));
  const version: string = extensionPackage.version;

  const pages: BuiltPage[] = [];
  for (const page of PAGES) {
    const markdown = await readFile(path.join(repoRoot, page.source), 'utf8');
    const parsed = renderMarkdown(markdown, (link) => htmlLink(link, page), decorations);
    const rendered = { ...parsed, description: page.description ?? parsed.description };
    const built = { page, rendered };
    pages.push(built);
    await write(
      `${page.slug}index.html`,
      renderPage({
        page,
        documentTitle: page.slug === '' ? HOME_TITLE : `${rendered.title} · ${PRODUCT_NAME}`,
        title: rendered.title,
        description: rendered.description,
        canonical: SITE_URL + page.slug,
        bodyHtml: rendered.html,
        structuredData: structuredData(built, version),
        analytics: options.analytics,
      }),
    );
    await write(`${page.slug}index.md`, rewriteMarkdownLinks(markdown, (href) => markdownHref(href, page)));
  }

  await write('llms.txt', llmsTxt(pages.map(({ page, rendered }) => ({ slug: page.slug, title: rendered.title, description: rendered.description }))));
  await write('sitemap.xml', sitemap(pages));
  await write('.nojekyll', '');

  await copyFile(path.join(repoRoot, 'site/style.css'), path.join(outDir, 'style.css'));
  written.push('style.css');
  await copyFile(path.join(repoRoot, 'site/site.js'), path.join(outDir, 'site.js'));
  written.push('site.js');
  await copyFile(path.join(repoRoot, 'packages/extension/icons/icon.svg'), path.join(outDir, 'icon.svg'));
  written.push('icon.svg');

  return written;
}
