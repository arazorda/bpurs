module Data.Eq where

class Eq a where
  eq :: a -> a -> Boolean

instance eqInt :: Eq Int where
  eq _ _ = true

instance eqString :: Eq String where
  eq _ _ = true
