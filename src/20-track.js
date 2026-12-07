(function (Racer) {
  'use strict';

  const {
    clamp,
    sampleCatmullRom,
    sampleCatmullRomScalar,
    pointSegmentDistanceSq,
    raySegment,
    polygonArea
  } = Racer.math;

  const GRID_SIZE = 80;
  const SEGMENT_WALL = 0;
  const SEGMENT_BALE = 1;

  function buildTrack(def) {
    if (!def || !def.controlPoints || def.controlPoints.length < 3) {
      throw new Error('buildTrack requires a track definition with control points');
    }

    const samplesPerSegment = def.samplesPerSegment || 14;
    const startIndex = def.startControlIndex || 0;
    const points = sampleCatmullRom(def.controlPoints, samplesPerSegment);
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

    const halfWidths = new Float64Array(count);
    let minWidth = Infinity;
    let maxWidth = 0;
    if (def.widths && def.widths.length) {
      if (def.widths.length !== def.controlPoints.length) {
        throw new Error(`Track ${def.id}: widths length must match controlPoints`);
      }
      const sampled = sampleCatmullRomScalar(def.widths, samplesPerSegment);
      const minFull = def.minWidth || 40;
      const maxFull = def.maxWidth || 300;
      for (let i = 0; i < count; i++) {
        const full = clamp(sampled[i], minFull, maxFull);
        halfWidths[i] = full / 2;
        if (full < minWidth) minWidth = full;
        if (full > maxWidth) maxWidth = full;
      }
    } else {
      const full = def.width || 100;
      minWidth = full;
      maxWidth = full;
      halfWidths.fill(full / 2);
    }

    const left = new Float64Array(count * 2);
    const right = new Float64Array(count * 2);
    for (let i = 0; i < count; i++) {
      const half = halfWidths[i];
      left[i * 2] = cx[i] + normalX[i] * half;
      left[i * 2 + 1] = cy[i] + normalY[i] * half;
      right[i * 2] = cx[i] - normalX[i] * half;
      right[i * 2 + 1] = cy[i] - normalY[i] * half;
    }

    const wallLoops = [loopFromFlat(left, count), loopFromFlat(right, count)];

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const loop of wallLoops) {
      for (const [x, y] of loop) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const bounds = { minX, minY, maxX, maxY };

    function nearestGlobal(px, py) {
      let bestIndex = 0;
      let bestDistSq = Infinity;
      for (let i = 0; i < count; i++) {
        const dx = px - cx[i];
        const dy = py - cy[i];
        const d = dx * dx + dy * dy;
        if (d < bestDistSq) {
          bestDistSq = d;
          bestIndex = i;
        }
      }
      return { index: bestIndex, dist: Math.sqrt(bestDistSq) };
    }

    function pointAtProgress(fraction) {
      const target = clamp(fraction, 0, 0.999999) * totalLength;
      let index = 0;
      while (index + 1 < count && cumulative[index + 1] <= target) index++;
      const t =
        segLength[index] > 1e-9
          ? clamp((target - cumulative[index]) / segLength[index], 0, 1)
          : 0;
      const next = (index + 1) % count;
      return {
        index,
        t,
        x: cx[index] + (cx[next] - cx[index]) * t,
        y: cy[index] + (cy[next] - cy[index]) * t,
        tangentX: tangentX[index],
        tangentY: tangentY[index],
        normalX: normalX[index],
        normalY: normalY[index],
        halfWidth: halfWidths[index] + (halfWidths[next] - halfWidths[index]) * t
      };
    }

    const warnings = [];
    const bales = (def.bales || []).map((definition, baleIndex) => {
      const at = pointAtProgress(definition.t);
      const lateral = clamp(definition.lateral || 0, -0.95, 0.95);
      const angle = Math.atan2(at.tangentY, at.tangentX) + (definition.angle || 0);
      const alongX = Math.cos(angle);
      const alongY = Math.sin(angle);
      const acrossX = -alongY;
      const acrossY = alongX;
      const length = definition.length || 30;
      const width = definition.width || 18;
      const x = at.x + at.normalX * lateral * at.halfWidth;
      const y = at.y + at.normalY * lateral * at.halfWidth;
      const halfLength = length / 2;
      const halfBaleWidth = width / 2;
      const corners = [
        [x + alongX * halfLength + acrossX * halfBaleWidth, y + alongY * halfLength + acrossY * halfBaleWidth],
        [x - alongX * halfLength + acrossX * halfBaleWidth, y - alongY * halfLength + acrossY * halfBaleWidth],
        [x - alongX * halfLength - acrossX * halfBaleWidth, y - alongY * halfLength - acrossY * halfBaleWidth],
        [x + alongX * halfLength - acrossX * halfBaleWidth, y + alongY * halfLength - acrossY * halfBaleWidth]
      ];

      let inside = true;
      for (const corner of corners) {
        const near = nearestGlobal(corner[0], corner[1]);
        if (near.dist > halfWidths[near.index] - 1) {
          inside = false;
          break;
        }
      }
      if (!inside) {
        warnings.push(`Track ${def.id}: bale ${baleIndex} extends outside the track`);
      }

      return {
        index: baleIndex,
        x,
        y,
        angle,
        length,
        width,
        corners,
        t: definition.t,
        lateral
      };
    });

    const wallSegCount = count * 2;
    const baleSegCount = bales.length * 4;
    const segCount = wallSegCount + baleSegCount;
    const sx1 = new Float64Array(segCount);
    const sy1 = new Float64Array(segCount);
    const sx2 = new Float64Array(segCount);
    const sy2 = new Float64Array(segCount);
    const segType = new Uint8Array(segCount);
    const segBale = new Int16Array(segCount);
    segBale.fill(-1);

    let segIndex = 0;
    for (const loop of wallLoops) {
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        sx1[segIndex] = loop[i][0];
        sy1[segIndex] = loop[i][1];
        sx2[segIndex] = loop[j][0];
        sy2[segIndex] = loop[j][1];
        segType[segIndex] = SEGMENT_WALL;
        segIndex++;
      }
    }
    for (const bale of bales) {
      for (let edge = 0; edge < 4; edge++) {
        const a = bale.corners[edge];
        const b = bale.corners[(edge + 1) % 4];
        sx1[segIndex] = a[0];
        sy1[segIndex] = a[1];
        sx2[segIndex] = b[0];
        sy2[segIndex] = b[1];
        segType[segIndex] = SEGMENT_BALE;
        segBale[segIndex] = bale.index;
        segIndex++;
      }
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

    const track = {
      id: def.id || 'track',
      name: def.name || def.id || 'Track',
      camera: def.camera || 'fit',
      cameraSpan: def.cameraSpan || 700,
      maxSeconds: def.maxSeconds || null,
      samplesPerSegment,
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
      halfWidths,
      halfWidth: maxWidth / 2,
      minWidth,
      maxWidth,
      left,
      right,
      wallLoops,
      outerLoop:
        Math.abs(polygonArea(wallLoops[0])) > Math.abs(polygonArea(wallLoops[1]))
          ? wallLoops[0]
          : wallLoops[1],
      innerLoop:
        Math.abs(polygonArea(wallLoops[0])) > Math.abs(polygonArea(wallLoops[1]))
          ? wallLoops[1]
          : wallLoops[0],
      bounds,
      startIndex,
      startX: cx[startIndex],
      startY: cy[startIndex],
      startHeading: Math.atan2(tangentY[startIndex], tangentX[startIndex]),
      bales,
      baleCount: bales.length,
      warnings,
      pointAtProgress,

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
        let lateral = (px - cx[i]) * normalX[i] + (py - cy[i]) * normalY[i];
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
          halfWidth: halfWidths[i],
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
      },

      collisionAt(px, py, radius) {
        for (const bale of bales) {
          const dx = px - bale.x;
          const dy = py - bale.y;
          const cos = Math.cos(bale.angle);
          const sin = Math.sin(bale.angle);
          const along = dx * cos + dy * sin;
          const across = -dx * sin + dy * cos;
          if (Math.abs(along) <= bale.length / 2 && Math.abs(across) <= bale.width / 2) {
            return { type: 'bale', distSq: 0, baleIndex: bale.index };
          }
        }

        let best = Infinity;
        let bestSegment = -1;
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
            if (d < best) {
              best = d;
              bestSegment = s;
            }
          }
        });

        if (best > radius * radius) return null;
        return {
          type: segType[bestSegment] === SEGMENT_BALE ? 'bale' : 'wall',
          distSq: best,
          baleIndex: segBale[bestSegment]
        };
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
