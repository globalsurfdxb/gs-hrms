import type { Metadata } from 'next';

/* The offer link carries its token in the page URL: no referrer, so the token is never sent to another site. */
export const metadata: Metadata = {
  title: 'Your offer',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default function OfferRespondLayout({ children }: { children: React.ReactNode }) {
  return children;
}
