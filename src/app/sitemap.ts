import { MetadataRoute } from 'next';
import { TOOLS, CATEGORIES } from '@/config/tools';
import { ARTICLES } from '@/config/articles';
import { getSiteUrl } from '@/lib/seo';

const SITE_LASTMOD = new Date('2026-12-03T03:00:00Z');

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getSiteUrl();
  const lastModified = SITE_LASTMOD;

  // Root
  const routes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified,
      changeFrequency: 'daily',
      priority: 1.0,
    },
  ];

  // Category pages (4)
  Object.values(CATEGORIES).forEach((cat) => {
    routes.push({
      url: `${baseUrl}${cat.href}`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    });
  });

  // All 24 Tool pages
  TOOLS.forEach((tool) => {
    routes.push({
      url: `${baseUrl}${tool.href}`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.8,
    });
  });

  // Blog Hub & Educational Articles
  routes.push({
    url: `${baseUrl}/blog`,
    lastModified,
    changeFrequency: 'weekly',
    priority: 0.8,
  });

  ARTICLES.forEach((article) => {
    routes.push({
      url: `${baseUrl}/blog/${article.slug}`,
      lastModified: new Date(article.dateModified),
      changeFrequency: 'monthly',
      priority: 0.7,
    });
  });

  // Informational pages
  ['/privacy', '/terms', '/disclaimer', '/about', '/contact'].forEach((path) => {
    routes.push({
      url: `${baseUrl}${path}`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    });
  });

  return routes;
}
