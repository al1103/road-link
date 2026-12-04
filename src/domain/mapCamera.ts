import { shortestAngleDelta } from './location';

export type CameraMotion = { bearing: number; pitch: number; direction: number };

/** One animation drives heading and pitch so GPS follow cannot cancel a 2D/3D transition. */
export function advanceCamera(current: CameraMotion, heading: number | null, mode3D: boolean, seconds: number): CameraMotion {
  const dt = Math.max(0, Math.min(.05, seconds));
  let { bearing, direction } = current;
  if (heading !== null && Number.isFinite(heading)) {
    let delta = shortestAngleDelta(bearing, heading);
    // Keep the chosen turn direction while a noisy compass crosses the opposite heading.
    if (Math.abs(delta) > 150) delta = direction * Math.abs(delta);
    else if (Math.abs(delta) > 8) direction = Math.sign(delta);
    const step = (Math.abs(delta) > 90 ? 240 : 160) * dt;
    bearing = (bearing + Math.sign(delta) * Math.min(Math.abs(delta), step) + 360) % 360;
  }
  const targetPitch = mode3D ? 55 : 0;
  const pitch = current.pitch + Math.sign(targetPitch - current.pitch) * Math.min(Math.abs(targetPitch - current.pitch), 110 * dt);
  return { bearing, pitch, direction };
}
