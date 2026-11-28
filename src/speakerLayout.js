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

// A layout with one speaker moved. When mirrored, the other one follows on the opposite side.
export function moveSpeaker(layout, side, direction) {
  const other = side === 'left' ? 'right' : 'left';
  const mirror = { azimuth: (360 - direction.azimuth) % 360, elevation: direction.elevation };
  return { ...layout, [side]: direction, [other]: layout.mirrored ? mirror : layout[other] };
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
    && Number.isFinite(layout.distance) && layout.distance >= DISTANCE_RANGE[0] && layout.distance <= DISTANCE_RANGE[1];
}
