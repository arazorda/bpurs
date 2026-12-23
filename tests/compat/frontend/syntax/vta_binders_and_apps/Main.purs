module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

idVis :: forall @a. a -> a
idVis x = x

idKinded :: forall (@a :: Type). a -> a
idKinded x = x

polyKinded :: forall (@k :: Type) (@a :: k). Proxy a -> Proxy a
polyKinded x = x

class Reflect :: forall k. k -> Constraint
class Reflect a where
  reflect :: forall (@b :: Type). Proxy a -> Proxy b -> String

instance Reflect Int where
  reflect _ _ = "Int"

data Box a = Box a

mkBoxVis :: forall @a. a -> Box a
mkBoxVis = Box

u1 :: Int
u1 = idVis @Int 1

-- @_ is a VTA wildcard and must NOT emit WildcardInferredType
u2 :: Int
u2 = idVis @_ 2

u3 :: Int
u3 = idKinded @Int 3

u4 :: Proxy Int
u4 = polyKinded @Type @Int Proxy

u5 :: Box Int
u5 = mkBoxVis @Int 5

u6 :: String
u6 = reflect @Int @String Proxy Proxy

-- Type wildcard `_` DOES emit WildcardInferredType (contrast with `@_` above)
u7 :: _
u7 = 42
