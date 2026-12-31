module Main where

foreign import sub1 :: Int -> Int
foreign import isZero :: Int -> Boolean

-- Arity mismatch: outer `f` has 2 args `(n, acc)`, inner `g` calls `f (sub1 m)` with 1 arg
-- The returned function must still consume the original accumulator exactly once.
f :: Int -> Int -> Int
f n acc = if isZero n then acc else g (sub1 n) acc
  where
  g m = if isZero m then (\a -> a) else f (sub1 m)
