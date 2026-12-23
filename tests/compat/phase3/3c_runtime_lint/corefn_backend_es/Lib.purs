module Lib where

data Maybe a = Nothing | Just a

newtype Score = Score Int

class Describe a where
  describe :: a -> String

instance Describe Int where
  describe _ = "int"

instance Describe a => Describe (Maybe a) where
  describe Nothing = "nothing"
  describe (Just x) = describe x

mapMaybe :: forall a b. (a -> b) -> Maybe a -> Maybe b
mapMaybe _ Nothing = Nothing
mapMaybe f (Just x) = Just (f x)

unwrapScore :: Score -> Int
unwrapScore (Score n) = n
