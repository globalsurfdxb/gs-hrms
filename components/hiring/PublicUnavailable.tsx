'use client';

import { CareersFrame } from '@/components/hiring/Careers';
import { ENTITY_NAME } from '@/lib/org';

/** A public page the backend does not serve (connected to it): public applying was dropped, and the documents link
    waits for the pre-offer documents step. Shown in place of the demo page, so nothing pretends to work. */
export function PublicUnavailable({ title }: { title: string }) {
  return (
    <CareersFrame landing minimal title={title} foot={ENTITY_NAME}>
      <div className="cr2-wrap of2-center">
        <div className="cr2-empty">
          <h3>This page is not available</h3>
          <p>If you were sent here by {ENTITY_NAME}, please reply to the email you received and the HR team will help you.</p>
        </div>
      </div>
    </CareersFrame>
  );
}
