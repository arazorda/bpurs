module Main where

class C a where
  step :: a -> a

-- Unannotated recursive group requiring generalized constraint is rejected
badRec x = badRec (step x)
