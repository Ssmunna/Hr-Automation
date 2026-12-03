// Every "now" in the app goes through here so tests can freeze and advance time.
let offsetMs = 0;
let frozen = null;

export const clock = {
  now: () => frozen ?? new Date(Date.now() + offsetMs),
  freeze(date) {
    frozen = new Date(date);
  },
  advance(ms) {
    if (frozen) frozen = new Date(frozen.getTime() + ms);
    else offsetMs += ms;
  },
  reset() {
    frozen = null;
    offsetMs = 0;
  },
};
