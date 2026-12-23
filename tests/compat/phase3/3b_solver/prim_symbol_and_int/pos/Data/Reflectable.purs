module Data.Reflectable where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

class Reflectable :: forall k. k -> Type -> Constraint
class Reflectable v t | v -> t where
  reflectType :: Proxy v -> t
