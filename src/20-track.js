(function (Racer) {
  'use strict';

  const { clamp, sampleCatmullRom, pointSegmentDistanceSq, raySegment } = Racer.math;

  const GRID_SIZE = 80;

  function buildTrack(config) {
    const tc = config.track;
    const points = sampleCatmullRom(tc.controlPoints, tc.samplesPerSegment);
    const count = points.length / 2;

    const cx = new Float64Array(count);
    const cy = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      cx[i] = points[i * 2];
      cy[i] = points[i * 2 + 1];
    }

    const tangentX = new Float64Array(count);
    const tangentY = new Float64Array(count);
    const normalX = new Float64Array(count);
    const normalY = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count;
      const b = (i + 1) % count;
      let tx = cx[b] - cx[a];
      let ty = cy[b] - cy[a];
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      tangentX[i] = tx;
      tangentY[i] = ty;
      normalX[i] = -ty;
      normalY[i] = tx;
    }

    const segLength = new Float64Array(count);
    const cumulative = new Float64Array(count);
    let totalLength = 0;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const len = Math.hypot(cx[j] - cx[i], cy[j] - cy[i]);
      segLength[i] = len;
      cumulative[i] = totalLength;
      totalLength += len;
    }

    const halfWidth = tc.width / 2;
    const left = new Float64Array(count * 2);
    const right = new Float64Array(count * 2);
    for (let i = 0; i < count; i++) {
      left[i * 2] = cx[i] + normalX[i] * halfWidth;
      left[i * 2 + 1] = cy[i] + normalY[i] * halfWidth;
      right[i * 2] = cx[i] - normalX[i] * halfWidth;
      right[i * 2 + 1] = cy[i] - normalY[i] * halfWidth;
    }

    const wallLoops = [
      loopFromFlat(left, count),
      loopFromFlat(right, count)
    ];

    const segments = [];
    const segCount = count * 2;
    const sx1 = new Float64Array(segCount);
    const sy1 = new Float64Array(segCount);
    const sx2 = new Float64Array(segCount);
    const sy2 = new Float64Array(segCount);

    let segIndex = 0;
    for (const loop of wallLoops) {
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        sx1[segIndex] = loop[i][0];
        sy1[segIndex] = loop[i][1];
        sx2[segIndex] = loop[j][0];
        sy2[segIndex] = loop[j][1];
        segIndex++;
      }
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      minX = Math.min(minX, left[i * 2], right[i * 2]);
      maxX = Math.max(maxX, left[i * 2], right[i * 2]);
      minY = Math.min(minY, left[i * 2 + 1], right[i * 2 + 1]);
      maxY = Math.max(maxY, left[i * 2 + 1], right[i * 2 + 1]);
    }

    const grid = new Map();
    const gridOffsetX = Math.floor(minX / GRID_SIZE) - 1;
    const gridOffsetY = Math.floor(minY / GRID_SIZE) - 1;
    const cellKey = (gx, gy) => (gx - gridOffsetX) * 4096 + (gy - gridOffsetY);

    function gridRange(x0, y0, x1, y1, fn) {
      const gx0 = Math.floor(Math.min(x0, x1) / GRID_SIZE);
      const gx1 = Math.floor(Math.max(x0, x1) / GRID_SIZE);
      const gy0 = Math.floor(Math.min(y0, y1) / GRID_SIZE);
      const gy1 = Math.floor(Math.max(y0, y1) / GRID_SIZE);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          fn(cellKey(gx, gy));
        }
      }
    }

    for (let s = 0; s < segCount; s++) {
      gridRange(sx1[s], sy1[s], sx2[s], sy2[s], (key) => {
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(s);
      });
    }

    const stamps = new Int32Array(segCount);
    let stamp = 0;

    const startIndex = 0;

    const track = {
      config,
      count,
      cx,
      cy,
      tangentX,
      tangentY,
      normalX,
      normalY,
      segLength,
      cumulative,
      totalLength,
      halfWidth,
      left,
      right,
      wallLoops,
      outerLoop: Math.abs(Racer.math.polygonArea(wallLoops[0])) > Math.abs(Racer.math.polygonArea(wallLoops[1])) ? wallLoops[0] : wallLoops[1],
      innerLoop: Math.abs(Racer.math.polygonArea(wallLoops[0])) > Math.abs(Racer.math.polygonArea(wallLoops[1])) ? wallLoops[1] : wallLoops[0],
      bounds: { minX, minY, maxX, maxY },
      startIndex,
      startX: cx[startIndex],
      startY: cy[startIndex],
      startHeading: Math.atan2(tangentY[startIndex], tangentX[startIndex]),

      nearest(px, py, hint) {
        let bestIndex = 0;
        let bestDistSq = Infinity;

        if (hint == null) {
          for (let i = 0; i < count; i++) {
            const dx = px - cx[i];
            const dy = py - cy[i];
            const d = dx * dx + dy * dy;
            if (d < bestDistSq) {
              bestDistSq = d;
              bestIndex = i;
            }
          }
        } else {
          const window = 12;
          for (let k = -window; k <= window; k++) {
            const i = (hint + k + count) % count;
            const dx = px - cx[i];
            const dy = py - cy[i];
            const d = dx * dx + dy * dy;
            if (d < bestDistSq) {
              bestDistSq = d;
              bestIndex = i;
            }
          }
        }

        const i = bestIndex;
        const prev = (i - 1 + count) % count;
        let progress = cumulative[i];
        let lateral =
          (px - cx[i]) * normalX[i] + (py - cy[i]) * normalY[i];
        let refinedDistSq = bestDistSq;

        const j = (i + 1) % count;
        const ax = cx[i];
        const ay = cy[i];
        const bx = cx[j];
        const by = cy[j];
        const abx = bx - ax;
        const aby = by - ay;
        const abLenSq = abx * abx + aby * aby;
        if (abLenSq > 1e-9) {
          let t = ((px - ax) * abx + (py - ay) * aby) / abLenSq;
          if (t >= 0 && t <= 1.0001) {
            t = clamp(t, 0, 1);
            const qx = ax + abx * t;
            const qy = ay + aby * t;
            const dx = px - qx;
            const dy = py - qy;
            const d = dx * dx + dy * dy;
            if (d <= refinedDistSq + 1e-6) {
              refinedDistSq = d;
              progress = cumulative[i] + t * segLength[i];
              lateral = dx * normalX[i] + dy * normalY[i];
            }
          }
        }

        const pax = cx[prev];
        const pay = cy[prev];
        const pbx = cx[i];
        const pby = cy[i];
        const pabx = pbx - pax;
        const paby = pby - pay;
        const pabLenSq = pabx * pabx + paby * paby;
        if (pabLenSq > 1e-9) {
          let t = ((px - pax) * pabx + (py - pay) * paby) / pabLenSq;
          if (t >= 0 && t <= 1.0001) {
            t = clamp(t, 0, 1);
            const qx = pax + pabx * t;
            const qy = pay + paby * t;
            const dx = px - qx;
            const dy = py - qy;
            const d = dx * dx + dy * dy;
            if (d < refinedDistSq - 1e-6) {
              refinedDistSq = d;
              progress = cumulative[prev] + t * segLength[prev];
              lateral = (px - qx) * normalX[i] + (py - qy) * normalY[i];
            }
          }
        }

        return {
          index: i,
          dist: Math.sqrt(refinedDistSq),
          progress,
          lateral,
          tangentAngle: Math.atan2(tangentY[i], tangentX[i])
        };
      },

      raycast(ox, oy, dx, dy, maxDist) {
        const ex = ox + dx * maxDist;
        const ey = oy + dy * maxDist;
        let nearest = maxDist;
        stamp++;
        const current = stamp;

        gridRange(ox, oy, ex, ey, (key) => {
          const bucket = grid.get(key);
          if (!bucket) return;
          for (let b = 0; b < bucket.length; b++) {
            const s = bucket[b];
            if (stamps[s] === current) continue;
            stamps[s] = current;
            const t = raySegment(ox, oy, dx, dy, sx1[s], sy1[s], sx2[s], sy2[s]);
            if (t >= 0 && t < nearest) nearest = t;
          }
        });

        return nearest;
      },

      wallDistanceSq(px, py, radius) {
        let best = Infinity;
        const r = radius + 1;
        stamp++;
        const current = stamp;

        gridRange(px - r, py - r, px + r, py + r, (key) => {
          const bucket = grid.get(key);
          if (!bucket) return;
          for (let b = 0; b < bucket.length; b++) {
            const s = bucket[b];
            if (stamps[s] === current) continue;
            stamps[s] = current;
            const d = pointSegmentDistanceSq(px, py, sx1[s], sy1[s], sx2[s], sy2[s]);
            if (d < best) best = d;
          }
        });

        return best;
      }
    };

    return track;
  }

  function loopFromFlat(flat, count) {
    const loop = new Array(count);
    for (let i = 0; i < count; i++) {
      loop[i] = [flat[i * 2], flat[i * 2 + 1]];
    }
    return loop;
  }

  Racer.buildTrack = buildTrack;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
