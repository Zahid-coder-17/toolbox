import type { Metadata } from 'next';
import Link from 'next/link';
import '../globals.css';
import { InternalTestingModeControl } from '@/components/admin/InternalTestingModeControl';

export const metadata: Metadata = {
  title: 'SEO Admin Dashboard | ToolBox',
  referrer: 'no-referrer',
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * Independent Administrative Root Layout.
 *
 * Intentionally excludes GoogleAnalyticsScript, gtag.js, AdSenseScript,
 * ConsentManager, and public tracking components so /admin/* routes
 * form a separate browser document boundary with zero analytics collection.
 */
export default function AdminRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold tracking-tight text-slate-900">
                Tool<span className="text-blue-600">Box</span> Admin
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                Analytics Isolated
              </span>
            </div>
            <nav aria-label="Admin navigation" className="flex items-center gap-4 text-xs font-medium text-slate-600">
              <Link href="/admin/seo" className="hover:text-slate-900">
                SEO Dashboard
              </Link>
              <Link href="/" className="text-blue-600 hover:underline">
                Public Site
              </Link>
            </nav>
          </div>
        </header>
        <InternalTestingModeControl />
        <main className="flex-1">{children}</main>
      </body>
    </html>
  );
}
