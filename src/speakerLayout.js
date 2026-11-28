import { DISTANCE_RANGE, REFERENCE_DISTANCE } from './spatialAudio';

// Where the two virtual speakers are around the listener: azimuth in degrees clockwise from
// straight ahead, elevation in degrees above ear level, and their distance in metres.
export const DEFAULT_SPEAKERS = {
  left: { azimuth: 330, elevation: 0 },
  right: { azimuth: 30, elevation: 0 },
  distance: REFERENCE_DISTANCE,
  mirrored: true,
};

export const LOWEST = -40;
export const HIGHEST = 90;
const SNAP = 5;

// The sphere is drawn from above with the listener in the middle: straight above is the
// centre, ear level is a ring part of the way out, and the rim is the lowest direction.
// Returns the place of a direction on a pad of the given radius, from its centre.
export function toPad({ azimuth, elevation }, radius) {
  const out = radius * (HIGHEST - elevation) / (HIGHEST - LOWEST);
  const turn = azimuth * Math.PI / 180;
  return { x: out * Math.sin(turn), y: -out * Math.cos(turn) };
}

// The direction under a point on the pad, snapped to 5°.
export function fromPad(x, y, radius) {
  const out = Math.min(1, Math.hypot(x, y) / radius);
  const snap = (degrees) => Math.round(degrees / SNAP) * SNAP;
  return {
    azimuth: (snap(Math.atan2(x, -y || 0) * 180 / Math.PI) + 360) % 360,
    elevation: snap(HIGHEST - out * (HIGHEST - LOWEST)),
  };
}

// Half the angle between the two speakers of a phone held at arm's length.
const PHONE_HALF_WIDTH = 10;

// The phone's two speakers, either side of the direction the phone is in.
function phonePair({ azimuth, elevation }) {
  return {
    left: { azimuth: (azimuth + 360 - PHONE_HALF_WIDTH) % 360, elevation },
    right: { azimuth: (azimuth + PHONE_HALF_WIDTH) % 360, elevation },
  };
}

// A layout with one speaker moved. When mirrored, the other one follows on the opposite side.
// Speakers that stand for the phone move as a pair: the other one keeps its place beside
// the one that was moved.
export function moveSpeaker(layout, side, direction) {
  if (layout.atPhone) {
    const centre = direction.azimuth + (side === 'left' ? PHONE_HALF_WIDTH : -PHONE_HALF_WIDTH);
    return { ...layout, ...phonePair({ ...direction, azimuth: (centre + 360) % 360 }) };
  }
  const other = side === 'left' ? 'right' : 'left';
  const mirror = { azimuth: (360 - direction.azimuth) % 360, elevation: direction.elevation };
  return { ...layout, [side]: direction, [other]: layout.mirrored ? mirror : layout[other] };
}

// Both speakers where the phone is, for a listener who is looking at it: straight ahead, as
// far above or below ear level as the nose points, and as close as the room model allows.
// The earbuds cannot measure the phone's distance, so it starts near and can be changed.
export function speakersAtPhone(noseElevation) {
  const elevation = Math.min(HIGHEST, Math.max(LOWEST, Math.round(noseElevation / SNAP) * SNAP));
  return {
    ...phonePair({ azimuth: 0, elevation }),
    distance: DISTANCE_RANGE[0],
    mirrored: true,
    atPhone: true,
  };
}

export function describeSpeaker({ azimuth, elevation }) {
  const side = azimuth === 0 ? 'straight ahead' : azimuth === 180 ? 'straight behind'
    : azimuth < 180 ? `${azimuth}° right` : `${360 - azimuth}° left`;
  const height = elevation === 0 ? 'ear level' : elevation > 0 ? `${elevation}° up` : `${-elevation}° down`;
  return `${side}, ${height}`;
}

export function validSpeakers(layout) {
  const direction = (speaker) => Boolean(speaker) && Number.isFinite(speaker.azimuth) && speaker.azimuth >= 0 && speaker.azimuth < 360
    && Number.isFinite(speaker.elevation) && speaker.elevation >= LOWEST && speaker.elevation <= HIGHEST;
  return Boolean(layout) && direction(layout.left) && direction(layout.right) && typeof layout.mirrored === 'boolean'
    && (layout.atPhone === undefined || typeof layout.atPhone === 'boolean')
    && Number.isFinite(layout.distance) && layout.distance >= DISTANCE_RANGE[0] && layout.distance <= DISTANCE_RANGE[1];
}
