// Deterministic survey contours, rendered on the server: no animation or browser work.
// Decorative terrain only; it does not represent pets or real geographical data.
function elevation(x: number, y: number) {
  return (
    Math.sin(x * 0.006 + Math.cos(y * 0.007)) * 0.7 +
    Math.cos(y * 0.008 - x * 0.002) * 0.6 +
    Math.sin(x * 0.012 + y * 0.009) * 0.22 +
    Math.cos(x * 0.004 - y * 0.014) * 0.18
  );
}

function contours() {
  const paths: string[] = [];
  const step = 20;
  for (let level = -1.6; level <= 1.6; level += 0.13) {
    const segments: string[] = [];
    for (let y = 0; y < 1000; y += step) {
      for (let x = 0; x < 1600; x += step) {
        const corners = [[x, y], [x + step, y], [x + step, y + step], [x, y + step]];
        const values = corners.map(([cx, cy]) => elevation(cx, cy));
        const crossings: string[] = [];
        for (let edge = 0; edge < 4; edge++) {
          const next = (edge + 1) % 4;
          if ((values[edge] >= level) === (values[next] >= level)) continue;
          const fraction = (level - values[edge]) / (values[next] - values[edge]);
          const px = corners[edge][0] + fraction * (corners[next][0] - corners[edge][0]);
          const py = corners[edge][1] + fraction * (corners[next][1] - corners[edge][1]);
          crossings.push(`${px.toFixed(1)},${py.toFixed(1)}`);
        }
        for (let i = 0; i + 1 < crossings.length; i += 2) {
          segments.push(`M${crossings[i]}L${crossings[i + 1]}`);
        }
      }
    }
    paths.push(segments.join(""));
  }
  return paths;
}

const terrain = contours();

export function TopographicBackground() {
  return (
    <svg className="topographic-background" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {terrain.map((d, index) => (
        <path key={index} d={d} fill="none" stroke="currentColor" strokeWidth={index % 5 === 0 ? 1.2 : 0.65} />
      ))}
    </svg>
  );
}
