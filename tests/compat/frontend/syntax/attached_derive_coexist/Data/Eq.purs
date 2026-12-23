module Data.Eq where

class Eq a where
  eq :: a -> a -> Boolean

instance eqInt :: Eq Int where
  eq _ _ = true

class Eq1 f where
  eq1 :: forall a. Eq a => f a -> f a -> Boolean
