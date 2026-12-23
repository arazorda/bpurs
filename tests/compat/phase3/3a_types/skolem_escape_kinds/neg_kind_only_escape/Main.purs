module Main where

data KindOnly :: forall k. (k -> Type) -> Type
data KindOnly f = KindOnly

foreign import withK :: forall r. (forall k (f :: k -> Type). KindOnly f -> r) -> r

escapeKindOnly :: Int
escapeKindOnly =
  let _ = withK (\x -> x)
  in 0
