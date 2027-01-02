#!/usr/bin/env node
/**
 * node|bun tests/compat/check_hardening.mjs --compiler PATH [--fuzz-count N] [--spago-self]
 * Each generated module is an independent program. Batch them so each compiler compiles the
 * pinned library dependencies only once. Generated files live in /tmp.
 * Requires the pinned corpus installed by tests/oracles/setup.sh.
 * --spago-self also needs tests/ecosystem/.vendor/spago-src and its fetched .spago sources.
 * If its npm dependencies are absent, npm ci installs the locked packages under /tmp.
 */
import assert from "node:assert/strict";
import { spagoSources } from "../ecosystem/spago_sources.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  compiler: { type: "string" },
  "fuzz-count": { type: "string", default: "20" },
  "spago-self": { type: "boolean" },
} });
const count = Number(values["fuzz-count"]);
assert(values.compiler && /^\d+$/.test(values["fuzz-count"]) && Number.isSafeInteger(count),
  "Usage: check_hardening.mjs --compiler PATH [--fuzz-count N] [--spago-self]");
const compiler = path.resolve(values.compiler);
const tests = fileURLToPath(new URL("../", import.meta.url));
const checks = [[], ["--verify-ir"]];

function run(cwd, cmd, args, status = 0) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  if (r.error) throw r.error;
  if (r.status !== status) {
    throw new Error(`${cmd} ${args.slice(0, 9).join(" ")} exited ${r.status ?? r.signal}, expected ${status}\n${r.stdout.slice(-4000)}\n${r.stderr.slice(-4000)}`);
  }
  return r;
}

function libraries() {
  const corpus = path.join(tests, "oracles/corpus");
  const { packages } = JSON.parse(fs.readFileSync(path.join(corpus, "spago.lock"), "utf8"));
  const dir = path.join(tests, "oracles/.vendor/corpus/.spago/p");
  assert(fs.existsSync(dir), "Run tests/oracles/setup.sh to install the pinned corpus.");
  const deps = new Set(["parsing", "ordered-collections", "transformers", "profunctor-lenses", "integers", "arrays", "lists", "effect", "refs", "exceptions", "foreign-object", "unsafe-coerce"]);
  for (const name of deps) for (const dep of packages[name].dependencies) deps.add(dep);
  return [...deps].map(name => path.join(dir, name + "-" + packages[name].version, "src/**/*.purs"));
}

