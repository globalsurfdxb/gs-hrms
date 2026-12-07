'use client';

import { GsLogo } from '@/components/brand/GsLogo';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { APP_MODULES, HIRING_TABS, RAIL_LABEL, RailModule, inModule, resolveLocation } from '@/lib/nav';
import { getLaLastRail, laCall, laIcon, useLaChrome } from '@/lib/laStore';
import { lastModule } from '@/lib/lastModule';
import { hiringLevelFor, hiringPageAllowed } from '@/lib/hiringAccess';
import { usePermissions } from '@/lib/auth';
import { CheckIcon, ChevronRightIcon, ClockIcon, ExitIcon, FileTextIcon, GearIcon, GridIcon, HomeIcon, InboxIcon, JoinIcon, OpsIcon, PackageIcon, PeopleIcon, ReceiptIcon, RefreshIcon, ReportsIcon } from '@/components/icons';

const MODULE_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  employee: PeopleIcon,
  hiring: JoinIcon,
  'asset-management': PackageIcon,
  'leave-attendance': ClockIcon,
  payroll: ReceiptIcon,
  renewals: RefreshIcon,
};

const MODULE_TONE: Record<string, { bg: string; fg: string }> = {
  employee: { bg: '#e7f0fc', fg: '#2f6fd6' },
  hiring: { bg: '#e3f4f8', fg: '#0e8fa8' },
  'asset-management': { bg: '#fdf3df', fg: '#c6851b' },
  'leave-attendance': { bg: '#e7f6ee', fg: '#1f9d63' },
  payroll: { bg: '#f0eafc', fg: '#7a4bd0' },
  renewals: { bg: '#fce9e7', fg: '#d5493f' },
};

/* The Hiring Management menu shown in the rail while that module is open (keys match HIRING_TABS). */
const HIRING_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  overview: GridIcon,
  requisitions: InboxIcon,
  jobs: JoinIcon,
  candidates: PeopleIcon,
  interviews: ClockIcon,
  offers: FileTextIcon,
  operations: OpsIcon,
  reports: ReportsIcon,
};

const RAIL_ICON: Record<RailModule, React.ComponentType<{ className?: string }>> = {
  home: HomeIcon,
  operations: OpsIcon,
  reports: ReportsIcon,
  administration: GearIcon,
};

const RAIL_HREF: Record<RailModule, string> = {
  home: '/dashboard',
  operations: '/operations',
  reports: '/reports',
  administration: '/administration',
};

/* The Employee Management tools used every day, one click from anywhere in the module (HR and administrators). */
const EMPLOYEE_SHORTCUTS: { key: string; label: string; href: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'directory', label: 'Directory', href: '/directory', Icon: PeopleIcon },
  { key: 'onboarding', label: 'Onboarding', href: '/onboarding', Icon: JoinIcon },
  { key: 'offboarding', label: 'Offboarding', href: '/offboarding', Icon: ExitIcon },
];
const onShortcut = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function RailLink({ m, active, onClick }: { m: RailModule; active: boolean; onClick: () => void }) {
  const Icon = RAIL_ICON[m];
  return (
    <Link href={RAIL_HREF[m]} onClick={onClick} className={`zrail-i ${active ? 'active' : ''}`}>
      <div className="rc">
        <Icon />
      </div>
      <span>{RAIL_LABEL[m]}</span>
    </Link>
  );
}

