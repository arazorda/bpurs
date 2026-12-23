module Data.Semiring where

class Semiring a where
  add :: a -> a -> a
  zero :: a
  mul :: a -> a -> a
  one :: a

foreign import intAdd :: Int -> Int -> Int
foreign import intMul :: Int -> Int -> Int

instance semiringInt :: Semiring Int where
  add = intAdd
  zero = 0
  mul = intMul
  one = 1