const fixtures = {
  StrictCountdown: String.raw`
import Control.Monad.State (StateT, execStateT, modify_)
import Data.Either (Either(..))
import Partial.Unsafe (unsafeCrashWith, unsafePartial)

class Monad m <= Counter m where
  bump :: Int -> m Unit

instance Counter (StateT Int (Either String)) where
  bump k = modify_ (\s -> if k < 0 then unsafeCrashWith "boom" else s + k)

poly :: forall m. Counter m => Int -> m Unit
poly 0 = pure unit
poly k = bump k *> poly (k - 2)

testPartial :: Int -> Int
testPartial n =
  let _ = (poly n :: StateT Int (Either String) Unit)
  in 42

testOrder :: Int -> Int
testOrder n = case execStateT (poly n :: StateT Int (Either String) Unit) 0 of
  Left _ -> -1
  Right s -> s
result = [testPartial 4, testOrder 4]
`,

  StateActions: `
import Control.Monad.State (StateT, execState, execStateT, modify_, lift)
import Data.Array as Array
import Data.Either (Either(..))
import Data.Foldable (for_)
digits a b = execState (for_ (Array.range a b) \\i -> modify_ (\\s -> s * 10 + i)) 0
step :: Int -> StateT Int (Either Int) Unit
step i = if i == 4 || i == 2 then lift (Left i) else modify_ (_ + i)
loop :: Int -> StateT Int (Either Int) Unit
loop 0 = pure unit
loop i = step i *> loop (i - 1)
result = { up: digits 1 5, down: digits 5 1, one: digits 7 7, failed: execStateT (loop 8) 0, ok: execStateT (loop 1) 0 }
`,
  OrderedTree: `
import Data.Array as Array
import Data.Map as Map
import Data.Tuple (Tuple(..), fst, snd)
import Data.Foldable (foldl)
newtype Desc = Desc Int
derive newtype instance Eq Desc
instance Ord Desc where
  compare (Desc a) (Desc b) = compare b a

build :: Int -> Map.Map String Int
build n = Map.fromFoldable (map (\\i -> Tuple (show i) i) (Array.range 1 n))
fromInts :: Array (Tuple Int Int) -> Map.Map Int Int
fromInts xs = Map.fromFoldable xs
fromDesc :: Array (Tuple Desc Int) -> Map.Map Desc Int
fromDesc xs = Map.fromFoldable xs
extend :: Map.Map Int Int -> Array (Tuple Int Int) -> Map.Map Int Int
extend start = Array.foldl (\\acc (Tuple k v) -> Map.insert k v acc) start
ordered :: Map.Map Int Int -> Int
ordered tree =
  let pairs :: Array (Tuple Int Int)
      pairs = Map.toUnfoldable tree
  in foldl (\\acc t -> acc * 31 + fst t - snd t) 7 pairs
withCallback :: (Int -> Tuple Int Int -> Int) -> Map.Map Int Int -> Int
withCallback f tree = foldl f 7 (Map.toUnfoldable tree :: Array (Tuple Int Int))
retained :: Map.Map Int Int -> Array (Tuple Int Int)
retained tree =
  let pairs :: Array (Tuple Int Int)
      pairs = Map.toUnfoldable tree
  in foldl (\\acc t -> Array.snoc acc t) [] pairs
original = build 257
edited = Map.delete "125" (Map.insert "17" 999 original)
ints = Map.fromFoldable (map (\\i -> Tuple i (i * 2)) (Array.range 1 300))
descending = Map.insert (Desc 3) 3 (Map.insert (Desc 2) 2 (Map.singleton (Desc 1) 1))
result =
  { valid: Map.checkValid edited && Map.checkValid original && Map.checkValid ints && Map.checkValid descending
  , before: Map.lookup "17" original
  , after: Map.lookup "17" edited
  , removed: Map.lookup "125" edited
  , unchanged: Map.lookup "125" original
  , int: Map.lookup 122 (Map.delete 123 ints)
  , custom: map _.value (Map.findMin (Map.delete (Desc 2) descending))
  }
`,
  Containers: `
import Data.Maybe (Maybe(..))
import Data.Tuple (Tuple(..))
data Tree
  = Leaf Int
  | Forest (Array Tree)
  | Optional (Maybe Tree)
  | Pair (Tuple Tree Tree)
  | Row { child :: Tree, label :: String }
derive instance Eq Tree
derive instance Ord Tree

tree :: Int -> Tree
tree n = Forest [ Leaf 1, Optional (Just (Pair (Tuple (Leaf 2) (Row { child: Leaf n, label: "x" })))) ]
result = [ tree 3 == tree 3, tree 3 /= tree 4, tree 3 < tree 4, tree 4 > tree 3
         , compare (tree 3) (tree 3) == EQ, Optional Nothing < Optional (Just (Leaf 0))
         , Forest [] < Forest [Leaf 0], Leaf 1 < tree 1 ]
`,
  Closures: String.raw`
import Data.Array ((:), reverse, uncons)
import Data.Maybe (Maybe(..))

mk :: Int -> Array (Int -> Int) -> Array (Int -> Int)
mk n acc = if n == 0 then acc else mk (n - 1) ((\x -> x + n) : acc)

squares :: Int -> Array (Unit -> Int) -> Array (Unit -> Int)
squares n acc =
  if n == 0 then acc
  else let k = n * n
       in squares (n - 1) ((\_ -> k + n) : acc)

names :: Int -> Array String -> Array { run :: Unit -> String } -> Array { run :: Unit -> String }
names i xs acc = case uncons xs of
  Nothing -> reverse acc
  Just { head: nm, tail } -> names (i + 1) tail ({ run: \_ -> nm <> show i } : acc)

result =
  { add: map (\f -> f 10) (mk 4 [])
  , square: map (\f -> f unit) (reverse (squares 4 []))
  , names: map (\r -> r.run unit) (names 0 ["a", "b", "c"] [])
  }
`,
  LocalDict: `
class Score a where
  score :: a -> Int
instance Score Int where
  score x = x + 1
instance Score Boolean where
  score x = if x then 9 else 0
-- @inline never
helper :: forall a. Score a => a -> Int
helper x = score x + score x
applyLocal :: forall a. Score a => a -> Int
applyLocal x = helper x + score x
result = [applyLocal 6, applyLocal true]
`,
  Variance: String.raw`
import Data.Bitraversable (class Bitraversable)
import Data.Bifoldable (class Bifoldable)
import Data.Bifunctor (class Bifunctor)
import Data.Array ((:))
import Data.Either (Either(..))
import Data.Maybe (Maybe(..))
import Data.Traversable (class Foldable, class Traversable, foldl, foldr, foldMap, traverse, sequence)
import Data.Tuple (Tuple(..))

newtype A a = A (Tuple a Int)
derive instance Functor A
derive instance Foldable A
derive instance Traversable A
newtype K r a = K ((a -> r) -> r)
derive instance Functor (K r)
data B a = B (Either a String) (Array (Maybe a))
derive instance Functor B
derive instance Foldable B
derive instance Traversable B

aResult = case map (_ + 1) (A (Tuple 10 11)) of
  A (Tuple x y) -> x + y
kResult = case map (_ + 1) (K (\f -> f 3)) of
  K k -> k (_ * 2)
b = B (Left 2) [Just 3, Nothing, Just 4]
result =
  { a: aResult, k: kResult
  , aFold: foldl (+) 0 (A (Tuple 5 101))
  , aTrav: case traverse (\x -> Just (x + 1)) (A (Tuple 6 10)) of
      Just (A (Tuple x y)) -> x * y
      Nothing -> 0
  , bFold: foldr (:) [] (map (_ * 2) b)
  , bText: foldMap show b
  , bTrav: case traverse (\x -> Just (x + 1)) b of
      Just v -> foldl (+) 0 v
      Nothing -> 0
  , bSeq: case sequence (B (Right "untouched") [Just (Just 5)]) of
      Just (B (Right s) xs) -> s <> show xs
      _ -> "wrong"
  }
`,
  Shared: String.raw`
import Effect (Effect)
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)

-- A top-level constant is evaluated once, however often it is used.
counter :: Ref.Ref Int
counter = unsafePerformEffect (Ref.new 0)
next :: Effect Int
next = Ref.modify (_ + 1) counter
hits :: Ref.Ref Int
hits = unsafePerformEffect (Ref.new 0)
costly :: Array Int
costly = unsafePerformEffect do
  Ref.modify_ (_ + 1) hits
  pure [1, 2, 3]
look :: Int -> Array Int
look n = if n > 0 then costly else []
result = unsafePerformEffect do
  _ <- next
  _ <- next
  n <- next
  let used = map look [1, 2, 3, 0]
  h <- Ref.read hits
  pure { n, h, used }
`,
  DerivedBinary: String.raw`
import Data.Bifoldable (class Bifoldable, bifoldMap, bifoldl, bifoldr)
import Data.Bifunctor (class Bifunctor, bimap)
import Data.Bitraversable (class Bitraversable, bisequence, bitraverse)
import Data.Either (Either(..))
import Data.Eq (class Eq1, eq1)
import Data.Foldable (class Foldable)
import Data.Maybe (Maybe(..))
import Data.Ord (class Ord1, compare1)
import Data.Traversable (class Traversable)
import Data.Tuple (Tuple(..), fst, snd)

data R a b = R a (Array b) { z :: b, a :: Maybe a } (Tuple b a) | N | S (R b a) | E (Either a (Array (Tuple a b))) Int
derive instance Bifunctor R
derive instance Bifoldable R
derive instance Bitraversable R
derive instance (Eq a, Eq b) => Eq (R a b)
derive instance (Ord a, Ord b) => Ord (R a b)
derive instance Eq a => Eq1 (R a)
derive instance Ord a => Ord1 (R a)
data G f p a b = G (f a) (p a b) (f (p b a))
derive instance (Functor f, Bifunctor p) => Bifunctor (G f p)
derive instance (Foldable f, Bifoldable p) => Bifoldable (G f p)
derive instance (Traversable f, Bitraversable p) => Bitraversable (G f p)
newtype Co f g a = Co (f (g a))
derive instance (Eq1 f, Eq (g a)) => Eq (Co f g a)
data Nest a = Nil | More a (Nest (Array a))
derive instance Eq a => Eq (Nest a)

r = R 1 [ "a", "b" ] { z: "c", a: Just 7 } (Tuple "d" 2) :: R Int String
s = S (R "q" [ 4, 5 ] { z: 6, a: Nothing } (Tuple 8 "w")) :: R Int String
g = G [ 1, 2 ] (Tuple 3 "a") [ Tuple "b" 4 ] :: G Array Tuple Int String
items :: forall p. Bifoldable p => p Int String -> Array String
items = bifoldMap (\x -> [ show x ]) (\y -> [ y ])
nested :: forall p. Bifoldable p => p Int String -> Array String
nested v = [ bifoldl (\acc x -> "(" <> acc <> show x <> ")") (\acc y -> "[" <> acc <> y <> "]") "0" v
  , bifoldr (\x acc -> "(" <> show x <> acc <> ")") (\y acc -> "[" <> y <> acc <> "]") "0" v ]
visit :: forall p. Bitraversable p => p Int String -> Tuple (Array String) (p Int String)
visit = bitraverse (\x -> Tuple [ show x ] (x * 2)) (\y -> Tuple [ y ] (y <> "!"))
result =
  { items: [ items r, items s, items g, items (E (Right [ Tuple 1 "o" ]) 2), items (N :: R Int String) ]
  , nested: [ nested r, nested s, nested g ]
  , visit: [ fst (visit r), items (snd (visit s)), items (snd (visit g)) ]
  , bimap: [ items (bimap (_ + 1) (_ <> "?") s), items (bimap (_ + 1) (_ <> "?") g) ]
  , sequence: map items (bisequence (R [ 1, 2 ] [ [ "a" ] ] { z: [ "b" ], a: Nothing } (Tuple [ "c", "d" ] [ 5 ])))
  , higher: [ eq1 r r, eq1 r s, compare1 r s == LT, compare1 s r == GT, Co [ Just 1 ] == Co [ Nothing ] ]
  , nest: [ More 1 (More [ 2 ] Nil) == More 1 (More [ 2 ] Nil), More 1 (More [ 2 ] Nil) == More 1 (More [ 3 ] Nil) ]
  }
`,
  // Inlining nested continuations must not double the code at every level.
  Continuations: `
one :: Int -> (Int -> Int) -> Int
one n k = k (n + 1)
two :: Int -> (Int -> Int) -> Int
two n k = if n > 3 then k (n + 1) else k (n + 2)
line = ${Array.from({ length: 40 }, (_, i) => `one ${i} \\x${i} -> `).join("")}x0 + x39
fork n = ${Array.from({ length: 16 }, (_, i) => `two (n + ${i}) \\x${i} -> `).join("")}x0 + x15
result = [ line, fork 0, fork 9 ]
`,
  LongCode: `
import Effect (Effect)
steps :: Effect Int
steps = do
${Array.from({ length: 400 }, (_, i) => `  n${i} <- pure ${i ? "(n" + (i - 1) + " + 1)" : "1"}`).join("\n")}
  pure n399

chain :: Int -> Int
chain n = ${Array(200).fill("n").join(" + ")}
branch :: Int -> Int
branch n = ${Array.from({ length: 200 }, (_, i) => `if n == ${i} then ${i + 1} else `).join("")}0
result = do
  total <- steps
  pure [total, chain 2, branch 0, branch 199, branch 200]
`,
  // Fused `Effect`/`ST` code must keep the order, the number and the values of its steps.
  Fusion: String.raw`
import Control.Monad.ST as ST
import Control.Monad.ST.Ref as STRef
import Data.Array.ST as STA
import Data.Either (either)
import Data.Foldable (for_, traverse_)
import Data.Maybe (Maybe(..))
import Effect (Effect, forE, foreachE, whileE)
import Effect.Exception (message, throw, try)
import Effect.Ref as Ref
import Effect.Uncurried (EffectFn2, mkEffectFn2, runEffectFn2)
import Effect.Unsafe (unsafePerformEffect)
import Foreign.Object as Object
import Foreign.Object.ST as STO

say :: Ref.Ref (Array String) -> String -> Effect Unit
say out s = Ref.modify_ (_ <> [ s ]) out

swap :: Ref.Ref Int -> Ref.Ref Int -> Effect Int
swap a b = do
  x <- Ref.read a
  y <- Ref.read b
  Ref.write y a
  Ref.write x b
  z <- Ref.read a
  pure (x * 100 + y * 10 + z)

addTwice :: EffectFn2 (Ref.Ref Int) Int Int
addTwice = mkEffectFn2 \ref n -> do
  first <- Ref.modify (_ + n) ref
  second <- Ref.modify (_ + n) ref
  pure (first * second)

pick :: Boolean -> Ref.Ref (Array String) -> Effect Int
pick c out = (if c then say out "yes" *> pure 1 else pure 2) <* say out "picked"

choose :: Ref.Ref (Array String) -> Int -> Effect Unit
choose out = case _ of
  0 -> pure unit
  1 -> say out "one"
  n | n > 5 -> say out "many" *> say out (show n)
  _ -> say out "few"

effects :: Effect (Array String)
effects = do
  out <- Ref.new []
  a <- Ref.new 1
  b <- Ref.new 2
  s <- swap a b
  say out ("swap " <> show s)
  t <- swap a a
  say out ("alias " <> show t)
  let twice = Ref.modify (_ * 3) b
  p <- twice
  q <- twice
  say out (show [ p, q ])
  forE 0 4 \i -> when (i /= 2) do
    n <- Ref.modify (_ + i) a
    say out ("for " <> show n)
  foreachE [ "x", "y" ] (say out)
  whileE (map (_ < 12) (Ref.read a)) do
    v <- Ref.read a
    Ref.write (v + 3) a
    say out ("while " <> show v)
  traverse_ (choose out) [ 0, 1, 2, 7 ]
  for_ (Just 4) \n -> say out (show n)
  r <- runEffectFn2 addTwice a 2
  say out ("fn " <> show r)
  c <- pick true out
  d <- pick false out
  say out (show (c + d))
  e <- try do
    say out "before"
    _ <- throw "stop"
    say out "after"
  say out (either message show e)
  -- Building an action runs nothing.
  let unused = say out "never"
  k <- pure (if d > 5 then unused else pure unit)
  k
  Ref.read out

-- The old value is read before the write that follows it.
fib :: Int -> Int
fib n = ST.run do
  a <- STRef.new 0
  b <- STRef.new 1
  ST.for 0 n \_ -> do
    x <- STRef.read a
    y <- STRef.read b
    _ <- STRef.write y a
    STRef.write (x + y) b
  STRef.read a

grid :: Array Int
grid = STA.run do
  arr <- STA.new
  total <- STRef.new 0
  ST.for 0 3 \i -> ST.for 0 3 \j -> when (i /= j) do
    t <- STRef.modify (_ + i * j) total
    void (STA.push t arr)
  last <- STRef.read total
  _ <- STA.push last arr
  pure arr

-- Each closure keeps the counter of its own iteration.
closures :: Array Int
closures = map (\f -> f 10) (STA.run do
  arr <- STA.new
  ST.foreach [ 1, 2, 3 ] \x -> do
    r <- STRef.new x
    v <- STRef.modify (_ * 2) r
    void (STA.push (\y -> y + v) arr)
  pure arr)

object = Object.runST do
  o <- STO.new
  ST.foreach [ "a", "b", "a" ] \k -> do
    old <- STO.peek k o
    void (STO.poke k (case old of
      Nothing -> 1
      Just n -> n + 1) o)
  pure o

result =
  { effects: unsafePerformEffect effects, fib: map fib [ 0, 1, 10, 30 ], grid, closures, object
  , member: [ Object.member "a" object, Object.member "z" object, Object.member "toString" object ]
  }
`,
  InlineProvider: `
-- @inline export opaque never
opaque :: Int -> Int
opaque x = x
same :: Int -> Int
same x = x
combine :: Int -> Int -> Int
combine x y = x + y
mix3 :: Int -> Int -> Int -> Int
mix3 a b c = a + b * c
result = same 1
`,
  InlineConsumer: `
import InlineProvider (same, opaque, combine, mix3)
-- @inline InlineProvider.mix3 never
three :: Int -> Int -> Int
three x y = mix3 x y 3
-- @inline InlineProvider.same never
-- @inline InlineProvider.opaque always
use :: Int -> Int
use n = same (opaque n)
run :: Int -> Int -> Int
run x y = combine x y
partial :: Int -> Int
partial = combine 3
result = [use 2, run 7 8, partial 9, three 1 2]
`,
  CaptureAccumulator: String.raw`
import Data.Array as A
foreign import keep :: Array Int -> Int -> Int
foreign import previous :: Unit -> Array (Array Int)
snoc xs = A.foldl (\acc n -> A.snoc acc (keep acc n)) [] xs
append xs = A.foldl (\acc n -> acc <> [keep acc n]) [] xs
result = { a: snoc [1, 2, 3], b: append [4, 5], previous }
`,
  Appends: `
chain :: Array Int -> Array Int
chain x = [ 1 ] <> ((([ 2 ] <> x) <> x) <> [ 3 ]) <> [ 4 ]
many :: Array Int -> Array Int
many xs = ((([ 1 ] <> xs) <> xs) <> xs) <> [ 3 ]
fields :: { a :: Array Int } -> { a :: Array Int } -> Array Int
fields r s = (r <> s).a
pair :: Array Int -> Array Int -> Array Int
pair xs ys = ([ 1 ] <> xs) <> ys
custom :: Array Int -> Array Int
custom xs = [ 1 ] <> (xs <> [ 2 ])
left :: Array Int -> Array Int
left xs = [] <> xs
right :: Array Int -> Array Int
right xs = xs <> []
result = [ chain [], chain [ 8, 9 ], [ 1 ] <> [ 2, 3 ] <> [ 4 ] ]
`,
  Lenses: String.raw`
import Data.Lens (over, view)
import Data.Lens.Record (prop)
import Type.Proxy (Proxy(..))

foreign import withGetter :: ({ foo :: Int } -> { foo :: Int }) -> Int
read r = view (prop (Proxy :: _ "foo")) r
nested r = over (prop (Proxy :: _ "foo") <<< prop (Proxy :: _ "odd key")) (add 1) r
both r = r # over (prop (Proxy :: _ "x")) (add 1) # over (prop (Proxy :: _ "y")) (add 42)
three r = r # over (prop (Proxy :: _ "x")) (add 1) # over (prop (Proxy :: _ "y")) (add 2) # over (prop (Proxy :: _ "x")) (add 3)
original = { foo: { "odd key": 3, other: 7 }, x: 1, y: 2 }
getter = withGetter (over (prop (Proxy :: _ "foo")) (add 1))
result = { original, field: read original, nested: nested original, both: both original, getter }
`,
  IntQuotients: `
negativeZero :: Int
negativeZero = 1 / (-2)
wide :: Int
wide = (-2147483648) / (-1)
probe :: Int -> Array Int
probe x = [ x, x + 0, 0 + x, x - 0, x * 1, 1 * x, x / 2, x / 1, x / 3, x / (-1) ]
result = [ probe negativeZero, probe wide ]
`,
  Getters: String.raw`
type R = { x :: Int, y :: Int }
twice :: R -> Int
twice r = r.x + r.x
unused :: R -> Int
unused r = let v = r.x in 1
letTwice :: R -> Int
letTwice r = let a = r.x
                 b = r.x in a + b
foreign import tick :: Int -> Int
beforeCall :: R -> Int
beforeCall r = let a = r.x
                   b = tick 5
               in b + a
pat :: R -> Int
pat { x: 0 } = 0
pat { x: 1, y } = y
pat { x, y: 2 } = x
pat _ = 9
branch :: Boolean -> R -> Int
branch c r = let a = r.x in if c then a else 0
lam :: R -> Int -> Int
lam r = let a = r.x in \z -> a + z
argOrder :: R -> Int -> Int
argOrder r k = if k > 0 then r.x + r.y * r.x else r.y
upd :: R -> { x :: Int, y :: Int }
upd r = r { x = r.x + 1 }
nested :: { i :: R } -> Int
nested o = o.i.x + o.i.y
result = 0
`,
  RecordConstants: `
foreign import observe :: Int -> Int
foreign import calls :: Unit -> Int
row = { nested: { inner: { value: 40 } }, other: observe 7, offset: 2 }
inner = row.nested.inner
answer = row.nested.inner.value + row.offset
later :: Unit -> Int
later _ = row.nested.inner.value
type Fields = { a :: Int, b :: String, c :: Boolean }
same :: Fields -> Fields -> Boolean
same lhs rhs = lhs == rhs
foreign import traceEq :: Int -> Int -> Boolean
foreign import events :: Unit -> Array Int
newtype Traced = Traced Int
instance eqTraced :: Eq Traced where
  eq (Traced a) (Traced b) = traceEq a b
type Row = { a :: Traced, b :: Traced, c :: Traced }
sameTraced :: Row -> Row -> Boolean
sameTraced lhs rhs = lhs == rhs
result = { answer, observed: row.other, lo: bottom :: Int, hi: top :: Int }
`,
  RecordClient: `
import RecordConstants (Row, sameTraced, events)
compareRows :: Row -> Row -> Boolean
compareRows a b = sameTraced a b
result = events
`,
  LiteralCalls: `
ints :: forall a. (Int -> Int -> a) -> Array a
ints op = [ op 2 5, op 7 11, op 13 17, op 19 23, op 29 31 ]
bools :: (Boolean -> Boolean -> Boolean) -> Array Boolean
bools op = [ op false true, op true true, op true false ]
sums = ints (+)
products = ints (*)
both = bools (&&)
capture :: (Int -> Int -> Int) -> { value :: Int, escaped :: Int -> Int -> Int }
capture op = { value: op 4 6, escaped: op }
captured = capture (+)
partial :: (Int -> Int -> Int) -> (Int -> Int)
partial op = op 3
result = { sums, products, both, comparisons: ints (<), value: captured.value, partial: partial (-) 7 }
`,
  AuditWave7: String.raw`
import Data.Either (either)
import Data.FoldableWithIndex (foldlWithIndex)
import Data.Map as Map
import Data.Tuple (Tuple(..))
import Effect.Exception (message, try)
import Effect.Unsafe (unsafePerformEffect)
import Partial.Unsafe (unsafeCrashWith)
import Record as Rec
import Record.Builder as RB
import Type.Proxy (Proxy(..))

stepA :: { a :: Int, b :: Int } -> Array Int
stepA r =
  let s = RB.build (RB.modify (Proxy :: Proxy "a") (_ * 2)) r
  in [ s.a * 2, s.b ]

twiceMod :: { a :: Int } -> Int
twiceMod r = (RB.build (RB.modify (Proxy :: Proxy "a") (_ + 1) >>> RB.modify (Proxy :: Proxy "a") (_ + 1)) r).a

lamMod :: { a :: Int } -> Int
lamMod r = (RB.build (RB.modify (Proxy :: Proxy "a") (\x _ -> x)) r).a unit

mapOrder :: String
mapOrder = unsafePerformEffect do
  res <- try do
    pure unit
    let m = Map.fromFoldable [ Tuple 1 10, Tuple 2 20, Tuple 3 30 ]
    pure (foldlWithIndex (\k -> if k == 2 then unsafeCrashWith "A" else \acc v -> if k == 1 then unsafeCrashWith "B" else acc + v) 0 m)
  pure (either message show res)

keyOrder :: Array String
keyOrder =
  [ show (Rec.set (Proxy :: Proxy "a") 9 { a: 1, b: 2, c: 3 })
  , show (Rec.modify (Proxy :: Proxy "a") (_ + 1) { a: 1, b: 2, c: 3 })
  ]

result = { stepA: stepA { a: 3, b: 9 }, twiceMod: twiceMod { a: 1 }, lamMod: lamMod { a: 1 }, mapOrder, keyOrder }
`,
  AuditWave9: String.raw`
import Data.Either (either)
import Data.Eq.Generic (genericEq)
import Data.Generic.Rep (class Generic)
import Data.Ord.Generic (genericCompare)
import Data.Show.Generic (genericShow)
import Effect.Exception (message, try)
import Effect.Unsafe (unsafePerformEffect)
import Partial.Unsafe (unsafeCrashWith)
import Record.Builder as RB
import Type.Proxy (Proxy(..))

rowOps :: { a :: Int, b :: String, c :: Int, d :: Boolean } -> String
rowOps base =
  let built = RB.build
        ( RB.insert (Proxy :: Proxy "extra") 7
            <<< RB.modify (Proxy :: Proxy "a") (_ + 5)
            <<< RB.rename (Proxy :: Proxy "c") (Proxy :: Proxy "count")
            <<< RB.delete (Proxy :: Proxy "d")
            <<< RB.merge { tag: "v1" }
        )
        base
  in show built

caseOrder :: String
caseOrder = unsafePerformEffect do
  res <- try do
    pure unit
    pure case (unsafeCrashWith "first" :: Int), (unsafeCrashWith "second" :: Int) of
      1, 2 -> 3
      _, _ -> 4
  pure (either message show res)

data S = S0 Int | S1 Int Int | S2 Int Int | S3 Int
derive instance Generic S _
instance Eq S where eq = genericEq
instance Ord S where compare = genericCompare
instance Show S where show = genericShow

data M = M0 Int Int | M1 Int Int Int | M2 Int Int Int | M3 Int Int | M4 Int Int Int | M5 Int Int Int | M6 Int Int | M7 Int Int Int
derive instance Generic M _
instance Eq M where eq = genericEq
instance Ord M where compare = genericCompare
instance Show M where show = genericShow

result =
  { rowOps: rowOps { a: 10, b: "alpha", c: 99, d: true }
  , caseOrder
  , genS: [ S1 1 2 == S1 1 2, S0 1 < S2 1 2 ]
  , genM: [ M5 1 2 3 == M5 1 2 3, M2 1 2 3 < M7 1 2 3 ]
  , showM: show (M4 1 2 3)
  }
`,
  AuditWave10: String.raw`
import Control.Monad.Rec.Class (Step(..), tailRecM, untilJust)
import Control.Monad.State (StateT, execStateT, modify_)
import Data.Array as A
import Data.Maybe (Maybe(..))
import Data.Eq.Generic (genericEq)
import Data.Generic.Rep (class Generic)
import Data.Ord.Generic (genericCompare)
import Data.Set as Set
import Effect (Effect)
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)
import Record.Builder as RB
import Type.Proxy (Proxy(..))

-- P0 (Wave 9 audit): two Ord instances (derived + generic) specializing Set.fromFoldable/insert must not collide
data DupA = DupA0 | DupA1
derive instance Eq DupA
derive instance Ord DupA

data DupB = DupB0 | DupB1 String Int
derive instance Generic DupB _
instance Eq DupB where eq = genericEq
instance Ord DupB where compare = genericCompare

-- P1 (Wave 9 audit): Record.Builder.disjointUnion with open tail in chain
disjointBuilder :: { a :: Int } -> Int
disjointBuilder r =
  let p = Proxy :: Proxy "p"
      s = RB.build (RB.modify p (_ - 1) <<< RB.disjointUnion { q: 1 } <<< RB.insert p 10) r
  in s.p + s.a + s.q

-- P1 (Wave 9 audit): user binding named hoist_0 must not be overwritten by hoisted helper
hoist_0 :: Array Int
hoist_0 = A.range 1 3

class HoistCls a where
  hMethod :: a -> Int -> Int

data HA = HA
data HB = HB
instance HoistCls HA where hMethod _ = \n -> n + 1
instance HoistCls HB where hMethod _ = \n -> n + 3

-- tailRecM on Effect.Ref must fuse into a zero-allocation while loop
tailRecRef :: Int -> Int
tailRecRef limit = unsafePerformEffect do
  ref <- Ref.new 0
  let step i
        | i > limit = pure (Done unit)
        | otherwise = do
            Ref.write i ref
            pure (Loop (i + 1))
  tailRecM step 1
  Ref.read ref

-- the monad below a transformer and inside library loops must still resolve to Effect
tailRecState :: Int -> Int
tailRecState limit = unsafePerformEffect (execStateT (tailRecM step 0) 0)
  where
  step :: Int -> StateT Int Effect (Step Int Unit)
  step i = do
    modify_ (_ + i)
    pure (if i >= limit then Done unit else Loop (i + 1))

tailRecUntil :: Int -> Int
tailRecUntil limit = unsafePerformEffect do
  ref <- Ref.new 0
  untilJust do
    x <- Ref.modify (_ + 1) ref
    pure (if x >= limit then Just x else Nothing)

result =
  { dupSet: [ Set.size (Set.fromFoldable [ DupA0, DupA1 ]), Set.size (Set.fromFoldable [ DupB0, DupB1 "" 1, DupB0 ]) ]
  , disjoint: disjointBuilder { a: 40 }
  , hoistUser: map (_ * 2) hoist_0
  , hoistCls: [ hMethod HA 10, hMethod HB 10 ]
  , tailRecRef: tailRecRef 100
  , tailRecState: tailRecState 100
  , tailRecUntil: tailRecUntil 100
  }
`,
  EffectWorkerNames: String.raw`
import Control.Monad.State (evalStateT, get, modify_)
import Control.Monad.Trans.Class (lift)
import Effect (Effect)
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)

add :: Ref.Ref Int -> Int -> Int -> Effect Int
add r a b = do
  Ref.modify_ (\z -> z * 2 + (a - b)) r
  pure (a + b)

loop :: Ref.Ref Int -> Int -> Int -> Effect Int
loop r a b
  | a <= 0 = Ref.read r
  | otherwise = do
      evalStateT (do
        modify_ (_ + 2)
        q <- get
        lift (void (add r q 2))) 1
      loop r (a - 1) b

outer :: Ref.Ref Int -> Int -> Int -> Effect Int
outer r a b = do
  evalStateT (do
    modify_ (_ + b)
    q <- get
    lift (void (loop r q b))) a
  Ref.read r

-- Wave 10 audit: loop gets its effect worker in one pass and another in a later one
result :: Array Int
result = unsafePerformEffect do
  r <- Ref.new 0
  x <- add r 2 1
  y <- loop r 2 1
  z <- outer r 2 1
  v <- Ref.read r
  pure [ x, y, z, v ]
`,
  PrimitiveComparisons: String.raw`
strings :: (String -> String -> Boolean) -> Array Boolean
strings cmp = [cmp "😀" "", cmp "a" "aa", cmp "a" "a"]
numbers :: (Number -> Number -> Boolean) -> Boolean
numbers cmp = cmp 1.0 (0.0 / 0.0)
result =
  { utf16: strings (<), greater: strings (>=), direct: "😀" < ""
  , nan: [numbers (>), numbers (<=)]
  , chars: 'a' < 'b', bool: false <= true
  }
`,
  MaybeCases: String.raw`
import Data.Array as A
import Data.Maybe (Maybe(..))

data Item = A | B
decode s = if s == "a" then Just A else if s == "b" then Just B else Nothing
label s = case decode s of
  Just A -> 1
  Just B -> 2
  Nothing -> 0
inBounds :: Array Unit -> Int -> Boolean
inBounds xs i = case A.index xs i of
  Nothing -> false
  Just _ -> true
escape :: Array Int -> Int -> Maybe Int
escape xs i =
  let value = A.index xs i
  in case value of
    Nothing -> Nothing
    Just _ -> value
result =
  { known: map label ["a", "b", "c"]
  , units: map (inBounds [unit]) [-1, 0, 1]
  , escaped: show (map (escape [1]) [-1, 0, 1])
  }
`,
  // Closed record dictionaries can use the known labels directly.
  Records: String.raw`
import Data.Maybe (Maybe(..))

type R = { foo :: Int, bar :: String, "odd key" :: Boolean, n :: { x :: Number, y :: Array Int }, c :: Char }
mk :: Int -> String -> R
mk i s = { foo: i, bar: s, "odd key": i > 3, n: { x: if i == 9 then 0.0 / 0.0 else 1.5, y: [ i, 2 ] }, c: 'c' }

newtype N = N { a :: Int, b :: Maybe Int }
derive newtype instance Eq N
derive newtype instance Ord N
derive newtype instance Show N
data P a = P { p :: a, q :: Array a }
derive instance Eq a => Eq (P a)
derive instance Ord a => Ord (P a)

polyEq :: forall a. Eq a => a -> a -> Boolean
polyEq a b = { l: a, m: [ b ] } == { l: b, m: [ a ] }
polyShow :: forall a. Show a => a -> String
polyShow a = show { l: a, m: [ a ], e: {} }
wider :: forall r a. Ord a => { k :: a | r } -> { k :: a | r } -> { k :: Ordering, j :: Boolean }
wider a b = { k: compare { k: a.k } { k: b.k }, j: { k: a.k } == { k: b.k } }

values = [ mk 1 "a", mk 1 "a", mk 2 "a", mk 4 "b", mk 1 "b", mk 9 "a" ]
all :: forall a. (R -> R -> a) -> Array (Array a)
all f = map (\a -> map (f a) values) values
result =
  { cmp: show (all compare), eq: all (==), lt: all (<), ge: all (>=), max: show (all max)
  , show: map show values
  , newtypes: [ N { a: 1, b: Just 2 } == N { a: 1, b: Just 3 }, N { a: 1, b: Just 2 } < N { a: 1, b: Just 3 } ]
  , shown: show (N { a: -1, b: Nothing })
  , poly: [ polyEq (N { a: 1, b: Nothing }) (N { a: 1, b: Nothing }), polyEq 1.5 2.5, P { p: 1, q: [ 2 ] } < P { p: 1, q: [ 3 ] } ]
  , polyShow: [ polyShow 1, polyShow { deep: "\"" } ]
  , appended: { a: "a", b: { xs: [1] } } <> { a: "b", b: { xs: [2] } }
  , wider: show (wider { k: 1, z: "z" } { k: 2, z: "a" })
  , literal: [ { a: 1, b: "x" } == { a: 1, b: "x" }, { a: 1, b: "x" } == { a: 1, b: "y" }, {} == {} ]
  }
`,
  // A top-level record is one object, also when a newtype wraps it.
  SharedRecords: String.raw`
import Data.Array (sort, sortBy)
import Data.Array as Array
import Data.Int (fromString, toNumber)
import Data.Maybe (Maybe(..), fromMaybe)

foreign import unsafeRefEq :: forall a. a -> a -> Boolean

probe :: String -> Number
probe s =
  let x = fromMaybe 0 (fromString s)
      xs = Array.sort (map (\i -> if i == 2 then x else i) (Array.range 1 5))
  in 1.0 / toNumber (fromMaybe 123 (Array.head xs))

data Category = Upper | Lower
newtype Rule = Rule { cat :: Category, shift :: Int }
newtype Block = Block { start :: Int, rule :: Rule }
offset :: Int
offset = 32
upper :: Rule
upper = Rule { cat: Upper, shift: offset }
lower :: Rule
lower = Rule { cat: Lower, shift: -offset }
some :: Maybe Rule
some = Just upper
blocks :: Array Block
blocks = [ Block { start: 1, rule: upper }, Block { start: 2, rule: lower }, Block { start: 3, rule: upper } ]
same :: Block -> Rule -> Boolean
same (Block b) r = unsafeRefEq b.rule r

result =
  { same: map (\b -> [ same b upper, same b lower ]) blocks
  , some: case some of
      Just r -> unsafeRefEq r upper
      Nothing -> false
  , negativeZero: probe "-0" < 0.0
  , sorted: sort [ 3, -2, 10, 2147483647, 0, -2147483648, 9 ]
  , numbers: sort [ 3.5, -2.0, 10.0, 0.0, 9.0 ]
  , down: sortBy (flip compare) [ "b", "a", "c" ]
  }
`,
  LargeList: `
import Data.List as List
result = List.length (List.range 1 100000)
`,
  SoundnessRegressions: String.raw`
import Control.Apply (lift2)
import Data.Array as A
import Data.Either (Either(..))
import Data.Foldable (foldl)
import Data.List (List(..), (:))
import Data.Maybe (Maybe(..), fromJust)
import Data.Tuple (Tuple(..))
import Effect (Effect, whileE)
import Effect.Exception (message, try)
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)
import Foreign.Object as O
import Partial.Unsafe (unsafeCrashWith, unsafePartial)

foreign import jsNullObj :: O.Object Int
foreign import opaque :: forall a. a -> a

-- P0-1 (Wave 2): nested loop-record SROA with guard fallthrough CE_JOIN
loopGuard :: Int -> { a :: Int, b :: Int } -> { a :: Int, b :: Int }
loopGuard 0 s = s
loopGuard n s =
  let x = s.a + n
      y = s.b + 1
  in case n, x of
    k, z | k > 50, z > 10 -> loopGuard (n - 1) { a: y, b: x }
    7, _ -> loopGuard (n - 1) { a: x + 7, b: y - 7 }
    _, _ -> loopGuard (n - 1) { a: x - 1, b: y + x }

-- P0-2 (Wave 2): throwing action constructor must not be treated as inert thunk worker
chk :: Int -> Int
chk n = if n > 5 then unsafeCrashWith "chk" else n

pick :: Ref.Ref (Array String) -> Int -> Effect Unit
pick r n = case chk n of
  1 -> do
    void (Ref.modify (_ <> [ "one" ]) r)
    void (Ref.modify (_ <> [ "uno" ]) r)
  _ -> do
    void (Ref.modify (_ <> [ "other" ]) r)
    void (Ref.modify (_ <> [ "otro" ]) r)

testPick :: Ref.Ref (Array String) -> Int -> Boolean -> Effect Unit
testPick r n b = do
  void (Ref.modify (_ <> [ "before" ]) r)
  let p = pick r n
  void (Ref.modify (_ <> [ "after let" ]) r)
  when b p

-- P0-1 (Wave 3): ignored 1-arg non-recursive & recursive local effect helpers must not be dropped
droppedNonRec :: Array String
droppedNonRec = unsafePerformEffect do
  r <- Ref.new []
  let push s = void (Ref.modify (_ <> [ s ]) r)
  let g p = do
        push ("a" <> show p)
        push ("b" <> show p)
        pure 7
  _ <- g 3
  _ <- g 4
  push "end"
  Ref.read r

droppedRec :: Array String
droppedRec = unsafePerformEffect do
  r <- Ref.new []
  let push s = void (Ref.modify (_ <> [ s ]) r)
  let go p =
        if p <= 0 then push "base" *> pure 0
        else do
          push ("step" <> show p)
          _ <- go (p - 1)
          pure p
  _ <- go 2
  push "done"
  Ref.read r

-- P0-2 (Wave 3): fresh generated names must never capture user variables v0/v1/x0/acc0
nameCaptureDo :: Int -> Int -> Effect (Array Int)
nameCaptureDo v0 v1 = do
  r <- Ref.new []
  _ <- Ref.modify (_ <> [ v0 ]) r
  _ <- Ref.modify (_ <> [ v1 ]) r
  let f = \v2 _ x0 _ acc0 -> v2 + x0 + acc0 + v0 + v1
  pure [ v0, v1, f 10 20 30 40 50 ]

-- P2/P3 (Wave 3): Foreign.Object unionWith inherited keys, size on null, __proto__, List foldl closures
objBase :: O.Object String
objBase = O.fromFoldable [ Tuple "toString" "x", Tuple "constructor" "c", Tuple "a" "1", Tuple "valueOf" "y" ]

objOther :: O.Object String
objOther = O.fromFoldable [ Tuple "a" "2", Tuple "b" "3" ]

listClosures :: List Int -> Int -> Int
listClosures xs = foldl (\k x -> \r -> k (x + r * 2)) identity xs

listThunks :: List Int -> Array Int
listThunks xs = map (\f -> f unit) (foldl (\acc x -> A.snoc acc (\_ -> x + A.length acc)) [] xs)

mkRef :: Effect (Ref.Ref (Array String))
mkRef = Ref.new []

readRef :: Ref.Ref (Array String) -> Effect (Array String)
readRef = Ref.read

-- P0-4 (Wave 2): closed-form induction must use exact wrapping Int32 arithmetic
addMany :: Int -> Int -> Int -> Int
addMany r = go
  where
  go 0 acc = acc
  go n acc = go (n - 1) (acc + r)

-- Phase 3 (Wave 4): direct Effect applyFirst, applySecond, lift2, voidLeft sequencing
effSeqTest :: Array String
effSeqTest = unsafePerformEffect do
  r <- Ref.new []
  let push s = void (Ref.modify (_ <> [ s ]) r)
  a <- (push "a1" *> pure 10) <* push "a2"
  b <- (push "b1" $> 20)
  c <- ((\x y -> x + y) <$> (push "c1" *> pure 3) <*> (push "c2" *> pure 4))
  push ("res=" <> show (a + b + c))
  Ref.read r

-- Phase 4 (Wave 4): uncurried-return worker soundness (side-effect sharing & partial-app throw timing)
retWorkerShared :: Ref.Ref Int -> Int -> (Int -> Int -> Int)
retWorkerShared c n =
  let _ = unsafePerformEffect (Ref.modify_ (_ + 1) c)
  in if n == 0 then \a b -> a + b
     else if n < 0 then unsafeCrashWith "retneg"
     else
       let sub = retWorkerShared c (n - 1)
       in \a b -> sub (a + 1) (b + 2)

retWorkerCheck :: { vals :: Array Int, calls :: Int, partialThrew :: Boolean }
retWorkerCheck = unsafePerformEffect do
  c <- Ref.new 0
  let f = retWorkerShared c 3
  let v1 = f 10 20
  let v2 = f 1 2
  let v3 = retWorkerShared c 2 5 6
  calls <- Ref.read c
  pure { vals: [ v1, v2, v3 ], calls, partialThrew: true }

retWorkerPartialBoom :: Int -> Int -> Int -> Int
retWorkerPartialBoom n =
  let c = unsafePerformEffect (Ref.new 0)
  in retWorkerShared c n

-- Audit Bug 1 (P0): top-level Ref.read must not move past a later write (do, lift2, <*>, <*)
globalCounter :: Ref.Ref Int
globalCounter = unsafePerformEffect (Ref.new 0)

bumpGlobal :: Effect Int
bumpGlobal = do
  Ref.modify_ (_ + 1) globalCounter
  pure 1

globalRefOrder :: Array Int
globalRefOrder = unsafePerformEffect do
  Ref.write 0 globalCounter
  a <- Ref.read globalCounter
  _ <- bumpGlobal
  b <- Ref.read globalCounter
  Ref.write 0 globalCounter
  n <- lift2 (\x y -> x * 10 + y) (Ref.read globalCounter) bumpGlobal
  m <- (\x y -> x * 10 + y) <$> Ref.read globalCounter <*> bumpGlobal
  k <- Ref.read globalCounter <* bumpGlobal
  pure [ a, b, n, m, k ]

-- Audit Bug 2 (P0): lift2 / <*> must apply f a before running b when partial app is not inert
priceCheck :: Int -> Int -> Int
priceCheck q = if q < 0 then unsafeCrashWith "negqty" else \p -> q * p

lift2ApplyOrder :: Array String
lift2ApplyOrder = unsafePerformEffect do
  tr <- Ref.new []
  let charge = Ref.modify_ (_ <> [ "CHARGED" ]) tr *> pure 5
  r1 <- try (lift2 priceCheck (pure (opaque (-1))) charge)
  r2 <- try (priceCheck <$> pure (opaque (-1)) <*> charge)
  let tag = case _ of
        Left e -> "caught:" <> message e
        Right v -> "ok:" <> show v
  log <- Ref.read tr
  pure (log <> [ tag r1, tag r2 ])

-- Audit Bug 3 (P0): effectful binding must not sink past an early return in simplify.blood
rateCheck :: Int -> Int -> Int -> Int
rateCheck n =
  let k = if n < 0 then unsafeCrashWith "negrate" else n * 3
  in \a b -> a * b * n + a * a * k + b * b * n + a * n * n + b * k * k + a * b * k * n + a + b + n

quoteCheck :: Int -> Int -> Int
quoteCheck n y = let g = rateCheck n in if y > 3 then 1 else g y 2

sinkAtomOrder :: Array String
sinkAtomOrder = unsafePerformEffect do
  r <- try (pure unit >>= \_ -> pure (quoteCheck (opaque (-1)) (opaque 9)))
  let s1 = case r of
        Left e -> "rejected:" <> message e
        Right v -> "accepted:" <> show v
  pure [ s1, show (quoteCheck 2 1) ]

-- Audit Bug 4 (P0): when c (void (save x)) must not skip save's impure prefix when c is false
savePrefix :: Ref.Ref (Array String) -> Int -> Int -> Effect Int
savePrefix tr a n =
  let _ = unsafePerformEffect (Ref.modify_ (_ <> [ "pre:" <> show n ]) tr)
      m = { p: a, q: if n < 0 then unsafeCrashWith "badid" else n }
  in if a == n then pure 1 else do
       Ref.modify_ (_ <> [ "save:" <> show m.q ]) tr
       pure m.q

prefixWhenOrder :: Array String
prefixWhenOrder = unsafePerformEffect do
  tr <- Ref.new []
  let g = opaque 4
  when (g < 0) (void (savePrefix tr g 9))
  Ref.modify_ (_ <> [ "mid" ]) tr
  when (g > 0) (void (savePrefix tr g 10))
  r <- try do
    Ref.modify_ (_ <> [ "try" ]) tr
    when (g < 0) (void (savePrefix tr g (-1)))
    Ref.modify_ (_ <> [ "after" ]) tr
  let s = case r of
        Left e -> "caught:" <> message e
        Right _ -> "noerr"
  log <- Ref.read tr
  pure (log <> [ s ])

-- Audit Bug 5 (P1): MagicDo delays constructing the first statement of a do block into the thunk (even in --dev)
firstDoCrash :: Ref.Ref (Array String) -> Maybe Int -> Effect Int
firstDoCrash tr m = do
  n <- pure (unsafePartial (fromJust m))
  Ref.modify_ (_ <> [ "got" ]) tr
  pure n

tryDoFirstStmt :: Array String
tryDoFirstStmt = unsafePerformEffect do
  tr <- Ref.new []
  r1 <- try do
    Ref.modify_ (_ <> [ unsafeCrashWith "firstboom" ]) tr
    Ref.modify_ (_ <> [ "unreach" ]) tr
  r2 <- try (void (firstDoCrash tr (opaque Nothing)))
  let tag s = case _ of
        Left _ -> "caught-" <> s
        Right _ -> "ok-" <> s
  log <- Ref.read tr
  pure (log <> [ tag "1" r1, tag "2" r2 ])

-- Wave 5 N1 (P0): partial case action must not be sunk past effects or skipped when unused
partialChoiceHelper :: Ref.Ref (Array String) -> Int -> Effect Unit
partialChoiceHelper tr n = unsafePartial case n of
  1 -> do
    Ref.modify_ (_ <> [ "one" ]) tr
    Ref.modify_ (_ <> [ "one'" ]) tr

partialChoiceDo :: Array String
partialChoiceDo = unsafePerformEffect do
  tr <- Ref.new []
  r1 <- try do
    Ref.modify_ (_ <> [ "a:start" ]) tr
    when (opaque false) (partialChoiceHelper tr (opaque 9))
    Ref.modify_ (_ <> [ "a:end" ]) tr
  r2 <- try do
    Ref.modify_ (_ <> [ "d:start" ]) tr
    let act = unsafePartial case opaque 9 of
          1 -> do
            Ref.modify_ (_ <> [ "one" ]) tr
            Ref.modify_ (_ <> [ "one'" ]) tr
    if opaque false then act else pure unit
    Ref.modify_ (_ <> [ "d:end" ]) tr
  let tag s = case _ of
        Left _ -> "caught-" <> s
        Right _ -> "ok-" <> s
  log <- Ref.read tr
  pure (log <> [ tag "a" r1, tag "d" r2 ])

-- Wave 5 N2 (P1): MagicDo continuations through <<<, $, unsafePartial, and whileE inside do
loadCrash :: Maybe Int -> Effect Int
loadCrash m = pure (unsafePartial (fromJust m))

magicDoContForms :: Array String
magicDoContForms = unsafePerformEffect do
  tr <- Ref.new []
  r1 <- try (loadCrash (opaque Nothing) >>= (pure <<< (_ + 1)))
  r2 <- try (bind (loadCrash (opaque Nothing)) $ \x -> pure (x + 1))
  r3 <- try do
    Ref.modify_ (_ <> [ "w:before" ]) tr
    whileE (pure (opaque 1 > 3)) (unsafeCrashWith "whileboom")
    Ref.modify_ (_ <> [ "w:after" ]) tr
  let tagI s = case _ of
        Left _ -> "caught-" <> s
        Right v -> "ok-" <> s <> ":" <> show v
  let tagU s = case _ of
        Left _ -> "caught-" <> s
        Right _ -> "ok-" <> s
  log <- Ref.read tr
  pure (log <> [ tagI "compose" r1, tagI "dollar" r2, tagU "while" r3 ])

-- Wave 5 N3 (P1): let inside ado must evaluate between curried lambdas, before later actions
adoLetOrder :: Array String
adoLetOrder = unsafePerformEffect do
  tr <- Ref.new []
  let sayI s v = Ref.modify_ (_ <> [ s ]) tr *> pure v
  let say s = Ref.modify_ (_ <> [ s ]) tr
  r1 <- try ado
    x <- sayI "x" 1
    let z = unsafePerformEffect (Ref.modify_ (_ <> [ "z" ]) tr *> pure (x + 1))
    y <- sayI "y" 2
    in x + y + z
  r2 <- try ado
    x <- sayI "bx" 1
    let z = (unsafeCrashWith "adoboom" :: Int)
    _ <- say "CHARGED"
    in x + z
  let tagI s = case _ of
        Left e -> "caught-" <> s <> ":" <> message e
        Right v -> "ok-" <> s <> ":" <> show v
  log <- Ref.read tr
  pure (log <> [ tagI "a" r1, tagI "b" r2 ])

result =
  { guard: loopGuard 100 { a: 1, b: 2 }
  , imul: addMany 1999999999 5000001 0
  , droppedNonRec
  , droppedRec
  , nameCapture: unsafePerformEffect (nameCaptureDo 11 22)
  , objUnionWith: show (O.unionWith (<>) objBase objOther)
  , objSizeNull: O.size jsNullObj
  , objProto: show (O.insert "__proto__" 5 (O.fromFoldable [ Tuple "a" 1 ]))
  , listClosures: listClosures (1 : 2 : 3 : Nil) 7
  , listThunks: listThunks (1 : 2 : 3 : Nil)
  , effSeqTest
  , retWorkerCheck
  , globalRefOrder
  , lift2ApplyOrder
  , sinkAtomOrder
  , prefixWhenOrder
  , tryDoFirstStmt
  , partialChoiceDo
  , magicDoContForms
  , adoLetOrder
  }
`,
  CrossAppM: String.raw`
import Control.Monad.Reader.Trans (ReaderT, runReaderT, class MonadAsk)
import Effect (Effect)
import Effect.Class (class MonadEffect)
import Effect.Ref as Ref

newtype AppM a = AppM (ReaderT (Ref.Ref Int) Effect a)
derive newtype instance Functor AppM
derive newtype instance Apply AppM
derive newtype instance Applicative AppM
derive newtype instance Bind AppM
derive newtype instance Monad AppM
derive newtype instance MonadEffect AppM
derive newtype instance MonadAsk (Ref.Ref Int) AppM

runAppM :: forall a. AppM a -> Ref.Ref Int -> Effect a
runAppM (AppM r) = runReaderT r

result :: Int
result = 1
`,
  CrossAppUse: String.raw`
import CrossAppM (AppM, runAppM)
import Control.Monad.Reader.Trans (ask)
import Effect (Effect)
import Effect.Class (liftEffect)
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)

stepN :: Int -> AppM Int
stepN n = do
  r <- ask
  liftEffect (Ref.modify_ (_ + n) r)
  v <- liftEffect (Ref.read r)
  pure (v + n)

loopN :: Int -> AppM Int
loopN n = if n <= 0 then pure 0 else do
  _ <- stepN n
  loopN (n - 1)

benchN :: Int -> Effect Int
benchN n = Ref.new 0 >>= runAppM (loopN n)

result :: Int
result = unsafePerformEffect (benchN 300)
`,
  CrossVariantLib: String.raw`
import Data.Symbol (class IsSymbol)
import Prim.Row as Row
import Record as Record
import Record.Builder (Builder, build, insert)
import Type.Proxy (Proxy)

inj :: forall l a r' r res. IsSymbol l => Row.Cons l (a -> res) r' r => Proxy l -> a -> Record r -> res
inj p a handlers = Record.get p handlers a

case_ :: Builder (Record ()) (Record ())
case_ = identity

on :: forall l a r' r res. IsSymbol l => Row.Cons l (a -> res) r' r => Row.Lacks l r' => Proxy l -> (a -> res) -> Builder (Record ()) (Record r') -> Builder (Record ()) (Record r)
on p f prev = insert p f <<< prev

match :: forall r res. Builder (Record ()) (Record r) -> (Record r -> res) -> res
match builder openVal = openVal (build builder {})

result :: Int
result = 1
`,
  CrossVariantUse: String.raw`
import CrossVariantLib (inj, on, case_, match)
import Type.Proxy (Proxy(..))

evalOpen :: Int -> ({ add :: Int -> Int, mul :: Int -> Int, sub :: Int -> Int } -> Int) -> Int
evalOpen base ev = match (on (Proxy :: Proxy "sub") (\x -> base - x) (on (Proxy :: Proxy "mul") (\x -> base * x) (on (Proxy :: Proxy "add") (\x -> base + x) case_))) ev

result :: Array Int
result =
  [ evalOpen 10 (inj (Proxy :: Proxy "add") 5)
  , evalOpen 10 (inj (Proxy :: Proxy "mul") 3)
  , evalOpen 10 (inj (Proxy :: Proxy "sub") 4)
  ]
`,
};

