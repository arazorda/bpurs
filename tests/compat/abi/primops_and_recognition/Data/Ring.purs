module Data.Ring where

import Data.Semiring (class Semiring, zero)

class Semiring a <= Ring a where
  sub :: a -> a -> a

foreign import intSub :: Int -> Int -> Int

instance ringInt :: Ring Int where
  sub = intSub

negate :: forall a. Ring a => a -> a
negate a = sub zero a
