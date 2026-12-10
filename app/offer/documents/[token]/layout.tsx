import type { Metadata } from 'next';

/* The documents link carries its token in the page URL: no referrer, so the token is never sent to another site
   (hiring 5a-ii, security finding L3). */
export const metadata: Metadata = {
  title: 'Your documents',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default function DocumentsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
