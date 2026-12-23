module Data.Symbol where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

class IsSymbol (sym :: Symbol) where
  reflectSymbol :: Proxy sym -> String
