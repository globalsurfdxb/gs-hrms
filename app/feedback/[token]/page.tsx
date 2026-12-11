'use client';

import { useParams } from 'next/navigation';
import { API_ENABLED } from '@/lib/api';
import { PublicUnavailable } from '@/components/hiring/PublicUnavailable';
import { ServerFeedbackLink } from '@/components/hiring/ServerFeedbackLink';

/** The candidate's interview feedback page (Q28), reached from the emailed link. Built on the backend only. */
export default function FeedbackPage() {
  const { token } = useParams<{ token: string }>();
  return API_ENABLED ? <ServerFeedbackLink token={token} /> : <PublicUnavailable title="Your interview feedback" />;
}
