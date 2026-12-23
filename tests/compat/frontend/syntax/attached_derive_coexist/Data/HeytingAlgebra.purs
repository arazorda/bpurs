module Data.HeytingAlgebra where

class HeytingAlgebra a where
  conj :: a -> a -> a
  disj :: a -> a -> a
  not :: a -> a
  ff :: a
  tt :: a

instance heytingAlgebraBoolean :: HeytingAlgebra Boolean where
  conj a _ = a
  disj a _ = a
  not a = a
  ff = false
  tt = true
