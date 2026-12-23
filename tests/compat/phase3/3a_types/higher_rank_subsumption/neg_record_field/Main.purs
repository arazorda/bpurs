module Main where

class C a where
  c :: a -> a

instance C Int where
  c x = x

-- Subsumption prohibits dictionary insertion inside record fields
recConstrained :: { f :: forall a. C a => a -> a }
recConstrained = { f: c }

useRec :: { f :: Int -> Int } -> Int
useRec r = r.f 1

bad :: Int
bad = useRec recConstrained
