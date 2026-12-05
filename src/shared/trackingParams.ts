const TRACKING_PARAM = /^(?:utm_|fbclid$|gclid$|msclkid$|mibextid$|srsltid$|igshid$)/i;

export function dropTrackingParams(url: URL): void {
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
  }
}
