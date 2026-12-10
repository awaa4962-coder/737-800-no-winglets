// Presentation remains owned by requestAnimationFrame. On an overloaded
// software renderer, advance a finite movement when the main thread is free
// between presentations. In particular, never simulate a backlog in a loop.
const maxStep = 1 / 30;
const clampStep = seconds => Math.max(0, Math.min(maxStep, seconds || 0));

export function createMotionClock({advance, allowed, requestFrame}) {
  let timer = null;
  let firstFrame = true;
  let generation = 0;
  let lastStepTime = 0;
  let usedTimer = false;
  let betweenSeconds = 0;
  let dirty = false, boundsChanged = false, largeChanged = false;
  const metrics = {timerSteps: 0, advancedSeconds: 0, maxTimerStep: 0};

  function cancelTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function reset() {
    cancelTimer();
    ++generation;
    firstFrame = true;
    usedTimer = false;
    betweenSeconds = 0;
    // A request can supersede a movement after its last timer sample but
    // before the next draw. Its final bounds/shadow invalidation is still due.
  }

  function schedule() {
    if (timer !== null) return;
    const ticket = generation;
    timer = setTimeout(() => {
      timer = null;
      if (ticket !== generation || firstFrame || !allowed()) return;
      const now = performance.now();
      // A delayed swap must still show the path of the door and its struts.
      // Bound advances between presentations as well as each individual step.
      const dt = Math.min(clampStep((now - lastStepTime) / 1000), 2 * maxStep - betweenSeconds);
      lastStepTime = now;
      usedTimer = true;
      betweenSeconds += dt;
      const state = advance(dt, false, true);
      metrics.timerSteps++;
      metrics.advancedSeconds += dt;
      metrics.maxTimerStep = Math.max(metrics.maxTimerStep, dt);
      dirty ||= Boolean(state.changed);
      boundsChanged ||= Boolean(state.boundsChanged);
      largeChanged ||= Boolean(state.largeChanged);
      if (state.changed || state.boundsChanged || state.largeChanged) requestFrame();
      if (state.assisted && generation === ticket && betweenSeconds < 2 * maxStep - 1e-6) schedule();
    }, 16);
  }

  function frame(frameDelta, snap) {
    const now = performance.now(), first = firstFrame, ticket = generation;
    firstFrame = false;
    // If a timer advanced this motion, a presentation must consume only the
    // interval after that sample. Both callbacks use the same monotonic clock.
    const remaining = usedTimer ? (now - lastStepTime) / 1000 : frameDelta;
    const state = advance(first || snap ? 0 : clampStep(remaining), snap, false);
    lastStepTime = now;
    usedTimer = false;
    betweenSeconds = 0;
    const result = {
      ...state,
      changed: Boolean(state.changed || dirty),
      boundsChanged: Boolean(state.boundsChanged || boundsChanged),
      largeChanged: Boolean(state.largeChanged || largeChanged)
    };
    dirty = boundsChanged = largeChanged = false;
    // The first frame is presented at t=0. The next ordinary presentation
    // initializes any newly opened doors before starting inter-frame samples.
    if (!first && !snap && state.assisted && allowed() && ticket === generation) schedule();
    else cancelTimer();
    return result;
  }

  return {frame, reset, metrics};
}
