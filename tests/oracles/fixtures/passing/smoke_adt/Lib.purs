module Lib
  ( Maybe(..)
  , Age(..)
  , Person
  , describeMaybe
  , bumpAge
  , renamePerson
  ) where

data Maybe a
  = Nothing
  | Just a

newtype Age = Age Int

type Person =
  { name :: String
  , age :: Age
  }

describeMaybe :: forall a. (a -> String) -> Maybe a -> String
describeMaybe f m = case m of
  Nothing -> "none"
  Just x -> f x

bumpAge :: Age -> Age
bumpAge (Age n) = Age n

renamePerson :: String -> Person -> Person
renamePerson newName p = p { name = newName }