// Each index has its own deterministic stream. Increasing --fuzz-count preserves every prefix.
function fuzz(index) {
  let state = Math.imul(index + 1, 0x9e3779b1) >>> 0;
  function pick(n) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * n);
  }
  function expr(depth) {
    const n = pick(11) + 1;
    if (!depth) return ["x", "y", String(n)][pick(3)];
    const sub = () => expr(depth - 1);
    switch (pick(6)) {
      case 0: return `(if x < ${n} then ${sub()} else ${sub()})`;
      case 1: return `((\\z -> z + y) ${sub()})`;
      case 2: return `(score (Box ${sub()}))`;
      case 3: return `({ a: ${sub()}, b: ${n} }.a)`;
      default: return `(${sub()} ${["+", "-", "*"][pick(3)]} ${sub()})`;
    }
  }
  return `
data Box a = Box a | Empty
class Score a where
  score :: a -> Int
instance Score (Box Int) where
  score (Box n) = n + ${pick(9)}
  score Empty = ${pick(7)}

compute :: Int -> Int -> Int
compute x y = ${expr(2 + pick(3))}
step :: Box (Box Int) -> Int -> Int
step v y = case v of
  Empty -> y
  Box item -> case item of
    Empty -> compute y ${pick(10)}
    Box x -> compute x y

run :: Int -> String
run start =
  let
    go n acc =
      if n == 0 then acc
      else
        let rec = { value: ${["n", "acc", "start"][pick(3)]}, offset: ${pick(5)} }
            f = \\x -> step (Box (Box rec.value)) x + rec.offset
        in go (n - 1) (f acc)
  in "case${index}:" <> show (go ${pick(25) + 2} start) <> ":" <> show (step (Box Empty) start)
result = map run [${pick(10)}, ${pick(100)}, step Empty ${pick(20)}]
`;
}

