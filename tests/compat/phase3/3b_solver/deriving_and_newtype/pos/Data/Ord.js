export const ordIntImpl = (lt) => (eq) => (gt) => (x) => (y) => (x < y ? lt : x === y ? eq : gt);
