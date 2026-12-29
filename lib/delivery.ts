// MOA's 2027 production allowance includes the factory ramp down and
// restart. The catalog stores regular lead time including US transit.
const day = 86_400_000;
const breakStart = Date.UTC(2027, 0, 25);
const restart = Date.UTC(2027, 2, 1);
const shopClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
});
const shortDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

export const shopDay = (now = new Date()) => shopClock.format(now);

// Use calendar dates throughout. A proof approved during the pause only
// waits out the remaining days. A job already delivered gets no extension.
export function deliveryEstimate(days: number, approval = shopDay()) {
  const start = Date.parse(approval);
  const due = start + days * day;
  const pauseDays = due < breakStart ? 0 : Math.max(0, restart - Math.max(start, breakStart)) / day;
  const delivery = due + pauseDays * day;
  return {
    pauseDays, days: days + pauseDays, label: shortDate.format(delivery),
    date: new Date(delivery).toISOString().slice(0, 10),
  };
}

// Quote-only styles have no fixed production time. Show the seasonal
// notice in the same booking window without promising them an arrival date.
export function productionNotice(approval = shopDay(), days = 70) {
  if (!deliveryEstimate(days, approval).pauseDays) return "";
  return "Delivery estimates include the Chinese New Year production break from Jan 25 to Feb 28, 2027.";
}
