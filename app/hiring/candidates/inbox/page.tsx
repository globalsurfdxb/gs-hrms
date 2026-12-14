'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { ServerCareersInbox } from '@/components/hiring/ServerCareersInbox';
import { API_ENABLED } from '@/lib/api';

/** HR's careers inbox (Q29 F2): applications sent on the public careers page. Only with the backend — the demo build
    adds careers applications straight to the candidates. */
export default function CareersInboxPage() {
  if (API_ENABLED)
    return (
      <Suspense fallback={null}>
        <ServerCareersInbox />
      </Suspense>
    );
  return (
    <div className="hm-page">
      <PageHeader eyebrow="Hiring Management" title="Careers inbox" description="Applications from the careers page wait here when the HRMS is connected to its server." />
      <p>
        In this demo, careers page applications go straight to <Link href="/hiring/candidates">Candidates</Link>.
      </p>
    </div>
  );
}
