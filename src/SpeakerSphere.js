import { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fromPad, HIGHEST, LOWEST, toPad } from './speakerLayout';
import { accent } from './ui';

const SIZE = 300;
const RADIUS = SIZE / 2;
const DOT = 44;
const EAR_LEVEL = RADIUS * HIGHEST / (HIGHEST - LOWEST);

// The space around the listener seen from above, with the listener in the middle facing up
// the screen. The two speakers are dragged to where they should be heard from.
export function SpeakerSphere({ layout, onMove, onDragging }) {
  const dragged = useRef(null);

  // Touch positions arrive relative to the pad because its children ignore touches.
  function point(event) {
    return { x: event.nativeEvent.locationX - RADIUS, y: event.nativeEvent.locationY - RADIUS };
  }

  function grab(event) {
    const { x, y } = point(event);
    const distanceTo = (side) => {
      const dot = toPad(layout[side], RADIUS);
      return Math.hypot(dot.x - x, dot.y - y);
    };
    dragged.current = distanceTo('left') <= distanceTo('right') ? 'left' : 'right';
    onDragging(true);
    drag(event);
  }

  function drag(event) {
    const { x, y } = point(event);
    const direction = fromPad(x, y, RADIUS);
    const current = layout[dragged.current];
    if (direction.azimuth !== current.azimuth || direction.elevation !== current.elevation) onMove(dragged.current, direction, false);
  }

  function release() {
    onMove(dragged.current, layout[dragged.current], true);
    onDragging(false);
  }

  return (
    <View
      accessibilityLabel="Speaker positions seen from above. Drag a speaker to move it."
      style={sphere.pad}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grab}
      onResponderMove={drag}
      onResponderRelease={release}
      onResponderTerminate={release}
    >
      <View pointerEvents="none" style={[sphere.ring, { width: EAR_LEVEL * 2, height: EAR_LEVEL * 2, borderRadius: EAR_LEVEL }]} />
      <View pointerEvents="none" style={sphere.nose} />
      <View pointerEvents="none" style={sphere.head} />
      <Text pointerEvents="none" style={[sphere.label, { top: 6 }]}>Front</Text>
      <Text pointerEvents="none" style={[sphere.label, { bottom: 6 }]}>Behind</Text>
      {['left', 'right'].map((side) => {
        const { x, y } = toPad(layout[side], RADIUS);
        return (
          <View key={side} pointerEvents="none" style={[sphere.dot, { left: RADIUS + x - DOT / 2, top: RADIUS + y - DOT / 2 }]}>
            <Text style={sphere.dotText}>{side === 'left' ? 'L' : 'R'}</Text>
          </View>
        );
      })}
    </View>
  );
}

const sphere = StyleSheet.create({
  pad: {
    width: SIZE, height: SIZE, borderRadius: RADIUS, alignSelf: 'center', marginVertical: 12,
    backgroundColor: '#17241f', borderWidth: 1, borderColor: '#617369', alignItems: 'center', justifyContent: 'center',
  },
  ring: { position: 'absolute', borderWidth: 2, borderColor: '#8fa89b' },
  head: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: '#b1c6bc' },
  nose: {
    position: 'absolute', top: RADIUS - 27, width: 0, height: 0,
    borderLeftWidth: 7, borderRightWidth: 7, borderBottomWidth: 12,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#b1c6bc',
  },
  label: { position: 'absolute', alignSelf: 'center', color: '#b1c6bc', fontSize: 13 },
  dot: {
    position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: accent,
    alignItems: 'center', justifyContent: 'center',
  },
  dotText: { color: '#101916', fontWeight: '700', fontSize: 16 },
});
