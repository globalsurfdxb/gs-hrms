/** Public pages, no sign-in: the careers pages (read a role and apply), and the candidate's private links — the offer
    and pre-offer documents (/offer/…), the interview feedback form (/feedback/<token>) and the onboarding form. */
export const isPublicPath = (pathname: string): boolean =>
  pathname === '/careers' ||
  pathname.startsWith('/careers/') ||
  pathname.startsWith('/offer/') ||
  pathname.startsWith('/feedback/') ||
  pathname.startsWith('/onboarding/form/');
