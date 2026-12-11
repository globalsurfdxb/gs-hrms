import type { Metadata } from 'next';

/* The candidate feedback link carries its token in the page URL: no referrer, so the token is never sent to another site,
   and never indexed (Q28, as the documents link — security finding L3). */
export const metadata: Metadata = {
  title: 'Your interview feedback',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default function FeedbackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
