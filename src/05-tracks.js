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

  const circuit = {
    id: 'circuit',
    name: 'Circuit',
    camera: 'fit',
    cameraSpan: 700,
    maxSeconds: 22,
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
    maxSeconds: 28,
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
      { t: 0.12, lateral: 0.42, length: 34, width: 20, angle: 0.18 },
      { t: 0.25, lateral: -0.4, length: 32, width: 19, angle: -0.22 },
      { t: 0.4, lateral: 0.35, length: 34, width: 20, angle: 0.1 },
      { t: 0.54, lateral: -0.44, length: 32, width: 19, angle: -0.12 },
      { t: 0.69, lateral: 0.32, length: 34, width: 20, angle: 0.2 },
      { t: 0.84, lateral: -0.36, length: 32, width: 19, angle: -0.18 },
      { t: 0.94, lateral: 0.3, length: 30, width: 18, angle: 0.08 }
    ]
  };

  const twistedSnake = {
    id: 'twisted-snake',
    name: 'Twisted Snake',
    camera: 'follow',
    cameraSpan: 800,
    maxSeconds: 32,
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

  Racer.trackDefs = [circuit, grandLoop, narrows, baleRun, twistedSnake];
  Racer.defaultTrackId = 'circuit';

  Racer.getTrackDef = function getTrackDef(id) {
    return Racer.trackDefs.find((def) => def.id === id) || null;
  };
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
