import {
  DEMO_CABS,
  DEMO_EXPENSES,
  DEMO_FINAL_TRIPS,
  DEMO_MASTER_TRIPS,
  DEMO_ROSTER_UPLOADS,
  DEMO_SETTLEMENTS,
} from '../data/demoData';

export function siteHasDemoOperationalSeed(siteId: string, siteName: string) {
  const lowerName = siteName.trim().toLowerCase();
  const trips =
    DEMO_MASTER_TRIPS.filter((t) => t.site.trim().toLowerCase() === lowerName).length +
    DEMO_FINAL_TRIPS.filter((t) => t.site.trim().toLowerCase() === lowerName).length;
  const rosters = DEMO_ROSTER_UPLOADS.filter(
    (r) => r.siteName.trim().toLowerCase() === lowerName
  ).length;
  const cabs = DEMO_CABS.filter((c) =>
    c.permittedSites.some((s) => s.trim().toLowerCase() === lowerName || s === siteId)
  ).length;
  const expenses = DEMO_EXPENSES.filter(
    (e) => e.siteName.trim().toLowerCase() === lowerName
  ).length;
  const settlements = DEMO_SETTLEMENTS.filter(
    (s) => s.site.trim().toLowerCase() === lowerName
  ).length;

  return { trips, rosters, cabs, expenses, settlements };
}

export function DEMO_CAB_EXPENSES_LINK_FALLBACK(siteName: string): number {
  const lowerName = siteName.trim().toLowerCase();
  return DEMO_EXPENSES.filter((e) => e.siteName.trim().toLowerCase() === lowerName).length;
}
