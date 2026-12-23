export const valConst = 42;

export function fnNamed(x) {
  return (x + 1) | 0;
}

const internalStr = "esm-ok";
export { internalStr as aliasedExport };

export let letExport = 10;
export var varExport = 20;
