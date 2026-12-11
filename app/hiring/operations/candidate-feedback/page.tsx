'use client';

import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, EmptyState } from '@/components/ui/Card';
import { ArrowLeftIcon, FileTextIcon } from '@/components/icons';
import { API_ENABLED } from '@/lib/api';
import { ServerCandidateFeedbackForms } from '@/components/hiring/ServerCandidateFeedbackForms';

/* Operations → Candidate feedback forms (Q28). Built on the backend only: the demo data has no candidate feedback. */
export default function CandidateFeedbackFormsPage() {
  return API_ENABLED ? <ServerCandidateFeedbackForms /> : <DemoNotice />;
}

function DemoNotice() {
  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader eyebrow="Operations" title="Candidate feedback forms" />
      <Card>
        <EmptyState icon={<FileTextIcon />} title="Needs the HRMS server" description="Candidate feedback forms are kept on the server. They are not part of the demo data." />
      </Card>
    </div>
  );
}