export function Rail({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { role, nav } = useApp();
  const perms = usePermissions();
  const modules = nav.modules;
  const activeModule = resolveLocation(pathname).module;
  const la = useLaChrome();

  const mainModules = modules.filter((m) => m !== 'administration');
  const hasAdmin = modules.includes('administration');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // Administration is shared by every module: its pages keep the menu of the module the user came from
  // (Leave & Attendance shows its own menu, Employee Management shows its own) and only the content is common.
  const onAdmin = activeModule === 'administration';
  const from = lastModule();
  const laMenu = onAdmin && from.slug === 'leave-attendance' ? getLaLastRail() : [];
  // Hiring Management shows its own menu in the rail (and keeps it on the shared Administration pages).
  const inHiring = activeModule === 'hiring' || (onAdmin && from.slug === 'hiring');
  // Connected, each tab follows its permission (as the route guard); in the demo, the role's level.
  const hLevel = hiringLevelFor(role, perms);
  const hiringMenu = inHiring && hLevel !== 'none' ? HIRING_TABS.filter((t) => (perms ? hiringPageAllowed(t.href, perms) : hLevel === 'full' || t.manager)) : [];
  const currentModule = onAdmin
    ? (APP_MODULES.find((m) => m.slug === from.slug) ?? APP_MODULES[0])
    : (APP_MODULES.find((m) => m.slug !== 'employee' && inModule(m, pathname)) ?? APP_MODULES[0]);
  const onModulePage = !onAdmin && currentModule.slug !== 'employee';

  useEffect(() => {
    if (!switcherOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSwitcherOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [switcherOpen]);

  return (
    <>
      {open && <div className="zrail-ov show" onClick={onClose} />}
      <aside className={`zrail ${open ? 'open' : ''}`}>
        <div className="zrail-logo">
          <span className="zrail-mark">
            <GsLogo tone="light" height={20} />
          </span>
        </div>
        <div className="zrail-scroll">
          {la
            ? la.rail.map((it) => (
                <button
                  key={it.k}
                  type="button"
                  className={`zrail-i ${it.active ? 'active' : ''}`}
                  onClick={() => {
                    laCall('navModule', it.k);
                    onClose();
                  }}
                >
                  <div className="rc" dangerouslySetInnerHTML={{ __html: laIcon(it.icon) }} />
                  <span>{it.label}</span>
                </button>
              ))
            : laMenu.length
              ? laMenu.map((it) => (
                  <Link key={it.k} href={`/modules/leave-attendance/${it.k}`} className="zrail-i" onClick={onClose}>
                    <div className="rc" dangerouslySetInnerHTML={{ __html: laIcon(it.icon) }} />
                    <span>{it.label}</span>
                  </Link>
                ))
              : hiringMenu.length
                ? hiringMenu.map((t) => {
                    const Icon = HIRING_ICON[t.key];
                    const on = activeModule === 'hiring' && (pathname === t.href || pathname.startsWith(`${t.href}/`));
                    return (
                      <Link key={t.key} href={t.href} className={`zrail-i ${on ? 'active' : ''}`} onClick={onClose}>
                        <div className="rc">
                          <Icon />
                        </div>
                        <span>{t.label}</span>
                      </Link>
                    );
                  })
                : mainModules.map((m) => (
                    <div key={m} style={{ display: 'contents' }}>
                      <RailLink m={m} active={activeModule === m && !((m === 'operations' || m === 'home') && mainModules.includes('operations') && EMPLOYEE_SHORTCUTS.some((t) => onShortcut(pathname, t.href)))} onClick={onClose} />
                      {m === 'operations' &&
                        EMPLOYEE_SHORTCUTS.map(({ key, label, href, Icon }) => (
                          <Link key={key} href={href} className={`zrail-i ${onShortcut(pathname, href) ? 'active' : ''}`} onClick={onClose}>
                            <div className="rc">
                              <Icon />
                            </div>
                            <span>{label}</span>
                          </Link>
                        ))}
                    </div>
                  ))}
        </div>
        <div className="zrail-bottom">
          <button type="button" className={`zrail-i ${onModulePage || switcherOpen ? 'active' : ''}`} onClick={() => setSwitcherOpen((v) => !v)} aria-haspopup="menu" aria-expanded={switcherOpen}>
            <div className="rc">
              <GridIcon />
            </div>
            <span>Modules</span>
          </button>
          {hasAdmin && <RailLink m="administration" active={activeModule === 'administration'} onClick={onClose} />}
        </div>
      </aside>

      {switcherOpen && (
        <>
          <div className="zmod-ov" onClick={() => setSwitcherOpen(false)} />
          <div className="zmod-pop" role="menu" aria-label="Switch module">
            <div className="zmod-head">
              <span>Switch module</span>
              <kbd>Esc</kbd>
            </div>
            {APP_MODULES.filter((m) => m.slug !== 'hiring' || hLevel !== 'none').map((m) => {
              const Icon = MODULE_ICON[m.slug];
              const current = m.slug === currentModule.slug;
              const tone = MODULE_TONE[m.slug] ?? { bg: '#eef1fa', fg: '#28469a' };
              if (m.soon)
                return (
                  <div key={m.slug} role="menuitem" aria-disabled="true" className="zmod-item off" title={`${m.name} isn't available yet`}>
                    <span className="zmod-ic">
                      <Icon />
                    </span>
                    <span style={{ flex: 1 }}>
                      <span className="zmod-nm">{m.name}</span>
                      <span className="zmod-ds">{m.desc}</span>
                    </span>
                    <span className="zmod-soon">Coming soon</span>
                  </div>
                );
              return (
                <Link
                  key={m.slug}
                  href={m.href}
                  role="menuitem"
                  className={`zmod-item ${current ? 'cur' : ''}`}
                  onClick={() => {
                    setSwitcherOpen(false);
                    onClose();
                  }}
                >
                  <span className="zmod-ic" style={{ background: tone.bg, color: tone.fg }}>
                    <Icon />
                  </span>
                  <span style={{ flex: 1 }}>
                    <span className="zmod-nm">{m.name}</span>
                    <span className="zmod-ds">{m.desc}</span>
                  </span>
                  {current ? (
                    <span className="zmod-cur">
                      <CheckIcon /> Current
                    </span>
                  ) : (
                    <span className="zmod-go">
                      <ChevronRightIcon />
                    </span>
                  )}
                </Link>
              );
            })}
            <div className="zmod-foot">Modules you can open depend on your role ({role}).</div>
          </div>
        </>
      )}
    </>
  );
}
