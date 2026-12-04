export function createUseAction() {
  let current = null;
  return {
    get current() { return current; },
    begin(id, duration) {
      if (current || !id || !Number.isFinite(duration) || duration <= 0) return null;
      current = { id, t: 0, duration };
      return current;
    },
    update(dt) {
      if (!current) return null;
      current.t = Math.min(current.duration, current.t + Math.max(0, dt));
      if (current.t < current.duration) return { completed: false, action: current };
      const action = current;
      current = null;
      return { completed: true, action };
    },
    cancel() {
      const action = current;
      current = null;
      return action;
    },
  };
}
