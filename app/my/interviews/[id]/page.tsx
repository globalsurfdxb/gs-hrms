'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { API_ENABLED } from '@/lib/api';
import { ServerPanelCandidate } from '@/components/hiring/ServerPanelCandidate';

/** A candidate I interview, read-only (BR-HIR-049). The demo build has no such page: interviewers open the hiring
    profile there, so it sends them on. */
export default function PanelCandidatePage() {
  const { id } = useParams<{ id: string }>();
  return API_ENABLED ? <ServerPanelCandidate id={id} /> : <DemoRedirect id={id} />;
}

function DemoRedirect({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/hiring/candidates/${id}`);
  }, [router, id]);
  return null;
}
