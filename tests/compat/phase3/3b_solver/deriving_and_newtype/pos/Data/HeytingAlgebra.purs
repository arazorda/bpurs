module Data.HeytingAlgebra where

class HeytingAlgebra a where
  tt :: a
  ff :: a
  implies :: a -> a -> a
  conj :: a -> a -> a
  disj :: a -> a -> a
  not :: a -> a

instance HeytingAlgebra Boolean where
  tt = true
  ff = false
  implies a b = case a of
    true -> b
    false -> true
  conj a b = case a of
    true -> b
    false -> false
  disj a b = case a of
    true -> true
    false -> b
  not a = case a of
    true -> false
    false -> true
