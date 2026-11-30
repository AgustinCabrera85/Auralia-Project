/** Render the sheet just clear of the terrain at the wet edge. Depth and
 * swimming physics still use the surveyed water level. */
export const INLAND_SURFACE_OFFSET = .035;
export const WATER_DEPTH_SCALE = 5;

// Close crossings are rendered by the depth-aware volume, including the part
// of the interface that is between the lens and the camera's near plane.
export const WATER_INTERFACE_GLSL = `
float nearWaterCrossing(float height,float distanceToSurface){
  return (1.0-smoothstep(.35,1.25,abs(height)))*
    (1.0-smoothstep(2.0,9.0,distanceToSurface));
}`;
