export const log = (msg) => () => {
  console.log(msg);
};

export const seq = (a) => (b) => () => {
  a();
  return b();
};

export const showInt = (n) => String(n);

export const appendStr = (a) => (b) => a + b;

export const checkNewtypeAbi = (ageCtor) => {
  const noCreate = ageCtor.create === undefined;
  const idVal = ageCtor(42) === 42;
  return `noCreate=${noCreate},idVal=${idVal}`;
};

export const checkMaybeAbi = (nothingVal) => (justCtor) => {
  const j = justCtor(7);
  const okVal = j !== null && j !== undefined;
  const okNothing = nothingVal !== null && nothingVal !== undefined;
  return `okNothing=${okNothing},okJust=${okVal}`;
};
