import React from 'react';
import Link from 'next/link';

export default function AdminNotFound() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4 py-16">
      <div className="text-5xl font-black text-slate-800 mb-2">404</div>
      <h1 className="text-xl font-bold text-slate-900 mb-2">
        Administrative Page Not Found
      </h1>
      <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
        The requested administrative route does not exist.
      </p>
      <Link
        href="/admin/seo"
        className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
      >
        Return to SEO Dashboard
      </Link>
    </div>
  );
}
