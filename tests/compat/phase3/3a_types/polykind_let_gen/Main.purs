module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

data Triple a b c = Triple a b c

-- Unannotated let-bound polymorphic-kinded value instantiated at Type, Symbol, and Row Type
letPolyKind :: Triple (Proxy Int) (Proxy "hello") (Proxy (a :: Int))
letPolyKind =
  let
    mkProxy = Proxy
    pType :: Proxy Int
    pType = mkProxy
    pSym :: Proxy "hello"
    pSym = mkProxy
    pRow :: Proxy (a :: Int)
    pRow = mkProxy
  in
    Triple pType pSym pRow

-- Explicitly polykinded local where-binding instantiated across multiple kinds
wherePolyKind :: Triple (Proxy String) (Proxy "sym") (Proxy (x :: Boolean))
wherePolyKind = Triple (keep Proxy) (keep Proxy) (keep Proxy)
  where
  keep :: forall k (a :: k). Proxy a -> Proxy a
  keep p = p

-- Local let binding capturing an outer polykinded skolem variable
captureOuterKind :: forall k (a :: k). Proxy a -> Proxy a
captureOuterKind p =
  let
    localId :: Proxy a -> Proxy a
    localId x = x
  in
    localId p

capturedSym :: Proxy "captured"
capturedSym = captureOuterKind (Proxy :: Proxy "captured")
