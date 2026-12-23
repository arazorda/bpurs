module Main where

class C a where
  c :: a -> a

instance C Int where
  c x = x

-- Subsumption prohibits dictionary insertion under a function component
acceptsConstrained :: ((forall a. C a => a -> a) -> Int) -> Int
acceptsConstrained g = g (\x -> x)

wantsMonomorphic :: (Int -> Int) -> Int
wantsMonomorphic f = f 1

bad :: Int
bad = acceptsConstrained wantsMonomorphic
