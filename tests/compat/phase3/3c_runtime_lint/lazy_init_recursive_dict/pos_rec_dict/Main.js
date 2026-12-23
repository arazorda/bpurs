export const pureEff = (a) => () => a;
export const bindEff = (ma) => (f) => () => f(ma())();
export const runEff = (ma) => ma();
export const addInt = (a) => (b) => a + b;
