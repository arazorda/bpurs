// Compare observable builder behavior, including the order in which curried
// instance methods run. The snapshot exports alone don't exercise these paths.
import path from "node:path";
import { pathToFileURL } from "node:url";

const modulePath = path.join(process.argv[2], "RecordBuilders/index.js");
const { indexed, plain, options, empty, prototypeKey, setA, changeAB } = await import(pathToFileURL(modulePath));
const events = [];
const update = label => {
  events.push("prepare " + label);
  return value => {
    events.push("apply " + label);
    return value + label.charCodeAt(0);
  };
};
const input = {
  get b() { events.push("read b"); return 2; },
  get a() { events.push("read a"); return 1; },
  get c() { events.push("read c"); return 3; },
  extra: 7,
};
Object.setPrototypeOf(input, { inherited: 42 });
const defaults = {
  get x() { events.push("default x"); return 0; },
  get a() { events.push("default a"); return 1000; },
};
const map = indexed(update);
const first = map(input);
const again = map(input);
const incremented = plain(n => n + 1)(input);
const merged = options(update)(defaults)(input);
const special = prototypeKey({ ["__proto__"]: 2 });
const result = {
  first, again, incremented, merged, keys: Object.keys(merged),
  single: setA(99)(input), computed: changeAB(update)(input), events,
  fresh: first !== input && first !== again && empty(input) !== input,
  hasKey: Object.hasOwn(special, "__proto__"),
  plainPrototype: Object.getPrototypeOf(special) === Object.prototype,
};
process.stdout.write(JSON.stringify(result));
