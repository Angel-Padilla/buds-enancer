import { useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';

// Present only in the development build. Expo Go has no system equalizer.
const native = requireOptionalNativeModule('SystemEq');

export const systemEqAvailable = native !== null;

// Keeps the phone-wide equalizer in step with the wanted curve. A null curve
// turns it off, which the app relies on while it plays its own test sounds.
export function useSystemEq(curve) {
  const [error, setError] = useState(null);
  const key = curve ? JSON.stringify([curve.leftDb, curve.rightDb]) : null;

  useEffect(() => {
    if (!native) return;
    try {
      if (curve) native.apply(curve.cutoffsHz, curve.leftDb, curve.rightDb);
      else native.disable();
      setError(null);
    } catch {
      setError(curve ? 'This phone did not accept the system-wide equalizer.' : null);
    }
  }, [key]);

  return error;
}
