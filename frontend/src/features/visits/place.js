// The place of this phone: read ONCE, only after a press and after the page has said why. No following, no timer, no map.
// The answer lives only in the memory of the page until it is sent (or, without internet, in the queue of this phone).
const WAIT_MS = 15000;
const once = (options) => new Promise((resolve, reject) => { navigator.geolocation.getCurrentPosition(resolve, reject, options); });

// -> { reading: { lat, lon, radius } } or { problem: 'denied' | 'failed' }
export async function readPlace() {
  if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) return { problem: 'failed' };
  for (const enableHighAccuracy of [true, false]) { // inside a house the exact way often fails: then once more the simple way
    try {
      const { latitude: lat, longitude: lon, accuracy: radius } = (await once({ enableHighAccuracy, maximumAge: 0, timeout: WAIT_MS })).coords;
      if ([lat, lon, radius].every(Number.isFinite)) return { reading: { lat, lon, radius } };
    } catch (err) {
      if (err?.code === 1) return { problem: 'denied' };
    }
  }
  return { problem: 'failed' };
}
