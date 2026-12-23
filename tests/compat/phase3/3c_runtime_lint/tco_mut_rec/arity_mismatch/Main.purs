module Main where

foreign import sub1 :: Int -> Int
foreign import isZero :: Int -> Boolean

-- Arity mismatch: outer `f` has 2 args `(n, acc)`, inner `g` calls `f (sub1 m)` with 1 arg
-- Baseline TCO (matching stock purs 0.15.17 TCO.hs) MUST NOT loopify this arity-mismatched mutual recursion
f :: Int -> Int -> Int
f n acc = if isZero n then acc else g (sub1 n) acc
  where
  g m = if isZero m then (\a -> a) else f (sub1 m)
