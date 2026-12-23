module Lib
  ( Maybe(..)
  , Pair(..)
  , Either(..)
  , Age(..)
  , mkNothing
  , mkJust
  , mkPair
  , mkAge
  , unwrapAge
  , describeMaybe
  ) where

data Maybe a = Nothing | Just a

data Pair a b = Pair a b

data Either a b = Left a | Right b

newtype Age = Age Int

mkNothing :: forall a. Maybe a
mkNothing = Nothing

mkJust :: forall a. a -> Maybe a
mkJust x = Just x

mkPair :: forall a b. a -> b -> Pair a b
mkPair a b = Pair a b

mkAge :: Int -> Age
mkAge n = Age n

unwrapAge :: Age -> Int
unwrapAge (Age n) = n

describeMaybe :: forall a. (a -> String) -> Maybe a -> String
describeMaybe _ Nothing = "Nothing"
describeMaybe f (Just x) = f x
