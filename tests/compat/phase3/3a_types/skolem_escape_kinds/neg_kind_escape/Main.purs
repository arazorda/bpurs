module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

foreign import runK :: forall r. (forall k (a :: k). Proxy a -> r) -> r

escapeKind :: Int
escapeKind =
  let _ = runK (\p -> p)
  in 0
