module Main where

class F :: (Type -> Type) -> Constraint
class F f where
  runF :: forall a. f a -> Int

data Pair a b = Pair a b

instance F (Pair Int) where
  runF _ = 1

-- Type variable `a` is not in the trailing position of `Pair a Int` -> InvalidNewtypeInstance
newtype MyPair a = MyPair (Pair a Int)
derive newtype instance F MyPair
