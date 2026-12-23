module Main where

foreign import sub1 :: Int -> Int
foreign import add1 :: Int -> Int
foreign import isZero :: Int -> Boolean

-- 2-way mutual TCO (same arity: outer + inner helper)
even :: Int -> Boolean
even n = if isZero n then true else odd (sub1 n)
  where
  odd m = if isZero m then false else even (sub1 m)

-- 2-arg mutual TCO with accumulator
count :: Int -> Int -> Int
count n acc = if isZero n then acc else step (sub1 n) (add1 acc)
  where
  step m a = if isZero m then a else count (sub1 m) (add1 a)

-- 3-way mutual TCO
mod3 :: Int -> Int
mod3 n = if isZero n then 0 else step1 (sub1 n)
  where
  step1 m = if isZero m then 1 else step2 (sub1 m)
  step2 k = if isZero k then 2 else mod3 (sub1 k)
