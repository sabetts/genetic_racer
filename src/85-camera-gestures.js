(function (Racer) {
  'use strict';

  const { clamp } = Racer.math;

  function createCameraGestures(canvas, harness, options) {
    options = options || {};
    const pointers = new Map();
    let pinchDistance = 0;
    let tapCandidate = null;

    function pairDistance() {
      const list = Array.from(pointers.values());
      if (list.length < 2) return 0;
      return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
    }

    function zoomBy(factor) {
      if (!harness || harness.state.cameraMode !== 'follow') return;
      if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 0.001) return;
      harness.zoomCamera(factor);
      if (options.onZoom) options.onZoom(harness.state.cameraZoom);
    }

    function onWheel(event) {
      if (!harness || harness.state.cameraMode !== 'follow') return;
      event.preventDefault();
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const factor = clamp(Math.exp(-event.deltaY * unit * 0.0015), 0.5, 2);
      zoomBy(factor);
    }

    function onPointerDown(event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (error) {
        // Synthetic events may not support pointer capture.
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        tapCandidate = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          time: performance.now(),
          moved: false
        };
      } else {
        if (tapCandidate) tapCandidate.moved = true;
        pinchDistance = pairDistance();
      }
    }

    function onPointerMove(event) {
      const pointer = pointers.get(event.pointerId);
      if (!pointer) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (
        tapCandidate &&
        tapCandidate.id === event.pointerId &&
        Math.hypot(event.clientX - tapCandidate.x, event.clientY - tapCandidate.y) > 8
      ) {
        tapCandidate.moved = true;
      }
      if (pointers.size === 2) {
        const distance = pairDistance();
        if (pinchDistance > 0 && distance > 0) {
          zoomBy(distance / pinchDistance);
        }
        pinchDistance = distance;
      }
    }

    function onPointerEnd(event) {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size === 2) pinchDistance = pairDistance();
      else pinchDistance = 0;
      if (tapCandidate && tapCandidate.id === event.pointerId) {
        const isTap =
          event.type === 'pointerup' &&
          !tapCandidate.moved &&
          pointers.size === 0 &&
          performance.now() - tapCandidate.time < 500;
        tapCandidate = null;
        if (isTap && options.onTap) options.onTap();
      }
    }

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerEnd);
    canvas.addEventListener('pointercancel', onPointerEnd);
    canvas.addEventListener('lostpointercapture', onPointerEnd);
  }

  Racer.createCameraGestures = createCameraGestures;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
