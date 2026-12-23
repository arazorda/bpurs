module Data.Eq where

class Eq a where
  eq :: a -> a -> Boolean

foreign import eqIntImpl :: Int -> Int -> Boolean
foreign import eqStringImpl :: String -> String -> Boolean

instance Eq Int where
  eq = eqIntImpl

instance Eq String where
  eq = eqStringImpl
