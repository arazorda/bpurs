module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

data Box a = Box a
data Pair a b = Pair a b
newtype Wrap a = Wrap a

-- Constructor VTAs (@Type and @_)
ctorBox :: Box Int
ctorBox = Box @Int 42

ctorPair :: Pair Int String
ctorPair = Pair @Int @_ 7 "hi"

ctorWrap :: Wrap String
ctorWrap = Wrap @String "ok"

-- Visible-forall function VTAs (including kinded visible binders)
idVis :: forall @a. a -> a
idVis x = x

polyVis :: forall (@k :: Type) (@a :: k). Proxy a -> Proxy a
polyVis p = p

-- Class-head & class-member VTAs
class ShowType :: Type -> Constraint
class ShowType a where
  typeName :: forall (@b :: Type). Proxy a -> Proxy b -> String

instance ShowType Int where
  typeName _ _ = "Int"

instance ShowType String where
  typeName _ _ = "String"

nameOf :: forall @a. ShowType a => String
nameOf = typeName @a @Int Proxy Proxy

resId :: Int
resId = idVis @Int 10

resWild :: String
resWild = idVis @_ "wild"

resPoly :: Proxy "sym"
resPoly = polyVis @Symbol @"sym" Proxy

resClassInt :: String
resClassInt = nameOf @Int

resClassStr :: String
resClassStr = nameOf @String

resDirectMember :: String
resDirectMember = typeName @Int @_ Proxy (Proxy :: Proxy Boolean)
