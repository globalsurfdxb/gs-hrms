/* The careers privacy notice (/careers/privacy) and the consent text on the apply form, and their version. The form
   sends the version with every application and the backend refuses any other (400 careers.consent_outdated), so
   change the text and CAREERS_CONSENT_VERSION together, in step with the backend's CAREERS_CONSENT_VERSION
   (gs-hrms-backend src/modules/hiring/domain/careers-apply.ts).

   2026-12-15: interim text, written from what the system does, with the recommended answers to the points left to
   Legal ("Careers privacy notice and consent text — draft for Legal"). Replace it with Legal's approved text and a
   new version date once it comes. The deletion periods below are built into the backend (BR-HIR-055, BR-HIR-071):
   change the code first if they change.

   The notice promises no virus check: until the move to Azure the backend may take CVs unscanned (accepted risk,
   2026-12-15). Once a scanner runs again, add the check back (a purpose, How we protect it, the deletion row for a CV
   that failed it) with a new version. No one had applied online under 2026-12-15 before this wording, so it kept that
   version. */

export const CAREERS_CONSENT_VERSION = '2026-12-15';

/** The notice's date, as shown on the page. */
export const CAREERS_PRIVACY_DATE = '15 December 2026';

export const CAREERS_PRIVACY_PATH = '/careers/privacy';

/** Where applicants send privacy requests. */
export const CAREERS_PRIVACY_EMAIL = 'talent@globalsurf.ae';

/** Who hires for a job, by its location. */
export const CAREERS_ENTITIES = [
  {
    where: 'Jobs in Dubai, UAE',
    name: 'Global Surf Digital Media L.L.C',
    address: 'P.O. Box 13653, 901 SIT Tower, Dubai Silicon Oasis, Dubai, UAE',
  },
  {
    where: 'Jobs in Kochi, India',
    name: 'Global Surf IT Pvt Ltd',
    address: '10G, Tower 2, Trans Asia Cyberpark, Infopark Phase 2, Kakkanad, Kochi, Keralam 682303, India',
  },
] as const;
