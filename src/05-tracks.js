(function (Racer) {
  'use strict';

  const TAU = Math.PI * 2;

  function loopPoints(cx, cy, rx, ry, count, harmonics) {
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU;
      let radius = 1;
      for (const term of harmonics) {
        radius += term.amp * Math.sin(term.freq * angle + (term.phase || 0));
      }
      points.push([
        Math.round(cx + rx * radius * Math.cos(angle)),
        Math.round(cy + ry * radius * Math.sin(angle))
      ]);
    }
    return points;
  }

  function wobblePoints(cx, cy, baseRadius, count, harmonics) {
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU;
      let radius = baseRadius;
      for (const term of harmonics) {
        radius += term.amp * Math.cos(term.freq * angle + (term.phase || 0));
      }
      points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
    }
    return points;
  }

  function widthWave(count, mid, amp, freq, phase) {
    const widths = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU;
      widths.push(mid + amp * Math.cos(freq * angle + (phase || 0)));
    }
    return widths;
  }

  function resampleLoop(points, count, widths) {
    const total = points.length;
    const cumulative = [0];
    for (let i = 1; i <= total; i++) {
      const a = points[i - 1];
      const b = points[i % total];
      cumulative.push(cumulative[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const length = cumulative[total];
    const out = [];
    const outWidths = widths ? [] : null;
    for (let k = 0; k < count; k++) {
      const target = length * (k / count);
      let i = 0;
      while (i < total - 1 && cumulative[i + 1] < target) i++;
      const span = cumulative[i + 1] - cumulative[i] || 1;
      const u = (target - cumulative[i]) / span;
      const a = points[i];
      const b = points[(i + 1) % total];
      out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
      if (outWidths) {
        const wa = widths[i];
        const wb = widths[(i + 1) % total];
        outWidths.push(wa + (wb - wa) * u);
      }
    }
    return outWidths ? { controlPoints: out, widths: outWidths } : out;
  }

  function switchbackPoints(options) {
    const { xLeft, xRight, passes, bows, returnRadius, count } = options;
    const passWidth = options.passWidth;
    const returnWidth = options.returnWidth;
    const fine = [];
    const fineWidths = [];
    const steps = 90;
    for (let i = 0; i < passes.length; i++) {
      const y = passes[i];
      const bow = bows[i] || 0;
      const rightward = i % 2 === 0;
      const startX = rightward ? xLeft : xRight;
      const endX = rightward ? xRight : xLeft;
      for (let s = 0; s < steps; s++) {
        const u = s / steps;
        fine.push([
          startX + (endX - startX) * u,
          y + bow * Math.sin(Math.PI * u) ** 2
        ]);
        fineWidths.push(passWidth);
      }
      if (i < passes.length - 1) {
        const turnRadius = (passes[i + 1] - y) / 2;
        const side = rightward ? 1 : -1;
        const centerY = y + turnRadius;
        for (let k = 0; k < steps; k++) {
          const angle = -Math.PI / 2 + Math.PI * (k / steps);
          fine.push([
            endX + side * turnRadius * Math.cos(angle),
            centerY + turnRadius * Math.sin(angle)
          ]);
          fineWidths.push(passWidth);
        }
      }
    }
    const yTop = passes[0];
    const yBottom = passes[passes.length - 1];
    const centerY = (yTop + yBottom) / 2;
    const radiusY = (yBottom - yTop) / 2;
    for (let k = 0; k < steps * 2; k++) {
      const angle = Math.PI / 2 + Math.PI * (k / (steps * 2));
      fine.push([
        xLeft + returnRadius * Math.cos(angle),
        centerY + radiusY * Math.sin(angle)
      ]);
      fineWidths.push(returnWidth);
    }
    return resampleLoop(fine, count, fineWidths);
  }

  const circuit = {
    id: 'circuit',
    name: 'Circuit',
    camera: 'fit',
    cameraSpan: 700,
    maxSeconds: 20,
    width: 100,
    samplesPerSegment: 14,
    controlPoints: [
      [640, 80],
      [810, 100],
      [960, 180],
      [1050, 310],
      [1050, 460],
      [950, 570],
      [810, 630],
      [680, 625],
      [560, 595],
      [440, 615],
      [310, 625],
      [190, 520],
      [170, 380],
      [250, 250],
      [390, 170],
      [530, 120]
    ],
    bales: []
  };

  const grandLoop = {
    id: 'grand-loop',
    name: 'Grand Loop',
    camera: 'follow',
    cameraSpan: 700,
    maxSeconds: 30,
    width: 124,
    widths: [
      128, 128, 120, 112, 104, 100, 104, 112,
      120, 128, 132, 128, 120, 112, 104, 96,
      92, 96, 104, 112, 120, 128, 132, 128
    ],
    samplesPerSegment: 16,
    controlPoints: loopPoints(1600, 1050, 1450, 950, 24, [
      { amp: 0.12, freq: 2, phase: 0.6 },
      { amp: 0.07, freq: 3, phase: 2.1 },
      { amp: 0.04, freq: 5, phase: 0.2 }
    ]),
    bales: []
  };

  const narrows = {
    id: 'narrows',
    name: 'Narrows',
    camera: 'follow',
    cameraSpan: 620,
    maxSeconds: 30,
    width: 112,
    widths: [
      112, 96, 72, 52, 46, 48, 64, 92,
      112, 120, 104, 84, 60, 46, 44, 50,
      70, 96, 114, 120, 104, 82, 60, 50
    ],
    samplesPerSegment: 16,
    controlPoints: loopPoints(1450, 900, 1300, 850, 24, [
      { amp: 0.15, freq: 2, phase: 1.1 },
      { amp: 0.08, freq: 3, phase: 0.1 },
      { amp: 0.04, freq: 5, phase: 2.2 }
    ]),
    bales: [
      { t: 0.33, lateral: 0.42, length: 32, width: 19, angle: 0.12 },
      { t: 0.71, lateral: -0.38, length: 30, width: 18, angle: -0.16 }
    ]
  };

  const baleRun = {
    id: 'bale-run',
    name: 'Bale Run',
    camera: 'follow',
    cameraSpan: 680,
    maxSeconds: 30,
    width: 120,
    widths: [
      120, 116, 108, 100, 96, 102, 112, 122,
      128, 124, 116, 108, 100, 94, 98, 108,
      118, 126, 130, 126, 118, 110, 104, 100
    ],
    samplesPerSegment: 16,
    controlPoints: loopPoints(1600, 1000, 1400, 900, 24, [
      { amp: 0.13, freq: 2, phase: 2.4 },
      { amp: 0.07, freq: 3, phase: 0.8 },
      { amp: 0.05, freq: 4, phase: 1.7 }
    ]),
    bales: [
      { t: 0.1, lateral: 0.32, length: 34, width: 20, angle: 0.08 },
      { t: 0.144, lateral: -0.38, length: 32, width: 19, angle: -0.2 },
      { t: 0.188, lateral: 0.44, length: 34, width: 20, angle: 0.16 },
      { t: 0.233, lateral: -0.35, length: 32, width: 19, angle: -0.12 },
      { t: 0.277, lateral: 0.41, length: 34, width: 20, angle: 0.08 },
      { t: 0.321, lateral: -0.32, length: 32, width: 19, angle: -0.2 },
      { t: 0.365, lateral: 0.38, length: 34, width: 20, angle: 0.16 },
      { t: 0.409, lateral: -0.44, length: 32, width: 19, angle: -0.12 },
      { t: 0.454, lateral: 0.35, length: 34, width: 20, angle: 0.08 },
      { t: 0.498, lateral: -0.41, length: 32, width: 19, angle: -0.2 },
      { t: 0.542, lateral: 0.32, length: 34, width: 20, angle: 0.16 },
      { t: 0.586, lateral: -0.38, length: 32, width: 19, angle: -0.12 },
      { t: 0.631, lateral: 0.44, length: 34, width: 20, angle: 0.08 },
      { t: 0.675, lateral: -0.35, length: 32, width: 19, angle: -0.2 },
      { t: 0.719, lateral: 0.41, length: 34, width: 20, angle: 0.16 },
      { t: 0.763, lateral: -0.32, length: 32, width: 19, angle: -0.12 },
      { t: 0.807, lateral: 0.38, length: 34, width: 20, angle: 0.08 },
      { t: 0.852, lateral: -0.44, length: 32, width: 19, angle: -0.2 },
      { t: 0.896, lateral: 0.35, length: 34, width: 20, angle: 0.16 },
      { t: 0.94, lateral: -0.41, length: 32, width: 19, angle: -0.12 }
    ]
  };

  const twistedSnake = {
    id: 'twisted-snake',
    name: 'Twisted Snake',
    camera: 'follow',
    cameraSpan: 800,
    maxSeconds: 30,
    width: 80,
    samplesPerSegment: 16,
    controlPoints: [
      [560, 170],
      [760, 168],
      [960, 170],
      [1160, 172],
      [1360, 170],
      [1435, 210],
      [1455, 245],
      [1435, 280],
      [1360, 320],
      [1160, 322],
      [960, 320],
      [760, 318],
      [560, 320],
      [485, 360],
      [465, 395],
      [485, 430],
      [560, 470],
      [760, 472],
      [960, 470],
      [1160, 468],
      [1360, 470],
      [1435, 510],
      [1455, 545],
      [1435, 580],
      [1360, 620],
      [1160, 622],
      [960, 620],
      [760, 618],
      [560, 620],
      [485, 660],
      [465, 695],
      [485, 730],
      [560, 770],
      [760, 772],
      [960, 770],
      [1160, 768],
      [1360, 770],
      [1435, 810],
      [1455, 845],
      [1435, 880],
      [1360, 920],
      [1160, 922],
      [960, 920],
      [760, 918],
      [560, 920],
      [430, 930],
      [300, 900],
      [220, 820],
      [180, 700],
      [165, 560],
      [165, 420],
      [185, 290],
      [250, 205],
      [400, 172]
    ],
    bales: []
  };

  const intestine = {
    id: 'intestine',
    name: 'Intestine',
    camera: 'follow',
    cameraSpan: 680,
    maxSeconds: 30,
    width: 56,
    samplesPerSegment: 8,
    controlPoints: wobblePoints(850, 585, 474, 192, [
      { amp: 27, freq: 2, phase: 0.43 },
      { amp: 9, freq: 8, phase: 2.16 },
      { amp: 14, freq: 12, phase: 3.32 }
    ]),
    bales: []
  };

  const hairball = {
    id: 'hairball',
    name: 'Hairball',
    camera: 'follow',
    cameraSpan: 680,
    maxSeconds: 30,
    width: 100,
    samplesPerSegment: 8,
    controlPoints: wobblePoints(850, 585, 450, 204, [
      { amp: 20, freq: 4, phase: 1.1 },
      { amp: 10, freq: 7, phase: 2.7 },
      { amp: 8, freq: 12, phase: 4.2 }
    ]),
    bales: []
  };

  const maelstrom = {
    id: 'maelstrom',
    name: 'Maelstrom',
    camera: 'follow',
    cameraSpan: 680,
    maxSeconds: 30,
    width: 70,
    widths: widthWave(208, 70, 24, 3, 4.5),
    samplesPerSegment: 8,
    controlPoints: wobblePoints(850, 585, 471, 208, [
      { amp: 26, freq: 5, phase: 5.64 },
      { amp: 15, freq: 7, phase: 5.98 },
      { amp: 14, freq: 13, phase: 4.73 }
    ]),
    bales: []
  };

  const mountainPassLayout = switchbackPoints({
    xLeft: 700,
    xRight: 1020,
    passes: [130, 280, 480, 640, 845, 995],
    bows: [18, 40, 16, 44, 22, 36],
    returnRadius: 240,
    count: 340,
    passWidth: 86,
    returnWidth: 54
  });

  const mountainPass = {
    id: 'mountain-pass',
    name: 'Mountain Pass',
    camera: 'follow',
    cameraSpan: 760,
    maxSeconds: 30,
    width: 86,
    widths: mountainPassLayout.widths,
    samplesPerSegment: 8,
    controlPoints: mountainPassLayout.controlPoints,
    bales: []
  };

  Racer.trackDefs = [
    circuit,
    grandLoop,
    narrows,
    baleRun,
    twistedSnake,
    intestine,
    hairball,
    maelstrom,
    mountainPass
  ];
  Racer.defaultTrackId = 'circuit';

  Racer.getTrackDef = function getTrackDef(id) {
    return Racer.trackDefs.find((def) => def.id === id) || null;
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
