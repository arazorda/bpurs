export const log = (msg) => () => {
  console.log(msg);
};

export const seq = (a) => (b) => () => {
  a();
  return b();
};

export const showInt = (n) => String(n);

export const showNum = (n) => (Object.is(n, -0) ? "-0" : String(n));

export const appendStr = (a) => (b) => a + b;

export const intMul = (a) => (b) => (a * b) | 0;

export const intAdd = (a) => (b) => (a + b) | 0;

export const intSub = (a) => (b) => (a - b) | 0;

export const intEq = (a) => (b) => a === b;

export const zshrRaw = (a) => (b) => a >>> b;

export const negZeroVal = -0.0;