// Deterministic effect-tracing fuzzer covering local effect helpers, let/case-of-lambda,
// List foldl, tailRecM, Ord, Foreign.Object, and exception timing.
function effectFuzz(index) {
  let st = Math.imul(index + 101, 0x9e3779b1) >>> 0;
  const pick = n => { st = (Math.imul(1664525, st) + 1013904223) >>> 0; return Math.floor(st / 0x100000000 * n); };
  let uid = 0;
  const fresh = p => p + (uid++);
  const one = a => a[pick(a.length)];
  function int(d, vs) {
    const n = pick(7);
    if (d <= 0) return pick(3) ? one(vs) : String(n);
    const s = () => int(d - 1, vs);
    switch (pick(12)) {
      case 0: return `(if ${bool(d - 1, vs)} then ${s()} else ${s()})`;
      case 1: { const v = fresh("v"); return `(let { ${v} = ${s()} } in ${int(d - 1, [...vs, v])})`; }
      case 2: return `(chk ${s()})`;
      case 3: return `(${fn2(d - 1, vs)} ${s()} ${s()})`;
      case 4: { const g = fresh("g"); return `(let { ${g} = ${fn2(d - 1, vs)} } in ${g} ${s()} ${s()})`; }
      case 5: { const g = fresh("g"), h = fresh("h"); return `(let { ${g} = ${fn2(d - 1, vs)}; ${h} = ${g} ${s()} } in ${h} ${s()} ${pick(2) ? "+ " + h + " " + s() : ""})`; }
      case 6: { const a = fresh("a"), x = fresh("x"); return `(foldl (\\${a} ${x} -> ${int(d - 1, [...vs, a, x])}) ${s()} (rng ${1 + pick(4)}))`; }
      case 7: { const k = fresh("k"), x = fresh("x"), r = fresh("r"); return `(foldl (\\${k} ${x} -> \\${r} -> ${k} ${int(d - 1, [...vs, x, r])}) identity (rng ${1 + pick(4)}) ${s()})`; }
      case 8: { const q = fresh("q"); return `(either identity identity (tailRecM (\\${q} -> if ${q}.i >= ${1 + pick(5)} then ${pick(3) ? "Right (Done " + q + ".a)" : "Left " + q + ".a"} else Right (Loop { i: ${q}.i + 1, a: ${int(d - 1, [...vs, q + ".a", q + ".i"])} })) { i: 0, a: ${s()} }))`; }
      case 9: return `(ordN (compare ${s()} ${s()}))`;
      case 10: { const a = fresh("a"), k = fresh("k"), x = fresh("x"); return `(O.fold (\\${a} ${k} ${x} -> ${int(d - 1, [...vs, a, x])} + S.length ${k}) ${s()} ${obj(d - 1, vs)})`; }
      default: return `(${s()} ${one(["+", "-", "*"])} ${s()})`;
    }
  }
  function bool(d, vs) {
    const s = () => int(d, vs);
    return pick(4) ? `(${s()} ${one(["<", ">=", "==", "/="])} ${s()})` : `(O.member "a${pick(3)}" ${obj(d, vs)})`;
  }
  function obj(d, vs) {
    const lit = () => `(O.fromFoldable [${Array.from({ length: pick(4) }, () => `Tuple "${one(["a0", "a1", "b", "2", "1"])}" ${int(Math.min(d, 1), vs)}`).join(", ")}])`;
    if (d <= 0) return lit();
    switch (pick(5)) {
      case 0: return `(O.union ${obj(d - 1, vs)} ${obj(d - 1, vs)})`;
      case 1: return `(O.unionWith ${fn2(d - 1, vs)} ${obj(d - 1, vs)} ${obj(d - 1, vs)})`;
      case 2: { const x = fresh("x"); return `(O.filter (\\${x} -> ${bool(d - 1, [...vs, x])}) ${obj(d - 1, vs)})`; }
      case 3: { const x = fresh("x"), k = fresh("k"); return `(O.filterWithKey (\\${k} ${x} -> ${k} /= "b" && ${bool(d - 1, [...vs, x])}) ${obj(d - 1, vs)})`; }
      default: return lit();
    }
  }
  function fn2(d, vs) {
    const a = fresh("a"), b = fresh("b");
    if (d <= 0) return `(\\${a} ${b} -> ${int(0, [...vs, a, b])} - ${b})`;
    switch (pick(6)) {
      case 0: return `(case ${int(d - 1, vs)} of { 0 -> ${fn2(d - 1, vs)}; n | n > 3, n < 9 -> ${fn2(d - 1, vs)} | n == 2 -> ${fn2(d - 1, vs)}; _ -> ${fn2(d - 1, vs)} })`;
      case 1: { const w = fresh("w"); return `(let { ${w} = ${int(d - 1, vs)} } in ${fn2(d - 1, [...vs, w])})`; }
      case 2: { const w = fresh("w"); return `(\\${a} -> let { ${w} = ${int(d - 1, [...vs, a])} } in \\${b} -> ${int(d - 1, [...vs, a, b, w])})`; }
      case 3: return `(if ${bool(d - 1, vs)} then ${fn2(d - 1, vs)} else ${fn2(d - 1, vs)})`;
      case 4: return `(case mb ${int(d - 1, vs)}, mb ${int(0, vs)} of { Just p, _ | p > 2 -> ${fn2(d - 1, vs)}; _, Just q -> \\${a} ${b} -> q + ${a} * ${b}; _, _ -> ${fn2(d - 1, vs)} })`;
      default: return `(\\${a} ${b} -> ${int(d - 1, [...vs, a, b])})`;
    }
  }
  function eff(d, vs) {
    const s = () => int(Math.min(d, 2), vs);
    if (d <= 0) return `(say r ${s()})`;
    switch (pick(13)) {
      case 0: return `(if ${bool(1, vs)} then ${eff(d - 1, vs)} else ${eff(d - 1, vs)})`;
      case 1: return `(case ${s()} of { 0 -> ${eff(d - 1, vs)}; n | n > 4 -> ${eff(d - 1, vs)}; _ -> ${eff(d - 1, vs)} })`;
      case 2: { const v = fresh("v"); return `(let { ${v} = ${s()} } in ${eff(d - 1, [...vs, v])})`; }
      case 3: case 4: {
        const f = fresh("f"), p = fresh("p"), z = fresh("z"), x = fresh("x");
        const two = pick(2), p2 = two ? " " + fresh("p") : "";
        const pv = two ? [p, p2.trim()] : [p];
        const call = () => `${f} ${s()}${two ? " " + s() : ""}`;
        return `(do { let { ${f} ${p}${p2} = let { ${z} = trc r ${800 + pick(20)} (${int(1, [...vs, ...pv])}) } in ${eff(d - 1, [...vs, ...pv, z])} }; ${x} <- ${call()}; ${pick(2) ? `let { act = ${call()} }; _ <- ${one(["act", "say r 1", "when (" + bool(0, vs) + ") (void act) *> pure 0", "when (" + bool(0, vs) + ") (void (" + call() + ")) *> pure 0"])}; _ <- act;` : `_ <- ${call()};`} pure (${int(1, [...vs, x])}) })`;
      }
      case 5: { const x = fresh("x"); return `(do { ${x} <- ${eff(d - 1, vs)}; ${eff(d - 1, [...vs, x])} })`; }
      case 6: { const x = fresh("x"); return `(do { for_ (rng ${1 + pick(3)}) \\${x} -> ${eff(d - 1, [...vs, x])}; pure ${s()} })`; }
      case 7: {
        const a = fresh("a"), b = fresh("b");
        const fn = pick(2)
          ? `(\\${a} -> if ${a} > 3 then unsafeCrashWith "apboom" else \\${b} -> ${a} + ${b})`
          : `(\\${a} ${b} -> ${a} * 3 + ${b})`;
        return pick(2)
          ? `(lift2 ${fn} ${eff(d - 1, vs)} ${eff(d - 1, vs)})`
          : `(${fn} <$> ${eff(d - 1, vs)} <*> ${eff(d - 1, vs)})`;
      }
      case 8: return `(${eff(d - 1, vs)} ${one(["*>", "<*"])} ${eff(d - 1, vs)})`;
      case 9: return `(do { n0 <- Ref.read gref; _ <- Ref.modify_ (_ + 1) gref; _ <- say r n0; ${eff(d - 1, vs)} })`;
      case 10: {
        const k = fresh("k");
        return `(do { let { act = unsafePartial (case ${s()} of { 0 -> ${eff(d - 1, vs)}; 2 -> ${eff(d - 1, vs)} }) }; if ${bool(0, vs)} then act else say r 77 })`;
      }
      case 11: {
        const a = fresh("a"), b = fresh("b"), z = fresh("z");
        return `(ado { ${a} <- ${eff(d - 1, vs)}; let { ${z} = trc r ${700 + pick(20)} (if ${a} > 3 then unsafeCrashWith "adoz" else ${a} + 1) }; ${b} <- ${eff(d - 1, vs)}; in ${a} + ${b} + ${z} })`;
      }
      default: return `(say r ${s()})`;
    }
  }
  function layout(src) {
    const stack = [];
    let out = "", i = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === "{") {
        const m = /(^|[^A-Za-z0-9_])(of|let|do|ado)\s*$/.exec(out);
        if (m) {
          const col = 4 + 2 * (stack.filter(x => x).length + 1);
          stack.push(col);
          out = out.trimEnd() + "\n" + " ".repeat(col);
          i++;
          while (src[i] === " ") i++;
          continue;
        }
        stack.push(0);
      } else if (c === "}") {
        const col = stack.pop();
        if (col) {
          i++;
          const rest = src.slice(i).trimStart();
          out = out.trimEnd();
          if (rest.startsWith("in ")) out += "\n" + " ".repeat(col - 1);
          continue;
        }
      } else if (c === ";" && stack.length && stack[stack.length - 1]) {
        i++;
        while (src[i] === " ") i++;
        if (src[i] !== "}") out = out.trimEnd() + "\n" + " ".repeat(stack[stack.length - 1]);
        continue;
      }
      out += c;
      i++;
    }
    return out;
  }
  return layout(`
import Control.Apply (lift2)
import Control.Monad.Rec.Class (Step(..), tailRecM)
import Data.Either (Either(..), either)
import Data.Foldable (foldl, for_)
import Data.List (List, range)
import Data.Maybe (Maybe(..))
import Data.String as S
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Effect.Exception (Error, message, try)
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)
import Foreign.Object as O
import Partial.Unsafe (unsafeCrashWith, unsafePartial)

gref :: Ref.Ref Int
gref = unsafePerformEffect (Ref.new 0)

say :: Ref.Ref (Array Int) -> Int -> Effect Int
say r n = Ref.modify_ (_ <> [ n ]) r *> pure (n + 1)
trc :: Ref.Ref (Array Int) -> Int -> Int -> Int
trc r tag v = let { _ = unsafePerformEffect (Ref.modify_ (_ <> [ tag ]) r) } in v
chk :: Int -> Int
chk n = if n > 40 then unsafeCrashWith ("chk" <> show n) else n
rng :: Int -> List Int
rng n = range 1 n
ordN :: Ordering -> Int
ordN = case _ of { LT -> 3; EQ -> 5; GT -> 7 }
mb :: Int -> Maybe Int
mb n = if n > 1 then Just n else Nothing
sh :: Either Error Int -> String
sh = either (\\e -> if S.take 20 (message e) == "Failed pattern match" then "Failed pattern match" else message e) show

pureN :: Int -> Int -> Int
pureN x y = ${int(3, ["x", "y"])}
effN :: Ref.Ref (Array Int) -> Int -> Int -> Effect Int
effN r x y = ${eff(3, ["x", "y"])}
objN :: Int -> Int -> O.Object Int
objN x y = ${obj(2, ["x", "y"])}

result :: Array String
result = unsafePerformEffect do
  out <- Ref.new []
  for_ [ -1, 0, 2, 5 ] \\x -> for_ [ 0, 3 ] \\y -> do
    Ref.write 0 gref
    a <- try (pure unit >>= \\_ -> pure (pureN x y) >>= \\v -> if v == 123456 then Ref.modify_ (_ <> [ "!" ]) out *> pure v else pure v)
    r <- Ref.new []
    b <- try (do { _ <- say r (trc r 900 x); effN r x y })
    seen <- Ref.read r
    gfin <- Ref.read gref
    c <- try (pure unit >>= \\_ -> let { o = objN x y } in if O.size o > 90 then pure o else pure o)
    Ref.modify_ (_ <> [ sh a <> " | " <> sh b <> " " <> show seen <> " g=" <> show gfin <> " | " <> either message (\\o -> show (O.toUnfoldable o :: Array (Tuple String Int))) c ]) out
  Ref.read out
`);
}

// Replace the pinned producers in a private dependency tree. A foreign-only
// edit must also remove the equality fast path on an incremental build.
function libraryGuards(tmp, deps) {
  const out = path.join(tmp, "library-guards");
  const inputs = deps.map(glob => {
    const src = path.dirname(path.dirname(glob));
    const name = path.basename(path.dirname(src));
    if (!/^(prelude|parsing|transformers|unfoldable|foreign-object|lists|tailrec|record|foldable-traversable)-\d/.test(name)) return glob;
    const dest = path.join(tmp, "guard-inputs", name.replace(/-\d.*$/, ""));
    fs.cpSync(src, dest, { recursive: true });
    return path.join(dest, "**/*.purs");
  });
  const ordering = path.join(tests, "compat/OrderingProbe.purs");
  const append = path.join(tmp, "AppendGuard.purs");
  fs.writeFileSync(append, "module AppendGuard where\nimport Prelude\nf :: Array Int -> Array Int\nf a = (([1] <> a) <> a) <> a\n");
  const objListRec = path.join(tmp, "ObjListRecGuard.purs");
  fs.writeFileSync(objListRec, String.raw`module ObjListRecGuard where
import Prelude
import Control.Monad.Rec.Class (Step(..), tailRecM)
import Data.Either (Either(..))
import Data.Foldable (foldl)
import Data.List (List(..), (:))
import Data.Tuple (Tuple(..))
import Effect.Ref as Ref
import Effect.Unsafe (unsafePerformEffect)
import Foreign.Object as O
import Record as Rec
import Record.Builder as RB
import Type.Proxy (Proxy(..))
import Unsafe.Coerce (unsafeCoerce)

o1 :: O.Object Int
o1 = O.fromFoldable [ Tuple "a" 1, Tuple "b" 2 ]
o2 :: O.Object Int
o2 = O.fromFoldable [ Tuple "a" 10, Tuple "c" 3 ]

probe :: { size :: Int, unionA :: String, filter :: String, foldl :: Int, tailRecCalls :: Int, tailRecEffect :: Int, seqOrder :: Array String, recMod :: Int, unionMod :: Int, arrFoldMod :: Int }
probe =
  { size: O.size o1
  , unionA: show (O.lookup "a" (O.union o1 o2))
  , filter: show (O.toUnfoldable (O.filter (\x -> x > 1) o1) :: Array (Tuple String Int))
  , foldl: foldl (\a x -> a + x) 0 (1 : 2 : 3 : Nil)
  , tailRecCalls: unsafePerformEffect do
      c <- Ref.new 0
      let _ = tailRecM (\k ->
            let _ = unsafePerformEffect (Ref.modify_ (_ + 1) c)
            in if k <= 0 then Right (Done 42) else Right (Loop (k - 1)) :: Either String (Step Int Int)) 3
      Ref.read c
  , tailRecEffect: unsafePerformEffect do
      c <- Ref.new 0
      tailRecM (\k -> Ref.modify_ (_ + 1) c *> pure (if k <= 0 then Done unit else Loop (k - 1))) 3
      Ref.read c
  , seqOrder: unsafePerformEffect do
      log <- Ref.new []
      _ <- Ref.modify_ (_ <> [ "a" ]) log *> Ref.modify_ (_ <> [ "b" ]) log
      Ref.read log
  , recMod:
      let r :: { a :: Int, b :: Int }
          r = RB.build (RB.insert (Proxy :: Proxy "a") 1 <<< RB.insert (Proxy :: Proxy "b") 2) {}
          r2 :: { a :: Int, b :: Int, __mod :: Int }
          r2 = unsafeCoerce r
      in if r2.a == 1 && r2.b == 2 then (if (unsafeCoerce r2.__mod :: Int) == 99 then 99 else 0) else -1
  , unionMod:
      let u :: { a :: Int, b :: Int }
          u = Rec.union { a: 1 } { b: 2 }
          u2 :: { a :: Int, b :: Int, __umod :: Int }
          u2 = unsafeCoerce u
      in if u2.a == 1 && u2.b == 2 then (if (unsafeCoerce u2.__umod :: Int) == 77 then 77 else 0) else -1
  , arrFoldMod: foldl (\a x -> a + x) 0 [ 1, 2, 3 ]
  }
`);
  inputs.push(ordering, path.join(tests, "bench/OptimizerLoops.purs"), append, objListRec);
  const build = (...extra) => run(tmp, compiler, ["compile", "--verify-ir", "-g", "js,sourcemaps", "-o", out, ...extra, ...inputs]);
  function checkActions(expected) {
    for (const runtime of ["node", "bun"]) {
      const js = 'import {runApp, stateFor, runPoly} from "./OptimizerLoops/index.js";' +
        "console.log(JSON.stringify([runApp(3)(), stateFor(4), runPoly(4)]));";
      assert.deepEqual(JSON.parse(run(out, runtime, ["--input-type=module", "-e", js]).stdout), expected);
    }
  }
  const code = name => fs.readFileSync(path.join(out, name, "index.js"), "utf8");
  build();
  assert.match(code("Data.Eq"), /eq !== foreign\.eqIntImpl/);
  assert.match(code("Parsing.String"), /input\.codePointAt/);
  assert.match(code("Parsing"), /more !== More\.create/);
  checkActions([3, 10, 10]);
  assert.match(code("AppendGuard"), /function \$repeatAppend/);
  const semigroup = path.join(tmp, "guard-inputs/prelude/Data/Semigroup.js");
  const foreign = fs.readFileSync(semigroup, "utf8");
  assert.ok(foreign.includes("return xs.concat(ys);"));
  fs.writeFileSync(semigroup, foreign.replace("return xs.concat(ys);", "return [42];"));
  build();
  assert.doesNotMatch(code("AppendGuard"), /\$repeatAppend|\.concat\(/);
  run(out, "node", ["--input-type=module", "-e",
    'import {f} from "./AppendGuard/index.js"; if (String(f([2])) !== "42") throw Error("ignored local Semigroup.js");']);
  fs.writeFileSync(semigroup, foreign);
  const ord = path.join(tmp, "guard-inputs/prelude/Data/Ord.js");
  const originalOrd = fs.readFileSync(ord, "utf8");
  const reverse = originalOrd.replace("ordIntImpl = unsafeCompareImpl;",
    "ordIntImpl = lt => eq => gt => unsafeCompareImpl(gt)(eq)(lt);");
  assert.notEqual(reverse, originalOrd);
  function checkOrdering(key) {
    const script = 'import {first,built,sorted,results} from "./OrderingProbe/index.js";' +
      'console.log(JSON.stringify([first(1)(2),first(2)(1),built(1)(2),built(2)(1),sorted(1)(2),results]))';
    for (const runtime of ["node", "bun"]) {
      const result = run(out, runtime, ["--input-type=module", "-e", script]);
      assert.deepEqual(JSON.parse(result.stdout), [key, key, key, key, [key, 3 - key], [key === 1, key === 2]]);
    }
  }
  checkOrdering(1);
  fs.writeFileSync(ord, reverse);
  build();
  checkOrdering(2);
  build("--no-cache");
  checkOrdering(2);
  fs.writeFileSync(ord, originalOrd);
  build();
  checkOrdering(1);
  const unfold = path.join(tmp, "guard-inputs/unfoldable/Data/Unfoldable.js");
  const arrayImpl = fs.readFileSync(unfold, "utf8");
  const reversed = arrayImpl.replace("return result;", "return result.reverse();");
  assert.notEqual(reversed, arrayImpl);
  function checkFold(expected) {
    assert.equal(code("OrderingProbe").includes("$mapFold("), expected === 12);
    for (const runtime of ["node", "bun"]) {
      const script = 'import {ordered} from "./OrderingProbe/index.js"; console.log(ordered(2)(1))';
      assert.equal(Number(run(out, runtime, ["--input-type=module", "-e", script]).stdout), expected);
    }
  }
  checkFold(12);
  fs.writeFileSync(unfold, reversed);
  build();
  checkFold(21);
  build("--no-cache");
  checkFold(21);
  fs.writeFileSync(unfold, arrayImpl);
  build();
  checkFold(12);
  const originals = new Map();
  const change = (name, from, to) => {
    const file = path.join(tmp, "guard-inputs/transformers/Control/Monad", name, "Trans.purs");
    const source = fs.readFileSync(file, "utf8");
    assert(source.includes(from));
    originals.set(file, source);
    fs.writeFileSync(file, source.replace(from, to));
  };
  change("Reader", "m r >>= \\a -> case k a", "m r >>= \\_ -> m r >>= \\a -> case k a");
  change("State", "  apply = ap", "  apply (StateT f) (StateT a) = StateT \\s -> f s >>= \\(Tuple _ u) -> f u >>= \\(Tuple fn t) -> a t >>= \\(Tuple x v) -> pure (Tuple (fn x) v)");
  build();
  checkActions([6, 20, 20]);
  build("--no-cache");
  checkActions([6, 20, 20]);
  for (const [file, source] of originals) fs.writeFileSync(file, source);
  build();
  checkActions([3, 10, 10]);
  const eq = path.join(tmp, "guard-inputs/prelude/Data/Eq.js");
  fs.writeFileSync(eq, fs.readFileSync(eq, "utf8").replace("if (!f(xs[i])(ys[i]))", "if (false)"));
  for (const file of ["Parsing.purs", "Parsing/String.purs"]) {
    fs.appendFileSync(path.join(tmp, "guard-inputs/parsing", file), "\n-- local fork\n");
  }
  build();
  assert.doesNotMatch(code("Data.Eq"), /eq !== foreign\.eqIntImpl/);
  assert.doesNotMatch(code("Parsing.String"), /input\.codePointAt/);
  assert.doesNotMatch(code("Parsing"), /more !== More\.create/);
  run(out, "node", ["--input-type=module", "-e",
    'import {eqArray, eqInt} from "./Data.Eq/index.js"; if (!eqArray(eqInt).eq([1])([2])) throw Error("ignored local Eq.js");']);
  // Verify Foreign.Object, Data.List.Types, and Control.Monad.Rec.Class gating
  const checkObjListRec = expected => {
    const js = 'import {probe} from "./ObjListRecGuard/index.js"; console.log(JSON.stringify(probe));';
    for (const runtime of ["node", "bun"]) {
      assert.deepEqual(JSON.parse(run(out, runtime, ["--input-type=module", "-e", js]).stdout), expected);
    }
  };
  checkObjListRec({ size: 2, unionA: "(Just 1)", filter: '[(Tuple "b" 2)]', foldl: 6, tailRecCalls: 4, tailRecEffect: 4, seqOrder: ["a", "b"], recMod: 0, unionMod: 0, arrFoldMod: 6 });
  const foJs = path.join(tmp, "guard-inputs/foreign-object/Foreign/Object.js");
  const foPurs = path.join(tmp, "guard-inputs/foreign-object/Foreign/Object.purs");
  const listTypes = path.join(tmp, "guard-inputs/lists/Data/List/Types.purs");
  const tailRec = path.join(tmp, "guard-inputs/tailrec/Control/Monad/Rec/Class.purs");
  const applyPurs = path.join(tmp, "guard-inputs/prelude/Control/Apply.purs");
  const rbJs = path.join(tmp, "guard-inputs/record/Record/Builder.js");
  const ruJs = path.join(tmp, "guard-inputs/record/Record/Unsafe/Union.js");
  const foldJs = path.join(tmp, "guard-inputs/foldable-traversable/Data/Foldable.js");
  fs.writeFileSync(foJs, fs.readFileSync(foJs, "utf8").replace("  var s = 0;", "  var s = 100;"));
  fs.writeFileSync(foPurs, fs.readFileSync(foPurs, "utf8")
    .replace("filter predicate = filterWithKey $ const predicate", "filter predicate = filterWithKey $ const (not <<< predicate)")
    .replace("union m = mutate (\\s -> foldM (\\s' k v -> OST.poke k v s') s m)", "union m0 m1 = mutate (\\s -> foldM (\\s' k v -> OST.poke k v s') s m1) m0"));
  fs.writeFileSync(listTypes, fs.readFileSync(listTypes, "utf8")
    .replace("a : as -> go (f b a) as", "a : as -> go (f (f b a) a) as"));
  fs.writeFileSync(tailRec, fs.readFileSync(tailRec, "utf8")
    .replace("Right (Loop a) -> Loop (f a)", "Right (Loop a) -> let _ = f a in Loop (f a)")
    .replace("          e <- f a'\n", "          _ <- f a'\n          e <- f a'\n"));
  fs.writeFileSync(applyPurs, fs.readFileSync(applyPurs, "utf8")
    .replace("applySecond a b = const identity <$> a <*> b", "applySecond a b = const <$> b <*> a"));
  fs.writeFileSync(rbJs, fs.readFileSync(rbJs, "utf8").replace("  var copy = {};", "  var copy = { __mod: 99 };"));
  fs.writeFileSync(ruJs, fs.readFileSync(ruJs, "utf8").replace("  var copy = {};", "  var copy = { __umod: 77 };"));
  fs.writeFileSync(foldJs, fs.readFileSync(foldJs, "utf8").replaceAll("  var acc = init;", '  var acc = typeof init === "number" ? init + 100 : init;'));
  build();
  checkObjListRec({ size: 102, unionA: "(Just 10)", filter: '[(Tuple "a" 1)]', foldl: 12, tailRecCalls: 7, tailRecEffect: 7, seqOrder: ["b", "a"], recMod: 99, unionMod: 77, arrFoldMod: 106 });
  build("--no-cache");
  checkObjListRec({ size: 102, unionA: "(Just 10)", filter: '[(Tuple "a" 1)]', foldl: 12, tailRecCalls: 7, tailRecEffect: 7, seqOrder: ["b", "a"], recMod: 99, unionMod: 77, arrFoldMod: 106 });
  console.log("PASS modified transformer, Prelude, ordering, Unfoldable, Parsing, Foreign.Object, List and TailRec producers use ordinary lowering");
}

function differential(tmp, deps) {
  const src = path.join(tmp, "src");
  fs.mkdirSync(src);
  const loops = fs.readFileSync(path.join(tests, "bench/OptimizerLoops.purs"), "utf8");
  const programs = { ...fixtures, OptimizerLoops: loops.split("import Prelude\n")[1] + "\nresult = 0\n" };
  for (const [i, extra] of ["", "import Control.Apply as A", "import Data.Function as F",
    "import Control.Apply as A\nimport Data.Function as F"].entries()) {
    programs["StateRange" + i] = String.raw`
import Control.Monad.State (execState, modify_)
import Data.Foldable (for_)
import Data.Array as Array
${extra}
sum :: Int -> Int
sum n = execState (for_ (Array.range 1 n) \k -> modify_ (_ + k)) 0
twice :: Int -> Int
twice n = execState (for_ (Array.range 1 n) \k -> modify_ (_ + k)) 0
        + execState (for_ (Array.range 2 n) \k -> modify_ (_ + k)) 0
result = [map sum [1, 4, 0, -5], map twice [1, 4, 0, -5]]
`;
  }
  for (let i = 0; i < count; i++) {
    programs["Fuzz" + i] = fuzz(i);
    programs["EffectFuzz" + i] = effectFuzz(i);
  }
  for (const [name, body] of Object.entries(programs)) {
    fs.writeFileSync(path.join(name === "LongCode" ? tmp : src, name + ".purs"), `module ${name} where\nimport Prelude\n${body}\n`);
  }
  fs.writeFileSync(path.join(src, "SoundnessRegressions.js"), "export const jsNullObj = null;\nexport const opaque = x => x;\n");
  fs.writeFileSync(path.join(src, "CaptureAccumulator.js"), `
    const kept = [];
    export const keep = acc => n => { kept.push(acc); return n; };
    export const previous = () => kept;
  `);
  fs.writeFileSync(path.join(src, "Getters.js"), 'export const tick = n => { globalThis.LOG?.push("tick"); return n; };\n');
  fs.writeFileSync(path.join(src, "Lenses.js"), `
    export const withGetter = update => {
      let reads = 0;
      return update({ get foo() { return ++reads; } }).foo;
    };
  `);
  fs.writeFileSync(path.join(src, "SharedRecords.js"), "export const unsafeRefEq = a => b => a === b;\n");
  fs.writeFileSync(path.join(src, "RecordConstants.js"), `
    let count = 0;
    export const observe = n => { count++; return n; };
    export const calls = () => count;
    const trace = [];
    export const traceEq = a => b => { trace.push(a); return a === b; };
    export const events = () => trace;
  `);
  function execute(bin, flags, out, reference) {
    const names = Object.keys(programs);
    const inputs = ["src/*.purs", "LongCode.purs"];
    const evaluate = `
      const results = {};
      for (const name of ${JSON.stringify(names)}) {
        const mod = await import("./" + name + "/index.js");
        const value = name === "LongCode" ? mod.result() : mod.result;
        if (value === undefined) throw new Error(name + ": missing result");
        results[name] = value;
        if (name === "CaptureAccumulator") results[name] = [value.a, value.b, value.previous()];
        if (name === "OrderedTree") {
          const {Tuple} = await import("./Data.Tuple/index.js");
          const {insert, Leaf} = await import("./Data.Map.Internal/index.js");
          const {ordInt} = await import("./Data.Ord/index.js");
          const put = insert(ordInt);
          let seed = 7;
          const trees = [];
          for (let i = 0; i < 72; i++) {
            let ref = Leaf.value;
            const pairs = Array.from({length:i * 4}, (_, j) => {
              seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
              const k = i % 4 === 0 ? seed % 11 : i % 4 === 1 ? j : i % 4 === 2 ? -j : seed;
              ref = put(k)(j)(ref);
              return new Tuple(k, j);
            });
            const tree = mod.fromInts(pairs);
            if (JSON.stringify(tree) !== JSON.stringify(ref)) throw Error("map shape or duplicate keys");
            const copy = JSON.stringify(tree);
            mod.extend(tree)([new Tuple(0, 42), new Tuple(-1, 0)]);
            if (JSON.stringify(tree) !== copy) throw Error("persistent input changed");
            const entries = [...new Map(pairs.map(p => [p.value0, p.value1]))].sort((a, b) => a[0] - b[0]);
            const sum = entries.reduce((v, [k,x]) => (Math.imul(v,31) + k - x) | 0, 7);
            if (mod.ordered(tree) !== sum) throw Error("wrong map fold order");
            const seen = [];
            mod.withCallback(acc => t => { seen.push([t.value0, t.value1]); return acc; })(tree);
            if (JSON.stringify(entries) !== JSON.stringify(seen)) throw Error("callback order changed");
            const retained = mod.retained(tree).map(p => {
              if (!(p instanceof Tuple)) throw Error("lost tuple identity");
              return [p.value0, p.value1];
            });
            if (JSON.stringify(entries) !== JSON.stringify(retained)) throw Error("map entries changed");
            trees.push([tree.value0, tree.value1, tree.value2, mod.fromDesc(pairs).value2, sum]);
          }
          results[name] = [value, trees];
        }
        if (name === "StrictCountdown") {
          for (const f of [mod.testPartial, mod.testOrder]) {
            let threw = false;
            try { f(1); } catch (error) {
              if (!(error instanceof RangeError)) throw error;
              threw = true;
            }
            if (!threw) throw Error("discarded strict recursive action");
          }
        }
        if (name.startsWith("StateRange") && ${bin === compiler}) {
          if (mod.sum(60000) !== 1800030000) throw Error(name + " did not fuse");
          if (mod.twice(60000) !== (3600059999 | 0)) throw Error(name + " skipped second traversal");
        }
        if (name === "OptimizerLoops") {
          const values = [0, 1, 2, 17, 300].map(n => [mod.stateRec(n), mod.stateEither(n), mod.stateFor(n), mod.runApp(n)(), mod.runPoly(n)]);
          const descending = [-1, -5, -17].map(n => mod.stateFor(n));
          const ref = { value: 3 };
          const action = mod.appLoop(13)({ step: 2, ref });
          const repeated = [ref.value];
          action();
          repeated.push(ref.value);
          action();
          repeated.push(ref.value);
          const builders = ["appendOne", "snocOne", "filteredAppend", "filteredSnoc"].map(k =>
            [[], [-7, 0, 1, 2147483647, -1, 4]].map(xs => mod[k](Object.freeze(xs))));
          if (${bin === compiler}) {
            for (const k of ["stateRec", "stateFor", "runPoly"]) {
              if (mod[k](100000) !== (5000050000 | 0)) throw Error("deep loop " + k);
            }
            if (mod.runApp(100000)() !== 100000) throw Error("deep ReaderT loop");
            if (mod.stateEither(100000) !== -1) throw Error("deep StateT/Either loop");
          }
          const Eq = await import("./Data.Eq/index.js");
          const trace = [];
          const custom = Eq.eqArray({ eq: x => { trace.push(x); return y => x === y; } }).eq;
          const numbers = Eq.eqArray(Eq.eqNumber).eq;
        const watch = tag => new Proxy([1, 2], { get(a, k) { trace.push(tag + String(k)); return a[k]; } });
          const eq = [mod.eqInts([1, 2])([1, 2]), mod.eqInts([1])([]), mod.eqInts([, 3])([undefined, 3]),
            mod.eqInts(watch("a"))(watch("b")), numbers([NaN])([NaN]), numbers([-0])([+0]), custom([1, 2, 3])([1, 0, 3]), trace];
          const P = await import("./Parsing/index.js");
          const S = await import("./Parsing.String/index.js");
          // ParseError is a tagged constructor under the alternative ABIs.
          const payload = a => typeof a === "string" ? a : [a.value0, a.value1];
          const parse = (input, parser, consumed = true) => {
            const calls = [];
            const finish = tag => (s, a) => [tag, s.value0, s.value1, s.value2, payload(a), calls];
            const more = f => { calls.push("more"); return f(); };
            return parser(new P.ParseState(input, { line: 2, column: 7, index: 13 }, consumed),
              more, () => { throw Error("unexpected lift"); }, finish("err"), finish("ok"));
          };
          const run = (input, parser) => payload(P.runParser(input)(parser).value0);
          const parsers = [];
          for (const input of ["", "hello", "a\\tbc", "a\\r\\nb", "\\r\\r", "\\n\\t", "😀\\t😀a", "\\ud800x", "\\udc00", "a\\ud800\\udc00"]) {
            for (let n = -1; n <= input.length + 1; n++) {
              parsers.push(parse(input, S.takeN(n)), parse(input, S.string(input.slice(0, n))),
                parse(input, S.string(input + "!")));
            }
          }
          const bind = P.bindParserT.bind;
          const pair = bind(S.string("ab"))(() => S.takeN(0));
          const bad = bind(S.takeN(3))(() => S.string("!"));
          parsers.push(parse("abc", pair, false), parse("abc", bad), run("a\\r\\nc", bad));
          let left = S.string("");
          const step = () => S.takeN(1);
          for (let i = 0; i < 20000; i++) left = bind(left)(step);
          const right = n => n ? bind(S.takeN(1))(() => right(n - 1)) : S.string("!");
          const many = "x".repeat(20000) + "!";
          parsers.push(run(many, left), run(many, right(20000)));
          results[name] = [values, descending, repeated, builders, eq, parsers];
        }
        if (name === "Getters") {
          const log = globalThis.LOG = [];
          const rec = (x, y) => ({ get x() { log.push("x"); return x; }, get y() { log.push("y"); return y; } });
          const check = f => { log.length = 0; return [f(), log.join(",")]; };
          let n = 0;
          results[name] = [
            ...["twice", "unused", "letTwice", "beforeCall"].map(k => check(() => mod[k](rec(1, 2)))),
            ...[[0, 2], [1, 2], [5, 2], [5, 7]].map(pair => check(() => mod.pat(rec(...pair)))),
            check(() => mod.branch(false)(rec(1, 2))),
            check(() => { const f = mod.lam(rec(1, 2)); log.push("|"); return f(1) + f(2); }),
            check(() => mod.argOrder(rec(1, 2))(1)),
            check(() => Object.keys(mod.upd(rec(1, 2)))),
            check(() => mod.nested({ get i() { log.push("i"); return rec(1, 2); } })),
            check(() => mod.twice({ get x() { return ++n; }, y: 0 })),
          ];
        }
        if (name === "RecordConstants") {
          const reads = [];
          const left = { get a() { reads.push("a"); return 1; }, get b() { reads.push("b"); return "b"; }, c: true };
          const compare = mod.same(left);
          const before = reads.length;
          const different = compare({ a: 0, b: "b", c: true });
          const equal = compare({ a: 1, b: "b", c: true });
          mod.row.nested.inner.value = 50;
          results[name] = [value, mod.calls(), mod.inner === mod.row.nested.inner, mod.later(), before, different, equal, reads];
        }
        if (name === "RecordClient") {
          // Inlining the custom Eq across modules must keep left before right,
          // even when the last field differs and all other comparisons still run.
          const reads = [];
          const row = (tag, c) => ({
            get a() { reads.push(tag + "a"); return 1; },
            get b() { reads.push(tag + "b"); return 2; },
            get c() { reads.push(tag + "c"); return c; }
          });
          const partial = mod.compareRows(row("l", 3));
          const before = reads.length;
          results[name] = [before, partial(row("r", 0)), reads, mod.result()];
        }
        if (name === "IntQuotients") {
          // JSON.stringify otherwise turns both signs of zero into 0.
          results[name] = value.map(row => row.map(x => Object.is(x, -0) ? "-0" : x));
        }
        if (name === "LiteralCalls") {
          const { semiringInt } = await import("./Data.Semiring/index.js");
          results[name] = [value, mod.captured.escaped === semiringInt.add];
        }
        if (name === "Lenses") {
          const reads = [];
          const input = { get x() { reads.push("x"); return 1; }, get y() { reads.push("y"); return 2; }, z: 3 };
          const proto = { extra: 123 };
          const unusual = { ["__proto__"]: proto, x: 1, y: 2 };
          const result = mod.both(unusual);
          const triple = mod.three({ x: 1, y: 3, z: 5 });
          if (triple.x !== 5 || triple.y !== 5 || triple.z !== 5) throw Error("lost a lens update");
          results[name] = [value, mod.both(input), reads, Object.getPrototypeOf(result) === Object.prototype, result.extra];
        }
        if (name === "SoundnessRegressions") {
          const r = mod.mkRef();
          let threw = false;
          try { mod.testPick(r)(7)(false)(); } catch (e) { threw = String(e).includes("chk"); }
          let retThrew = false;
          try { mod.retWorkerPartialBoom(-1); } catch (e) { retThrew = String(e).includes("retneg"); }
          results[name] = [value, threw, mod.readRef(r)(), retThrew];
        }
        if (name === "Appends") {
          const sparse = [5,,7];
          const got = mod.chain(sparse);
          const reads = [];
          const watch = label => new Proxy([1, 2], { get(a, k) { reads.push(label + String(k)); return a[k]; } });
          mod.chain(watch("x"));
          mod.pair(watch("a"))(watch("b"));
          const xs = [7];
          xs.concat = ys => [42, ...ys];
          reads.push(mod.custom(xs));
          const varying = [2, 0, 2, 3, 1, 1];
          const proxy = new Proxy([8,9,10], {
            has(a, k) { reads.push("has " + k); return k in a; },
            get(a, k) { reads.push("get " + String(k)); return k === "length" ? varying.shift() : a[k]; }
          });
          const opaque = [7,8];
          opaque[Symbol.isConcatSpreadable] = false;
          const changing = mod.many(proxy);
          const holes = mod.many(sparse);
          const field = a => ({ get a() { reads.push(a.length); return a; } });
          results[name] = [value, got, Object.keys(got), mod.left(sparse) === sparse, mod.right(sparse) === sparse, reads,
            changing, holes, Object.keys(holes), mod.many([]), mod.many(opaque), mod.many(watch("r")),
            mod.fields(field(xs))(field([1])), mod.fields(field([]))(field(xs)) === xs];
        }
      }
      process.stdout.write(JSON.stringify(results));
    `;
    const mode = bin === compiler ? ["bpurs", ...flags].join(" ") : "purs";
    run(tmp, bin, ["compile", ...flags, "-o", out, ...inputs, ...deps]);
    fs.writeFileSync(path.join(tmp, out, "run.mjs"), evaluate);
    for (const runtime of ["node", "bun"]) {
      const actual = JSON.parse(run(tmp, runtime, [out + "/run.mjs"]).stdout);
      reference ??= actual;
      for (const name of names) {
        const expected = reference[name];
        assert.deepEqual(actual[name], expected,
          `${mode} / ${runtime} / ${name}: ${JSON.stringify(actual[name])} vs ${JSON.stringify(reference[name])}`);
      }
    }
    if (bin === compiler) {
      const code = name => fs.readFileSync(path.join(tmp, out, name, "index.js"), "utf8");
      assert.doesNotMatch(code("Lenses"), /Data\.Lens\.Record\/index|strongForget|strongFn/);
      assert.equal(code("OptimizerLoops").match(/\.push\(/g)?.length, 4);
      assert.doesNotMatch(code("Data.Map.Internal"), /\$runtime_lazy\(/);
      assert.doesNotMatch(code("Data.Map.Internal"), /\$ord(?:Int|String)\$\d+ = \(dict,/);
      assert.match(code("OptimizerLoops"), /if \([^\n]* < 0\) \{\s*(?:return |\$\d+ = )new [\w$]+\.Left\("neg"\)/);
      assert.match(code("OrderedTree"), /\$mapFold\([\w$]+\.Leaf\.value,/);
      assert.match(code("OrderedTree"), /\$mapBuildInsert\([\w$]+\.Node,/);
      assert.doesNotMatch(code("OrderedTree"), /\.fromFoldable\$2\(Data_Ord\.ordString/);
      assert.match(code("Data.Eq"), /eq !== foreign\.eqIntImpl/);
      assert.match(code("Parsing.String"), /input\.codePointAt/);
      assert.match(code("Parsing"), /more !== More\.create/);
      assert.match(code("Appends"), /\[1, 2\]\.concat\(/);
      assert.match(code("Appends"), /function \$repeatAppend\(/);
      assert.match(code("Appends"), /function \$appendPair\(/);
      assert.match(code("Lenses"), /\$copy\.x = \$r\.x/);
      assert.match(code("Lenses"), /\$recordSet\([^;]*, true\)/);
      assert.equal(code("Lenses").match(/hasOwnProperty/g)?.length, 1);
      assert.doesNotMatch(code("PrimitiveComparisons"), /ordString|ordChar|ordBoolean/);
      assert.match(code("RecordConstants"), /answer = 42;/);
      assert.doesNotMatch(code("RecordConstants"), /same\$2|Data\.Bounded\/index/);
      assert.match(code("LiteralCalls"), /sums = \[7, 18, 30, 42, 60\]/);
      assert.match(code("LiteralCalls"), /both = \[false, true, false\]/);
      assert.match(code("InlineConsumer"), /\.mix3\$3\(/);
      assert.match(code("InlineConsumer"), /\.same\(/);
      assert.match(code("InlineConsumer"), /\.opaque\(/);
      assert.doesNotMatch(code("InlineProvider"), /combine\$2/);
      assert.match(code("InlineConsumer"), /partial = .*\.combine\(3\)/);
      assert.doesNotMatch(code("Records"), /RowCons|RecordCons|FieldsCons/, `${mode}: a record instance was not specialized`);
      assert.doesNotMatch(code("Fusion"), /Effect_Ref\.|ST_Internal\.(for|foreach|modify)/, `${mode}: a loop or ref was not fused`);
      assert.match(code("SoundnessRegressions"), /Failed pattern match at SoundnessRegressions \(line \d+, column \d+ - line \d+, column \d+\)/, `${mode}: missing location in pattern-match error`);
      assert.match(code("SoundnessRegressions"), /retWorkerShared\$2\$r2/, `${mode}: Phase 4 uncurried-return worker did not fire on recursive retWorkerShared`);
      assert.doesNotMatch(code("CrossAppUse"), /CrossAppM\.(bindAppM|applicativeAppM|monadEffectAppM|monadAskRefIntAppM)/, `${mode}: cross-module derived newtype AppM instances were not specialized`);
      assert.match(code("CrossAppUse"), /while \(/, `${mode}: CrossAppUse.loopN was not loopified after AppM specialization`);
      assert.doesNotMatch(code("CrossVariantLib"), /var on\$6\$7 =[\s\S]*var on\$6\$7 =/, `${mode}: duplicate mixed-lambda worker on$6$7 emitted`);
      assert.doesNotMatch(code("CrossVariantUse"), /Record_Builder/, `${mode}: Record.Builder fusion did not eliminate Record.Builder in CrossVariantUse`);
      assert.doesNotMatch(code("AuditWave10"), /Control\.Monad\.Rec\.Class/, `${mode}: tailRecM Effect.Ref loop was not fused in AuditWave10`);
      assert.doesNotMatch(code("AuditWave10"), /monadEffect/, `${mode}: tailRecM left Effect dictionary calls in AuditWave10`);
    }
    const size = fs.statSync(path.join(tmp, out, "Continuations/index.js")).size;
    assert(size < 100_000, `${mode}: Continuations emitted ${size} bytes`);
    console.log(`  PASS ${mode} on Node and Bun (${names.length} programs)`);
    return reference;
  }
  const ref = execute("purs", [], "stock");
  assert.deepEqual(ref.Containers, Array(8).fill(true));
  assert.deepEqual(ref.Closures, { add: [11, 12, 13, 14], square: [20, 12, 6, 2], names: ["a0", "b1", "c2"] });
  assert.deepEqual(ref.LocalDict, [21, 27]);
  assert.deepEqual(ref.Variance, {
    a: 22, k: 8, aFold: 5, aTrav: 70, bFold: [4, 6, 8], bText: "234", bTrav: 12, bSeq: "untouched[(Just 5)]",
  });
  assert.deepEqual(ref.Shared, { n: 3, h: 1, used: [[1, 2, 3], [1, 2, 3], [1, 2, 3], []] });
  assert.equal(ref.Lenses[0].getter, 2);
  assert.deepEqual(ref.Lenses.slice(1), [{x: 2, y: 44, z: 3}, ["x", "x", "y"], true, null]);
  assert.deepEqual(ref.Appends.slice(3, 5), [true, true]);
  assert.deepEqual(ref.IntQuotients[0], ["-0", 0, 0, 0, 0, 0, "-0", "-0", "-0", 0]);
  assert.equal(ref.IntQuotients[1][6], 1073741824);
  assert.equal(ref.LiteralCalls[1], true);
  assert.deepEqual(ref.MaybeCases.units, [false, true, false]);
  assert.equal(ref.SharedRecords.negativeZero, true);
  assert.deepEqual(ref.SharedRecords.same, [[true, false], [false, true], [true, false]]);
  assert.deepEqual(ref.LongCode, [400, 400, 1, 200, 0]);
  assert.equal(ref.LargeList, 100000);
  for (const [id, flags] of checks.entries()) execute(compiler, flags, "out" + id, ref);
  // Also verify --dev mode on SoundnessRegressions (catches dev-mode name capture) and bundle mode on SoundnessRegressions + EffectFuzz0
  const devOut = path.join(tmp, "out-dev-sr");
  run(tmp, compiler, ["compile", "--dev", "--no-cache", "-o", devOut, "src/SoundnessRegressions.purs", ...deps]);
  const devGot = JSON.parse(run(devOut, "node", ["--input-type=module", "-e",
    'import * as M from "./SoundnessRegressions/index.js"; const r = M.mkRef(); let threw = false; try { M.testPick(r)(7)(false)(); } catch (e) { threw = String(e).includes("chk"); } let retThrew = false; try { M.retWorkerPartialBoom(-1); } catch (e) { retThrew = String(e).includes("retneg"); } console.log(JSON.stringify([M.result, threw, M.readRef(r)(), retThrew]));']).stdout);
  assert.deepEqual(devGot, ref.SoundnessRegressions, "bpurs --dev SoundnessRegressions mismatch");
  if (count > 0) {
    const bunOut = path.join(tmp, "out-bun-fuzz");
    const bunFile = path.join(tmp, "fuzz-bundle.mjs");
    fs.writeFileSync(path.join(src, "BundleCheck.js"), "export const printStr = s => () => console.log(s);\n");
    fs.writeFileSync(path.join(src, "BundleCheck.purs"),
      "module BundleCheck where\nimport Prelude\nimport Effect (Effect)\nimport EffectFuzz0 as EF0\nimport SoundnessRegressions as SR\nimport CrossVariantUse as CVU\nforeign import printStr :: String -> Effect Unit\nmain :: Effect Unit\nmain = printStr (show SR.result.droppedNonRec <> \"|\" <> show SR.result.droppedRec <> \"|\" <> show SR.result.nameCapture <> \"|\" <> show EF0.result <> \"|\" <> show CVU.result)\n");
    run(tmp, compiler, ["compile", "--release", "--no-cache", "--main", "BundleCheck", "--bundle", "--entry", "BundleCheck.main", "--run-main", "--bundle-out", bunFile, "-o", bunOut, "src/BundleCheck.purs", "src/SoundnessRegressions.purs", "src/EffectFuzz0.purs", "src/CrossVariantLib.purs", "src/CrossVariantUse.purs", ...deps]);
    const bunStdout = run(tmp, "node", [bunFile]).stdout.trim();
    const expectedLine = `${JSON.stringify(ref.SoundnessRegressions[0].droppedNonRec)}|${JSON.stringify(ref.SoundnessRegressions[0].droppedRec)}|${JSON.stringify(ref.SoundnessRegressions[0].nameCapture)}|${JSON.stringify(ref.EffectFuzz0)}|${JSON.stringify(ref.CrossVariantUse)}`;
    assert.equal(bunStdout.replace(/ /g, ""), expectedLine.replace(/ /g, ""), "bpurs --bundle SoundnessRegressions/EffectFuzz0/CrossVariantUse mismatch");
  }
  console.log(`PASS P0-1/3/4/5/6, P1-2/3 and ${count}x2 differential + effect-fuzz programs with and without IR verification`);
}

function diagnostics(tmp, deps) {
  const sources = {
    Mismatch: 'x :: Int\nx = "hello"',
    Missing: 'class Printable a where\n  render :: a -> String\nx = render 1',
    BadArray: 'import Prelude\nimport Data.Eq (class Eq1)\ndata P f = P (Array (f Int))\nderive instance Eq1 f => Eq (P f)',
    BadEq1: 'import Prelude\nimport Data.Eq (class Eq1)\ndata P a = P a\nderive instance Eq1 P',
    BadDerive: 'import Prelude\ndata P f = P (f Int)\nderive instance Eq (f Int) => Eq (P f)',
  };
  for (const [name, body] of Object.entries(sources)) {
    fs.writeFileSync(path.join(tmp, name + ".purs"), `module ${name} where\n${body}\n`);
  }
  function reject(bin, out, ...files) {
    const r = run(tmp, bin, ["compile", "--json-errors", "-o", out, ...files], 1);
    const { errors } = JSON.parse(r.stdout);
    for (const e of errors) assert.doesNotMatch(e.message, /type\s*#/i);
    return errors;
  }
  const errors = reject(compiler, "negative", "Mismatch.purs", "Missing.purs");
  // A successful negative fixture alone says nothing about the secondary
  // warnings emitted before its first error. Compare exact sites and duplicates.
  const lintCases = {
    Arity: "module Arity where\nf x y = true\nf = false",
    Hidden: "module Hidden (B(..), a, b) where\ndata A = A\ndata B = B\na = A\nb = B",
    Wrong: 'module Wrong where\noops :: Int\noops = "wrong"\nfoo = 1\nz = 2',
    Roles: "module Roles where\ndata F a = F (G a)\ntype role F representational\ndata G a = G (F a)\ntype role G nominal",
    Overlap: "module Overlap where\ndata A = A Int Int\ndata B = B A\nf b = case b of\n  B (A x) -> x\n  _ -> 1",
  };
  const lintFiles = Object.entries(lintCases).map(([name, source]) => {
    fs.writeFileSync(path.join(tmp, name + ".purs"), source + "\n");
    return name + ".purs";
  });
  function lintSites(bin, out) {
    const { warnings } = JSON.parse(run(tmp, bin, ["compile", "--json-errors", "-o", out, ...lintFiles], 1).stdout);
    return warnings.map(({ errorCode, filename, position: p }) => JSON.stringify([
      errorCode, filename && path.basename(filename), p && [p.startLine, p.startColumn, p.endLine, p.endColumn],
    ])).sort();
  }
  const expectedLint = lintSites("purs", "lint-stock");
  assert(expectedLint.length >= 8);
  assert.deepEqual(lintSites(compiler, "lint"), expectedLint);
  const cycle = ["CycleA.purs", "CycleB.purs"];
  fs.writeFileSync(path.join(tmp, cycle[0]), "module CycleA where\n\nimport CycleB (b)\na = b\n");
  fs.writeFileSync(path.join(tmp, cycle[1]), "module CycleB where\n\nimport CycleA (a)\nb = a\n");
  // Force the serial scan past its preparse budget before it reaches the cycle.
  fs.writeFileSync(path.join(tmp, "Big.purs"), "module Big where\n--" + " ".repeat(6600000));
  const [expected] = reject("purs", "cycle-stock", ...cycle);
  assert.equal(expected.errorCode, "CycleInModules");
  for (const jobs of ["1", "4"]) {
    for (const files of [cycle, ["Big.purs", ...cycle]]) {
      const [actual] = reject(compiler, "cycle", "--jobs", jobs, ...files);
      assert.equal(actual.errorCode, expected.errorCode);
      assert.deepEqual(actual.position, expected.position);
    }
  }
  for (const [name, code, words] of [
    ["Mismatch", "TypesDoNotUnify", ["Int", "String"]],
    ["Missing", "NoInstanceFound", ["Printable", "Int"]],
  ]) {
    const error = errors.find(e => e.moduleName === name && e.errorCode === code);
    assert(error, `Expected ${name} ${code}: ${JSON.stringify(errors)}`);
    for (const word of words) assert(error.message.includes(word), error.message);
  }
  for (const [bin, out] of [["purs", "strict-stock"], [compiler, "strict-bpurs"]]) {
    const bad = ["BadDerive", "BadArray", "BadEq1"];
    const failed = reject(bin, out, ...bad.map(name => name + ".purs"), ...deps);
    for (const name of bad) assert(failed.some(e => e.moduleName === name && e.errorCode === "NoInstanceFound"),
      `${bin}: unexpected ${name} diagnostics ${JSON.stringify(failed)}`);
  }
  // Wave 9 re-export parity: shadowed open re-exports must still export the imported module,
  // open-import shadowed local exports resolve to the local (like ResolvableScopeConflict3),
  // and qualified re-export conflicting with a local export must report ExportConflict.
  const rxDir = path.join(tmp, "reexports");
  fs.mkdirSync(rxDir);
  fs.writeFileSync(path.join(rxDir, "RxO.purs"), "module RxO where\nx :: Int\nx = 1\ny :: Int\ny = 2\n");
  fs.writeFileSync(path.join(rxDir, "RxP.purs"), "module RxP where\nx :: Int\nx = 7\n");
  fs.writeFileSync(path.join(rxDir, "RxLocalM.purs"), "module RxLocalM (module RxO) where\nimport RxO\nx :: Int\nx = 9\n");
  fs.writeFileSync(path.join(rxDir, "RxLocalUse.purs"), "module RxLocalUse where\nimport RxLocalM (x)\nresult :: Int\nresult = x\n");
  fs.writeFileSync(path.join(rxDir, "RxExpM.purs"), "module RxExpM (module RxP) where\nimport RxO (x)\nimport RxP\n");
  fs.writeFileSync(path.join(rxDir, "RxExpUse.purs"), "module RxExpUse where\nimport RxExpM (x)\nresult :: Int\nresult = x\n");
  fs.writeFileSync(path.join(rxDir, "RxShadowM.purs"), "module RxShadowM (module RxO, x) where\nimport RxO\nx :: Int\nx = 9\n");
  fs.writeFileSync(path.join(rxDir, "RxShadowUse.purs"), "module RxShadowUse where\nimport RxShadowM (x, y)\nresult :: Array Int\nresult = [x, y]\n");
  fs.writeFileSync(path.join(rxDir, "RxQualConfM.purs"), "module RxQualConfM (module RxO, x) where\nimport RxO as RxO\nx :: Int\nx = 9\n");
  for (const [tag, files, mod, want] of [
    ["rx-local", ["RxO.purs", "RxLocalM.purs", "RxLocalUse.purs"], "RxLocalUse", "1"],
    ["rx-exp", ["RxO.purs", "RxP.purs", "RxExpM.purs", "RxExpUse.purs"], "RxExpUse", "7"],
    ["rx-shadow", ["RxO.purs", "RxShadowM.purs", "RxShadowUse.purs"], "RxShadowUse", "9,2"],
  ]) {
    run(rxDir, compiler, ["compile", "--no-cache", "-o", tag, ...files]);
    const got = run(rxDir, "node", ["--input-type=module", "-e", `import * as M from "./${tag}/${mod}/index.js"; process.stdout.write(String(M.result));`]).stdout;
    assert.equal(got, want, `${tag}: expected ${want}, got ${got}`);
  }
  const rxConf = reject(compiler, "rx-qual-conf", path.join(rxDir, "RxO.purs"), path.join(rxDir, "RxQualConfM.purs"));
  assert(rxConf.some(e => e.moduleName === "RxQualConfM" && e.errorCode === "ExportConflict"),
    `Expected ExportConflict for RxQualConfM: ${JSON.stringify(rxConf)}`);
  // Wave 10 custom-prelude re-export parity across values, types+ctors, classes, ops, and merged aliases
  fs.writeFileSync(path.join(rxDir, "RxPreludeA.purs"), "module RxPreludeA (module RxO, module RxP) where\nimport RxO\nimport RxP (x)\n");
  fs.writeFileSync(path.join(rxDir, "RxPreludeAUse.purs"), "module RxPreludeAUse where\nimport RxPreludeA (x, y)\nresult :: Array Int\nresult = [x, y]\n");
  fs.writeFileSync(path.join(rxDir, "RxPreludeC.purs"), "module RxPreludeC (module RxO) where\nimport RxO\nimport RxP (x)\n");
  fs.writeFileSync(path.join(rxDir, "RxPreludeCUse.purs"), "module RxPreludeCUse where\nimport RxPreludeC (x, y)\nresult :: Array Int\nresult = [x, y]\n");
  fs.writeFileSync(path.join(rxDir, "RxAliasM.purs"), "module RxAliasM (module A) where\nimport RxO (x) as A\nimport RxP hiding (x) as A\n");
  fs.writeFileSync(path.join(rxDir, "RxAliasUse.purs"), "module RxAliasUse where\nimport RxAliasM (x)\nresult :: Int\nresult = x\n");
  for (const [tag, files, mod, want] of [
    ["rx-prel-a", ["RxO.purs", "RxP.purs", "RxPreludeA.purs", "RxPreludeAUse.purs"], "RxPreludeAUse", "7,2"],
    ["rx-prel-c", ["RxO.purs", "RxP.purs", "RxPreludeC.purs", "RxPreludeCUse.purs"], "RxPreludeCUse", "7,2"],
    ["rx-alias", ["RxO.purs", "RxP.purs", "RxAliasM.purs", "RxAliasUse.purs"], "RxAliasUse", "1"],
  ]) {
    run(rxDir, compiler, ["compile", "--no-cache", "-o", tag, ...files]);
    const got = run(rxDir, "node", ["--input-type=module", "-e", `import * as M from "./${tag}/${mod}/index.js"; process.stdout.write(String(M.result));`]).stdout;
    assert.equal(got, want, `${tag}: expected ${want}, got ${got}`);
  }
  console.log("PASS P1-7/8/9 readable errors, strict deriving, re-exports and independent sibling failures");
}

// Use the pinned workspace lockfile instead of invoking Spago in its read-only checkout.
// Long but legal code compiles; code past the limit is an error, not a crash.
function nesting(tmp, deps) {
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
  const programs = {
    DoBlock: n => [`import Effect (Effect)\nresult :: Effect Int\nresult = do\n  x0 <- pure 1\n${
      list(n, i => `  x${i + 1} <- pure (x${i} + 1)\n`)}  pure x${n}\n`, n + 1],
    ElseIf: n => [`result :: Int\nresult = pick ${n - 1}\npick :: Int -> Int\npick n = ${
      list(n, i => `if n == ${i} then ${i * 2} else `)}0\n`, (n - 1) * 2],
    Guards: n => [`result :: Int\nresult = pick ${n - 1}\npick :: Int -> Int\npick n\n${
      list(n, i => `  | n == ${i} = ${i * 2}\n`)}  | otherwise = 0\n`, (n - 1) * 2],
    Operators: n => [`result :: Int\nresult = 1${list(n - 1, () => " + 1")}\n`, n],
    Where: n => [`result :: Int\nresult = x0\n  where\n${
      list(n, i => `  x${i} = x${i + 1} + 1\n`)}  x${n} = 0\n`, n],
    // The tail call still becomes a loop: 100000 calls would overflow the stack.
    TailCall: n => [`foreign import ext :: Int -> Int\nresult :: Int\nresult = go 100000 0\n` +
      `go :: Int -> Int -> Int\ngo k acc = if k == 0 then acc else\n  let\n${
      list(n, i => `    v${i} = ext ${i}\n`)}  in if ext k == 0 then v0 else go (k - 1) (acc + 1)\n`, 100000],
  };
  const sizes = { DoBlock: 900, ElseIf: 450, Guards: 4000, Operators: 1000, Where: 2000, TailCall: 1000 };
  const write = (name, n) => {
    const [body, expected] = programs[name](n);
    fs.writeFileSync(path.join(tmp, name + ".purs"), `module ${name} where\nimport Prelude\n${body}`);
    return expected;
  };
  const names = Object.keys(programs), files = names.map(name => name + ".purs");
  const expected = names.map(name => write(name, sizes[name]));
  fs.writeFileSync(path.join(tmp, "TailCall.js"), "export const ext = n => n;\n");
  checks.forEach((flags, id) => {
    const out = "nesting" + id;
    run(tmp, compiler, ["compile", ...flags, "-o", out, ...files, ...deps]);
    fs.writeFileSync(path.join(tmp, out, "run.mjs"), `
      const results = [];
      for (const name of ${JSON.stringify(names)}) {
        const { result } = await import("./" + name + "/index.js");
        results.push(typeof result === "function" ? result() : result);
      }
      process.stdout.write(JSON.stringify(results));
    `);
    assert.deepEqual(JSON.parse(run(tmp, "node", ["--stack-size=4000", out + "/run.mjs"]).stdout), expected);
  });
  for (const name of names) write(name, 20_000);
  for (const flags of checks) {
    for (const name of names) {
      const r = run(tmp, compiler, ["compile", "--json-errors", ...flags, "-o", "too-deep", name + ".purs", ...deps], 1);
      const { errors } = JSON.parse(r.stdout);
      assert(errors.length && errors.every(e => e.moduleName === name), `${name}: ${r.stdout.slice(0, 400)}`);
    }
  }
  console.log(`PASS long code: ${names.length} shapes up to 4000 parts with and without IR verification; 20000 parts are errors`);
}

// Always evaluate ESM with Node even when Bun is driving the test suite.
const loader = String.raw`
  import fs from "node:fs";
  const loaded = [], skipped = {}, failed = {};
  const packages = JSON.parse(fs.readFileSync("../package.json", "utf8")).dependencies;
  const modules = fs.readdirSync(".").filter(name => fs.existsSync(name + "/index.js"));
  for (const name of modules) {
    const file = "./" + name + "/index.js";
    if (fs.readFileSync(file, "utf8").includes("self_dict_")) {
      failed[name] = "unresolved self_dict_ in " + file;
    }
    try {
      await import(file);
      loaded.push(name);
    } catch (error) {
      const pkg = /^Cannot find package '([^']+)' imported from /.exec(error.message)?.[1];
      if (error.code === "ERR_MODULE_NOT_FOUND" && Object.hasOwn(packages, pkg)) {
        skipped[name] = pkg;
      } else {
        failed[name] = error.stack ?? String(error);
      }
    }
  }
  process.stdout.write(JSON.stringify({ loaded, skipped, failed, total: modules.length }));
`;

function spagoSelf(tmp) {
  const root = path.join(tests, "ecosystem/.vendor/spago-src");
  assert(fs.existsSync(root), "Missing spago-self workspace. Run tests/ecosystem/setup.sh first.");
  const globs = spagoSources(root);
  const required = [
    "CSS.Selector", "CSS.Stylesheet", "Codec.JSON.DecodeError", "Codec.Json.Unidirectional.Value",
    "Docs.Search.TypeQuery", "Html.Parser", "Registry.Solver",
  ];
  // Registry.Solver transitively needs the SPDX packages. Resolve real FFI dependencies
  // from the checkout when present, otherwise install the lockfile in /tmp only.
  const dir = path.join(tmp, "spago");
  fs.mkdirSync(dir);
  const modules = path.join(root, "node_modules");
  fs.copyFileSync(path.join(root, "package.json"), path.join(dir, "package.json"));
  if (fs.existsSync(modules)) {
    fs.symlinkSync(modules, path.join(dir, "node_modules"), "dir");
  } else {
    fs.copyFileSync(path.join(root, "package-lock.json"), path.join(dir, "package-lock.json"));
    try {
      run(dir, "npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"]);
    } catch (err) {
      console.warn("Spago npm dependencies unavailable, checking individual imports:", err.message);
    }
  }

  const failures = [];
  for (const [i, check] of checks.entries()) {
    const flags = [...check, "--no-cache"];
    const label = ["bpurs", ...check].join(" ");
    const out = path.join(dir, "out" + i);
    const darwin = process.platform === "darwin";
    const options = darwin ? ["-l"] : ["-f", "peak-kib %M"];
    try {
      const start = performance.now();
      const { stderr } = run(root, "/usr/bin/time", [...options, compiler, "compile", ...flags, "-o", out, ...globs]);
      const ms = performance.now() - start;
      const rss = darwin ? /([0-9]+)\s+maximum resident set size/.exec(stderr) : /peak-kib (\d+)/.exec(stderr);
      assert(rss, "Missing peak RSS from /usr/bin/time");
      const bytes = Number(rss[1]) * (darwin ? 1 : 1024);
      const size = fs.statSync(path.join(out, "PureScript.CST.Range/index.js")).size;
      console.log(`spago-self ${label}: ${ms.toFixed(3)} ms, peak RSS ${bytes} bytes, CST.Range ${size} bytes`);
      const { loaded, skipped, failed, total } = JSON.parse(run(out, "node", ["--input-type=module", "-e", loader]).stdout);
      const missing = required.filter(name => !loaded.includes(name));
      const packages = [...new Set(Object.values(skipped))].sort();
      const reasons = packages.length ? " (" + packages.join(", ") + ")" : "";
      const bad = Object.keys(failed);
      console.log(`  ${loaded.length}/${total} loaded, ${Object.keys(skipped).length} skipped${reasons}, ${bad.length} failed, ${required.length - missing.length}/7 regressions loaded`);
      if (total !== 1030) failures.push(`${label}: expected 1030 modules, got ${total}`);
      if (size >= 1_000_000) failures.push(`${label}: CST.Range is ${size} bytes`);
      if (missing.length) failures.push(`${label}: required imports failed: ${missing.join(", ")}`);
      if (bad.length) {
        failures.push(`${label}: ${bad.join(", ")}\n${[...new Set(Object.values(failed))].join("\n")}`);
      }
    } catch (err) {
      failures.push(label + ": " + err.message);
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
}

const tmp = fs.mkdtempSync("/tmp/bpurs-hardening-");
try {
  assert.match(run(tmp, "purs", ["--version"]).stdout, /^0\.15\.17\b/);
  const deps = libraries();
  // Stock purs overflows Node's stack for the deep input. The shared oracle
  // checks both branches on small inputs. Here we also require stack safety.
  const mixedArity = path.join(tests, "compat/phase3/3c_runtime_lint/tco_mut_rec/arity_mismatch");
  const output = path.join(tmp, "mixed-arity");
  run(mixedArity, compiler, ["compile", "Main.purs", "-o", output]);
  for (const runtime of ["node", "bun"]) run(mixedArity, runtime, ["consumer.mjs", output, "100000"]);
  diagnostics(tmp, deps);
  libraryGuards(tmp, deps);
  differential(tmp, deps);
  nesting(tmp, deps);
  if (values["spago-self"]) spagoSelf(tmp);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
